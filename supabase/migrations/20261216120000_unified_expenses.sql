-- Unified invoice review. The legacy workflow was empty at preflight.
-- Abort on intervening submissions instead of guessing their currency or status.
begin;
set local lock_timeout='5s';
lock table public.expenses,expense_private.entries in access exclusive mode;
do $check$
begin
  if exists(select from public.expenses) or exists(select from public.request_approval_workflows where source_table='expenses')
    then raise exception 'Reconcile legacy expense history before cutover'; end if;
  if to_regclass('public.employee_request_approval_cycles') is not null then
    if exists(select from public.employee_request_approval_cycles where source_table='expenses')
      then raise exception 'Reconcile legacy approval cycles before cutover'; end if;
  end if;
end $check$;

create function expense_private.retired() returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'Use the unified Expenses page' using errcode='42501';
end $$;
revoke all on function expense_private.retired() from public, anon, authenticated, service_role;
create trigger retired_expense_requests before insert or update or delete on public.expenses
  for each row execute function expense_private.retired();
create trigger retired_expense_approvals before insert or update on public.request_approval_workflows
  for each row when (new.source_table='expenses') execute function expense_private.retired();
revoke insert, update, delete, truncate on public.expenses from public,anon,authenticated;

-- Keep equivalent page access without two toggles.
update public.user_permissions set allowed_pages=(allowed_pages-'expenses') ||
  case when allowed_pages ? 'expenses_beta' then '[]'::jsonb else '["expenses_beta"]'::jsonb end
  where allowed_pages ? 'expenses';
update public.role_permissions set allowed_pages=(allowed_pages-'expenses') ||
  case when allowed_pages ? 'expenses_beta' then '[]'::jsonb else '["expenses_beta"]'::jsonb end
  where allowed_pages ? 'expenses';

alter table expense_private.entries
  add column source text,
  add column status text,
  add column posted_on date,
  add column reversed_on date,
  add column request_key uuid unique;
-- Preserve previously posted V2 spending if any was recorded after preflight.
update expense_private.entries set source=case when kind='invoice' then 'cash' end,
  status='approved',posted_on=day;
alter table expense_private.entries
  alter column status set not null,
  add constraint entry_states check (
    (kind='funds' and source is null and status in ('approved','void')) or
    (kind='invoice' and source is not null and source in ('cash','personal','card')
      and (status in ('pending','approved','rejected','void') or (status='reimbursed' and source='personal')))
  );
create unique index invoice_image_once on expense_private.entries(sha256(image_bytes))
  where image_bytes is not null and removed_at is null and status not in ('rejected','void');

create table expense_private.events(
  entry_id uuid not null references expense_private.entries(id),
  revision int not null,
  actor_id uuid not null,
  action text not null,
  occurred_at timestamptz not null default clock_timestamp(),
  note text,
  snapshot jsonb not null,
  primary key(entry_id,revision)
);
alter table expense_private.events enable row level security;
revoke all on expense_private.events from public,anon,authenticated,service_role;
create function expense_private.audit_entry() returns trigger language plpgsql set search_path='' as $$
begin
  insert into expense_private.events(entry_id,revision,actor_id,action,note,snapshot)
    values(new.id,new.revision,new.changed_by,current_setting('expense.action'),
      nullif(current_setting('expense.note'),''),
      jsonb_build_object('day',new.day,'item',new.item,'department',new.department,'amount',new.amount,
        'source',new.source,'status',new.status,'posted_on',new.posted_on,'reversed_on',new.reversed_on));
  return new;
end $$;
revoke all on function expense_private.audit_entry() from public,anon,authenticated,service_role;
create trigger expense_audit after insert or update on expense_private.entries
  for each row execute function expense_private.audit_entry();

-- Older clients would count pending invoices as posted. Require a refresh.
revoke execute on function public.expense_ledger(uuid), public.expense_write(uuid,text,jsonb)
  from public,anon,authenticated,service_role;

create function public.expense_overview(actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=expense_private.scope(actor);
begin
  return jsonb_build_object('manager',manager,'entries',coalesce((
    select jsonb_agg(jsonb_build_object('id',e.id,'day',e.day,'kind',e.kind,'item',e.item,
      'department',e.department,'amount',e.amount,'mime',e.mime,'revision',e.revision,
      'owner',e.owner_id,'employee',p.full_name,'code',p.emp_index,'source',e.source,
      'status',e.status,'posted',e.posted_on,'reversed',e.reversed_on,
      'history',(select jsonb_agg(jsonb_build_object('action',h.action,'at',h.occurred_at,
        'by',a.full_name,'note',h.note,'details',case when manager then h.snapshot end)
        order by h.revision) from expense_private.events h left join public.profiles a on a.id=h.actor_id
        where h.entry_id=e.id))
      order by e.day,e.kind,e.created_at,e.id)
    from expense_private.entries e left join public.profiles p on p.id=e.owner_id
    where e.removed_at is null and (manager or (e.kind='invoice' and e.owner_id=actor))
  ),'[]'::jsonb));
end $$;

create or replace function expense_private.scope(actor uuid) returns boolean
language plpgsql stable set search_path='' as $$
declare employee public.profiles; normalized text;
begin
  select * into employee from public.profiles where id=auth.uid() and id=actor and is_active;
  if not found then raise insufficient_privilege; end if;
  if employee.emp_index=4 and exists(select from expense_private.controller where account=actor) then return true; end if;
  normalized:=regexp_replace(upper(btrim(employee.role)),'[[:space:]_-]+',' ','g');
  if normalized in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR')
    or exists(select from public.user_permissions where user_id=actor and allowed_pages ? 'expenses_beta')
    or exists(select from public.role_permissions r where
      (regexp_replace(upper(btrim(r.role)),'[[:space:]_-]+',' ','g')=normalized or r.role='DEPT_'||employee.department_id::text)
      and r.allowed_pages ? 'expenses_beta')
    then return false;
  end if;
  raise insufficient_privilege;
end $$;

create function public.expense_transition(actor uuid, operation text, payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  manager boolean:=expense_private.scope(actor);
  business_day date:=(now() at time zone 'Asia/Riyadh')::date;
  note text:=btrim(coalesce(payload->>'note',''));
  prior expense_private.entries;
  result uuid;
  next_state text;
  posted date;
  reversed date;
begin
  if length(note)>240 or (operation in ('reject','reimburse','void') and length(note)<1)
    then raise check_violation; end if;
  if operation in ('invoice','edit','funds') and (payload->>'day')::date>business_day then raise check_violation; end if;
  perform set_config('expense.action',operation,true);
  perform set_config('expense.note',case when operation in ('reject','reimburse','void') then note else '' end,true);
  if operation in ('invoice','funds') then
    if operation='funds' and not manager then raise insufficient_privilege; end if;
    if length(payload->>'image')>6990508 or payload->>'key' is null then raise check_violation; end if;
    insert into expense_private.entries(owner_id,day,kind,item,department,amount,mime,image_bytes,changed_by,
      request_key,source,status,posted_on)
      values(actor,(payload->>'day')::date,operation,btrim(payload->>'item'),payload->>'department',
        (payload->>'amount')::numeric,payload->>'mime',decode(payload->>'image','base64'),actor,
        (payload->>'key')::uuid,payload->>'source',case when operation='funds' then 'approved' else 'pending' end,
        case when operation='funds' then (payload->>'day')::date end)
      returning id into result;
    return result;
  end if;

  select * into prior from expense_private.entries where id=(payload->>'id')::uuid
    and revision=(payload->>'revision')::int and removed_at is null
    and (manager or (kind='invoice' and owner_id=actor)) for update;
  if not found then raise no_data_found; end if;
  if operation in ('edit','remove') and prior.status='pending' and prior.kind='invoice' then
    if operation='edit' then
      update expense_private.entries set day=(payload->>'day')::date,item=btrim(payload->>'item'),
        department=payload->>'department',amount=(payload->>'amount')::numeric,source=payload->>'source',
        changed_by=actor,changed_at=clock_timestamp(),revision=revision+1 where id=prior.id;
    else
      update expense_private.entries set removed_at=clock_timestamp(),changed_at=clock_timestamp(),
        changed_by=actor,revision=revision+1 where id=prior.id;
    end if;
    return prior.id;
  end if;
  if not manager then raise insufficient_privilege; end if;
  posted:=prior.posted_on;
  if operation='approve' and prior.status='pending' then
    next_state:='approved';
    if prior.source='cash' then posted:=business_day; end if;
  elsif operation='reject' and prior.status='pending' then
    next_state:='rejected';
  elsif operation='reimburse' and prior.status='approved' and prior.source='personal' then
    next_state:='reimbursed';
    posted:=business_day;
  elsif operation='void' and prior.status in ('approved','reimbursed') then
    next_state:='void';
    if posted is not null then reversed:=business_day; end if;
  else
    raise check_violation;
  end if;
  update expense_private.entries set status=next_state,posted_on=posted,reversed_on=reversed,
    changed_by=actor,changed_at=clock_timestamp(),revision=revision+1 where id=prior.id;
  return prior.id;
end $$;
revoke all on function public.expense_overview(uuid),public.expense_transition(uuid,text,jsonb)
  from public,anon,service_role;
grant execute on function public.expense_overview(uuid),public.expense_transition(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
