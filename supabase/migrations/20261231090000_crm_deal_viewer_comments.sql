begin;
set local lock_timeout='5s';

-- Keep the watcher roster private to its previous audience.
do $patch$
declare
  src text := pg_get_functiondef('public.get_crm_deal_collaboration_secure(uuid)'::regprocedure);
  marker text := 'WHERE watcher.deal_id = p_deal_id;';
  replacement text := 'WHERE watcher.deal_id = p_deal_id AND (
       v_can_manage OR EXISTS (SELECT 1 FROM public.crm_deals d
         WHERE d.id = p_deal_id AND auth.uid() = ANY(d.assignee_ids))
       OR EXISTS (SELECT 1 FROM public.crm_deal_watchers w
         WHERE w.deal_id = p_deal_id AND w.user_id = auth.uid()));';
begin
  if position(replacement in src)>0 then return; end if;
  if (select md5(prosrc) from pg_proc where oid='public.get_crm_deal_collaboration_secure(uuid)'::regprocedure)
     <> '918684ebcf140ac53c1d8fd9aab970ec' or cardinality(string_to_array(src,marker))<>2 then
    raise exception 'Review the collaboration function before updating it';
  end if;
  execute replace(src,marker,replacement);
end $patch$;

-- Reuse the authoritative detail check for reading, posting and replying.
create or replace function public.can_comment_on_crm_deal(p_deal_id uuid, p_user_id uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = '' as $gate$
begin
  if p_deal_id is null or p_user_id is null or p_user_id is distinct from auth.uid()
     or public.can_access_crm(p_user_id) is not true
     or not exists (select 1 from public.profiles where id=p_user_id and is_active is true)
  then return false; end if;
  return coalesce(public.get_crm_deal_secure(p_deal_id)->>'id' = p_deal_id::text,false);
exception when insufficient_privilege or no_data_found then return false;
end $gate$;
revoke all on function public.can_comment_on_crm_deal(uuid,uuid) from public, anon, authenticated;
commit;
