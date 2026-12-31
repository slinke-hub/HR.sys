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
declare seller uuid:=current_setting('fixture.sales')::uuid; client uuid; deal uuid; i int; files jsonb;
begin
 perform set_config('request.jwt.claim.sub',seller::text,true);
 if auth.uid() is distinct from seller or public.can_access_crm(seller) is not true then raise exception 'Missing synthetic CRM access';end if;
 client:=(public.create_crm_client_secure(jsonb_build_object('name','Synthetic test','assigned_to',seller))->>'id')::uuid;
 for i in 1..2 loop
  deal:=(public.create_crm_deal_secure(jsonb_build_object('title','Synthetic '||i,'client_id',client,'first_contact_date',current_date,'contact_method','PHONE','assigned_to',seller,'assignee_ids',jsonb_build_array(seller)))->>'id')::uuid;
  perform public.change_crm_deal_stage(deal,'QUALIFICATION');
  files:=jsonb_build_array(jsonb_build_object('category','QUOTATION','file_url','storage://crm-deal-files/'||deal||'/q.pdf','file_name','q.pdf','file_type','application/pdf','file_size',512));
  if i=2 then files:=files||jsonb_build_array(jsonb_build_object('category','PROPOSAL','file_url','storage://crm-deal-files/'||deal||'/p.pdf','file_name','p.pdf','file_type','application/pdf','file_size',512)); end if;
  begin perform public.submit_crm_discussion_quotation(deal,files-0);raise exception 'Missing quote accepted';exception when check_violation then null;end;
  begin perform public.submit_crm_discussion_quotation(deal,files);raise exception 'Missing upload accepted';exception when check_violation then null;end;
  if not exists(select from public.crm_deals where id=deal and stage='QUALIFICATION') then raise exception 'Failed upload advanced';end if;
  reset role;
  -- Metadata only for synthetic paths, never committed.
  insert into storage.objects(bucket_id,name,owner_id,metadata)
  select 'crm-deal-files',deal||'/'||(f->>'file_name'),seller::text,'{"size":512,"mimetype":"application/pdf"}'::jsonb from jsonb_array_elements(files) f;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',current_setting('fixture.other'),true);
  begin perform public.submit_crm_discussion_quotation(deal,files);raise exception 'Non-owner submitted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',seller::text,true);
  begin perform public.submit_crm_discussion_quotation(deal,files||files);raise exception 'Duplicate quote';exception when check_violation then null;end;
  perform public.submit_crm_discussion_quotation(deal,files);
  begin perform public.submit_crm_discussion_quotation(deal,files);raise exception 'Stale stage';exception when insufficient_privilege then null;end;
  if not exists(select from public.crm_deals where id=deal and stage='NEGOTIATION'
     and approval_type=case when i=1 then 'QUOTE' else 'QUOTE_PROPOSAL' end and design_task_id is null)
     or (select count(*) from public.list_crm_deal_attachments_secure(deal))<>i then raise exception 'Bad submission';end if;
 end loop;
end $test$;
reset role;
select 'PASS' as discussion_checks;
rollback;
