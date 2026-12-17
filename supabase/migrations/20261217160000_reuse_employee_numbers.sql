-- The directory code is reusable. Relationships and access stay with the UUID.
begin;
set local lock_timeout = '5s';
alter table public.profiles
  alter column emp_index drop default,
  alter column emp_index drop not null,
  add constraint profile_number_required check (emp_index is not null or is_active is false);
alter table employee_removal.accounts
  add column former_index bigint,
  add column former_code text;

-- Retain both identifiers privately. Ordinary deactivation never releases a number.
create function employee_removal.release_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select emp_index, employee_id into strict new.former_index, new.former_code
  from public.profiles where id=new.employee_id and is_active is false for update;
  update public.profiles set emp_index=null, employee_id=null where id=new.employee_id;
  return new;
end $$;
revoke all on function employee_removal.release_number() from public, anon, authenticated, service_role;
create trigger archive_directory_number before insert on employee_removal.accounts
  for each row execute function employee_removal.release_number();

update employee_removal.accounts a set former_index=p.emp_index, former_code=p.employee_id
from public.profiles p where a.employee_id=p.id and p.is_active is false;
update public.profiles p set emp_index=null, employee_id=null
from employee_removal.accounts a where a.employee_id=p.id and p.is_active is false
  and a.former_index=p.emp_index;

-- Both omitted and explicitly null indices arrive here. Serialize with payroll_add_people
-- so an import cannot claim the same alias while an account is being created.
create or replace function public.assign_profile_employee_number() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  requested bigint := new.emp_index;
  candidate bigint;
begin
  perform pg_advisory_xact_lock(hashtext('profiles_emp_index_assignment'));
  perform pg_advisory_xact_lock(61928,0);
  -- These codes have special access, workflow routing or cash responsibilities.
  with occupied(n) as (
    select unnest(array[1,2,3,4,5,6,7,8,9,20,22,23,25]::bigint[])
    union select emp_index from public.profiles where emp_index>0
    union select substring(upper(trim(employee_id)) from '^MQ-0*([1-9][0-9]{0,9})$')::bigint
          from public.profiles where employee_id is not null
    union select substring(source_code from '^MQ-0*([1-9][0-9]{0,9})$')::bigint
          from payroll_private.people where source_code is not null
  ), possible(n) as (
    select requested where requested is not null
    union all select n+1 from occupied where requested is null and n is not null
    union all select 1 where requested is null
  )
  select min(p.n) into candidate from possible p where p.n between 1 and 2147483647
    and not exists (select from occupied o where o.n=p.n);
  if candidate is null then
    raise exception 'Employee number unavailable or reserved' using errcode='23505';
  end if;
  new.emp_index := candidate;
  return new;
end $$;
revoke all on function public.assign_profile_employee_number() from public, anon, authenticated, service_role;
commit;
