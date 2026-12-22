-- Allocate only during a new item insert, under the existing warehouse command.
-- A transactional counter rolls back with failed saves and atomic imports.
begin;
set local lock_timeout='5s';
create table warehouse_private.sku_counter (
    singleton boolean primary key default true check(singleton),
    next_number bigint not null check(next_number>0)
);
revoke all on warehouse_private.sku_counter from public,anon,authenticated;
insert into warehouse_private.sku_counter(next_number) values(1);

create function warehouse_private.assign_equipment_sku()
returns trigger language plpgsql security invoker set search_path='' as $sku$
declare
    n bigint;
begin
    select next_number into strict n from warehouse_private.sku_counter where singleton for update;
    loop
        new.sku_barcode:='WH-'||lpad(n::text,greatest(6,length(n::text)),'0');
        -- Deleted items retain their labels and must never be reassigned.
        exit when not exists(select from public.equipment_items where sku_barcode=new.sku_barcode);
        n:=n+1;
    end loop;
    update warehouse_private.sku_counter set next_number=n+1 where singleton;
    return new;
end $sku$;
revoke all on function warehouse_private.assign_equipment_sku() from public,anon,authenticated;
create trigger warehouse_auto_sku before insert on public.equipment_items
    for each row when (nullif(trim(new.sku_barcode),'') is null)
    execute function warehouse_private.assign_equipment_sku();

create or replace function public.warehouse_import(p_items jsonb) returns integer
language plpgsql security invoker set search_path='' as $import$
declare
    entry jsonb;
    n integer:=0;
begin
    if public.warehouse_access() is distinct from 2 then raise insufficient_privilege; end if;
    if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'invalid'; end if;
    if jsonb_array_length(p_items) not between 1 and 500 or octet_length(p_items::text)>4000000 then
        raise exception 'invalid';
    end if;
    -- Reserve explicit barcodes first. Keep the original row index for error reporting.
    for entry,n in
        select value,ordinality::int from jsonb_array_elements(p_items) with ordinality
        order by (coalesce(trim(value->>'sku_barcode'),'')=''),ordinality
    loop
        if jsonb_typeof(entry) is distinct from 'object' then raise exception 'invalid'; end if;
        if entry - array['sku_barcode','name_en','name_ar','category','zone_id','location_code',
                         'quantity_total','slots_per_unit','notes']::text[] <> '{}'::jsonb
           or exists(select from jsonb_each(entry) kv where jsonb_typeof(kv.value) <>
               case when kv.key in ('quantity_total','slots_per_unit') then 'number' else 'string' end)
           or length(entry->>'notes')>1000 then
            raise exception 'invalid';
        end if;
        perform public.warehouse_command('item',entry);
    end loop;
    return jsonb_array_length(p_items);
exception
    when insufficient_privilege then raise;
    when unique_violation then raise exception 'warehouse_duplicate' using detail=n::text;
    when check_violation or not_null_violation or data_exception or raise_exception then
        raise exception 'warehouse_invalid' using detail=n::text;
end $import$;
revoke all on function public.warehouse_import(jsonb) from public,anon;
grant execute on function public.warehouse_import(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
