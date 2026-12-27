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
do $$ begin
 if to_regnamespace('tm2_web') is not null or to_regprocedure('public.tm2_web(jsonb)') is not null
 or exists(select from pg_trigger where tgrelid='public.tasks'::regclass and tgname='zz_tm2_web_manual_only')
 then raise exception 'Pilot already exists'; end if;
 if not exists(select from pg_class where oid='public.tasks'::regclass and relrowsecurity)
 then raise exception 'RLS required'; end if;
end $$;
create schema tm2_web;
revoke all on schema tm2_web from public,anon,authenticated,service_role;
create table tm2_web.gate(singleton boolean primary key check(singleton), enabled_until timestamptz, staging boolean not null, version text default 'tm2-web-1');
insert into tm2_web.gate(singleton,staging)
 select true,md5(string_agg(oid::text||relname,',' order by relname))='c04e0ca28e10fbbbe7bbc63bcb4cc70d'
 from pg_class where relnamespace='public'::regnamespace and relname in ('tasks','profiles','task_activity','notifications','task_attachments','projects');
create table tm2_web.member(id uuid primary key references auth.users, expires timestamptz not null);
create table tm2_web.project(id uuid primary key references public.projects);

create table if not exists tm2_web.detail(
 id uuid primary key references public.tasks(id) on delete cascade deferrable initially deferred,
 progress int check(progress between 0 and 100), checklist jsonb not null default '[]',
 cover text, badge text, position int default 0, related uuid references public.profiles);
create table if not exists tm2_web.intent(
 token uuid primary key default gen_random_uuid(), actor uuid not null, sid uuid not null, payload jsonb not null,
 expires timestamptz default now()+interval '3 minutes', spent boolean default false);
create table if not exists tm2_web.permit(
 tx bigint, task uuid, actor uuid, ids uuid[], primary key(tx,task));
create table if not exists tm2_web.receipt(
 actor uuid, key uuid, payload jsonb, result jsonb, primary key(actor,key));
create table if not exists tm2_web.pref(
 owner uuid primary key, prefs jsonb not null);
revoke all on all tables in schema tm2_web from public,anon,authenticated;
do $$ declare n text; begin
 foreach n in array array['detail','intent','permit','receipt','pref','gate','member','project'] loop
 execute format('alter table tm2_web.%I enable row level security',n);
 end loop;
end $$;

-- The last BEFORE trigger cancels the legacy owner default, even for child tasks.
create or replace function tm2_web.guard() returns trigger language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
begin
 if not exists(select from tm2_web.detail where id=new.id) then return new; end if;
 if tg_op='INSERT' then
   new.assignee_id=null; new.assignee_ids='{}';
 elsif (new.assignee_id,new.assignee_ids) is distinct from (old.assignee_id,old.assignee_ids) then
   delete from tm2_web.permit where tx=txid_current() and task=old.id and actor=auth.uid()
     and ids @> new.assignee_ids and ids <@ new.assignee_ids and cardinality(ids)=cardinality(new.assignee_ids) and new.assignee_id=new.assignee_ids[1];
   if not found then raise insufficient_privilege; end if;
 end if;
 return new;
end $$;
do $$ begin
 if not exists(select from pg_trigger where tgrelid='public.tasks'::regclass and tgname='zz_tm2_web_manual_only') then
 create trigger zz_tm2_web_manual_only before insert or update on public.tasks for each row execute function tm2_web.guard();
 end if;
end $$;

create function tm2_web.access(a uuid, feature text) returns boolean language sql stable
set search_path=pg_catalog,pg_temp as $$
 with viewer as (select id, upper(regexp_replace(trim(role),'[ _-]+',' ','g')) as role,department_id from public.profiles where id=a and is_active),
 grants as (
 select allowed_pages,disabled_pages,disabled_features from public.user_permissions where user_id=a
 union all
 select r.allowed_pages,r.disabled_pages,r.disabled_features from public.role_permissions r,viewer v
 where upper(regexp_replace(trim(r.role),'[ _-]+',' ','g'))=v.role or r.role='DEPT_'||v.department_id::text)
 select exists(select from viewer v where not public.is_mq20_profile(a) and (
 v.role in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR') or (
 exists(select from grants where allowed_pages ? 'tasks')
 and not exists(select from grants where disabled_pages ? 'tasks' or disabled_features ? feature))))
$$;

create function tm2_web.eligible() returns table(id uuid,name text) language sql stable
set search_path=pg_catalog,pg_temp as $$
 select p.id,coalesce(nullif(trim(p.full_name),''),p.display_name_ar,'—')
 from public.profiles p join auth.users u on u.id=p.id cross join tm2_web.gate g
 where p.is_active and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 and (not g.staging or (u.raw_app_meta_data->>'tm2'='staging-only' and u.email like 'tm2-%@hrsys.example.test'
 and exists(select from tm2_web.member m where m.id=u.id and m.expires>clock_timestamp())))
 order by p.full_name,p.id
$$;

create or replace function tm2_web.page(a uuid, after_id uuid, page_size int) returns jsonb language sql stable
set search_path=pg_catalog,pg_temp as $$
 with allowed as materialized (
 select t.* from public.tasks t where t.archived_at is null and public.can_access_task(t.id,a)
 and (not (select staging from tm2_web.gate) or exists(select from tm2_web.detail where id=t.id))
 ), batch as materialized (
 select * from allowed where after_id is null or id>after_id order by id limit page_size+1
 ), page_rows as (
 select * from batch order by id limit page_size
 ), cards as (
 select t.id,t.title,t.description,t.status,t.priority,t.category,t.created_at,t.updated_at,t.start_date,t.due_date,t.estimated_time,t.completed_at,t.started_at,t.project_id,t.parent_task_id,t.created_by,t.work_state,
 array(select distinct x from unnest(array[t.assignee_id]||t.assignee_ids) x where x is not null order by x) as people,
 d.id is not null as native_task, d.id is not null and public.can_manage_task_attachments(t.id,a) as attach,
 d.id is not null and tm2_web.access(a,'task_edit') and (a=t.created_by or public.can_assign_tasks_company_wide(a)) as manage,
 public.can_execute_task(t.id,a) and t.work_state='ACTIVE' and t.status in ('todo','in_progress','review','completed') and t.crm_workflow_kind is null as operate,
 d.progress,d.checklist,d.cover,d.badge,d.position,d.related,
 (select coalesce(jsonb_agg(jsonb_build_object('by',c.user_id,'text',c.content,'time',c.created_at) order by c.created_at),'[]') from public.task_comments c where c.task_id=t.id) as comments,
 (select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.file_name,'by',f.user_id,'time',f.created_at,'type',f.file_type,'local',f.file_url like 'storage://task-attachments/%/%/v2-%')),'[]') from public.task_attachments f where f.task_id=t.id and not f.is_archived) as files,
 (select coalesce(jsonb_agg(jsonb_build_object('event',e.action,'by',e.actor_id,'time',e.created_at,'to',e.to_status,'people',case when jsonb_typeof(e.metadata->'assignee_ids')='array' then e.metadata->'assignee_ids' end) order by e.created_at desc),'[]') from public.task_activity e where e.task_id=t.id) as events
 from page_rows t left join tm2_web.detail d on d.id=t.id)
 select jsonb_build_object('me',a,'create',tm2_web.access(a,'task_create'),'complete',tm2_web.access(a,'task_complete'),'pipeline',tm2_web.access(a,'task_pipeline'),'today',(now() at time zone 'Asia/Riyadh')::date,
 'next',case when (select count(*) from batch)>page_size then (select id from page_rows order by id desc limit 1) end,
 'tasks',coalesce((select jsonb_agg(cards order by position,created_at,id) from cards),'[]'),
 'people',(select jsonb_agg(e) from tm2_web.eligible() e),
 'prefs',coalesce((select prefs from tm2_web.pref where owner=a),'{}'),
 'projects',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.project_name,'description',p.description,'status',p.lifecycle_status)) from public.projects p where public.can_access_project(p.id,a) and (not (select staging from tm2_web.gate) or exists(select from tm2_web.project p2 where p.id=p2.id))),'[]'),
 'inbox',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'task',n.task_id,'text',n.message,'read',n.is_read) order by n.created_at desc) from public.notifications n where user_id=a and n.task_id in (select id from allowed)),'[]'))
$$;

create table if not exists tm2_web.rule(
 owner uuid references public.profiles, source uuid references public.tasks on delete cascade,
 kind text check(kind in ('daily','weekly','monthly','reminder')), next_run date not null,
 primary key(owner,source,kind));
create table if not exists tm2_web.execution(
 owner uuid, source uuid, kind text, due date, attempts int default 1, success boolean,
 ran_at timestamptz default now(), primary key(owner,source,kind,due));
alter table tm2_web.rule enable row level security;
alter table tm2_web.execution enable row level security;
revoke all on tm2_web.rule,tm2_web.execution from public,anon,authenticated;
create or replace function tm2_web.v2(route text,b jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid; op text:=b->>'op';
 k uuid; j uuid; who uuid[]; draft jsonb; item jsonb; t public.tasks; prior tm2_web.receipt;
 key_id uuid; out_id uuid; chosen uuid; current_ids uuid[]; object_ref text; file_size_bytes integer; file_id uuid;
begin
 if route is distinct from 'v2' or auth.role() is distinct from 'authenticated'
 or (coalesce(auth.jwt()->>'aal','')<>'aal2' and exists(select from auth.mfa_factors where user_id=a and status='verified'))
 or a is null or sid is null or not exists(select from tm2_web.gate where singleton and enabled_until>clock_timestamp())
 or not exists(select from auth.sessions s where s.id=sid and s.user_id=a and (s.not_after is null or s.not_after>clock_timestamp()))
 or not exists(select from tm2_web.eligible() e where e.id=a) or tm2_web.access(a,'tasks') is not true
 then raise insufficient_privilege; end if;
 if b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>65536 then raise invalid_parameter_value; end if;
 if op='me' then return jsonb_build_object('id',a,'staging',(select staging from tm2_web.gate)); end if;
 if op='read' then return tm2_web.page(a,(b->>'cursor')::uuid,least(100,greatest(1,coalesce((b->>'limit')::int,100))))||jsonb_build_object('rules',coalesce((select jsonb_agg(r) from tm2_web.rule r where owner=a and public.can_access_task(source,a)),'[]')); end if;
 -- Scheduled and system-generated work is not enabled for the web release.
 if op in ('tick','schedule','repeat','create-event') then raise insufficient_privilege; end if;
 if op='prefs' then
  if jsonb_typeof(b->'prefs') is distinct from 'object' or b->'prefs'->'template' ?| array['people','assignee_ids','assignee_id','related'] then raise invalid_parameter_value; end if;
  insert into tm2_web.pref values(a,b->'prefs') on conflict(owner) do update set prefs=excluded.prefs;
  return '{}'::jsonb;
 end if;
 if op='file' then
  select substr(f.file_url,length('storage://task-attachments/')+1),f.file_size,f.id into object_ref,file_size_bytes,file_id
   from public.task_attachments f
   join public.tasks v on v.id=f.task_id where exists(select from tm2_web.detail z where z.id=v.id) and f.file_url like 'storage://task-attachments/%/%/v2-%' and f.id=(b->>'id')::uuid and not f.is_archived and v.archived_at is null and public.can_access_task(v.id,a);
  if not found then raise insufficient_privilege; end if;
  return jsonb_build_object('object',object_ref,'size',file_size_bytes,'type',(select file_type from public.task_attachments where id=file_id));
 end if;
 if op='prepare' then
  if coalesce(b->'body'->>'op','') not in ('create','assign') or jsonb_typeof(b->'body'->'people') is distinct from 'array'
     or jsonb_array_length(b->'body'->'people')=0 then raise insufficient_privilege; end if;
  delete from tm2_web.intent where actor=a and expires<now();
  insert into tm2_web.intent(actor,sid,payload) values(a,sid,b->'body') returning token into k;
  return jsonb_build_object('ticket',k);
 end if;
 draft=b;
 key_id=(b->>'key')::uuid;
 if key_id is null then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended(key_id::text,0));
 select * into prior from tm2_web.receipt where actor=a and key=key_id;
 if found then
   if op='file-plan' and prior.payload=b||'{"op":"file-link"}'::jsonb then return jsonb_build_object('saved',prior.result); end if;
   if prior.payload<>b then raise sqlstate 'PT409'; end if;
   return prior.result;
 end if;
 if op='confirm' then
  update tm2_web.intent i set spent=true where token=(b->>'ticket')::uuid and actor=a and i.sid=(auth.jwt()->>'session_id')::uuid
   and not spent and expires>now() returning payload into draft;
  if not found or draft->>'op' is null or draft->>'op' not in ('assign','create') then raise insufficient_privilege; end if;
  op=draft->>'op';
  who=array(select value::uuid from jsonb_array_elements_text(draft->'people'));
  if cardinality(who)<1 or (select count(*) from tm2_web.eligible() e where e.id=any(who))<>cardinality(who) then raise insufficient_privilege; end if;
 elsif op='assign' or b ?| array['people','assignee_id','assignee_ids'] then raise insufficient_privilege;
 end if;
 if op in ('create','template') and not tm2_web.access(a,'task_create') then raise insufficient_privilege; end if;
 if op in ('assign','edit') and not tm2_web.access(a,'task_edit') then raise insufficient_privilege; end if;
 if op in ('move','create','template') and draft->>'status'='completed' and not tm2_web.access(a,'task_complete') then raise insufficient_privilege; end if;
 if op is null or op not in ('create','template','edit','assign','move','comment','file-plan','file-link','progress') then raise insufficient_privilege; end if;
 if op in ('create','template','repeat','create-event','edit') then
  if coalesce(length(trim(draft->>'title')),0) not between 1 and 180
     or coalesce(draft->>'priority','') not in ('low','medium','high','urgent')
     or coalesce(draft->>'category','') not in ('Work','Personal','Meeting','Other')
     or (draft->>'due')::date < (draft->>'start')::date
     or jsonb_typeof(draft->'checklist') is distinct from 'array' or jsonb_array_length(draft->'checklist')>30
     or exists(select from jsonb_array_elements(draft->'checklist') e where jsonb_typeof(e->'text') is distinct from 'string' or jsonb_typeof(e->'done') is distinct from 'boolean')
   then raise invalid_parameter_value; end if;
  chosen=(draft->>'project')::uuid;
  if chosen is not null and (((select staging from tm2_web.gate) and not exists(select from tm2_web.project where id=chosen)) or public.can_access_project(chosen,a) is not true) then raise insufficient_privilege; end if;
  if draft->>'related' is not null and not exists(select from tm2_web.eligible() where id=(draft->>'related')::uuid) then raise insufficient_privilege; end if;
 end if;
 if op in ('create','template','repeat','create-event') then
   if (select staging from tm2_web.gate) and exists(select from public.profiles p join public.departments d on p.department_id=d.id
    where p.id=a and d.head_id is not null and not exists(select from tm2_web.eligible() x where x.id=d.head_id))
    then raise insufficient_privilege; end if;
   k=gen_random_uuid();
   j=(draft->>'parent')::uuid;
   if j is not null and not exists(select from public.tasks v join tm2_web.detail d using(id) where v.id=j and v.archived_at is null
     and public.can_access_task(v.id,a) and public.can_manage_task(v.id,a) and v.project_id is not distinct from chosen) then raise insufficient_privilege; end if;
   if coalesce(draft->>'status','') not in ('todo','in_progress','review','completed') then raise invalid_parameter_value; end if;
   insert into tm2_web.detail(id,progress,checklist,position,related) values(k,(draft->>'progress')::int,draft->'checklist',100,(draft->>'related')::uuid);
   insert into public.tasks(id,created_by,title,description,project_id,parent_task_id,sub_type,status,priority,category,estimated_time,start_date,due_date,visibility,supervisor_id)
   select k,a,trim(draft->>'title'),draft->>'description',chosen,j,'Regular Task','todo',draft->>'priority',draft->>'category',draft->>'estimate',
    (draft->>'start')::date,(draft->>'due')::date,'private',dep.head_id from public.profiles p left join public.departments dep on dep.id=p.department_id where p.id=a;
   if not exists(select from public.tasks where id=k and status='todo' and assignee_id is null and coalesce(cardinality(assignee_ids),0)=0)
    then raise exception 'Unexpected initial task state'; end if;
   if draft->>'status'<>'todo' then perform public.change_task_status(k,draft->>'status'); end if;
   draft=draft||jsonb_build_object('targets',jsonb_build_array(jsonb_build_object('id',k)));
 end if;
 if op='comment' and length(coalesce(draft->>'text',''))>800 then raise invalid_parameter_value; end if;
 if jsonb_typeof(draft->'targets') is distinct from 'array' or jsonb_array_length(draft->'targets') not between 1 and 30 then raise invalid_parameter_value; end if;
 for item in select value from jsonb_array_elements(draft->'targets') order by value->>'id' loop
  k=(item->>'id')::uuid;
  select * into t from public.tasks v where v.id=k and v.archived_at is null and public.can_access_task(k,a)
    and (exists(select from tm2_web.detail d where d.id=k) or (not (select staging from tm2_web.gate) and op in ('move','comment'))) for update;
  if not found or (op in ('edit','assign') and t.created_by is distinct from a and public.can_assign_tasks_company_wide(a) is not true) then raise insufficient_privilege; end if;
  if op not in ('create','template','repeat','create-event') and t.updated_at is distinct from (item->>'version')::timestamptz then raise sqlstate 'PT409'; end if;
  if op='edit' then
   if t.parent_task_id is not null and chosen is distinct from t.project_id then raise insufficient_privilege; end if;
   update public.tasks set title=trim(draft->>'title'),description=draft->>'description',project_id=chosen,category=draft->>'category',
    priority=draft->>'priority',estimated_time=draft->>'estimate',start_date=(draft->>'start')::date,due_date=(draft->>'due')::date where id=k;
   -- Preserve each owner's reminder offset when the deadline changes.
   if t.due_date is distinct from (draft->>'due')::date then
    if draft->>'due' is null or t.due_date is null then
     delete from tm2_web.rule where source=k and kind='reminder';
    else
     update tm2_web.rule set next_run=next_run+((draft->>'due')::date-t.due_date)
      where source=k and kind='reminder';
    end if;
   end if;
   update tm2_web.detail set progress=(draft->>'progress')::int,checklist=draft->'checklist',related=(draft->>'related')::uuid where id=k;
   if t.priority<>draft->>'priority' then insert into public.task_activity(task_id,actor_id,action,metadata) values(k,a,'PRIORITY_CHANGED',jsonb_build_object('priority',draft->>'priority')); end if;
  elsif op='move' then
   if coalesce(draft->>'status','') not in ('todo','in_progress','review','completed') or t.status not in ('todo','in_progress','review','completed')
   or t.crm_workflow_kind is not null or public.can_execute_task(k,a) is not true or t.work_state is distinct from 'ACTIVE' then raise insufficient_privilege; end if;
   perform public.change_task_status(k,draft->>'status');
   if draft->>'status'='in_progress' and t.started_at is null then update public.tasks set started_at=now() where id=k; end if;
  elsif op='progress' then
   if public.can_execute_task(k,a) is not true then raise insufficient_privilege; end if;
   update tm2_web.detail set progress=(draft->>'progress')::int where id=k;
   update public.tasks set updated_at=clock_timestamp() where id=k;
  elsif op='comment' then
   if coalesce(length(trim(draft->>'text')),0) not between 1 and 800 then raise invalid_parameter_value; end if;
   perform public.add_task_comment(k,trim(draft->>'text'));
  elsif op in ('file-plan','file-link') then
   if public.can_manage_task_attachments(k,a) is not true or coalesce(draft->>'type','') not in ('text/plain','image/png','image/jpeg','application/pdf')
    or jsonb_array_length(draft->'targets')<>1 or coalesce((draft->>'size')::integer,0) not between 1 and 250000 then raise insufficient_privilege; end if;
   object_ref=k||'/'||a||'/v2-'||key_id||case draft->>'type' when 'text/plain' then '.txt' when 'image/png' then '.png' when 'image/jpeg' then '.jpg' else '.pdf' end;
   if op='file-plan' then return jsonb_build_object('object',object_ref); end if;
   if not exists(select from storage.objects o where o.bucket_id='task-attachments' and o.name=object_ref
    and o.owner_id=a::text and o.metadata->>'size'=draft->>'size' and o.metadata->>'mimetype'=draft->>'type' and o.archived_at is null)
    then raise insufficient_privilege; end if;
   insert into public.task_attachments(task_id,user_id,file_name,file_type,file_url,file_size) values
    (k,a,draft->>'name',draft->>'type','storage://task-attachments/'||object_ref,(draft->>'size')::int) returning id into j;
  end if;
  if who is not null then
   if t.assignee_ids @> who and t.assignee_ids <@ who and cardinality(t.assignee_ids)=cardinality(who) then continue; end if;
   insert into tm2_web.permit values(txid_current(),k,a,who);
   perform public.assign_task(k,who);
   if exists(select from tm2_web.permit where tx=txid_current() and task=k) then raise insufficient_privilege; end if;
   insert into public.notifications(user_id,message,event_type,task_id,actor_id,action_url)
    select recipient,'Task assigned','task_assigned',k,a,'/?view=tasks&task='||k
    from unnest(who) recipient where not recipient=any(t.assignee_ids)
     and not exists(select from public.notifications n where n.task_id=k and n.user_id=recipient and n.event_type='task_assigned' and n.created_at>=transaction_timestamp());
  end if;
 end loop;
 insert into tm2_web.receipt values(a,key_id,b,jsonb_build_object('id',k));
 return jsonb_build_object('id',k);
end $$;

-- Never route a synthetic assignment to an existing administrator or to the mail outbox.
create function tm2_web.isolate_notice() returns trigger language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
begin
 if not (select staging from tm2_web.gate) or new.task_id is null or not exists(select from tm2_web.detail d where d.id=new.task_id) then return new; end if;
 if tg_table_name='task_email_outbox' then return null; end if;
 if not exists(select from tm2_web.eligible() e where e.id=new.user_id) then return null; end if;
 return new;
end $$;
create trigger tm2_web_notice before insert on public.notifications for each row
 when (new.task_id is not null) execute function tm2_web.isolate_notice();
create trigger tm2_web_mail before insert on public.task_email_outbox for each row
 when (new.task_id is not null) execute function tm2_web.isolate_notice();
revoke all on all functions in schema tm2_web from public,anon,authenticated,service_role;
revoke all on all tables in schema tm2_web from public,anon,authenticated,service_role;
create function public.tm2_web(b jsonb) returns jsonb language sql security definer
set search_path=pg_catalog,pg_temp as $$ select tm2_web.v2('v2',b) $$;
revoke all on function public.tm2_web(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tm2_web(jsonb) to authenticated;

do $$ begin
 if (select count(*) from pg_class where relnamespace='tm2_web'::regnamespace and relkind='r' and relrowsecurity)<>10
 or exists(select from tm2_web.gate where enabled_until is not null)
 or has_function_privilege('anon','public.tm2_web(jsonb)','execute') or has_schema_privilege('authenticated','tm2_web','usage')
 then raise exception 'Unexpected access'; end if;
end $$;
select version,staging,enabled_until is null as disabled from tm2_web.gate;
commit;
