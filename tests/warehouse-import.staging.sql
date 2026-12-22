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
    z uuid; a jsonb; b jsonb; data jsonb; wrong jsonb; msg text;
begin
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    select (value->>'id')::uuid into strict z from jsonb_array_elements(public.warehouse_snapshot()->'zones') where value->>'code'='C';
    a:=jsonb_build_object('sku_barcode','000321','name_en','Fixture','name_ar','تجربة','category','Test',
        'zone_id',z,'location_code','C-02-B-1','quantity_total',3,'slots_per_unit',2,'notes','');
    b:=a||'{"sku_barcode":"EXCEL-B","quantity_total":0}';
    perform set_config('request.jwt.claim.sub',ids[3]::text,true);
    begin perform public.warehouse_import(jsonb_build_array(a)); raise exception 'employee write';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',ids[5]::text,true);
    begin perform public.warehouse_import(jsonb_build_array(a)); raise exception 'denied user write';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',ids[2]::text,true);
    for wrong in select value from jsonb_array_elements(jsonb_build_array(
        b||'{"location_code":"B-01-B-1"}',b||'{"quantity_total":-1}',b||'{"quantity_total":1.5}',
        b||'{"image_url":"unowned"}',b||jsonb_build_object('id',gen_random_uuid()),b-'name_ar',a))
    loop
        begin
            perform public.warehouse_import(jsonb_build_array(a,wrong)); raise exception 'accepted invalid row';
        exception when others then
            get stacked diagnostics msg=pg_exception_detail;
            if sqlerrm not in ('warehouse_duplicate','warehouse_invalid') or msg is distinct from '2' then raise; end if;
        end;
    end loop;
    if exists(select from jsonb_array_elements(nullif(public.warehouse_snapshot()->'items','null'::jsonb)) where value->>'sku_barcode'='000321') then
        raise exception 'partial import'; end if;
    if public.warehouse_import(jsonb_build_array(a,b))<>2 then raise exception 'wrong count'; end if;
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    begin
        perform public.warehouse_import(jsonb_build_array(a||'{"sku_barcode":"NEW-ONLY"}',a||'{"quantity_total":99}'));
        raise exception 'upsert';
    exception when others then if sqlerrm<>'warehouse_duplicate' then raise; end if; end;
    data:=public.warehouse_snapshot()->'items';
    if not exists(select from jsonb_array_elements(data) where value @> (a||'{"quantity_available":3}'))
       or not exists(select from jsonb_array_elements(data) where value @> (b||'{"quantity_available":0}'))
       or exists(select from jsonb_array_elements(data) where value->>'sku_barcode'='NEW-ONLY') then
        raise exception 'stock mismatch'; end if;
    if public.warehouse_import((select jsonb_agg(a||jsonb_build_object('sku_barcode','BATCH-'||x))
        from generate_series(1,500) x))<>500 then raise exception 'large batch'; end if;
    begin perform public.warehouse_import((select jsonb_agg(a) from generate_series(1,501))); raise exception 'over limit';
    exception when others then if sqlerrm<>'warehouse_invalid' then raise; end if; end;
end $test$;
rollback;
select 'Warehouse Excel tests passed and rolled back' as outcome;
