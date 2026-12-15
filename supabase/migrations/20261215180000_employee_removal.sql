-- Keep the profile and all historical references. No cascading employee deletes.
begin;
set local lock_timeout = '4s';
create schema if not exists employee_removal;
revoke all on schema employee_removal from public, anon, authenticated, service_role;
create table if not exists employee_removal.accounts (
  employee_id uuid primary key references public.profiles(id),
  removed_by uuid not null references public.profiles(id),
  removed_at timestamptz not null default now(),
  tasks integer not null, deals integer not null, contracts integer not null,
  check (employee_id <> removed_by)
);
alter table employee_removal.accounts enable row level security;
revoke all on employee_removal.accounts from public, anon, authenticated, service_role;

-- Match the management audience of admin_employee_handoff. Removal itself requires ADMIN.
create or replace function employee_removal.manager_role()
returns text language sql security definer set search_path = '' as $$
  select a.role from public.profiles a where a.id=auth.uid() and a.is_active
    and upper(trim(a.role)) in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','ROLE_SYSTEM_ADMIN','SYSTEM_ADMIN')
    and not exists (
      select 1 from unnest(array[a.job_title,to_jsonb(a)->>'job_title_ar',to_jsonb(a)->>'job_title_en']) title
      where upper(trim(regexp_replace(title,'[_ -]+',' ','g'))) in
        ('GM','GENERAL MANAGER','CEO','CHIEF EXECUTIVE','CHIEF EXECUTIVE OFFICER',
         'GENERAL MANAGER (GM)','CHIEF EXECUTIVE OFFICER (CEO)','المدير العام','الرئيس التنفيذي')
    ) for share
$$;

create or replace function public.admin_removed_employee_ids()
returns uuid[] language plpgsql security definer set search_path = '' as $$
begin
  if employee_removal.manager_role() is null then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  return array(select employee_id from employee_removal.accounts);
end $$;

-- Stale clients and existing profile edit flows must not unlock a removed account.
create or replace function employee_removal.prevent_reactivation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from employee_removal.accounts where employee_id=new.id) then
    raise exception 'Account has been removed' using errcode='23514';
  end if;
  return new;
end $$;
create or replace trigger prevent_removed_employee_reactivation after update on public.profiles
  for each row when (old.is_active is false and new.is_active is distinct from false)
  execute function employee_removal.prevent_reactivation();

create or replace function public.admin_remove_employee(
  p_employee uuid, p_snapshot text default null, p_tasks_to uuid default null, p_deals_to uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid:=auth.uid(); person public.profiles%rowtype; account_email text;
  work jsonb; version text; contract_version text; total integer; archived integer;
begin
  if actor is null or actor=p_employee or employee_removal.manager_role() is distinct from 'ADMIN' then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  select * into person from public.profiles where id=p_employee for update;
  if not found or exists(select from employee_removal.accounts where employee_id=p_employee) then
    raise exception 'Account no longer available' using errcode='P0002';
  end if;
  select email into account_email from auth.users where id=p_employee for update;
  if account_email is null then raise exception 'Account unavailable' using errcode='P0002'; end if;

  if person.is_active is false then
    -- Legacy inactive accounts cannot use the active-only reassignment workflow.
    if exists (select from public.tasks t where public.handoff_open_task(t.status,t.archived_at)
               and (p_employee=t.assignee_id or p_employee=any(t.assignee_ids)))
       or exists (select from public.crm_deals d where public.handoff_open_deal(d.stage)
               and (p_employee=d.assigned_to or p_employee=any(d.assignee_ids))) then
      raise exception 'Reassign outstanding work first' using errcode='P1004';
    end if;
    work:=jsonb_build_object('name',person.full_name,'ar',person.display_name_ar,'number',person.emp_index,
                              'tasks',0,'deals',0,'candidates','[]'::jsonb);
  else
    work:=public.admin_employee_handoff(p_employee);
  end if;
  select count(*),string_agg(id::text||'/'||v,',' order by id) into total,contract_version
    from (select id,xmin::text v from public.contracts
      where employee_id=p_employee and is_archived is not true order by id for update) locked;
  version:=md5(jsonb_build_array(actor,p_employee,person.is_active,person.full_name,person.display_name_ar,
                person.emp_index,work->>'snapshot',contract_version)::text);
  if p_snapshot is null then
    return work || jsonb_build_object('contracts',total,'snapshot',version);
  end if;
  if p_snapshot<>version then raise exception 'Review again' using errcode='P1001'; end if;
  if person.is_active is distinct from false then
    perform public.admin_employee_handoff(p_employee,work->>'snapshot',p_tasks_to,p_deals_to);
  end if;
  perform public.admin_set_user_lock(p_employee,true);
  update auth.users set banned_until=greatest(banned_until,now()+interval '100 years') where id=p_employee;
  if not found then raise exception 'Cannot lock account'; end if;
  update public.contracts set is_archived=true,archived_at=now(),archived_by=actor,
    former_employee_name=coalesce(former_employee_name,person.full_name),
    former_employee_email=coalesce(former_employee_email,account_email),
    former_employee_number=coalesce(former_employee_number,person.emp_index::text),
    employee_id=null,updated_at=now()
    where employee_id=p_employee and is_archived is not true;
  get diagnostics archived=row_count;
  if archived<>total then raise exception 'Contract archival failed'; end if;
  update public.departments set head_id=null where head_id=p_employee;
  insert into employee_removal.accounts(employee_id,removed_by,tasks,deals,contracts)
    values(p_employee,actor,(work->>'tasks')::integer,(work->>'deals')::integer,archived);
  return jsonb_build_object('removed',true,'archived_contracts',archived);
end $$;

-- Older clients must review the new consequences before making any changes.
create or replace function public.archive_and_delete_employee(target_user_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select jsonb_build_object('success',false,'error_message','Refresh SYS.HR to review account removal.')
$$;
revoke all on function employee_removal.manager_role(), employee_removal.prevent_reactivation(),
  public.admin_removed_employee_ids(), public.admin_remove_employee(uuid,text,uuid,uuid),
  public.archive_and_delete_employee(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_removed_employee_ids(), public.admin_remove_employee(uuid,text,uuid,uuid),
  public.archive_and_delete_employee(uuid) to authenticated;
commit;
