"""Offline RPC contract. No socket, hosted credentials, dumps or persistent database.
Load individual repository definitions, never a deployment migration. Mock only
the enclosing HR/auth schema and project/task visibility, not the manual gate.
"""
import pathlib
import subprocess
import tempfile

migrations = pathlib.Path(__file__).resolve().parents[1] / "supabase" / "migrations"
web = (migrations / "20261227120000_task_workspace_web.sql").read_text(encoding="utf8")
service = (migrations / "20260917090000_shared_business_logic_services.sql").read_text(encoding="utf8")


def section(sql, start, stop):
    i = sql.index(start)
    return sql[i:sql.index(stop, i)]


schema = """
create role authenticated; create role anon; create role service_role;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$select current_setting('test.claims')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create function auth.role() returns text language sql stable as $$select 'authenticated'::text$$;
create table auth.users(id uuid primary key,email text,deleted_at timestamptz,banned_until timestamptz,raw_app_meta_data jsonb);
create table auth.sessions(id uuid,user_id uuid,not_after timestamptz);
create table auth.mfa_factors(user_id uuid,status text);
create table profiles(id uuid primary key,full_name text,display_name_ar text,role text,job_title text,department_id uuid,is_active boolean);
create table departments(id uuid,head_id uuid);
create table user_permissions(user_id uuid,allowed_pages jsonb,disabled_pages jsonb,disabled_features jsonb);
create table role_permissions(role text,allowed_pages jsonb,disabled_pages jsonb,disabled_features jsonb);
create table projects(id uuid primary key,manager uuid);
create table tasks(id uuid primary key,created_by uuid,title text,description text,project_id uuid,parent_task_id uuid,sub_type text,
 status text,priority text,category text,estimated_time text,start_date date,due_date date,visibility text,supervisor_id uuid,
 updated_at timestamptz default now(),archived_at timestamptz,assignee_id uuid,assignee_ids uuid[],work_state text default 'ACTIVE',crm_workflow_kind text);
create table notifications(user_id uuid,message text,event_type text,task_id uuid,actor_id uuid,action_url text,created_at timestamptz default now());
create function is_mq20_profile(uuid) returns boolean language sql as $$select false$$;
create function can_assign_tasks_company_wide(uuid) returns boolean language sql as $$select false$$;
create function can_access_task(uuid,uuid) returns boolean language sql as $$select exists(select from public.tasks where id=$1 and ($2=created_by or $2=any(assignee_ids)))$$;
create function can_manage_task(uuid,uuid) returns boolean language sql as $$select exists(select from public.tasks where id=$1 and $2=created_by)$$;
create function can_access_project(uuid,uuid) returns boolean language sql as $$select exists(select from public.projects where id=$1)$$;
"""
definitions = (section(web, "create schema tm2_web;", "insert into tm2_web.gate")
               + section(web, "create table tm2_web.member", "create or replace function tm2_web.page")
               + section(service, "CREATE OR REPLACE FUNCTION public.assign_task(", "-- Narrow, server-authoritative")
               + section(web, "create or replace function tm2_web.v2(", "-- Never route")
               + section(web, "create function public.tm2_web(b", "grant execute on function public.tm2_web")
               + "grant execute on function public.tm2_web(jsonb) to authenticated;")
schedule = (migrations / "20261227140000_task_workspace_schedules.sql").read_text(encoding="utf8")
a_sql = (migrations / "20260930104000_productivity_phase_a.sql").read_text(encoding="utf8")
b_sql = (migrations / "20260930105000_productivity_phase_b.sql").read_text(encoding="utf8")


def function(sql, name):
    start = sql.index("CREATE OR REPLACE FUNCTION public." + name + "(")
    return sql[start:sql.index("$$;", start) + 3] + "\n"


definitions += """
alter table tasks add started_at timestamptz, add completed_at timestamptz, add dependency_ready_notified_at timestamptz,
 add waiting_category text,add waiting_note text,add waiting_related_user_id uuid,add waiting_since timestamptz,
 add blocked_category text,add blocked_note text,add blocked_related_user_id uuid,add blocked_since timestamptz,add resume_status text;
create table task_waiting_history(task_id uuid, actor_id uuid, category text, related_user_id uuid,note text,started_at timestamptz,resumed_at timestamptz,resumed_by uuid);
create table task_blocker_history(task_id uuid, actor_id uuid, category text, related_user_id uuid,note text,created_at timestamptz,resolved_at timestamptz,resolved_by uuid);
create table task_activity(task_id uuid,actor_id uuid,action text,metadata jsonb,from_status text,to_status text);
create table task_dependencies(predecessor_task_id uuid,successor_task_id uuid,removed_at timestamptz);
create table queued(task_id uuid,actor_id uuid,event_type text,message text);
create function public.queue_task_notification(uuid,uuid,text,text) returns void language sql as $$insert into public.queued values($1,$2,$3,$4)$$;
create function public.can_execute_task(uuid,uuid) returns boolean language sql as $$select public.can_access_task($1,$2)$$;
"""
definitions += "".join(function(a_sql, n) for n in ("productivity_validate_category", "mark_task_waiting", "mark_task_blocked"))
definitions += "".join(function(b_sql, n) for n in ("task_dependency_blocked", "resume_task", "activate_task_successors", "change_task_status"))
definitions += section(web, "create table if not exists tm2_web.rule", "create or replace function tm2_web.v2(")
definitions += section(schedule, "alter table tm2_web.gate add column", "-- Preserve the original")
definitions += section(schedule, "create function tm2_web.next_date", "revoke all on function tm2_web.run_due")
checks = """
insert into tm2_web.gate values(true,now()+interval '1 hour',true);
do $test$
declare
 a uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 inactive uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 project uuid:=gen_random_uuid(); denied uuid; k uuid; item jsonb; draft jsonb; ticket jsonb; request jsonb; result jsonb;
begin
 insert into profiles(id,full_name,role,is_active) select x,'Synthetic','EMPLOYEE',x<>inactive from unnest(array[a,manager,c,inactive,outsider]) x;
 insert into auth.users(id,email,raw_app_meta_data) select id,'tm2-'||id||'@hrsys.example.test','{"tm2":"staging-only"}' from profiles;
 insert into tm2_web.member select id,now()+interval '1 hour' from profiles where id<>outsider;
 insert into user_permissions values(a,'["tasks"]','[]','[]');
 insert into auth.sessions values(sid,a,null);
 insert into projects values(project,manager);
 insert into tm2_web.project values(project);
 perform set_config('test.claims',jsonb_build_object('sub',a,'session_id',sid)::text,true);
 draft:=jsonb_build_object('op','create','title','Synthetic','category','Work','status','todo','priority','medium','project',project,'checklist','[]'::jsonb);
 begin
   perform public.tm2_web(draft||jsonb_build_object('key',gen_random_uuid(),'people',array[c]));
   raise exception 'direct assignment accepted';
 exception when insufficient_privilege then null;end;
 foreach denied in array array[inactive,outsider,gen_random_uuid()] loop
   ticket:=public.tm2_web(jsonb_build_object('op','prepare','body',draft||jsonb_build_object('people',array[denied])));
   begin
     perform public.tm2_web(ticket||jsonb_build_object('key',gen_random_uuid(),'op','confirm'));
     raise exception 'ineligible recipient accepted';
   exception when insufficient_privilege then null;end;
 end loop;
 ticket:=public.tm2_web(jsonb_build_object('op','prepare','body',draft||jsonb_build_object('people',array[c])));
 if exists(select from tasks) or exists(select from notifications) then raise exception 'review has side effects';end if;
 request:=ticket||jsonb_build_object('key',gen_random_uuid(),'op','confirm');
 result:=public.tm2_web(request); k:=(result->>'id')::uuid;
 if public.tm2_web(request)<>result then raise exception 'replay';end if;
 if (select count(*) from tasks)<>1 or not exists(select from tasks where id=k and created_by=a and project_id=project and assignee_ids=array[c] and assignee_id=c)
 or (select count(*) from notifications)<>1 or not exists(select from notifications where user_id=c and actor_id=a and task_id=k)
 then raise exception 'incorrect assignment or notification';end if;
 begin
  update tasks set assignee_id=manager,assignee_ids=array[manager] where id=k;
  raise exception 'direct reassignment';
 exception when insufficient_privilege then null;end;
 item:=jsonb_build_object('id',k,'version',now());
 ticket:=public.tm2_web(jsonb_build_object('op','prepare','body',jsonb_build_object('op','assign','targets',jsonb_build_array(item),'people',array[manager])));
 update tasks set updated_at=now()+interval '1 second' where id=k;
 begin
   perform public.tm2_web(ticket||jsonb_build_object('op','confirm','key',gen_random_uuid()));
   raise exception 'stale review';
 exception when sqlstate 'PT409' then null;end;
 perform public.tm2_web(draft||jsonb_build_object('key',gen_random_uuid(),'op','template'));
 if not exists(select from tasks where id<>k and assignee_id is null and cardinality(assignee_ids)=0) then raise exception 'template inherited';end if;
 update tm2_web.gate set schedule_until=now()+interval '1 hour';
 insert into tm2_web.rule(owner,source,kind,next_run) values(a,k,'daily',(now() at time zone 'Asia/Riyadh')::date);
 perform tm2_web.run_due();perform tm2_web.run_due();
 if (select count(*) from tasks)<>3 or not exists(select from tm2_web.execution e join tasks t on t.id=e.result_id
  where e.success and t.assignee_id is null and cardinality(t.assignee_ids)=0) then
    raise exception 'repeat failed %',(select outcome from tm2_web.execution limit 1);end if;
 perform mark_task_waiting(k,'CLIENT',manager,'call');
 if not exists(select from tasks where id=k and waiting_since is not null and waiting_note='call' and work_state='WAITING') then raise exception 'waiting';end if;
 perform resume_task(k);
 perform mark_task_blocked(k,'TECHNICAL_PROBLEM',null,'offline');
 perform resume_task(k);
 if not exists(select from task_waiting_history where resumed_by=a) or not exists(select from task_blocker_history where resolved_by=a)
 or (select count(*) from task_activity where task_id=k)<>4 or (select count(*) from queued)<>4 then raise exception 'history or queue';end if;
 select id into denied from tasks where id<>k limit 1;
 insert into task_dependencies values(denied,k,null);
 begin
  perform change_task_status(k,'completed');
  raise exception 'dependency bypass';
 exception when insufficient_privilege then null;end;
 perform change_task_status(denied,'completed');
 if task_dependency_blocked(k) or not exists(select from queued where task_id=k and event_type='task_ready') then raise exception 'unlock';end if;
 perform change_task_status(k,'in_progress');
 perform change_task_status(k,'review');
 perform change_task_status(k,'completed');
 if not exists(select from tasks where id=k and status='completed' and assignee_ids=array[c]) then raise exception 'assignment changed';end if;
 update profiles set role='MANAGER' where id=a;
 delete from user_permissions;
 begin
  perform public.tm2_web(draft||jsonb_build_object('key',gen_random_uuid()));
  raise exception 'manager without access';
 exception when insufficient_privilege then null;end;
 if (select count(*) from notifications)<>1 then raise exception 'unexpected notice';end if;
end $test$;
select 'PASS' as rpc;
"""
with tempfile.TemporaryDirectory(prefix="simple-mode-") as tmp:
    subprocess.run(["initdb", "-D", tmp, "-E", "UTF8", "--locale=C", "--no-sync", "-A", "trust"],
                   check=True, stdout=subprocess.DEVNULL)
    sql = schema + definitions + checks
    sql = "\n".join(line for line in sql.splitlines() if line.strip()) + "\n\n"
    result = subprocess.run(["postgres", "--single", "-D", tmp, "-j", "postgres"],
                            input=sql.encode(), capture_output=True)
    if result.returncode or b"ERROR:" in result.stderr or b"PASS" not in result.stdout:
        raise RuntimeError(result.stderr.decode(errors="replace")[:600])
    print("PASS offline PostgreSQL assignment, receipt, grant and template contract")
