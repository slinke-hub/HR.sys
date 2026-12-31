-- Commit document registration and both internal transitions together.
begin;
set local lock_timeout='3s';
create function public.submit_crm_discussion_quotation(p_deal_id uuid,p_files jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); f jsonb;
begin
 if actor is null or public.can_access_crm(actor) is not true then raise insufficient_privilege; end if;
 if jsonb_typeof(p_files) is distinct from 'array'
   or (select count(*) from jsonb_array_elements(p_files) x where x->>'category'='QUOTATION')<>1
 then raise check_violation using message='Quotation required'; end if;
 perform 1 from public.crm_deals where id=p_deal_id and stage='QUALIFICATION'
   and (actor=created_by or actor=assigned_to or actor=any(assignee_ids)) for update;
 if not found then raise insufficient_privilege using message='Check the deal assignment and stage'; end if;
 perform public.change_crm_deal_stage(p_deal_id,'DISCUSSION');
 for f in select value from jsonb_array_elements(p_files) loop
  if coalesce(f->>'category','') not in ('QUOTATION','PROPOSAL')
   or not exists(select from storage.objects o where o.bucket_id='crm-deal-files'
    and o.owner_id=actor::text and split_part(o.name,'/',1)=p_deal_id::text
    and 'storage://crm-deal-files/'||o.name=f->>'file_url'
    and (o.metadata->>'size')::bigint=(f->>'file_size')::bigint and (f->>'file_size')::bigint between 1 and 15728640)
   or exists(select from public.crm_deal_attachments where deal_id=p_deal_id and file_url=f->>'file_url')
  then raise check_violation using message='Invalid or missing upload'; end if;
  perform public.register_crm_deal_attachment_secure(p_deal_id,f->>'category',f->>'file_name',f->>'file_url',
   f->>'description',f->>'file_type',(f->>'file_size')::bigint,coalesce((f->>'visible_to_project_assignee')::boolean,false));
 end loop;
 perform public.start_crm_quote_proposal_and_advance(p_deal_id);
end $$;
revoke all on function public.submit_crm_discussion_quotation(uuid,jsonb) from public,anon,service_role;
grant execute on function public.submit_crm_discussion_quotation(uuid,jsonb) to authenticated;
commit;
