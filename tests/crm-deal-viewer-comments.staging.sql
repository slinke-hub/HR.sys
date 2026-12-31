-- Staging only. Exercise both RPCs using synthetic identities, then roll everything back.
begin;
set local statement_timeout='15s';
do $test$
declare
  owner_id uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  inactive uuid:=gen_random_uuid(); watcher uuid:=gen_random_uuid(); deal uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid(); actor uuid; data jsonb; root_id uuid; reply_id uuid;
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid'
    from unnest(array[owner_id,viewer,outsider,inactive,watcher]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Synthetic CRM test',case when id=owner_id then 'ADMIN' else 'EMPLOYEE' end,
      id<>inactive,case when id<>outsider then (select name from public.job_titles where is_active and name ilike '%sales%' order by name limit 1) end
    from unnest(array[owner_id,viewer,outsider,inactive,watcher]) id
    on conflict(id) do update set role=excluded.role,is_active=excluded.is_active,job_title=excluded.job_title;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into public.crm_deals(id,title,stage,first_contact_date,contact_method,assigned_to,created_by)
    select id,'Synthetic discussion','LEAD',current_date,'PHONE',owner_id,owner_id from unnest(array[deal,other]) id;
  perform public.set_crm_deal_watcher_secure(deal,watcher,true);
  root_id:=(public.add_crm_deal_comment_secure(deal,'First',null)->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if public.get_crm_deal_secure(deal)->>'id' is distinct from deal::text then raise exception 'detail missing'; end if;
  data:=public.get_crm_deal_collaboration_secure(deal);
  if data->>'can_comment' is distinct from 'true' or data->>'can_manage_watchers' is distinct from 'false'
     or data->'watchers' is distinct from '[]'::jsonb or data#>>'{comments,0,content}' is distinct from 'First'
     then raise exception 'viewer rights mismatch'; end if;
  perform public.add_crm_deal_comment_secure(deal,'New',null);
  reply_id:=(public.add_crm_deal_comment_secure(deal,'رد',root_id)->>'id')::uuid;
  if not exists(select 1 from public.crm_deal_comments where id=reply_id and parent_comment_id=root_id and author_id=viewer)
     then raise exception 'reply mismatch'; end if;
  begin
    perform public.add_crm_deal_comment_secure(other,'cross',root_id);
    raise exception 'cross-deal reply accepted';
  exception when no_data_found then null; end;
  begin
    perform public.set_crm_deal_watcher_secure(deal,viewer,true);
    raise exception 'viewer changed watchers';
  exception when insufficient_privilege then null; end;
  if public.can_comment_on_crm_deal(gen_random_uuid(),viewer) or public.can_comment_on_crm_deal(deal,owner_id)
     then raise exception 'unknown deal or wrong caller accepted'; end if;
  foreach actor in array array[owner_id,watcher] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    data:=public.get_crm_deal_collaboration_secure(deal);
    if jsonb_array_length(data->'watchers')<>1 or jsonb_array_length(data->'comments')<>3 then raise exception 'existing access lost'; end if;
  end loop;
  foreach actor in array array[outsider,inactive,null::uuid] loop
    perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
    begin
      perform public.get_crm_deal_collaboration_secure(deal);
      raise exception 'unauthorized read';
    exception when insufficient_privilege then null; end;
    begin
      perform public.add_crm_deal_comment_secure(deal,'denied',null);
      raise exception 'unauthorized write';
    exception when insufficient_privilege then null; end;
  end loop;
end $test$;
rollback;
select 'CRM synthetic checks passed and rolled back' as verdict;
