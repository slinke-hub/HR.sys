-- Invoice ledger, separate from reimbursement claims. Files live with their
-- invoices so access, creation and recoverable removal are atomic.
begin;
create schema expense_private;
revoke all on schema expense_private from public, anon, authenticated, service_role;
create table expense_private.controller (account uuid primary key);
insert into expense_private.controller select id from public.profiles where emp_index=4 and is_active;

create table expense_private.entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  day date not null check (day between date '2000-01-01' and date '2099-12-31'),
  kind text not null check (kind in ('invoice','funds')),
  item text not null check (length(btrim(item)) between 1 and 160),
  department text,
  amount numeric not null check (amount > 0 and amount < 100000000 and amount=round(amount,2)),
  mime text,
  image_bytes bytea,
  revision int not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid not null,
  removed_at timestamptz,
  check (case when kind='invoice' then department is not null and department in ('Art','Party','Coffee Corner')
    else department is null and mime is null end),
  check ((mime is null)=(image_bytes is null)),
  check (octet_length(image_bytes) between 12 and 5242880 and
    case mime
      when 'image/jpeg' then substring(image_bytes,1,3)=decode('ffd8ff','hex')
      when 'image/png' then substring(image_bytes,1,8)=decode('89504e470d0a1a0a','hex')
      when 'image/webp' then substring(image_bytes,1,4)=decode('52494646','hex') and substring(image_bytes,9,4)=decode('57454250','hex')
      else image_bytes is null end)
);
create index entries_owner_day on expense_private.entries(owner_id,day) where removed_at is null;
alter table expense_private.entries enable row level security;
alter table expense_private.controller enable row level security;
revoke all on all tables in schema expense_private from public, anon, authenticated, service_role;

-- Bind both the active account and employee code. A recycled number or
-- a newly granted admin role cannot inherit financial oversight.
create function expense_private.scope(actor uuid) returns boolean
language plpgsql stable set search_path='' as $$
declare employee public.profiles; normalized text;
begin
  select * into employee from public.profiles where id=auth.uid() and id=actor and is_active;
  if not found then raise insufficient_privilege; end if;
  if employee.emp_index=4 and exists(select from expense_private.controller where account=actor) then return true; end if;
  normalized:=regexp_replace(upper(btrim(employee.role)),'[[:space:]_-]+',' ','g');
  if normalized in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR')
    or exists(select from public.user_permissions where user_id=actor and allowed_pages ?| array['expenses_beta','expenses'])
    or exists(select from public.role_permissions r where
      (regexp_replace(upper(btrim(r.role)),'[[:space:]_-]+',' ','g')=normalized or r.role='DEPT_'||employee.department_id::text)
      and r.allowed_pages ?| array['expenses_beta','expenses'])
    then return false;
  end if;
  raise insufficient_privilege;
end $$;
revoke all on function expense_private.scope(uuid) from public,anon,authenticated,service_role;

create function public.expense_ledger(actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=expense_private.scope(actor);
begin
  return jsonb_build_object('manager',manager,'entries',coalesce((
    select jsonb_agg(jsonb_build_object('id',e.id,'day',e.day,'kind',e.kind,'item',e.item,
      'department',e.department,'amount',e.amount,'mime',e.mime,'revision',e.revision,
      'owner',e.owner_id,'employee',p.full_name,'code',p.emp_index)
      order by e.day, e.kind, e.created_at, e.id)
    from expense_private.entries e left join public.profiles p on p.id=e.owner_id
    where e.removed_at is null and (manager or (e.kind='invoice' and e.owner_id=actor))
  ),'[]'::jsonb));
end $$;

create function public.expense_image(actor uuid, entry_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=expense_private.scope(actor);
begin
  return (select jsonb_build_object('mime',mime,'image',encode(image_bytes,'base64'))
    from expense_private.entries where id=entry_id and kind='invoice' and removed_at is null
    and mime is not null and (manager or owner_id=actor));
end $$;

create function public.expense_write(actor uuid, operation text, payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  manager boolean:=expense_private.scope(actor);
  result uuid;
begin
  if operation in ('invoice','funds') then
    if operation='funds' and not manager then raise insufficient_privilege; end if;
    if length(payload->>'image')>6990508 then raise check_violation; end if;
    insert into expense_private.entries(owner_id,day,kind,item,department,amount,mime,image_bytes,changed_by)
      values (actor,(payload->>'day')::date,operation,btrim(payload->>'item'),payload->>'department',
        (payload->>'amount')::numeric,payload->>'mime',decode(payload->>'image','base64'),actor)
      returning id into result;
  elsif operation='edit' then
    update expense_private.entries set day=(payload->>'day')::date,item=btrim(payload->>'item'),
      department=payload->>'department',amount=(payload->>'amount')::numeric,
      revision=revision+1,changed_at=clock_timestamp(),changed_by=actor
      where id=(payload->>'id')::uuid and removed_at is null and revision=(payload->>'revision')::int
        and kind='invoice' and (manager or owner_id=actor)
      returning id into result;
  elsif operation='remove' then
    update expense_private.entries set removed_at=clock_timestamp(),changed_at=clock_timestamp(),
      changed_by=actor,revision=revision+1
      where id=(payload->>'id')::uuid and removed_at is null and revision=(payload->>'revision')::int
        and (manager or (kind='invoice' and owner_id=actor))
      returning id into result;
  end if;
  if result is null then raise exception 'Entry unavailable or changed' using errcode='P0002'; end if;
  return result;
end $$;

revoke all on function public.expense_ledger(uuid),public.expense_image(uuid,uuid),
  public.expense_write(uuid,text,jsonb) from public, anon, service_role;
grant execute on function public.expense_ledger(uuid),public.expense_image(uuid,uuid),
  public.expense_write(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
