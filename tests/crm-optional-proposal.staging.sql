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
declare seller uuid:=current_setting('fixture.sales')::uuid; client uuid; deal uuid; project uuid; i int;
 details jsonb:=jsonb_build_object('assigned_people',jsonb_build_array(seller),'event_date',current_date+10,
  'event_start_time','10:00','installation_type','INDOOR','client',jsonb_build_object('name','Synthetic test'),'project_name','Synthetic order');
begin
 perform set_config('request.jwt.claim.sub',seller::text,true);
 if auth.uid() is distinct from seller or public.can_access_crm(seller) is not true then raise exception 'Missing synthetic CRM access';end if;
 client:=(public.create_crm_client_secure(jsonb_build_object('name','Synthetic test','assigned_to',seller))->>'id')::uuid;
 for i in 1..4 loop
  deal:=(public.create_crm_deal_secure(jsonb_build_object('title','Synthetic '||i,'client_id',client,'first_contact_date',current_date,'contact_method','PHONE','assigned_to',seller,'assignee_ids',jsonb_build_array(seller)))->>'id')::uuid;
  begin
   perform public.create_project_from_won_deal_v2(deal,details);
   raise exception 'Lead skipped';
  exception when check_violation then null; end;
  perform public.change_crm_deal_stage(deal,'QUALIFICATION');
  begin
   perform public.create_project_from_won_deal_v2(deal,details);
   raise exception 'Qualification skipped';
  exception when check_violation then null; end;
  perform public.change_crm_deal_stage(deal,'DISCUSSION');
  if i=3 then
   perform set_config('fixture.noorder',deal::text,true);
   continue;
  end if;
  if i=4 then
   perform public.mark_crm_deal_lost(deal,'Synthetic reason');
   begin
    perform public.create_project_from_won_deal_v2(deal,details);
    raise exception 'Reversed loss';
   exception when raise_exception then if sqlerrm <> 'Reopen the deal before opening a project' then raise; end if; end;
   continue;
  end if;
  perform set_config('request.jwt.claim.sub',current_setting('fixture.other'),true);
  if public.can_access_crm(auth.uid()) is not true then raise exception 'Missing non-owner access';end if;
  begin
   perform public.create_project_from_won_deal_v2(deal,details);
   raise exception 'Non-owner accepted';
  exception when raise_exception then if sqlerrm <> 'Only the deal team or management can open this project' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',seller::text,true);
  begin
   perform public.create_project_from_won_deal_v2(deal,details-'event_date');
   raise exception 'Missing order date accepted';
  exception when raise_exception then if sqlerrm not like 'Event date,%' then raise; end if; end;
  begin
   perform public.create_project_from_won_deal_v2(deal,details-'assigned_people');
   raise exception 'Missing project team accepted';
  exception when raise_exception then if sqlerrm <> 'Select at least one employee' then raise; end if; end;
  if not exists(select 1 from public.crm_deals where id=deal and stage='DISCUSSION') then raise exception 'Invalid order moved deal';end if;
  if i=2 then
   perform public.register_crm_deal_attachment_secure(deal,'QUOTATION','quote.pdf','storage://crm-deal-files/'||deal||'/quote.pdf','Synthetic quote','application/pdf',512);
   perform public.register_crm_deal_attachment_secure(deal,'PROPOSAL','proposal.jpg','storage://crm-deal-files/'||deal||'/proposal.jpg','Synthetic proposal','image/jpeg',512);
   perform public.start_crm_quote_proposal_and_advance(deal);
  end if;
  project:=public.create_project_from_won_deal_v2(deal,details);
  if project is null or not exists(select 1 from public.crm_deals where id=deal and stage='WON') then raise exception 'Won not recorded';end if;
  if i=1 then
   perform set_config('fixture.nofiles',deal::text,true);
   if public.create_project_from_won_deal_v2(deal,details) is distinct from project then raise exception 'Duplicate project';end if;
  end if;
 end loop;
end $test$;
reset role;
do $verify$
declare id_without_files uuid:=current_setting('fixture.nofiles')::uuid;
begin
 if exists(select 1 from public.crm_deal_attachments where deal_id=id_without_files)
   or exists(select 1 from public.crm_deals where id=id_without_files and proposal_sent_at is not null)
   or (select count(*) from public.projects where deal_id=id_without_files and source='WON_DEAL')<>1
   then raise exception 'Invalid file-free order'; end if;
 begin
  update public.crm_deals set stage='WON' where id=current_setting('fixture.noorder')::uuid;
  raise exception 'Direct Won without an order accepted';
 exception when check_violation then if sqlerrm <> 'Invalid CRM stage transition' then raise;end if; end;
end $verify$;
select 'PASS' as workflow,stage,count(*) as verified from public.crm_deals where created_by=current_setting('fixture.sales')::uuid group by stage;
rollback;
