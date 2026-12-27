begin;
set local lock_timeout='2s';
set local statement_timeout='25s';
do $$ begin
 if current_database()<>'postgres' or not exists(select 1 from pg_class where oid='public.tasks'::regclass) or
 (select md5(string_agg(oid::text||relname,',' order by relname)) from pg_class
 where relnamespace='public'::regnamespace and relname in ('tasks','profiles','task_activity','notifications','task_attachments','projects'))
 not in ('c04e0ca28e10fbbbe7bbc63bcb4cc70d','bac3e71ed66deb35a7690e730f551668')
 then raise exception 'Unknown HR.sys schema'; end if;
end $$;
-- Install inertly. Only the separate, environment-specific start step registers a job.
do $$ begin
 if not exists(select from tm2_web.gate where singleton and version='tm2-web-1')
 or not exists(select from pg_trigger where tgrelid='public.tasks'::regclass and tgname='zz_tm2_web_manual_only' and tgenabled='O')
 or exists(select from tm2_web.rule) or exists(select from tm2_web.execution)
 or not exists(select from pg_class where oid='tm2_web.rule'::regclass and relrowsecurity)
 or not exists(select from pg_class where oid='tm2_web.execution'::regclass and relrowsecurity)
 then raise exception 'Check V2 prerequisites'; end if;
end $$;

alter table tm2_web.gate add column schedule_until timestamptz;
alter table tm2_web.rule add column anchor_day int check(anchor_day between 1 and 31),
 add column failures int not null default 0, add column revision uuid not null default gen_random_uuid();
alter table tm2_web.execution add column outcome text, add column result_id uuid;
create unique index tm2_one_repeat on tm2_web.rule(source) where kind<>'reminder';
create index tm2_pending on tm2_web.rule(next_run) where failures<3;

-- Preserve the original session, MFA, feature and Staging checks for every operation.
-- The browser may configure a rule. It can never run the worker.
create or replace function public.tm2_web(b jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
 a uuid:=auth.uid(); k uuid; req uuid; t public.tasks; prior tm2_web.receipt; data jsonb;
 freq text; first_day date; offset_days int; today date:=(now() at time zone 'Asia/Riyadh')::date;
 active boolean; old_repeat tm2_web.rule; old_rem tm2_web.rule;
begin
 if b->>'op' is distinct from 'schedule' then
   data=tm2_web.v2('v2',b);
   if b->>'op'='read' then
     return data||jsonb_build_object('scheduling',exists(select from tm2_web.gate where schedule_until>clock_timestamp()));
   end if;
   return data;
 end if;
 perform tm2_web.v2('v2','{"op":"me"}');
 if not exists(select from tm2_web.gate where schedule_until>clock_timestamp()) then raise insufficient_privilege;end if;
 if octet_length(b::text)>2048 or b-array['op','id','key','version','kind','next','days','repeatRev','reminderRev']<>'{}'::jsonb
 then raise invalid_parameter_value;end if;
 req=(b->>'key')::uuid; k=(b->>'id')::uuid; freq=b->>'kind';
 if req is null or k is null or coalesce(freq,'') not in ('off','daily','weekly','monthly') then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(hashtextextended(req::text,0));
 select * into prior from tm2_web.receipt where actor=a and key=req;
 if found then
  if prior.payload<>b then raise sqlstate 'PT409'; end if;
  return prior.result;
 end if;
 select v.* into t from public.tasks v join tm2_web.detail d using(id)
 where v.id=k and (a in (v.created_by,v.assignee_id) or a=any(v.assignee_ids)) and v.archived_at is null and v.crm_workflow_kind is null and public.can_access_task(k,a) for update of v;
 if not found then raise insufficient_privilege;end if;
 if t.updated_at is distinct from (b->>'version')::timestamptz then raise sqlstate 'PT409';end if;
 select * into old_repeat from tm2_web.rule where owner=a and source=k and kind<>'reminder' for update;
 select * into old_rem from tm2_web.rule where owner=a and source=k and kind='reminder' for update;
 if old_repeat.revision is distinct from (b->>'repeatRev')::uuid or old_rem.revision is distinct from (b->>'reminderRev')::uuid
 then raise sqlstate 'PT409';end if;
 active=coalesce(t.status in ('todo','in_progress','review') and t.work_state='ACTIVE',false);
 if freq<>'off' then
  if t.created_by is distinct from a or not tm2_web.access(a,'task_edit') or not tm2_web.access(a,'task_create')
   or (t.project_id is not null and public.can_access_project(t.project_id,a) is not true)
   or (not active and old_repeat.source is null) then raise insufficient_privilege;end if;
  first_day=(b->>'next')::date;
  if first_day is null or first_day not between today and today+3650 then raise invalid_parameter_value;end if;
 end if;
 if b->>'days' is not null then
  if not active or t.due_date is null or (b->>'days')!~'^[0-9]{1,2}$' then raise invalid_parameter_value;end if;
  offset_days=(b->>'days')::int;
  if offset_days>30 or t.due_date-offset_days<today then raise invalid_parameter_value;end if;
 end if;
 delete from tm2_web.rule where owner=a and source=k;
 if freq<>'off' then
  insert into tm2_web.rule(owner,source,kind,next_run,anchor_day)
   values(a,k,freq,first_day,case when freq=old_repeat.kind and first_day=old_repeat.next_run then old_repeat.anchor_day else extract(day from first_day)::int end);
 end if;
 if offset_days is not null then
  insert into tm2_web.rule(owner,source,kind,next_run) values(a,k,'reminder',t.due_date-offset_days);
 end if;
 data=jsonb_build_object('id',k);
 insert into tm2_web.receipt values(a,req,b,data);
 return data;
end $$;
revoke all on function public.tm2_web(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tm2_web(jsonb) to authenticated;

-- Skip missed periods after downtime and keep the original day across short months.
create function tm2_web.next_date(kind text, due date, anchor_day int, today date)
returns date language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare m date; candidate date;
begin
 if kind='daily' then return today+1;end if;
 if kind='weekly' then return due+7*((today-due)/7+1);end if;
 if kind<>'monthly' or anchor_day is null then raise invalid_parameter_value;end if;
 m=date_trunc('month',today::timestamp)::date;
 candidate=least(m+anchor_day-1,(m+interval '1 month')::date-1);
 if candidate>today then return candidate;end if;
 m=(m+interval '1 month')::date;
 return least(m+anchor_day-1,(m+interval '1 month')::date-1);
end $$;

-- pg_cron calls this privately as the database owner. There is no end-user JWT.
create function tm2_web.run_due() returns jsonb language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
 today date:=(now() at time zone 'Asia/Riyadh')::date;
 r tm2_web.rule; t public.tasks; done_count int:=0; failed_count int:=0; skipped int:=0;
 result uuid; checklist jsonb; head uuid; reason text; allowed boolean; is_stage boolean; is_repeat boolean;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('tm2_web.run_due',0)) then return '{"busy":true}'; end if;
 select staging into is_stage from tm2_web.gate where schedule_until>clock_timestamp() and enabled_until>clock_timestamp() for share;
 -- Synthetic Staging rehearsals may run at any hour.
 if not found or (not is_stage and (now() at time zone 'Asia/Riyadh')::time<time '09:00') then return '{"idle":true}';end if;
 if not exists(select from pg_trigger where tgrelid='public.tasks'::regclass and tgname='zz_tm2_web_manual_only' and tgenabled='O')
 then raise exception 'Missing assignment guard';end if;
 for r in select q.* from tm2_web.rule q join public.tasks s on s.id=q.source
  where q.next_run<=today and q.failures<3 order by q.next_run,q.source,q.owner,q.kind
  limit 50 for update of s,q skip locked loop
  result=null; reason=null; is_repeat=r.kind<>'reminder';
  begin
   select * into strict t from public.tasks where id=r.source;
   allowed=t.archived_at is null and t.crm_workflow_kind is null and exists(select from tm2_web.detail where id=t.id)
    and exists(select from tm2_web.eligible() where id=r.owner)
    and tm2_web.access(r.owner,'tasks')
    -- Recheck only direct creator/assignee relationships. No implicit list, admin or department grants.
    and (r.owner in (t.created_by,t.assignee_id) or r.owner=any(t.assignee_ids));
   if is_repeat then
    allowed=allowed and t.created_by=r.owner and tm2_web.access(r.owner,'task_create') and tm2_web.access(r.owner,'task_edit')
     and t.status in ('todo','in_progress','review','completed')
     and (t.work_state='ACTIVE' or t.status='completed')
     and (t.project_id is null or (public.can_access_project(t.project_id,r.owner)
       and (not is_stage or exists(select from tm2_web.project where id=t.project_id))));
   else
    allowed=allowed and t.status in ('todo','in_progress','review') and t.work_state='ACTIVE' and t.due_date>=today;
   end if;
   if allowed is not true then
    reason='ineligible';
   elsif exists(select from tm2_web.execution e where e.source=r.source and e.owner=r.owner and e.success
       and (e.kind=r.kind or (is_repeat and e.kind<>'reminder')) and (e.due=r.next_run or (e.ran_at at time zone 'Asia/Riyadh')::date=today)) then
    reason='duplicate';
   elsif not is_repeat then
    insert into public.notifications(task_id,user_id,actor_id,event_type,message,action_url)
     values(t.id,r.owner,r.owner,'task_reminder','Task deadline reminder','/?view=tasks&task='||t.id) returning id into result;
    if result is null then raise exception 'Reminder suppressed';end if;
   else
    select dep.head_id into head from public.profiles p left join public.departments dep on dep.id=p.department_id where p.id=r.owner;
    if is_stage and head is not null and not exists(select from tm2_web.eligible() where id=head) then raise insufficient_privilege; end if;
    select coalesce(jsonb_agg(jsonb_build_object('text',e->>'text','done',false) order by n),'[]') into checklist
     from tm2_web.detail d cross join lateral jsonb_array_elements(d.checklist) with ordinality x(e,n) where d.id=t.id;
    result=gen_random_uuid();
    -- The deferred FK lets the manual-only guard identify V2 before any task trigger runs.
    insert into tm2_web.detail(id,progress,checklist,position) values(result,0,checklist,100);
    insert into public.tasks(id,created_by,title,description,project_id,sub_type,status,priority,category,estimated_time,start_date,due_date,visibility,supervisor_id)
     values(result,r.owner,t.title,t.description,t.project_id,'Regular Task','todo',t.priority,t.category,t.estimated_time,today,today,'private',head);
    if not exists(select from public.tasks v where v.id=result and v.status='todo' and v.assignee_id is null and coalesce(cardinality(v.assignee_ids),0)=0)
     or exists(select from public.notifications where task_id=result and event_type='task_assigned')
    then raise exception 'Unassigned creation required';end if;
   end if;
   if is_repeat and reason is distinct from 'ineligible' then
    update tm2_web.rule set next_run=tm2_web.next_date(r.kind,r.next_run,r.anchor_day,today),revision=gen_random_uuid(),failures=0 where owner=r.owner and source=r.source and kind=r.kind and revision=r.revision;
   else
    delete from tm2_web.rule where owner=r.owner and source=r.source and kind=r.kind and revision=r.revision;
   end if;
   if reason is null then done_count=done_count+1;else skipped=skipped+1;end if;
  exception when others then
   result=null; reason='error-'||sqlstate; failed_count=failed_count+1;
   update tm2_web.rule set failures=failures+1,revision=gen_random_uuid() where owner=r.owner and source=r.source and kind=r.kind and revision=r.revision;
  end;
  insert into tm2_web.execution as e(owner,source,kind,due,success,outcome,result_id)
   values(r.owner,r.source,r.kind,r.next_run,reason is null,coalesce(reason,'ok'),result)
   on conflict(owner,source,kind,due) do update set attempts=e.attempts+1,success=excluded.success,
    outcome=excluded.outcome,result_id=excluded.result_id,ran_at=now() where not e.success;
 end loop;
 return jsonb_build_object('runs',done_count,'failed',failed_count,'skipped',skipped);
end $$;
revoke all on function tm2_web.run_due(),tm2_web.next_date(text,date,int,date) from public,anon,authenticated,service_role;

do $$ begin
 if has_function_privilege('authenticated','tm2_web.run_due()','execute')
 or has_function_privilege('anon','public.tm2_web(jsonb)','execute')
 or has_schema_privilege('authenticated','tm2_web','usage')
 or not has_function_privilege('authenticated','public.tm2_web(jsonb)','execute')
 then raise exception 'Unexpected scheduler grants';end if;
end $$;
select staging,schedule_until is null as disabled from tm2_web.gate;
commit;
