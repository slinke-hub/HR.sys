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
declare seller uuid:=current_setting('fixture.sales')::uuid; client uuid; deal uuid; task uuid; project uuid; i int;
begin
 perform set_config('request.jwt.claim.sub',seller::text,true);
 if auth.uid() is distinct from seller or public.can_access_crm(seller) is not true then raise exception 'Missing synthetic CRM access';end if;
 client:=(public.create_crm_client_secure(jsonb_build_object('name','Synthetic test','assigned_to',seller))->>'id')::uuid;
 for i in 1..5 loop
  deal:=(public.create_crm_deal_secure(jsonb_build_object('title','Synthetic '||i,'client_id',client,'first_contact_date',current_date,'contact_method','PHONE','assigned_to',seller,'assignee_ids',jsonb_build_array(seller)))->>'id')::uuid;
  begin perform public.mark_crm_deal_lost(deal,'  ');raise exception 'Blank loss accepted';exception when check_violation or invalid_parameter_value then null;end;
  perform set_config('request.jwt.claim.sub',current_setting('fixture.other'),true);
  if public.can_access_crm(auth.uid()) is not true then raise exception 'Missing non-owner access';end if;
  begin perform public.mark_crm_deal_lost(deal,'Other');raise exception 'Unauthorized loss';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',seller::text,true);
  if i>=2 then
   task:=(public.change_crm_deal_stage(deal,'QUALIFICATION')->>'task_id')::uuid;
   if task is null then raise exception 'No task';end if;
   perform public.change_crm_deal_stage(deal,'LEAD');
   if (public.change_crm_deal_stage(deal,'QUALIFICATION')->>'task_id')::uuid is distinct from task then raise exception 'Duplicate task';end if;
  end if;
  if i>=3 then perform public.change_crm_deal_stage(deal,'DISCUSSION');end if;
  if i>=4 then
   begin perform public.start_crm_quote_proposal_and_advance(deal);raise exception 'Missing files accepted';exception when check_violation then null;end;
   perform public.register_crm_deal_attachment_secure(deal,'QUOTATION','quote.pdf','storage://crm-deal-files/'||deal||'/quote.pdf','Synthetic quote','application/pdf',512);
   perform public.register_crm_deal_attachment_secure(deal,'PROPOSAL','proposal.jpg','storage://crm-deal-files/'||deal||'/proposal.jpg','Synthetic proposal','image/jpeg',512);
   perform public.start_crm_quote_proposal_and_advance(deal);
  end if;
  if i<5 then
   perform public.mark_crm_deal_lost(deal,'Synthetic reason');
   if not exists(select 1 from public.crm_deals where id=deal and stage='LOST' and lost_reason='Synthetic reason') then raise exception 'Loss not recorded';end if;
  else
   project:=public.create_project_from_won_deal_v2(deal,jsonb_build_object('assigned_people',jsonb_build_array(seller),'event_date',current_date+10,'event_start_time','10:00','installation_type','INDOOR','client',jsonb_build_object('name','Synthetic test'),'project_name','Synthetic order'));
   if project is null or not exists(select 1 from public.crm_deals where id=deal and stage='WON') then raise exception 'Won not recorded';end if;
   begin perform public.mark_crm_deal_lost(deal,'Cannot change won');raise exception 'Reversed won';exception when check_violation then null;end;
  end if;
 end loop;
end $test$;
reset role;
do $verify$begin
 if (select count(*) from public.tasks where created_by=current_setting('fixture.sales')::uuid and crm_workflow_kind='CONTACT_DISCUSSION' and supervisor_id=current_setting('fixture.head')::uuid)<>4 then raise exception 'Invalid task supervisors';end if;
end $verify$;
select stage,count(*) as verified from public.crm_deals where created_by=current_setting('fixture.sales')::uuid group by stage;
rollback;
