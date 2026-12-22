-- Category names are stored on equipment. Serialize changes with all Warehouse
-- commands so the category and its active item labels change together.
begin;
set local lock_timeout='5s';

create function public.warehouse_manage_category(action text,payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $manage$
declare
    source_row warehouse_private.zone_categories;
    next_name text;
    item_count bigint;
    total_units bigint;
    detail jsonb;
begin
    if public.warehouse_access() is distinct from 2 or not warehouse_private.is_admin() then
        raise insufficient_privilege;
    end if;
    if action is null or action not in ('rename_category','delete_category')
       or jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>2048 then
        raise exception 'invalid';
    end if;
    perform pg_advisory_xact_lock(219830744,1);
    select c.* into strict source_row from warehouse_private.zone_categories c
        join public.warehouse_zones z on z.id=c.zone_id and z.deleted_at is null
        where c.id=(payload->>'id')::uuid and c.zone_id=(payload->>'zone_id')::uuid
          and c.name=payload->>'previous' for update of c;
    select count(*),coalesce(sum(quantity_total),0) into item_count,total_units
        from public.equipment_items where deleted_at is null and zone_id=source_row.zone_id
        and lower(trim(category))=lower(source_row.name);
    if item_count is distinct from (payload->>'item_count')::bigint
       or total_units is distinct from (payload->>'total_units')::bigint then raise exception 'stale'; end if;
    detail:=jsonb_build_object('zone_id',source_row.zone_id,'previous',source_row.name,
                               'item_count',item_count,'total_units',total_units);
    if action='rename_category' then
        next_name:=trim(payload->>'name');
        if jsonb_typeof(payload->'name') is distinct from 'string' or length(next_name) not between 1 and 80
           or next_name !~ '[^[:space:]]' or next_name=source_row.name then raise exception 'invalid'; end if;
        if exists(select from warehouse_private.zone_categories c where c.zone_id=source_row.zone_id
                  and c.id<>source_row.id and lower(c.name)=lower(next_name)) then
            raise exception 'duplicate_category';
        end if;
        update warehouse_private.zone_categories set name=next_name where id=source_row.id;
    else
        if item_count>0 then
            select c.name into next_name from warehouse_private.zone_categories c
                where c.zone_id=source_row.zone_id and c.id<>source_row.id
                  and c.id=(payload->>'destination_id')::uuid and c.name=payload->>'destination_name'
                for update;
            if not found then raise exception 'category_destination'; end if;
            detail:=detail||jsonb_build_object('destination_id',payload->>'destination_id');
        end if;
        delete from warehouse_private.zone_categories where id=source_row.id;
    end if;
    if item_count>0 then
        update public.equipment_items set category=next_name,version=gen_random_uuid(),updated_at=now()
            where deleted_at is null and zone_id=source_row.zone_id and lower(trim(category))=lower(source_row.name);
    end if;
    insert into warehouse_private.events(actor,action,entity,payload)
        values(auth.uid(),action,source_row.id,detail||jsonb_build_object('current',next_name));
    return source_row.id;
end $manage$;
revoke all on function public.warehouse_manage_category(text,jsonb) from public,anon;
grant execute on function public.warehouse_manage_category(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
