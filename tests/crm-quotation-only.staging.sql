-- Run only in Security Staging. Every fixture and write is rolled back.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';
do $seed$
declare dept uuid:=gen_random_uuid(); person uuid; label text; idx int;
begin
 if not exists(select 1 from auth.users where email='test.manager@hrsys-staging.invalid') or exists(select 1 from public.crm_deals where title is distinct from 'Synthetic document check') or (select last_value from public.profiles_emp_index_seq)<10000 then raise exception 'Security Staging only';end if;
 insert into public.departments(id,name) values(dept,'CRM Synthetic Sales');
 foreach label in array array['head','sales','other'] loop
  person:=gen_random_uuid(); perform set_config('fixture.'||label,person::text,true);
  select n into strict idx from generate_series(9000,9999)n where not exists(select 1 from public.profiles where emp_index=n) order by n limit 1;
  insert into auth.users(id,email) values(person,'crm-stage-fix-'||label||'@hrsys-staging.invalid');
  insert into public.profiles(id,full_name,department_id,role,is_active,task_email_notifications,emp_index) values(person,'Synthetic '||label,dept,case when label='head' then 'MANAGER' else 'EMPLOYEE' end,true,false,idx);
 end loop;
 update public.departments set head_id=current_setting('fixture.head')::uuid where id=dept;
end $seed$;
set local role authenticated;
do $test$
declare seller uuid:=current_setting('fixture.sales')::uuid; client uuid; deal uuid; i int;
 details jsonb:=jsonb_build_object('assigned_people',jsonb_build_array(seller),'event_date',current_date+10,
  'event_start_time','10:00','installation_type','INDOOR','client',jsonb_build_object('name','Synthetic test'),'project_name','Synthetic order');
begin
 perform set_config('request.jwt.claim.sub',seller::text,true);
 if auth.uid() is distinct from seller or public.can_access_crm(seller) is not true then raise exception 'Missing synthetic CRM access';end if;
 client:=(public.create_crm_client_secure(jsonb_build_object('name','Synthetic test','assigned_to',seller))->>'id')::uuid;
 for i in 1..4 loop
  deal:=(public.create_crm_deal_secure(jsonb_build_object('title','Synthetic '||i,'client_id',client,'first_contact_date',current_date,'contact_method','PHONE','assigned_to',seller,'assignee_ids',jsonb_build_array(seller)))->>'id')::uuid;
  perform public.change_crm_deal_stage(deal,'QUALIFICATION');
  perform public.change_crm_deal_stage(deal,'DISCUSSION');
  if i=2 then
    perform public.register_crm_deal_attachment_secure(deal,'PROPOSAL','proposal.pdf',
      'storage://crm-deal-files/'||deal||'/proposal.pdf',null,'application/pdf',512);
  elsif i=3 then
    perform public.register_crm_deal_attachment_secure(deal,'PROPOSAL','proposal.jpg',
      'storage://crm-deal-files/'||deal||'/proposal.jpg','Synthetic description','image/jpeg',512);
  elsif i=4 then
    perform public.register_crm_deal_attachment_secure(deal,'PROPOSAL','proposal.xlsx',
      'storage://crm-deal-files/'||deal||'/proposal.xlsx',null,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',512);
  end if;
  begin
    perform public.start_crm_quote_proposal_and_advance(deal);
    raise exception 'Accepted a missing quotation';
  exception when check_violation then
    if sqlerrm <> 'Quotation required' then raise; end if;
  end;
  perform public.register_crm_deal_attachment_secure(deal,'QUOTATION','quote.pdf',
    'storage://crm-deal-files/'||deal||'/quote.pdf','Synthetic quote','application/pdf',512);
  perform set_config('request.jwt.claim.sub',current_setting('fixture.other'),true);
  begin
    perform public.start_crm_quote_proposal_and_advance(deal);
    raise exception 'Non-owner submitted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',seller::text,true);
  if i=1 then
    begin
      perform public.change_crm_deal_stage(deal,'NEGOTIATION');
      raise exception 'Direct stage change bypassed handoff';
    exception when check_violation then null; end;
  end if;
  if public.start_crm_quote_proposal_and_advance(deal) is not null then raise exception 'Unexpected task'; end if;
  if not exists(select 1 from public.crm_deals where id=deal and stage='NEGOTIATION'
        and approval_type=case when i=1 then 'QUOTE' else 'QUOTE_PROPOSAL' end
        and proposal_sent_at is not null and design_task_id is null)
      or (select count(*) from public.list_crm_deal_attachments_secure(deal))<>(case when i=1 then 1 else 2 end)
    then raise exception 'Wrong submission metadata or attachment count for %',i; end if;
  begin
    perform public.start_crm_quote_proposal_and_advance(deal);
    raise exception 'Accepted repeat submission';
  exception when check_violation then null; end;
  if i=1 then
    perform public.create_project_from_won_deal_v2(deal,details);
    if not exists(select 1 from public.crm_deals where id=deal and stage='WON') then raise exception 'Won failed'; end if;
  end if;
 end loop;
end $test$;
reset role;
do $verify$
begin
 if exists(select 1 from hrsys_private.crm_quote_proposal_file_handoff_context where actor_id=current_setting('fixture.sales')::uuid)
   or has_function_privilege('authenticated','hrsys_private.crm_quote_proposal_submission_ready(uuid)','execute')
   or has_function_privilege('anon','public.start_crm_quote_proposal_and_advance(uuid)','execute')
   then raise exception 'Unexpected workflow access'; end if;
end $verify$;
select 'PASS' as workflow,approval_type,stage,count(*) as verified from public.crm_deals
 where created_by=current_setting('fixture.sales')::uuid group by approval_type,stage;
rollback;
