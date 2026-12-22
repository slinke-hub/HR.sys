-- Keep the original equipment IDs, code values and category text intact.
begin;
set local lock_timeout='5s';
select pg_advisory_xact_lock(219830744,1);

create table warehouse_private.zone_categories (
    id uuid primary key default gen_random_uuid(),
    zone_id uuid not null references public.warehouse_zones,
    name text not null check(name=trim(name) and length(name) between 1 and 80)
);
create unique index warehouse_zone_category_name on warehouse_private.zone_categories(zone_id,lower(name));
create table warehouse_private.retired_skus (
    sku_barcode text primary key,
    equipment_id uuid not null references public.equipment_items,
    retired_by uuid not null,
    retired_at timestamptz not null default now()
);
revoke all on warehouse_private.zone_categories,warehouse_private.retired_skus from public,anon,authenticated;
alter table warehouse_private.zone_categories enable row level security;
alter table warehouse_private.retired_skus enable row level security;
insert into warehouse_private.zone_categories(zone_id,name)
    select zone_id,trim(category) from public.equipment_items where deleted_at is null
    order by created_at,id on conflict do nothing;

-- The item command and Excel import both pass through this trigger.
create function warehouse_private.match_category() returns trigger
language plpgsql security invoker set search_path='' as $category$
begin
    insert into warehouse_private.zone_categories(zone_id,name)
        values(new.zone_id,trim(new.category)) on conflict do nothing;
    select c.name into strict new.category from warehouse_private.zone_categories c
        where c.zone_id=new.zone_id and lower(c.name)=lower(trim(new.category));
    return new;
end $category$;
revoke all on function warehouse_private.match_category() from public,anon,authenticated;
create trigger warehouse_match_category before insert or update of zone_id,category on public.equipment_items
    for each row execute function warehouse_private.match_category();

create or replace function warehouse_private.assign_equipment_sku()
returns trigger language plpgsql security invoker set search_path='' as $sku$
declare
    n bigint;
begin
    if nullif(trim(new.sku_barcode),'') is not null then raise exception 'automatic_sku'; end if;
    select next_number into strict n from warehouse_private.sku_counter where singleton for update;
    loop
        new.sku_barcode:='WH-'||lpad(n::text,greatest(6,length(n::text)),'0');
        -- Deleted items retain their labels and must never be reassigned.
        exit when not exists(select from public.equipment_items where sku_barcode=new.sku_barcode)
              and not exists(select from warehouse_private.retired_skus where sku_barcode=new.sku_barcode);
        n:=n+1;
    end loop;
    update warehouse_private.sku_counter set next_number=n+1 where singleton;
    return new;
end $sku$;
revoke all on function warehouse_private.assign_equipment_sku() from public,anon,authenticated;
drop trigger warehouse_auto_sku on public.equipment_items;
create trigger warehouse_auto_sku before insert on public.equipment_items
    for each row execute function warehouse_private.assign_equipment_sku();

-- Confirm the same admin roles as access_level, in addition to its access check.
create function warehouse_private.is_admin() returns boolean
language sql stable set search_path='' as $admin$
    select exists(select from public.profiles p where p.id=auth.uid() and p.is_active
        and upper(replace(p.role,'_',' ')) in ('ADMIN','SYSTEM ADMIN','ROLE SYSTEM ADMIN','SYSTEM ADMINISTRATOR','OWNER'))
$admin$;
revoke all on function warehouse_private.is_admin() from public,anon,authenticated;

create function public.warehouse_catalog_command(action text,payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $catalog$
declare
    target uuid;
    item public.equipment_items;
    code text;
    detail jsonb;
begin
    if public.warehouse_access() is distinct from 2 then raise insufficient_privilege; end if;
    if jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>2048 then raise exception 'invalid'; end if;
    perform pg_advisory_xact_lock(219830744,1);
    if action='category' then
        if jsonb_typeof(payload->'name') is distinct from 'string' or trim(payload->>'name')='' then raise exception 'invalid'; end if;
        perform 1 from public.warehouse_zones where id=(payload->>'zone_id')::uuid and deleted_at is null;
        if not found then raise exception 'stale'; end if;
        insert into warehouse_private.zone_categories(zone_id,name)
            values((payload->>'zone_id')::uuid,trim(payload->>'name')) on conflict do nothing
            returning id,jsonb_build_object('zone_id',zone_id,'name',name) into target,detail;
        if not found then raise exception 'duplicate_category'; end if;
    elsif action='change_sku' then
        if not warehouse_private.is_admin() then raise insufficient_privilege; end if;
        select * into strict item from public.equipment_items where id=(payload->>'id')::uuid
            and version=(payload->>'version')::uuid and deleted_at is null for update;
        target:=item.id;
        code:=upper(trim(payload->>'sku_barcode'));
        if jsonb_typeof(payload->'sku_barcode') is distinct from 'string' or code !~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'
            then raise exception 'invalid'; end if;
        if exists(select from warehouse_private.retired_skus where sku_barcode=code)
            or exists(select from public.equipment_items where sku_barcode=code) then raise exception 'reserved_sku'; end if;
        insert into warehouse_private.retired_skus values(item.sku_barcode,target,auth.uid(),now());
        update public.equipment_items set sku_barcode=code,version=gen_random_uuid(),updated_at=now() where id=target;
        detail:=jsonb_build_object('previous',item.sku_barcode,'current',code);
    else raise exception 'invalid';
    end if;
    insert into warehouse_private.events(actor,action,entity,payload) values(auth.uid(),action,target,detail);
    return target;
end $catalog$;
revoke all on function public.warehouse_catalog_command(text,jsonb) from public,anon;
grant execute on function public.warehouse_catalog_command(text,jsonb) to authenticated;

create or replace function public.warehouse_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $read$
declare lvl int:=public.warehouse_access();
begin
 if lvl=0 then raise insufficient_privilege; end if;
 return jsonb_build_object('manage',lvl=2,'admin',lvl=2 and warehouse_private.is_admin(),
  'categories',(select jsonb_agg(c order by c.name) from warehouse_private.zone_categories c
    join public.warehouse_zones z on z.id=c.zone_id where z.deleted_at is null),
  'zones',(select jsonb_agg(z order by code) from public.warehouse_zones z where deleted_at is null),
  'items',(select jsonb_agg(i order by sku_barcode) from public.equipment_items i where deleted_at is null),
  'orders',(select jsonb_agg(to_jsonb(o)||jsonb_build_object('lines',
    (select jsonb_agg(l) from public.warehouse_order_items l where l.order_id=o.id)) order by o.created_at desc)
    from public.warehouse_orders o where o.deleted_at is null),
  'counts',(select jsonb_agg(to_jsonb(c)||jsonb_build_object('lines',
    (select jsonb_agg(l) from public.warehouse_count_lines l where l.count_id=c.id)) order by c.created_at desc)
    from public.cycle_counts c where c.deleted_at is null and (lvl=2 or c.audited_by=auth.uid())),
  'people',(select jsonb_agg(jsonb_build_object('id',p.id,'name_en',p.full_name,'name_ar',p.display_name_ar) order by p.full_name)
    from public.profiles p where p.is_active and (lvl=2 or p.id=auth.uid() or exists(
       select from public.warehouse_orders o where o.deleted_at is null and o.assigned_employee_id=p.id))
       and warehouse_private.access_level(p.id)>0));
end $read$;
revoke all on function public.warehouse_snapshot() from public,anon;
grant execute on function public.warehouse_snapshot() to authenticated;

notify pgrst,'reload schema';
commit;
