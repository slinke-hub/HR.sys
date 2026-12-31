-- Task references stay separate from instructions, uploads and CRM delivery URLs.
begin;
set local lock_timeout='3s';
set local statement_timeout='25s';
create table tm2_web.task_links (
 task_id uuid primary key references public.tasks(id) on delete cascade,
 urls text[] not null
);
alter table tm2_web.task_links enable row level security;
revoke all on table tm2_web.task_links from public,anon,authenticated,service_role;
create function tm2_web.store_links(k uuid, links jsonb)
returns void language plpgsql set search_path=pg_catalog,pg_temp as $$
declare entry jsonb; url text; urls text[]:='{}';
begin
 if jsonb_typeof(links) is distinct from 'array' or jsonb_array_length(links)>10 then raise invalid_parameter_value; end if;
 for entry in select value from jsonb_array_elements(links) loop
  url:=entry#>>'{}';
  if jsonb_typeof(entry) is distinct from 'string' or length(url)>2048 or url=any(urls)
    or url !~ '^https?://([a-z0-9_-]+([.][a-z0-9_-]+)*[.]?|\[[a-f0-9:]+\])(:[0-9]{1,5})?([/?#].*)?$'
    or url ~ '[^!-~]' or url ~ '[<>"\\]' then raise invalid_parameter_value; end if;
  urls:=array_append(urls,url);
 end loop;
 insert into tm2_web.task_links as dst(task_id,urls) values(k,urls)
 on conflict(task_id) do update set urls=excluded.urls;
end $$;
revoke all on function tm2_web.store_links(uuid,jsonb) from public,anon,authenticated,service_role;

do $install$
declare
 pg text:=pg_get_functiondef('tm2_web.page(uuid,uuid,integer)'::regprocedure);
 svc text:=pg_get_functiondef('tm2_web.v2(text,jsonb)'::regprocedure);
 legacy text:=pg_get_functiondef('public.tm2_edit_legacy_task(uuid,timestamptz,jsonb,jsonb)'::regprocedure);
begin
 if (select md5(prosrc) from pg_proc where oid='tm2_web.page(uuid,uuid,integer)'::regprocedure)<>'c7f73921f82fda1f8d64de1cf1870568'
 or (select md5(prosrc) from pg_proc where oid='tm2_web.v2(text,jsonb)'::regprocedure)<>'d71441a53ff79b7664bb82210a6353ff'
 or (select md5(prosrc) from pg_proc where oid='public.tm2_edit_legacy_task(uuid,timestamptz,jsonb,jsonb)'::regprocedure)<>'c7c0e9ceffaded2c830a0ae29e762ec7'
 then raise exception 'Unexpected task revision'; end if;

 -- Only the authorized full detail projection receives links. Locked cards never do.
 pg=replace(pg,'t.title,t.description,t.status,',$p$t.title,t.description,t.status,
  coalesce((select r.urls from tm2_web.task_links r where r.task_id=t.id),'{}'::text[]) as web_links,$p$);
 svc=replace(svc,'k=tm2_web.collaborate(a,b);',$p$k=tm2_web.collaborate(a,b);
   if op='list-edit' and b ? 'web_links' then perform tm2_web.store_links(k,b->'web_links'); end if;$p$);

 -- Direct edits from Details use the same session, version lock and retry receipt.
 svc=replace(svc,'if op in (''list-save'',''list-comment'',',$p$if op='links' then
   if tm2_web.access(a,'task_edit') is not true then raise insufficient_privilege; end if;
   k:=(b->>'id')::uuid;
   select * into t from public.tasks v where v.id=k and v.archived_at is null
    and (not (select staging from tm2_web.gate) or exists(select from tm2_web.detail d where d.id=v.id)) for update;
   if not found then raise insufficient_privilege; end if;
   perform 1 from public.task_lists where id=t.task_list_id for share;
   if ((public.can_access_task(k,a) and
     case when exists(select from tm2_web.detail d where d.id=k) then t.created_by=a or public.can_assign_tasks_company_wide(a)
     else public.can_manage_task(k,a) end)
     or (t.crm_workflow_kind is null and tm2_web.list_level(t.task_list_id,a) in ('owner','editor'))) is not true
     then raise insufficient_privilege; end if;
   if t.updated_at is distinct from (b->>'version')::timestamptz or not (b ? 'version') then raise sqlstate 'PT409'; end if;
   perform tm2_web.store_links(k,b->'web_links');
   update public.tasks set updated_at=clock_timestamp() where id=k;
   insert into tm2_web.receipt values(a,key_id,b,jsonb_build_object('id',k));
   return jsonb_build_object('id',k);
 end if;
 if op in ('list-save','list-comment',$p$);
 svc=replace(svc,'if op=''edit'' then',$p$if op in ('create','template','edit') and draft ? 'web_links' then
   perform tm2_web.store_links(k,draft->'web_links');
  end if;
  if op='edit' then$p$);
 legacy=replace(legacy,'if jsonb_typeof(p_checklist)',$p$if jsonb_typeof(p_patch)='object' and p_patch ? 'web_links' then
  perform tm2_web.store_links(p_task_id,p_patch->'web_links');
  p_patch:=p_patch-'web_links';
 end if;
 if jsonb_typeof(p_checklist)$p$);
 if cardinality(string_to_array(pg,'as web_links'))<>2 or cardinality(string_to_array(svc,'perform tm2_web.store_links('))<>4
 or cardinality(string_to_array(legacy,'perform tm2_web.store_links('))<>2 then raise exception 'Missing link hook'; end if;
 execute pg;
 execute svc;
 execute legacy;
end $install$;
commit;
