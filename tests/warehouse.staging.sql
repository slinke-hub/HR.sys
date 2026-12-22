-- Run only in HR.sys Security Staging. Synthetic records are rolled back.
begin;
set local statement_timeout='30s';
do $seed$
declare
 ids uuid[]:=array(select gen_random_uuid() from generate_series(1,5));
 team uuid:=gen_random_uuid();
begin
 if not exists(select from auth.users where email='test.manager@hrsys-staging.invalid') then raise exception 'Requires security staging'; end if;
 insert into public.departments(id,name) values(team,'Inventory fixture');
 insert into public.job_titles(department_id,name) values(team,'Warehouse tester');
 insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(ids) id;
 insert into public.profiles(id,full_name,role,is_active,department_id,job_title,task_email_notifications)
   select id,'Inventory test '||n,case n when 1 then 'ADMIN' when 2 then 'MANAGER' else 'EMPLOYEE' end,
    true,team,'Warehouse tester',false from unnest(ids) with ordinality x(id,n);
 insert into public.user_permissions(user_id,allowed_pages,disabled_pages)
   select id,'["warehouse"]'::jsonb,case when id=ids[5] then '["warehouse"]'::jsonb else '[]'::jsonb end
    from unnest(ids) id where id<>ids[1] on conflict(user_id) do update set allowed_pages=excluded.allowed_pages,
    disabled_pages=excluded.disabled_pages;
 perform set_config('test.people',to_jsonb(ids)::text,true);
end $seed$;
set local role authenticated;
do $test$
declare
 ids uuid[]:=array(select jsonb_array_elements_text(current_setting('test.people')::jsonb)::uuid);
 zone uuid; equipment uuid; ord uuid; audit uuid; obj jsonb; args jsonb; snap jsonb; rev jsonb; v uuid;
begin
 perform set_config('request.jwt.claim.sub',ids[5]::text,true);
 if public.warehouse_access()<>0 then raise exception 'denial'; end if;
 begin perform public.warehouse_snapshot(); raise exception 'denied read'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',ids[1]::text,true);
 if public.warehouse_access()<>2 then raise exception 'admin'; end if;
 begin delete from public.equipment_items where false; raise exception 'direct DML'; exception when insufficient_privilege then null; end;
 if jsonb_array_length(public.warehouse_snapshot()->'zones')<7 then raise exception 'zones'; end if;
 zone:=public.warehouse_command('zone','{"code":"Z","name_en":"Fixture","name_ar":"اختبار","capacity_slots":100,"color_hex":"#643333","max_capacity_percent":80}');
 perform set_config('request.jwt.claim.sub',ids[2]::text,true);
 if public.warehouse_access()<>2 then raise exception 'manager'; end if;
 equipment:=public.warehouse_command('item',jsonb_build_object('zone_id',zone,'name_en','Light','name_ar','مصباح','sku_barcode','TEST-ABC',
 'location_code','Z-01-B-1','category','Lighting','slots_per_unit',2,'quantity_total',6));
 args:=jsonb_build_object('assigned_employee_id',ids[3],'dispatch_date',current_date,'return_due_date',current_date+1,'event_name','Test',
 'order_ref','DEMO-1','lines',jsonb_build_array(jsonb_build_object('equipment_id',equipment,'qty_requested',4)));
 ord:=public.warehouse_command('order',args);
 begin perform public.warehouse_command('order',args||'{"order_ref":"DEMO-2"}'); raise exception 'overbook'; exception when others then if sqlerrm<>'reserved' then raise; end if; end;
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'orders') where value->>'id'=ord::text;
 rev:=jsonb_build_object('id',ord,'version',obj->>'version','equipment_id',equipment,'qty',4);
 perform set_config('request.jwt.claim.sub',ids[4]::text,true);
 begin perform public.warehouse_command('pick',rev); raise exception 'wrong employee'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',ids[3]::text,true);
 if public.warehouse_access()<>1 then raise exception 'crew'; end if;
 begin perform public.warehouse_command('item','{}'); raise exception 'master write'; exception when insufficient_privilege then null; end;
 begin perform public.warehouse_command('dispatch',rev); raise exception 'early'; exception when others then if sqlerrm<>'incomplete' then raise; end if; end;
 perform public.warehouse_command('pick',rev);
 begin perform public.warehouse_command('pick',rev); raise exception 'double'; exception when others then if sqlerrm<>'stale' then raise; end if; end;
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'orders') where value->>'id'=ord::text;
 perform public.warehouse_command('dispatch',rev||jsonb_build_object('version',obj->>'version'));
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'orders') where value->>'id'=ord::text;
 perform public.warehouse_command('return',rev||jsonb_build_object('version',obj->>'version','good',1,'damaged',1,'missing',0,'notes','test'));
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'orders') where value->>'id'=ord::text;
 if obj->>'status' is distinct from 'returned_partial' then raise exception 'partial'; end if;
 perform public.warehouse_command('return',rev||jsonb_build_object('version',obj->>'version','good',1,'damaged',0,'missing',1));
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'orders') where value->>'id'=ord::text;
 if obj->>'status' is distinct from 'completed' then raise exception 'completion'; end if;
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=equipment::text;
 if (obj @> '{"quantity_available":4,"damaged":1,"missing":1}') is not true then raise exception 'stock'; end if;
 audit:=public.warehouse_command('start_count',jsonb_build_object('zone_id',zone));
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'counts') where value->>'id'=audit::text;
 perform public.warehouse_command('submit_count',jsonb_build_object('id',audit,'version',obj->>'version',
    'lines',jsonb_build_array(jsonb_build_object('equipment_id',equipment,'counted',3))));
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'counts') where value->>'id'=audit::text;
 if obj->>'discrepancies_found' is distinct from '1' then raise exception 'differences'; end if;
 begin perform public.warehouse_command('adjust',obj); raise exception 'crew adjustment'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',ids[2]::text,true);
 perform public.warehouse_command('adjust',obj);
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=equipment::text;
 if (obj @> '{"quantity_available":3,"quantity_total":5}') is not true then raise exception 'adjustment'; end if;
 perform public.warehouse_command('condition',obj||'{"mode":"repair","qty":1}');
 select value into obj from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=equipment::text;
 if obj->>'repairing' is distinct from '1' then raise exception 'repair'; end if;
end $test$;
rollback;
select 'Warehouse checks passed, rolled back' as outcome;
