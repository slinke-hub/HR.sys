-- One authenticated call, one transaction. Reuse the single-item permission,
-- zone, stock, audit and locking rules. Never accept update IDs or photo paths.
begin;
create function public.warehouse_import(p_items jsonb) returns integer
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
    for entry in select value from jsonb_array_elements(p_items) loop
        n:=n+1;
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
    return n;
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
