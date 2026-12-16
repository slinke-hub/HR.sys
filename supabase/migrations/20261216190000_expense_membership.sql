-- Keep the actual account roster in the private database. Only the existing
-- pinned controller is carried forward automatically. Provision other approved
-- members from verified profiles in this transaction before commit.
begin;
set local lock_timeout='5s';
lock table expense_private.entries in share row exclusive mode;
alter table expense_private.controller rename to members;
alter table expense_private.members
  add column employee_no integer not null default 4,
  add column full_access boolean not null default true,
  add column requires_admin boolean not null default false;
alter table expense_private.members
  alter column employee_no drop default,
  alter column full_access drop default;
revoke all on expense_private.members from public,anon,authenticated,service_role;

-- An account number alone, a new administrator or a generic page grant
-- cannot inherit another person's ledger access.
create view expense_private.active_members with (security_invoker=true) as
  select m.account,m.employee_no,m.full_access
  from expense_private.members m join public.profiles p
    on p.id=m.account and p.emp_index=m.employee_no
  where p.is_active and (not m.requires_admin or upper(btrim(p.role))='ADMIN');
revoke all on expense_private.active_members from public,anon,authenticated,service_role;

create or replace function expense_private.scope(actor uuid) returns boolean
language plpgsql stable set search_path='' as $$
declare manager boolean;
begin
  select m.full_access into manager from expense_private.active_members m
    where m.account=auth.uid() and m.account=actor;
  if not found then raise insufficient_privilege; end if;
  return manager;
end $$;
revoke all on function expense_private.scope(uuid) from public,anon,authenticated,service_role;

-- A single self-only boolean for navigation. Financial RPCs still enforce
-- scope independently on every read, attachment request and transition.
create function public.can_open_expenses() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from expense_private.active_members where account=auth.uid())
$$;
revoke all on function public.can_open_expenses() from public,anon,authenticated,service_role;
grant execute on function public.can_open_expenses() to authenticated;

create or replace function expense_private.refresh_viewers() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous_level integer; next_level integer;
begin
  select severity into strict previous_level from expense_private.alert_state where singleton for update;
  select severity into strict next_level from expense_private.cash_totals();
  insert into public.expense_refresh(viewer)
    select account from expense_private.active_members
    where full_access or account=new.owner_id
    order by account
    on conflict(viewer) do update set change_token=gen_random_uuid();
  if next_level<>previous_level then
    update expense_private.alert_state set severity=next_level where singleton;
    if next_level>previous_level then
      insert into public.notifications(user_id,message,event_type,action_url,push_sent_at)
        select account,case when next_level=2 then
          'Available company cash is below 10%. Review Expenses. · المتاح من عهدة الشركة أقل من ١٠٪.'
          else 'Available company cash is below 30%. Review Expenses. · المتاح من عهدة الشركة أقل من ٣٠٪.' end,
          'expense_cash_low','/?view=expenses',clock_timestamp()
        from expense_private.active_members where full_access;
    end if;
  end if;
  return new;
end $$;
revoke all on function expense_private.refresh_viewers() from public,anon,authenticated,service_role;
notify pgrst, 'reload schema';
commit;
