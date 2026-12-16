-- Unreleased payroll belongs to the signed-in payroll manager. No direct
-- table access or client-supplied owner. The reviewed release RPC is unchanged.
begin;
set local lock_timeout='5s';
create schema payroll_private;
revoke all on schema payroll_private from public,anon,authenticated;
create table payroll_private.monthly_drafts (
    owner_id uuid not null references auth.users(id) on delete cascade,
    period text not null,
    revision uuid not null default gen_random_uuid(),
    items jsonb not null,
    primary key(owner_id,period)
);
alter table payroll_private.monthly_drafts enable row level security;
revoke all on payroll_private.monthly_drafts from public,anon,authenticated;

create function public.payroll_draft(p_month text,p_action text,p_revision uuid,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    actor uuid:=auth.uid();
    saved payroll_private.monthly_drafts;
    roster jsonb;
    released_count int;
begin
    if actor is null or not public.payroll_manager_allowed() then raise insufficient_privilege; end if;
    if p_month is null or p_month !~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' or p_action is null
       or p_action not in ('load','save','release') then raise check_violation; end if;

    -- Serialize even the first save when no row exists to lock yet.
    perform pg_advisory_xact_lock(61929,hashtext(actor::text||p_month));
    select * into saved from payroll_private.monthly_drafts where owner_id=actor and period=p_month;
    if p_action='load' then
        return jsonb_build_object('revision',saved.revision,'items',coalesce(saved.items,'[]'::jsonb));
    end if;
    if p_revision is distinct from saved.revision then raise exception 'DRAFT_CHANGED'; end if;
    if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>1000
       or octet_length(p_items::text)>4194304 then raise check_violation; end if;

    if p_action='release' then
        -- The original release rechecks authorization, roster, loan carry and
        -- calculated amounts. Clear only the published rows, in the same transaction.
        released_count:=public.release_reviewed_payslips(p_month,p_items);
        if saved.revision is not null then
            update payroll_private.monthly_drafts set revision=gen_random_uuid(),
              items=coalesce((select jsonb_agg(x) from jsonb_array_elements(saved.items) x
                where not exists(select from jsonb_array_elements(p_items) r
                  where r->>'employee_id'=x->>'employee_id')),'[]'::jsonb)
              where owner_id=actor and period=p_month;
        end if;
        return jsonb_build_object('released',released_count);
    end if;

    -- Drafts allow unfinished values. Do not persist calculated totals, names
    -- or other roster fields. The editor joins to the current roster on resume.
    roster:=public.payroll_review_inputs(p_month);
    if (select count(distinct x->>'employee_id') from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items)
       or exists(select from jsonb_array_elements(p_items) x where
          not exists(select from jsonb_array_elements(roster) p where p->>'employee_id'=x->>'employee_id'
            and not (p->>'released')::boolean and not (p->>'future_release')::boolean)
          or jsonb_typeof(x->'selected') is distinct from 'boolean'
          or exists(select from jsonb_each(x) v where v.key not in
              ('employee_id','selected','days','base_salary','previous_loan','new_loan','loan_deduction',
               'bonus','deductions','modad','payment_method','payroll_note')
            or jsonb_typeof(v.value) not in ('number','string','boolean')
            or length(x->>v.key)>case when v.key='payroll_note' then 500 else 64 end))
       then raise exception 'CHECK_DRAFT'; end if;
    insert into payroll_private.monthly_drafts(owner_id,period,items) values(actor,p_month,p_items)
      on conflict(owner_id,period) do update set items=excluded.items,revision=gen_random_uuid()
      returning * into saved;
    return jsonb_build_object('revision',saved.revision);
end $$;
revoke all on function public.payroll_draft(text,text,uuid,jsonb) from public,anon;
grant execute on function public.payroll_draft(text,text,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
