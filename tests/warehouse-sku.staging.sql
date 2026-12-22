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
do $sku_test$
declare
    ids uuid[]:=array(select jsonb_array_elements_text(current_setting('test.people')::jsonb)::uuid);
    z uuid; item jsonb; saved jsonb; first_id uuid; data jsonb; msg text; n integer;
begin
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    select (value->>'id')::uuid into strict z from jsonb_array_elements(public.warehouse_snapshot()->'zones') where value->>'code'='C';
    item:=jsonb_build_object('name_en','SKU fixture','name_ar','اختبار','category','Demo',
        'zone_id',z,'location_code','C-01-B-1','quantity_total',3,'slots_per_unit',1);
    perform set_config('request.jwt.claim.sub',ids[3]::text,true);
    begin perform public.warehouse_command('item',item); raise exception 'employee created item';
    exception when insufficient_privilege then null; end;
    begin perform public.warehouse_import(jsonb_build_array(item)); raise exception 'employee import';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',ids[2]::text,true);
    -- Reserve an archived code before the first automatic save.
    first_id:=public.warehouse_command('item',item||'{"sku_barcode":"WH-000001"}');
    select value into strict saved from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=first_id::text;
    perform public.warehouse_command('delete_item',saved);
    first_id:=public.warehouse_command('item',item);
    select value into strict saved from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=first_id::text;
    if saved->>'sku_barcode' is distinct from 'WH-000002' then raise exception 'archive collision'; end if;
    perform public.warehouse_command('item',saved||'{"sku_barcode":"","name_en":"Revised fixture"}');
    begin
        perform public.warehouse_import(jsonb_build_array(item,item||'{"quantity_total":-1}'));
        raise exception 'invalid quantity';
    exception when others then if sqlerrm<>'warehouse_invalid' then raise; end if; end;
    begin
        perform public.warehouse_import(jsonb_build_array(item,item||'{"sku_barcode":"WH-000002"}'));
        raise exception 'accepted duplicate';
    exception when others then
        get stacked diagnostics msg=pg_exception_detail;
        if sqlerrm<>'warehouse_duplicate' or msg is distinct from '2' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    n:=public.warehouse_import(jsonb_build_array(item||'{"sku_barcode":"","name_en":"First blank"}',
        item||'{"sku_barcode":"WH-000003","name_en":"Explicit"}',
        item||'{"sku_barcode":"   ","name_en":"Second blank"}', item||'{"sku_barcode":"0000123"}'));
    data:=public.warehouse_snapshot()->'items';
    if n<>4 or not (data @> '[{"sku_barcode":"WH-000002","name_en":"Revised fixture"},
        {"sku_barcode":"WH-000003","name_en":"Explicit"},{"sku_barcode":"WH-000004","name_en":"First blank"},
        {"sku_barcode":"WH-000005","name_en":"Second blank"},{"sku_barcode":"0000123"}]') then
        raise exception 'mixed batch'; end if;
    if public.warehouse_import((select jsonb_agg(item) from generate_series(1,500)))<>500 then raise exception 'batch size'; end if;
    if not (public.warehouse_snapshot()->'items' @> '[{"sku_barcode":"WH-000505"}]') then raise exception 'sequence'; end if;
end $sku_test$;
rollback;
select 'Automatic SKU tests passed and rolled back' as outcome;
