-- Only publish a change token to each affected viewer. Financial data and
-- receipts remain behind the existing authorized, private ledger functions.
begin;
set local lock_timeout='5s';
lock table expense_private.entries in share row exclusive mode;
create table public.expense_refresh (
  viewer uuid primary key,
  change_token uuid not null default gen_random_uuid()
);
alter table public.expense_refresh enable row level security;
revoke all on public.expense_refresh from public,anon,authenticated,service_role;
grant select on public.expense_refresh to authenticated;
create policy own_expense_refresh on public.expense_refresh for select to authenticated
  using (viewer=(select auth.uid()));
alter publication supabase_realtime add table public.expense_refresh;

-- Reservations come from the current pending row, never from a second debit.
-- Approval moves the same amount from reserved to spent in one transaction.
create function expense_private.cash_totals() returns table(handed numeric,spent numeric,reserved numeric,available numeric,severity integer)
language sql stable set search_path='' as $$
  with totals as (
    select coalesce(sum(amount) filter(where kind='funds' and posted_on is not null),0) h,
      coalesce(sum(amount) filter(where kind='invoice' and posted_on is not null),0) s,
      coalesce(sum(amount) filter(where kind='invoice' and source='cash' and status='pending'),0) r
    from expense_private.entries where removed_at is null and reversed_on is null
  )
  select h,s,r,h-s-r,case when h=0 and s+r=0 then 0
    when (h-s-r)*10<h then 2 when (h-s-r)*10<h*3 then 1 else 0 end
  from totals
$$;
revoke all on function expense_private.cash_totals() from public,anon,authenticated,service_role;

create table expense_private.alert_state (
  singleton boolean primary key check(singleton),
  severity integer not null
);
alter table expense_private.alert_state enable row level security;
revoke all on expense_private.alert_state from public,anon,authenticated,service_role;
insert into expense_private.alert_state select true,severity from expense_private.cash_totals();

create function expense_private.refresh_viewers() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  controller_id uuid;
  previous_level integer;
  next_level integer;
begin
  -- Serialize the threshold comparison before reading the committed ledger.
  select severity into strict previous_level from expense_private.alert_state where singleton for update;
  select severity into strict next_level from expense_private.cash_totals();
  select c.account into controller_id from expense_private.controller c join public.profiles p
    on p.id=c.account and p.is_active and p.emp_index=4;
  insert into public.expense_refresh(viewer)
    select distinct u from unnest(array[controller_id,new.owner_id]) u where u is not null
    on conflict(viewer) do update set change_token=gen_random_uuid();
  if next_level<>previous_level then
    update expense_private.alert_state set severity=next_level where singleton;
    if next_level>previous_level and controller_id is not null then
      -- Mark as already handled by the push dispatcher. Inbox only, no amounts.
      insert into public.notifications(user_id,message,event_type,action_url,push_sent_at)
      values(controller_id,case when next_level=2 then
        'Available company cash is below 10%. Review Expenses. · المتاح من عهدة الشركة أقل من ١٠٪.'
        else 'Available company cash is below 30%. Review Expenses. · المتاح من عهدة الشركة أقل من ٣٠٪.' end,
        'expense_cash_low','/?view=expenses',clock_timestamp());
    end if;
  end if;
  return new;
end $$;
revoke all on function expense_private.refresh_viewers() from public,anon,authenticated,service_role;
create trigger expense_live_update after insert or update on expense_private.entries
  for each row execute function expense_private.refresh_viewers();
notify pgrst, 'reload schema';
commit;
