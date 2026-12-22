-- Dedicated inventory. All writes go through a checked, transactional command.
begin;
set local lock_timeout='5s';
create schema warehouse_private;
revoke all on schema warehouse_private from public,anon,authenticated;
create table public.warehouse_zones (
 id uuid primary key default gen_random_uuid(), code text not null check(code ~ '^([A-Z]|QC-HOLD)$'),
 name_en text not null check(length(trim(name_en)) between 1 and 80),
 name_ar text not null check(length(trim(name_ar)) between 1 and 80),
 color_hex text not null check(color_hex ~ '^#[0-9A-Fa-f]{6}$'), icon_name text not null default 'package',
 max_capacity_percent int not null default 80 check(max_capacity_percent between 1 and 100),
 capacity_slots int check(capacity_slots between 1 and 100000000),
 description_en text,description_ar text,deleted_at timestamptz,version uuid not null default gen_random_uuid()
);
create unique index warehouse_zone_codes on public.warehouse_zones(code) where deleted_at is null;
insert into public.warehouse_zones(code,name_en,name_ar,color_hex,icon_name) values
 ('A','Staging & Order Prep','منطقة التجهيز والتحضير','#3B82F6','package-open'),
 ('B','Heavy & Oversized','المعدات الثقيلة والكبيرة','#EF4444','boxes'),
 ('C','Lighting & Electronics','الإضاءة والإلكترونيات','#F59E0B','lightbulb'),
 ('D','Woodwork & Scenic','الأخشاب والديكورات','#10B981','hammer'),
 ('E','Consumables & Hardware','المستهلكات والقطع الصغيرة','#8B5CF6','wrench'),
 ('F','Buffer / Flex Bay','منطقة المرونة والفائض','#6B7280','warehouse'),
 ('QC-HOLD','Repair & Maintenance Hold','منطقة الفحص والصيانة','#EC4899','wrench');

create table public.equipment_items (
 id uuid primary key default gen_random_uuid(), sku_barcode text unique not null check(sku_barcode ~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'),
 name_en text not null check(length(trim(name_en)) between 1 and 100), name_ar text not null check(length(trim(name_ar)) between 1 and 100),
 category text not null check(length(trim(category)) between 1 and 80), zone_id uuid not null references public.warehouse_zones,
 location_code text not null check(location_code ~ '^[A-Z]-[0-9]{2}-[A-Z]-[0-9]{1,2}$'),
 quantity_total int not null check(quantity_total between 0 and 1000000), quantity_available int not null check(quantity_available>=0),
 damaged int not null default 0 check(damaged>=0), repairing int not null default 0 check(repairing>=0),
 missing int not null default 0 check(missing>=0), slots_per_unit int not null default 1 check(slots_per_unit between 1 and 10000),
 condition_status text generated always as (case when damaged>0 then 'damaged' when repairing>0 then 'under_repair'
   when quantity_available=0 and quantity_total>missing then 'in_use' else 'ready' end) stored,
 notes text,image_url text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 version uuid not null default gen_random_uuid(),deleted_at timestamptz,
 check(quantity_available+damaged+repairing+missing<=quantity_total)
);
create index equipment_zone on public.equipment_items(zone_id);
create table public.warehouse_orders (
 id uuid primary key default gen_random_uuid(),order_ref text unique not null check(length(trim(order_ref)) between 1 and 60),
 event_name text not null check(length(trim(event_name)) between 1 and 120),
 assigned_employee_id uuid not null references public.profiles,created_by uuid not null references public.profiles,
 status text not null default 'picking' check(status in ('picking','dispatched','returned_partial','completed')),
 dispatch_date date not null,return_due_date date not null check(return_due_date>=dispatch_date),
 version uuid not null default gen_random_uuid(),created_at timestamptz not null default now(),deleted_at timestamptz
);
create table public.warehouse_order_items (
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.warehouse_orders,
 equipment_id uuid not null references public.equipment_items,qty_requested int not null check(qty_requested between 1 and 1000000),
 qty_scanned_out int not null default 0 check(qty_scanned_out between 0 and qty_requested),
 qty_scanned_in int not null default 0 check(qty_scanned_in>=0),
 qty_damaged int not null default 0 check(qty_damaged between 0 and qty_scanned_in),
 qty_missing int not null default 0 check(qty_missing>=0),
 return_condition text generated always as (case when qty_missing>0 then 'missing' when qty_damaged>0 then 'damaged'
   when qty_scanned_in>0 then 'good' end) stored,damage_notes text,
 unique(order_id,equipment_id),check(qty_scanned_in+qty_missing<=qty_scanned_out)
);
create index warehouse_equipment_orders on public.warehouse_order_items(equipment_id);
create table public.cycle_counts (
 id uuid primary key default gen_random_uuid(),zone_id uuid not null references public.warehouse_zones,
 audited_by uuid not null references public.profiles,audit_date date not null default (now() at time zone 'Asia/Riyadh')::date,
 items_checked int not null default 0,discrepancies_found int not null default 0,notes text,
 status text not null default 'draft' check(status in ('draft','submitted','adjusted')),
 created_at timestamptz not null default now(),version uuid not null default gen_random_uuid(),deleted_at timestamptz
);
create table public.warehouse_count_lines(
 count_id uuid references public.cycle_counts,equipment_id uuid references public.equipment_items,
 expected int not null, counted int check(counted between 0 and 1000000),notes text,item_version uuid not null,
 primary key(count_id,equipment_id)
);
create table warehouse_private.events(
 id bigint generated always as identity primary key,actor uuid not null,action text not null,entity uuid not null,
 payload jsonb not null,created_at timestamptz not null default now()
);

-- Explicit user, role or department page grant. An explicit denial wins.
create function warehouse_private.access_level(person uuid) returns int language sql stable set search_path='' as $access$
 select coalesce((select case
   when p.is_active is not true or public.is_mq20_profile(p.id) then 0
   when upper(replace(p.role,'_',' ')) in ('ADMIN','SYSTEM ADMIN','ROLE SYSTEM ADMIN','SYSTEM ADMINISTRATOR','OWNER') then 2
   when (select coalesce(bool_or(allowed_pages ? 'warehouse'),false)
       and not coalesce(bool_or(disabled_pages ? 'warehouse'),false) from
       (select allowed_pages,disabled_pages from public.user_permissions where user_id=p.id
        union all select allowed_pages,disabled_pages from public.role_permissions where role in (p.role,'DEPT_'||p.department_id)) grants)
     then case when upper(p.role) in ('MANAGER','HR','HR_MANAGER') then 2 else 1 end
   else 0 end from public.profiles p where p.id=person),0)
$access$;
create function public.warehouse_access() returns int language sql stable security definer set search_path='' as
 'select warehouse_private.access_level(auth.uid())';
revoke all on function public.warehouse_access() from public, anon;
grant execute on function public.warehouse_access() to authenticated;

do $permissions$
declare rel text;
begin
 foreach rel in array array['warehouse_zones','equipment_items','warehouse_orders','warehouse_order_items','cycle_counts','warehouse_count_lines'] loop
   execute format('alter table public.%I enable row level security',rel);
   execute format('revoke all on public.%I from public,anon,authenticated',rel);
   -- No direct mutations, including by managers. Only the scoped read model is exposed.
 end loop;
end $permissions$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('warehouse-photos','warehouse-photos',false,3145728,array['image/jpeg','image/png','image/webp']);
create policy warehouse_photo_read on storage.objects for select to authenticated
 using(bucket_id='warehouse-photos' and (select public.warehouse_access())>0);
create policy warehouse_photo_insert on storage.objects for insert to authenticated
 with check(bucket_id='warehouse-photos' and (select public.warehouse_access())=2
 and name ~ ('^'||auth.uid()::text||'/[0-9a-f-]{36}[.](jpg|webp|png)$'));
-- Other legacy bucket policies must not expand warehouse access.
create policy warehouse_photo_guard on storage.objects as restrictive for select to authenticated
 using(bucket_id<>'warehouse-photos' or (auth.uid() is not null and public.warehouse_access()>0));
create policy warehouse_insert_guard on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'warehouse-photos' or (auth.uid() is not null and public.warehouse_access()=2
   and name ~ ('^'||auth.uid()::text||'/[0-9a-f-]{36}[.](jpg|webp|png)$')));
create policy warehouse_anon_guard on storage.objects as restrictive for all to anon using(bucket_id<>'warehouse-photos') with check(bucket_id<>'warehouse-photos');
create policy warehouse_update_guard on storage.objects as restrictive for update to public using(bucket_id<>'warehouse-photos') with check(bucket_id<>'warehouse-photos');
create policy warehouse_delete_guard on storage.objects as restrictive for delete to public using(bucket_id<>'warehouse-photos');

create function warehouse_private.stock(z public.warehouse_zones, i public.equipment_items) returns int
 language sql stable set search_path='' as $stock$
 select case when z.code='QC-HOLD' then i.damaged+i.repairing
   when z.code='A' then coalesce((select sum(l.qty_scanned_out)::int from public.warehouse_order_items l
       join public.warehouse_orders o on o.id=l.order_id where o.status='picking' and o.deleted_at is null and l.equipment_id=i.id),0)
   when i.zone_id=z.id then i.quantity_available else 0 end
$stock$;

create function public.warehouse_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $read$
declare lvl int:=public.warehouse_access();
begin
 if lvl=0 then raise insufficient_privilege; end if;
 return jsonb_build_object('manage',lvl=2,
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

create function public.warehouse_command(action text, payload jsonb) returns uuid
 language plpgsql security definer set search_path='' as $cmd$
declare
 actor uuid:=auth.uid(); lvl int:=public.warehouse_access(); d jsonb:=payload;
 target uuid:=(payload->>'id')::uuid; ver uuid:=(payload->>'version')::uuid; new_id uuid:=coalesce(target,gen_random_uuid());
 z public.warehouse_zones; i public.equipment_items; o public.warehouse_orders; l public.warehouse_order_items;
 c public.cycle_counts; r public.warehouse_count_lines; line jsonb;
 n int; good int; bad int; lost int; delta int; employee uuid; photo text; mode text; status_next text;
begin
 if lvl=0 or action is null or payload is null or jsonb_typeof(payload)<>'object' or length(payload::text)>200000
    or (lvl<2 and action not in ('pick','dispatch','return','start_count','save_count','submit_count')) then
   raise insufficient_privilege; end if;
 -- Short transaction lock serializes stock reservations, counts and scans across devices.
 perform pg_advisory_xact_lock(219830744,1);
 if action in ('zone','delete_zone') then
   if target is not null then
     select * into strict z from public.warehouse_zones where id=target and version=ver and deleted_at is null for update;
   end if;
   if action='delete_zone' then
     if target is null or z.code in ('A','QC-HOLD') or exists(select from public.equipment_items where zone_id=target and deleted_at is null)
        or exists(select from public.cycle_counts where zone_id=target and deleted_at is null and status='draft') then raise exception 'in_use'; end if;
     update public.warehouse_zones set deleted_at=now() where id=target;
   elsif target is null then
     insert into public.warehouse_zones(id,code,name_en,name_ar,color_hex,capacity_slots,max_capacity_percent,description_en,description_ar)
     values(new_id,upper(trim(d->>'code')),trim(d->>'name_en'),trim(d->>'name_ar'),d->>'color_hex',
       (d->>'capacity_slots')::int,(d->>'max_capacity_percent')::int,d->>'description_en',d->>'description_ar');
   else
     update public.warehouse_zones set name_en=trim(d->>'name_en'),name_ar=trim(d->>'name_ar'),color_hex=d->>'color_hex',
       capacity_slots=(d->>'capacity_slots')::int,max_capacity_percent=(d->>'max_capacity_percent')::int,
       description_en=d->>'description_en',description_ar=d->>'description_ar',version=gen_random_uuid() where id=target;
   end if;
 elsif action in ('item','delete_item','condition') then
   if target is not null then
     select * into strict i from public.equipment_items where id=target and version=ver and deleted_at is null for update;
   end if;
   if action='delete_item' then
     if target is null or i.quantity_total<>i.quantity_available or exists(select from public.warehouse_order_items x
       join public.warehouse_orders y on y.id=x.order_id where x.equipment_id=target and y.deleted_at is null and y.status<>'completed')
       or exists(select from public.warehouse_count_lines x join public.cycle_counts y on y.id=x.count_id
         where x.equipment_id=target and y.deleted_at is null and y.status='draft') then raise exception 'in_use'; end if;
     update public.equipment_items set deleted_at=now(),version=gen_random_uuid() where id=target;
   elsif action='condition' then
     mode:=d->>'mode'; n:=(d->>'qty')::int;
     if target is null or n is null or n<=0 or mode is null or mode not in ('damage','repair','fixed','found','release') then raise exception 'invalid'; end if;
     update public.equipment_items set
       quantity_available=quantity_available+case when mode='damage' then -n when mode='repair' then 0 else n end,
       damaged=damaged+case when mode='damage' then n when mode in ('repair','release') then -n else 0 end,
       repairing=repairing+case when mode='repair' then n when mode='fixed' then -n else 0 end,
       missing=missing-case when mode='found' then n else 0 end,updated_at=now(),version=gen_random_uuid()
       where id=target;
   else
     n:=(d->>'quantity_total')::int; photo:=nullif(d->>'image_url','');
     select * into strict z from public.warehouse_zones where id=(d->>'zone_id')::uuid and deleted_at is null and code not in ('A','QC-HOLD');
     if split_part(d->>'location_code','-',1)<>z.code then raise exception 'invalid'; end if;
     if photo is not null and photo is distinct from i.image_url and
       (split_part(photo,'/',1)<>actor::text or not exists(select from storage.objects where bucket_id='warehouse-photos' and name=photo))
       then raise exception 'invalid'; end if;
     if target is null then
       insert into public.equipment_items(id,sku_barcode,name_en,name_ar,category,zone_id,location_code,quantity_total,
          quantity_available,slots_per_unit,notes,image_url)
       values(new_id,upper(trim(d->>'sku_barcode')),trim(d->>'name_en'),trim(d->>'name_ar'),d->>'category',z.id,
          d->>'location_code',n,n,(d->>'slots_per_unit')::int,d->>'notes',photo);
     else
       update public.equipment_items set name_en=trim(d->>'name_en'),name_ar=trim(d->>'name_ar'),category=d->>'category',
          zone_id=z.id,location_code=d->>'location_code',quantity_total=n,quantity_available=i.quantity_available+n-i.quantity_total,
          slots_per_unit=(d->>'slots_per_unit')::int,notes=d->>'notes',image_url=photo,version=gen_random_uuid(),updated_at=now()
          where id=target;
     end if;
   end if;
 elsif action in ('order','delete_order','pick','dispatch','return') then
   if target is not null then
     select * into strict o from public.warehouse_orders where id=target and version=ver and deleted_at is null for update;
   elsif action<>'order' then raise exception 'invalid'; end if;
   if lvl<2 and o.assigned_employee_id is distinct from actor then raise insufficient_privilege; end if;
   if action='order' then
     employee:=(d->>'assigned_employee_id')::uuid;
     if warehouse_private.access_level(employee)=0 then raise exception 'invalid'; end if;
     if target is null then
       insert into public.warehouse_orders(id,order_ref,event_name,assigned_employee_id,created_by,dispatch_date,return_due_date)
       values(new_id,upper(trim(d->>'order_ref')),trim(d->>'event_name'),employee,actor,(d->>'dispatch_date')::date,(d->>'return_due_date')::date);
     else
       update public.warehouse_orders set event_name=trim(d->>'event_name'),assigned_employee_id=employee,
         dispatch_date=(d->>'dispatch_date')::date,return_due_date=(d->>'return_due_date')::date where id=target;
     end if;
     if target is null or d ? 'lines' then
       if (target is not null and (o.status<>'picking' or exists(select from public.warehouse_order_items where order_id=target and qty_scanned_out>0)))
         or coalesce(jsonb_array_length(d->'lines'),0) not between 1 and 500 then raise exception 'invalid'; end if;
       delete from public.warehouse_order_items where order_id=target;
       for line in select * from jsonb_array_elements(d->'lines') loop
         select * into strict i from public.equipment_items where id=(line->>'equipment_id')::uuid and deleted_at is null;
         insert into public.warehouse_order_items(order_id,equipment_id,qty_requested)
           values(new_id,i.id,(line->>'qty_requested')::int);
       end loop;
     end if;
   elsif action='delete_order' then
     if o.status in ('dispatched','returned_partial') then raise exception 'in_use'; end if;
     if o.status='picking' then
       update public.equipment_items e set quantity_available=e.quantity_available+x.qty_scanned_out,version=gen_random_uuid(),updated_at=now()
         from public.warehouse_order_items x where x.order_id=target and x.equipment_id=e.id and x.qty_scanned_out>0;
     end if;
     update public.warehouse_orders set deleted_at=now() where id=target;
   elsif action='dispatch' then
     if o.status<>'picking' or exists(select from public.warehouse_order_items where order_id=target and qty_scanned_out<>qty_requested)
       then raise exception 'incomplete'; end if;
     update public.warehouse_orders set status='dispatched' where id=target;
   else
     select * into strict l from public.warehouse_order_items where order_id=target and equipment_id=(d->>'equipment_id')::uuid for update;
     if action='pick' then
       n:=(d->>'qty')::int;
       if o.status<>'picking' or n is null or n=0 then raise exception 'invalid'; end if;
       update public.warehouse_order_items set qty_scanned_out=qty_scanned_out+n where id=l.id;
       update public.equipment_items set quantity_available=quantity_available-n,updated_at=now(),version=gen_random_uuid() where id=l.equipment_id;
     else
       good:=(d->>'good')::int; bad:=(d->>'damaged')::int; lost:=(d->>'missing')::int;
       if o.status not in ('dispatched','returned_partial') or good is null or bad is null or lost is null
          or least(good,bad,lost)<0 or good+bad+lost<1 or good+bad+lost>l.qty_scanned_out-l.qty_scanned_in-l.qty_missing
          then raise exception 'invalid'; end if;
       update public.warehouse_order_items set qty_scanned_in=qty_scanned_in+good+bad,qty_damaged=qty_damaged+bad,
          qty_missing=qty_missing+lost,damage_notes=nullif(concat_ws(E'\n',damage_notes,nullif(trim(d->>'notes'),'')),'') where id=l.id;
       update public.equipment_items set quantity_available=quantity_available+good,damaged=damaged+bad,missing=missing+lost,
          updated_at=now(),version=gen_random_uuid() where id=l.equipment_id;
       status_next:=case when exists(select from public.warehouse_order_items where order_id=target and qty_scanned_in+qty_missing<qty_scanned_out)
          then 'returned_partial' else 'completed' end;
       update public.warehouse_orders set status=status_next where id=target;
     end if;
   end if;
   update public.warehouse_orders set version=gen_random_uuid() where id=new_id;
 elsif action in ('start_count','save_count','submit_count','adjust','delete_count') then
   if action='start_count' then
     if target is not null then raise exception 'invalid'; end if;
     select * into strict z from public.warehouse_zones where id=(d->>'zone_id')::uuid and deleted_at is null;
     insert into public.cycle_counts(id,zone_id,audited_by) values(new_id,z.id,actor);
     insert into public.warehouse_count_lines(count_id,equipment_id,expected,item_version)
       select new_id,e.id,warehouse_private.stock(z,e),e.version from public.equipment_items e
       where e.deleted_at is null and (e.zone_id=z.id or warehouse_private.stock(z,e)>0);
     if not found then raise exception 'empty'; end if;
   else
     select * into strict c from public.cycle_counts where id=target and version=ver and deleted_at is null for update;
     if lvl<2 and c.audited_by<>actor then raise insufficient_privilege; end if;
     select * into strict z from public.warehouse_zones where id=c.zone_id;
     if action='delete_count' then
       update public.cycle_counts set deleted_at=now() where id=target;
     elsif action='adjust' then
       if c.status<>'submitted' or z.code in ('A','QC-HOLD') then raise exception 'invalid'; end if;
       for r in select * from public.warehouse_count_lines where count_id=target and counted<>expected loop
         delta:=r.counted-r.expected;
         update public.equipment_items set quantity_total=quantity_total+delta,quantity_available=quantity_available+delta,
           updated_at=now(),version=gen_random_uuid()
           where id=r.equipment_id and deleted_at is null and version=r.item_version and zone_id=c.zone_id;
         if not found then raise exception 'stale'; end if;
       end loop;
       update public.cycle_counts set status='adjusted' where id=target;
     else
       if c.status<>'draft' then raise exception 'stale'; end if;
       for line in select * from jsonb_array_elements(d->'lines') loop
         update public.warehouse_count_lines set counted=(line->>'counted')::int,notes=line->>'notes'
          where count_id=target and equipment_id=(line->>'equipment_id')::uuid;
         if not found then raise exception 'invalid'; end if;
       end loop;
       if action='submit_count' and exists(select from public.warehouse_count_lines where count_id=target and counted is null)
         then raise exception 'incomplete'; end if;
       update public.cycle_counts set notes=d->>'notes',
         status=case when action='submit_count' then 'submitted' else 'draft' end,
         items_checked=(select count(counted) from public.warehouse_count_lines where count_id=target),
         discrepancies_found=(select count(*) from public.warehouse_count_lines where count_id=target and counted<>expected)
         where id=target;
     end if;
     update public.cycle_counts set version=gen_random_uuid() where id=target;
   end if;
 else raise exception 'invalid';
 end if;
 -- No unit may be promised to two open orders, or removed while reserved.
 if exists(select from public.warehouse_order_items x join public.warehouse_orders y on y.id=x.order_id
     join public.equipment_items e on e.id=x.equipment_id where y.deleted_at is null and y.status='picking'
     group by e.id having sum(x.qty_requested-x.qty_scanned_out)>e.quantity_available)
   then raise exception 'reserved'; end if;
 insert into warehouse_private.events(actor,action,entity,payload) values(actor,action,new_id,d);
 return new_id;
exception when no_data_found then raise exception 'stale';
end $cmd$;
revoke all on function public.warehouse_command(text,jsonb) from public,anon;
grant execute on function public.warehouse_command(text,jsonb) to authenticated;
revoke all on all functions in schema warehouse_private from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
