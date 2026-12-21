-- Keep the existing administrator-only rejected leave path separate.
begin;
set local lock_timeout='5s';

create function public.return_approved_employee_request(
    p_source_table text, p_source_id uuid, p_completed_at timestamptz
) returns jsonb language plpgsql security definer set search_path='' as $return$
declare
    actor uuid := auth.uid();
    w public.request_approval_workflows%rowtype;
    first_step int;
    snapshot jsonb;
    admin_access boolean;
    manager_access boolean;
    changed int;
begin
    if actor is null or p_source_table is null or p_source_table not in ('requests','leave_requests')
       or p_completed_at is null or public.is_mq20_profile(actor) then
        raise insufficient_privilege using message='Approval cannot be restarted';
    end if;

    -- Do not extend older employee-number overrides to these new operations.
    select upper(replace(p.role,'_',' ')) in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR')
        or upper(trim(regexp_replace(coalesce(p.job_title,''),'[_-]+',' ','g'))) in
            ('GM','GENERAL MANAGER','CEO','CHIEF EXECUTIVE','CHIEF EXECUTIVE OFFICER'),
        p.role='MANAGER' and (
            select coalesce(bool_or(g.allowed_pages ? 'requests'),false)
               and not coalesce(bool_or(coalesce(g.disabled_features,'[]') ? 'request_approval'
                   or coalesce(g.disabled_pages,'[]') ? 'requests'),false)
            from (
                select allowed_pages,disabled_features,disabled_pages from public.user_permissions where user_id=actor
                union all
                select allowed_pages,disabled_features,disabled_pages from public.role_permissions
                    where role in (p.role,'DEPT_'||p.department_id)
            ) g
        )
    into admin_access,manager_access
    from public.profiles p where p.id=actor and p.is_active is true;
    if admin_access is not true and manager_access is not true then
        raise insufficient_privilege using message='Approval cannot be restarted';
    end if;

    -- Same lock order as decide_request_approval. Match the approval the reviewer saw.
    select * into w from public.request_approval_workflows f
    where f.source_table=p_source_table and f.source_id=p_source_id
      and (admin_access or (manager_access and f.employee_id<>actor
        and public.is_department_manager_for(actor,f.employee_id)
        and exists(select from public.request_approval_steps s where s.workflow_id=f.id and s.approver_id=actor)))
    for update;
    if not found then raise insufficient_privilege using message='Approval cannot be restarted'; end if;
    if w.status is distinct from 'APPROVED' or w.archived_at is not null or w.completed_at is distinct from p_completed_at then
        raise exception 'Approval changed. Refresh the request.';
    end if;

    perform 1 from public.request_approval_steps where workflow_id=w.id order by step_order for update;
    select min(s.step_order),jsonb_agg(to_jsonb(s) order by s.step_order)
    into first_step,snapshot from public.request_approval_steps s where s.workflow_id=w.id;
    if first_step is null or exists(
        select from public.request_approval_steps s left join public.profiles p on p.id=s.approver_id
        where s.workflow_id=w.id and (s.status is distinct from 'APPROVED' or p.is_active is not true or s.approver_id=w.employee_id)
    ) then raise exception 'Check the approval steps and assigned reviewers.'; end if;

    execute format('update public.%I set status=''PENDING'' where id=$1 and employee_id=$2
        and upper(status)=''APPROVED'' and is_archived is not true and archived_at is null',p_source_table)
        using p_source_id,w.employee_id;
    get diagnostics changed = row_count;
    if changed<>1 then raise exception 'Request changed. Refresh the request.'; end if;

    insert into public.employee_request_approval_cycles(source_table,source_id,prior_status,prior_workflow,prior_steps,changed_by)
    values(p_source_table,p_source_id,w.status,to_jsonb(w),snapshot,actor);
    update public.request_approval_steps
        set status='PENDING',decision_note=null,decided_at=null,decided_by=null where workflow_id=w.id;
    update public.request_approval_workflows
        set status='PENDING',current_step=first_step,completed_at=null,rejected_by=null,rejection_reason=null where id=w.id;
    return jsonb_build_object('status','PENDING','current_step',first_step);
end $return$;
revoke all on function public.return_approved_employee_request(text,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.return_approved_employee_request(text,uuid,timestamptz) to authenticated;

notify pgrst,'reload schema';
commit;
