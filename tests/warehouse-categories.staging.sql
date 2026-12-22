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
do $catalog$
declare
    ids uuid[]:=array(select jsonb_array_elements_text(current_setting('test.people')::jsonb)::uuid);
    z uuid; item jsonb; saved jsonb; first_id uuid; data jsonb; msg text; b uuid; cat jsonb; original jsonb;
begin
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    select (value->>'id')::uuid into strict z from jsonb_array_elements(public.warehouse_snapshot()->'zones') where value->>'code'='C';
    item:=jsonb_build_object('name_en','SKU fixture','name_ar','اختبار','category','Demo',
        'zone_id',z,'location_code','C-01-B-1','quantity_total',3,'slots_per_unit',1);
    if not (public.warehouse_snapshot()->>'admin')::boolean then raise exception 'admin invisible'; end if;
    select (value->>'id')::uuid into strict b from jsonb_array_elements(public.warehouse_snapshot()->'zones') where value->>'code'='B';
    cat:=jsonb_build_object('zone_id',z,'name','  Lighting  ');
    begin perform public.warehouse_command('item',item||'{"sku_barcode":"OWN"}'); raise exception 'manual SKU accepted';
    exception when others then if sqlerrm<>'automatic_sku' then raise; end if; end;
    begin perform public.warehouse_import(jsonb_build_array(item,item||'{"sku_barcode":"OWN"}')); raise exception 'Excel SKU accepted';
    exception when others then
        get stacked diagnostics msg=pg_exception_detail;
        if sqlerrm<>'warehouse_invalid' or msg is distinct from '2' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub',ids[3]::text,true);
    begin perform public.warehouse_catalog_command('category',cat); raise exception 'employee created category';
    exception when insufficient_privilege then null; end;
    begin perform public.warehouse_catalog_command('change_sku',item); raise exception 'employee edited SKU';
    exception when insufficient_privilege then null; end;
    begin perform 1 from warehouse_private.zone_categories; raise exception 'direct access';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',ids[2]::text,true);
    if (public.warehouse_snapshot()->>'admin')::boolean then raise exception 'manager admin'; end if;
    perform public.warehouse_catalog_command('category',cat);
    perform public.warehouse_catalog_command('category',cat||jsonb_build_object('zone_id',b));
    begin perform public.warehouse_catalog_command('category',cat||'{"name":"lighting"}'); raise exception 'duplicate category';
    exception when others then if sqlerrm<>'duplicate_category' then raise; end if; end;
    first_id:=public.warehouse_command('item',item||'{"category":"lighting"}');
    select value into strict saved from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=first_id::text;
    if saved->>'category'<>'Lighting' or saved->>'sku_barcode'<>'WH-000001' then raise exception 'category or allocation'; end if;
    begin perform public.warehouse_catalog_command('change_sku',saved||'{"sku_barcode":"OTHER"}'); raise exception 'manager edited SKU';
    exception when insufficient_privilege then null; end;
    perform public.warehouse_command('item',saved||'{"sku_barcode":"OTHER"}');
    select value into strict saved from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=first_id::text;
    if saved->>'sku_barcode'<>'WH-000001' then raise exception 'edit bypass'; end if;
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    original:=saved;
    perform public.warehouse_catalog_command('change_sku',saved||'{"sku_barcode":"wh-000002"}');
    begin perform public.warehouse_catalog_command('change_sku',original||'{"sku_barcode":"OTHER"}'); raise exception 'stale edit';
    exception when no_data_found then null; end;
    select value into strict saved from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=first_id::text;
    if saved->>'sku_barcode'<>'WH-000002' then raise exception 'admin edit'; end if;
    perform public.warehouse_catalog_command('change_sku',saved||'{"sku_barcode":"PRINT-42"}');
    perform public.warehouse_import(jsonb_build_array(item||'{"category":"إضاءة"}',item));
    data:=public.warehouse_snapshot();
    if not (data->'items' @> '[{"sku_barcode":"WH-000003"},{"sku_barcode":"WH-000004"},{"sku_barcode":"PRINT-42"}]')
       or (select count(*) from jsonb_array_elements(data->'categories') where value->>'name'='Lighting')<>2
       or not (data->'categories' @> jsonb_build_array(jsonb_build_object('zone_id',z,'name','إضاءة'))) then raise exception 'import or retirement'; end if;
    select value into strict saved from jsonb_array_elements(data->'items') where value->>'sku_barcode'='WH-000003';
    perform public.warehouse_command('delete_item',saved);
    select value into strict saved from jsonb_array_elements(data->'items') where value->>'id'=first_id::text;
    foreach msg in array array['WH-000001','WH-000002','WH-000003','WH-000004'] loop
        begin perform public.warehouse_catalog_command('change_sku',saved||jsonb_build_object('sku_barcode',msg));
            raise exception 'retired, archived or active code reused';
        exception when others then if sqlerrm<>'reserved_sku' then raise; end if; end;
    end loop;
    perform set_config('request.jwt.claim.sub',ids[5]::text,true);
    begin perform public.warehouse_catalog_command('category',cat); raise exception 'denied user';
    exception when insufficient_privilege then null; end;
end $catalog$;
rollback;
select 'Warehouse category and barcode tests passed and rolled back' as outcome;
