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
do $manage$
declare
    ids uuid[]:=array(select jsonb_array_elements_text(current_setting('test.people')::jsonb)::uuid);
    zone_b uuid; zone_c uuid; src uuid; dst uuid; elsewhere uuid; empty_id uuid;
    i uuid; j uuid; archived uuid; other_item uuid; person uuid;
    command jsonb; item jsonb; initial jsonb; after_move jsonb; candidate jsonb; snapshot jsonb;
begin
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    snapshot:=public.warehouse_snapshot();
    select (value->>'id')::uuid into strict zone_b from jsonb_array_elements(snapshot->'zones') where value->>'code'='B';
    select (value->>'id')::uuid into strict zone_c from jsonb_array_elements(snapshot->'zones') where value->>'code'='C';
    src:=public.warehouse_catalog_command('category',jsonb_build_object('zone_id',zone_c,'name','Lights'));
    dst:=public.warehouse_catalog_command('category',jsonb_build_object('zone_id',zone_c,'name','تجهيزات'));
    elsewhere:=public.warehouse_catalog_command('category',jsonb_build_object('zone_id',zone_b,'name','Lights'));
    empty_id:=public.warehouse_catalog_command('category',jsonb_build_object('zone_id',zone_c,'name','Empty'));
    item:=jsonb_build_object('zone_id',zone_c,'name_en','Fixture','name_ar','تجربة','category','Lights',
        'location_code','C-01-B-1','quantity_total',8,'slots_per_unit',1);
    i:=public.warehouse_command('item',item);
    j:=public.warehouse_command('item',item||'{"quantity_total":0}');
    other_item:=public.warehouse_command('item',item||jsonb_build_object('zone_id',zone_b,'location_code','B-01-B-1'));
    archived:=public.warehouse_command('item',item);
    select value into strict initial from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=archived::text;
    perform public.warehouse_command('delete_item',initial);
    select value into strict initial from jsonb_array_elements(public.warehouse_snapshot()->'items') where value->>'id'=i::text;
    command:=jsonb_build_object('zone_id',zone_c,'id',src,'previous','Lights','name','LED','item_count',2,'total_units',8);
    foreach person in array array[ids[2],ids[3],ids[5]] loop
        perform set_config('request.jwt.claim.sub',person::text,true);
        begin perform public.warehouse_manage_category('rename_category',command); raise exception 'unauthorized rename';
        exception when insufficient_privilege then null; end;
        begin perform public.warehouse_manage_category('delete_category',command); raise exception 'unauthorized delete';
        exception when insufficient_privilege then null; end;
    end loop;
    perform set_config('request.jwt.claim.sub',ids[1]::text,true);
    begin perform public.warehouse_manage_category('rename_category',command||'{"name":"  تجهيزات "}'); raise exception 'duplicate';
    exception when others then if sqlerrm<>'duplicate_category' then raise; end if; end;
    begin perform public.warehouse_manage_category('rename_category',command||'{"item_count":1}'); raise exception 'stale size';
    exception when others then if sqlerrm<>'stale' then raise; end if; end;
    begin perform public.warehouse_manage_category('rename_category',command||'{"name":"   "}'); raise exception 'blank';
    exception when others then if sqlerrm<>'invalid' then raise; end if; end;
    perform public.warehouse_manage_category('rename_category',command);
    begin perform public.warehouse_manage_category('delete_category',command); raise exception 'stale name';
    exception when no_data_found then null; end;
    begin perform public.warehouse_command('item',initial); raise exception 'stale item';
    exception when raise_exception then if sqlerrm<>'stale' then raise; end if; end;
    command:=command||'{"previous":"LED"}';
    foreach candidate in array array['{}'::jsonb,
        jsonb_build_object('destination_id',src,'destination_name','LED'),
        jsonb_build_object('destination_id',elsewhere,'destination_name','Lights'),
        jsonb_build_object('destination_id',dst,'destination_name','Old name')] loop
        begin perform public.warehouse_manage_category('delete_category',command||candidate); raise exception 'destination accepted';
        exception when others then if sqlerrm<>'category_destination' then raise; end if; end;
    end loop;
    snapshot:=public.warehouse_snapshot();
    if (select count(*) from jsonb_array_elements(snapshot->'items') where value->>'category'='LED'
        and value->>'zone_id'=zone_c::text)<>2 then raise exception 'rename or failed move mismatch'; end if;
    perform public.warehouse_manage_category('delete_category',command||jsonb_build_object('destination_id',dst,'destination_name','تجهيزات'));
    perform public.warehouse_manage_category('delete_category',jsonb_build_object('zone_id',zone_c,'id',empty_id,
        'previous','Empty','item_count',0,'total_units',0));
    snapshot:=public.warehouse_snapshot();
    if exists(select from jsonb_array_elements(snapshot->'categories') where value->>'id' in (src::text,empty_id::text))
        or not exists(select from jsonb_array_elements(snapshot->'categories') where value->>'id'=dst::text)
        or not exists(select from jsonb_array_elements(snapshot->'items') where value->>'id'=other_item::text and value->>'category'='Lights')
        or not exists(select from jsonb_array_elements(snapshot->'items') where value->>'id'=j::text and value->>'category'='تجهيزات')
        then raise exception 'zone or membership mismatch'; end if;
    select value into strict after_move from jsonb_array_elements(snapshot->'items') where value->>'id'=i::text;
    if after_move->>'category'<>'تجهيزات' or initial-array['category','version','updated_at']<>
        after_move-array['category','version','updated_at'] then raise exception 'equipment changed'; end if;
    perform set_config('test.archived',archived::text,true);
    perform set_config('test.source_category',src::text,true);
end $manage$;
reset role;
do $history$
begin
    if not exists(select from public.equipment_items where id=current_setting('test.archived')::uuid
        and category='Lights' and deleted_at is not null) then raise exception 'archive changed'; end if;
    if (select count(*) from warehouse_private.events where entity=current_setting('test.source_category')::uuid
        and action in ('rename_category','delete_category'))<>2 then raise exception 'audit mismatch'; end if;
end $history$;
rollback;
select 'Admin category management tests passed and rolled back' as outcome;
