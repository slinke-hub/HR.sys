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
declare seller uuid:=current_setting('fixture.sales')::uuid; client uuid; deal uuid; task uuid; i int; ids uuid[]; result jsonb; source text;
 details jsonb:=jsonb_build_object('assigned_people',jsonb_build_array(seller),'event_date',current_date+10,
  'event_start_time','10:00','installation_type','INDOOR','client',jsonb_build_object('name','Synthetic test'),'project_name','Synthetic order');
begin
 perform set_config('request.jwt.claim.sub',seller::text,true);
 if auth.uid() is distinct from seller or public.can_access_crm(seller) is not true then raise exception 'Missing synthetic CRM access';end if;
 client:=(public.create_crm_client_secure(jsonb_build_object('name','Synthetic test','assigned_to',seller))->>'id')::uuid;
 for i in 1..6 loop
  deal:=(public.create_crm_deal_secure(jsonb_build_object('title','Synthetic '||i,'client_id',client,'first_contact_date',current_date,'contact_method','PHONE','assigned_to',seller,'assignee_ids',jsonb_build_array(seller)))->>'id')::uuid;
  if i=6 then
    begin
      perform public.move_crm_deal_back(deal,'LEAD','{}');
      raise exception 'Reversed Lead';
    exception when check_violation then null; end;
    continue;
  end if;
  task:=(public.change_crm_deal_stage(deal,'QUALIFICATION')->>'task_id')::uuid;
  if task is null then raise exception 'No followup'; end if;
  perform public.register_crm_deal_attachment_secure(deal,'QUOTATION','quote.pdf','storage://crm-deal-files/'||deal||'/quote.pdf','Synthetic quote','application/pdf',512,true);
  perform set_config('request.jwt.claim.sub',current_setting('fixture.other'),true);
  perform public.register_crm_deal_attachment_secure(deal,'CLIENT_IDENTITY','client.pdf','storage://crm-deal-files/'||deal||'/client.pdf','Synthetic identity','application/pdf',512);
  perform set_config('request.jwt.claim.sub',seller::text,true);
  perform public.register_crm_deal_attachment_secure(deal,'PROPOSAL','proposal.jpg','storage://crm-deal-files/'||deal||'/proposal.jpg','Synthetic proposal','image/jpeg',512);
  perform public.register_crm_deal_attachment_secure(deal,'PHOTO','pic.jpg','storage://crm-deal-files/'||deal||'/pic.jpg','Synthetic photo','image/jpeg',512);
  select array_agg((f->>'id')::uuid) into ids from public.list_crm_deal_attachments_secure(deal) f;
  if cardinality(ids) is distinct from 4 then raise exception 'File setup failed'; end if;
  source:='QUALIFICATION';
  if i>1 then
    perform public.change_crm_deal_stage(deal,'DISCUSSION');
    source:='DISCUSSION';
  end if;
  if i=3 then
    perform public.start_crm_quote_proposal_and_advance(deal);
    source:='NEGOTIATION';
  elsif i=4 then
    perform public.mark_crm_deal_lost(deal,'Synthetic reason');
    source:='LOST';
  elsif i=5 then
    perform public.create_project_from_won_deal_v2(deal,details);
    source:='WON';
  end if;
  if i>=4 then
    begin
      perform public.move_crm_deal_back(deal,source,ids);
      raise exception 'Reopened closed deal';
    exception when check_violation then null; end;
    continue;
  end if;
  perform set_config('request.jwt.claim.sub',current_setting('fixture.other'),true);
  begin
    perform public.move_crm_deal_back(deal,source,ids);
    raise exception 'Unauthorized move';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',seller::text,true);
  begin
    perform public.move_crm_deal_back(deal,'LEAD',ids);
    raise exception 'Stale stage accepted';
  exception when check_violation then null; end;
  begin
    perform public.move_crm_deal_back(deal,source,ids[1:3]);
    raise exception 'Stale files accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.change_crm_deal_stage(deal,case when i=1 then 'LEAD' else 'QUALIFICATION' end);
    raise exception 'Unconfirmed cleanup';
  exception when check_violation then null; end;
  if (select count(*) from public.list_crm_deal_attachments_secure(deal))<>4 then raise exception 'Unexpected file loss';end if;
  result:=public.move_crm_deal_back(deal,source,ids);
  if result->>'removed_files' is distinct from '4'
    or result->>'to_stage' is distinct from (case when i=1 then 'LEAD' else 'QUALIFICATION' end)
    or exists(select 1 from public.list_crm_deal_attachments_secure(deal)) then raise exception 'Cleanup failed'; end if;
  if i>1 then perform public.move_crm_deal_back(deal,'QUALIFICATION','{}'); end if;
  if (public.change_crm_deal_stage(deal,'QUALIFICATION')->>'task_id')::uuid is distinct from task then
    raise exception 'Followup task changed'; end if;
 end loop;
end $test$;
reset role;
insert into public.user_permissions(user_id,allowed_pages,disabled_features)
  values(current_setting('fixture.sales')::uuid,'["crm"]','["crm_stage_change"]')
  on conflict(user_id) do update set disabled_features=excluded.disabled_features;
set local role authenticated;
do $disabled$
declare deal uuid;
begin
 select id into strict deal from public.crm_deals where created_by=auth.uid() and stage='QUALIFICATION' limit 1;
 begin
   perform public.move_crm_deal_back(deal,'QUALIFICATION','{}');
   raise exception 'Disabled employee moved a deal';
 exception when insufficient_privilege then null;end;
end $disabled$;
reset role;
do $verify$
declare seller uuid:=current_setting('fixture.sales')::uuid;
begin
 if (select count(*) from public.crm_deal_attachments a join public.crm_deals d on d.id=a.deal_id
      where d.created_by=seller and d.stage='QUALIFICATION' and a.is_archived and a.archived_by=seller
        and a.archived_at is not null and not a.visible_to_project_assignee and a.file_url is not null)<>12
    or (select count(*) from public.crm_deal_attachments a join public.crm_deals d on d.id=a.deal_id
      where d.created_by=seller and d.stage in ('LOST','WON') and not a.is_archived)<>8
    or (select count(*) from public.crm_deal_activity where actor_id=seller and note like 'Moved back.%')<>5
    or exists(select 1 from public.crm_deals where created_by=seller and stage='QUALIFICATION' and proposal_sent_at is not null)
    or has_function_privilege('anon','public.move_crm_deal_back(uuid,text,uuid[])','execute')
    then raise exception 'Removal, history or access check failed'; end if;
end $verify$;
select 'PASS' as workflow,stage,count(*) as verified from public.crm_deals where created_by=current_setting('fixture.sales')::uuid group by stage;
rollback;
