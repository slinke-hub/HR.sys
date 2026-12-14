-- Extend the existing enterprise ATS without inferring approvals or creating accounts.
begin;
create table if not exists public.jobs (
    id uuid primary key default gen_random_uuid(), title varchar(255) not null, description text,
    department_id uuid references public.departments(id),
    status varchar(50) default 'OPEN' check (status in ('OPEN','CLOSED','DRAFT')),
    created_at timestamptz default now()
);
create table if not exists public.candidates (
    id uuid primary key default gen_random_uuid(), job_id uuid references public.jobs(id),
    first_name varchar(100), last_name varchar(100), email varchar(255), phone varchar(50), resume_url text,
    status varchar(50) default 'APPLIED' check (status in ('APPLIED','SCREENING','INTERVIEW','OFFERED','HIRED','REJECTED')),
    created_at timestamptz default now()
);
alter table public.jobs
    add column recruiter_id uuid,
    add column closing_date date,
    add column revision integer not null default 0;
alter table public.candidates
    add column revision integer not null default 0,
    add column interview_at timestamptz,
    add column interview_location varchar(250),
    add column interviewer_id uuid,
    add column rating smallint check (rating between 1 and 5),
    add column assessment text,
    add column evaluated_by uuid,
    add column approval text check (approval in ('PENDING','APPROVED','RETURNED')),
    add column requested_by uuid,
    add column reviewed_by uuid,
    add column review_note text,
    add column rejection_reason text,
    add column hired_at timestamptz,
    add column start_date date,
    add column onboarding text[] not null default '{}';
create index recruitment_owner on public.jobs(recruiter_id);
create index recruitment_applications on public.candidates(job_id,lower(trim(email)));
create index recruitment_interviews on public.candidates(interviewer_id,interview_at);
create table public.recruitment_events (
    id bigint generated always as identity primary key,
    job_id uuid not null references public.jobs(id),
    candidate_id uuid references public.candidates(id),
    actor_id uuid not null,
    action text not null,
    recorded_at timestamptz not null default now()
);
alter table public.recruitment_events enable row level security;
revoke all on public.recruitment_events from public,anon,authenticated;

create function public.recruitment_scope() returns text
language sql stable security definer set search_path = '' as $$
    select case
        when role_name in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR') then 'company'
        when role_name in ('MANAGER','HR MANAGER') and (
            exists (select from public.user_permissions u where u.user_id=v.id and u.allowed_pages::jsonb ? 'ats_beta')
            or exists (select from public.role_permissions r where (upper(r.role)=upper(v.role::text)
                or r.role='DEPT_' || v.department_id::text) and r.allowed_pages::jsonb ? 'ats_beta')
        ) then case when role_name='HR MANAGER' then 'company' else 'own' end
    end from (select id,role,department_id,regexp_replace(upper(trim(role::text)),'[ _-]+',' ','g') role_name
        from public.profiles where id=auth.uid() and is_active is true) v;
$$;

-- Restrictive policies constrain the old broad manager policies. Only the
-- transactional action below can change a stage, review, or checklist.
do $$
declare t text;
begin
    foreach t in array array['jobs','candidates'] loop
        execute format('alter table public.%I enable row level security',t);
        execute format('revoke all on public.%I from public,anon,authenticated',t);
        execute format('grant select on public.%I to authenticated',t);
        execute format('create policy ats_read on public.%I for select to authenticated using (true)',t);
        execute format('create policy ats_insert on public.%I as restrictive for insert to authenticated with check(false)',t);
        execute format('create policy ats_update on public.%I as restrictive for update to authenticated using(false)',t);
        execute format('create policy ats_delete on public.%I as restrictive for delete to authenticated using(false)',t);
    end loop;
end $$;
create policy ats_scope on public.jobs as restrictive for select to authenticated using (
    public.recruitment_scope()='company' or (public.recruitment_scope()='own' and recruiter_id=auth.uid())
);
create policy ats_scope on public.candidates as restrictive for select to authenticated using (
    exists (select from public.jobs j where j.id=candidates.job_id)
);

create function public.recruitment_action(p_action text, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
    actor uuid:=auth.uid();
    scope_name text:=public.recruitment_scope();
    today date:=(now() at time zone 'Asia/Riyadh')::date;
    vacancy public.jobs%rowtype;
    applicant public.candidates%rowtype;
    job_key uuid:=(p_data->>'job_id')::uuid;
    candidate_key uuid:=(p_data->>'id')::uuid;
    expected integer:=(p_data->>'revision')::integer;
    label text:=nullif(btrim(p_data->>'title',E' \t\r\n'),'');
    note text:=nullif(btrim(p_data->>'note',E' \t\r\n'),'');
    address text:=lower(nullif(trim(p_data->>'email'),''));
    given_name text:=nullif(btrim(p_data->>'first_name',E' \t\r\n'),'');
    family_name text:=nullif(btrim(p_data->>'last_name',E' \t\r\n'),'');
    deadline date;
    appointment timestamptz;
    step_key text;
begin
    if actor is null or scope_name is null then raise insufficient_privilege; end if;
    if p_data is null or jsonb_typeof(p_data)<>'object' or p_action is null or length(note)>2000 then
        raise exception 'Invalid details'; end if;
    if p_action in ('create','edit') then
        deadline:=nullif(p_data->>'closing_date','')::date;
        if label is null or length(label)>255 or deadline<today or not isfinite(deadline)
           then raise exception 'Check title and date'; end if;
    end if;
    if p_action='create' then
        if p_data->>'status' is null or p_data->>'status' not in ('DRAFT','OPEN') then raise exception 'Invalid status'; end if;
        insert into public.jobs(title,description,department_id,status,closing_date,recruiter_id)
            values(label,note,nullif(p_data->>'department_id','')::uuid,p_data->>'status',deadline,actor)
            returning id into job_key;
        candidate_key:=null;
    else
        -- Serializes vacancy closure, duplicate email checks and candidate updates.
        select * into vacancy from public.jobs where id=job_key and (scope_name='company' or recruiter_id=actor) for update;
        if not found then raise insufficient_privilege; end if;
        if p_action in ('edit','open','close') then
            candidate_key:=null;
            if expected is distinct from vacancy.revision then raise exception 'Refresh this record'; end if;
            if p_action='edit' then
                update public.jobs set title=label,description=note,closing_date=deadline,
                    department_id=nullif(p_data->>'department_id','')::uuid,revision=revision+1 where id=job_key;
            elsif p_action='open' and vacancy.status in ('CLOSED','DRAFT') and
                    (vacancy.closing_date is null or vacancy.closing_date>=today) then
                update public.jobs set status='OPEN',revision=revision+1 where id=job_key;
            elsif p_action='close' and vacancy.status='OPEN' then
                update public.jobs set status='CLOSED',revision=revision+1 where id=job_key;
            else raise exception 'Invalid vacancy transition'; end if;
        elsif p_action='apply' then
            if vacancy.status is distinct from 'OPEN' or vacancy.closing_date<today or
                given_name is null or family_name is null or address is null or address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
                then raise exception 'Check application'; end if;
            if exists (select from public.candidates where job_id=job_key and lower(trim(email))=address)
                then raise exception 'Duplicate application' using errcode='23505'; end if;
            insert into public.candidates(job_id,first_name,last_name,email,phone,status)
                values(job_key,given_name,family_name,address,nullif(trim(p_data->>'phone'),''),'APPLIED')
                returning id into candidate_key;
        else
            select * into applicant from public.candidates where id=candidate_key and job_id=job_key for update;
            if not found or expected is distinct from applicant.revision then raise exception 'Refresh this record'; end if;
            if p_action not in ('check','reject','return') and vacancy.status is distinct from 'OPEN'
                then raise exception 'Vacancy closed'; end if;
            if p_action='screen' and applicant.status='APPLIED' then
                applicant.status:='SCREENING';
            elsif p_action='schedule' and applicant.status in ('SCREENING','INTERVIEW') and
                    coalesce(applicant.approval,'') not in ('PENDING','APPROVED') then
                appointment:=(p_data->>'interview_at')::timestamptz;
                if appointment is null or not isfinite(appointment) or appointment<=now() or note is null or length(note)>250
                    then raise exception 'Check interview'; end if;
                perform pg_advisory_xact_lock(hashtext(actor::text));
                if exists (select from public.candidates c where c.interviewer_id=actor and c.status='INTERVIEW'
                    and c.id<>candidate_key and c.interview_at>appointment-interval '30 minutes'
                    and c.interview_at<appointment+interval '30 minutes') then raise exception 'Interview conflict'; end if;
                applicant.status:='INTERVIEW';
                applicant.interview_at:=appointment;
                applicant.interview_location:=note;
                applicant.interviewer_id:=actor;
                applicant.rating:=null;
                applicant.assessment:=null;
                applicant.evaluated_by:=null;
                applicant.approval:=null;
                applicant.requested_by:=null;
                applicant.reviewed_by:=null;
                applicant.review_note:=null;
            elsif p_action='evaluate' and applicant.status='INTERVIEW' and applicant.interview_at<=now()
                    and coalesce(applicant.approval,'') not in ('PENDING','APPROVED') then
                applicant.rating:=(p_data->>'rating')::smallint;
                if applicant.rating is null or applicant.rating not between 1 and 5 or note is null then raise exception 'Invalid assessment'; end if;
                applicant.assessment:=note;
                applicant.evaluated_by:=actor;
                applicant.approval:=null;
            elsif p_action='request' and applicant.status='INTERVIEW' and applicant.rating is not null
                    and applicant.approval is null then
                applicant.approval:='PENDING';
                applicant.requested_by:=actor;
                applicant.reviewed_by:=null;
                applicant.review_note:=null;
            elsif p_action in ('approve','return') and applicant.status='INTERVIEW' and applicant.approval='PENDING' then
                if scope_name<>'company' or actor=applicant.requested_by or actor=applicant.evaluated_by
                    then raise insufficient_privilege; end if;
                if p_action='return' and note is null then raise exception 'Explain changes'; end if;
                applicant.approval:=case when p_action='approve' then 'APPROVED' else 'RETURNED' end;
                applicant.review_note:=note;
                applicant.reviewed_by:=actor;
            elsif p_action='offer' and applicant.status='INTERVIEW' and applicant.approval='APPROVED' then
                applicant.status:='OFFERED';
            elsif p_action='hire' and applicant.status='OFFERED' and applicant.approval='APPROVED' then
                deadline:=(p_data->>'start_date')::date;
                if deadline is null or not isfinite(deadline) then raise exception 'Start date required'; end if;
                applicant.status:='HIRED';
                applicant.start_date:=deadline;
                applicant.hired_at:=now();
            elsif p_action='reject' and applicant.status in ('APPLIED','SCREENING','INTERVIEW','OFFERED') and note is not null then
                applicant.status:='REJECTED';
                applicant.rejection_reason:=note;
            elsif p_action='check' and applicant.status='HIRED' then
                step_key:=p_data->>'step';
                if step_key is null or step_key not in ('account','contract','documents','equipment','orientation')
                    or jsonb_typeof(p_data->'done') is distinct from 'boolean' then raise exception 'Invalid step'; end if;
                applicant.onboarding:=array_remove(applicant.onboarding,step_key);
                if (p_data->>'done')::boolean then applicant.onboarding:=array_append(applicant.onboarding,step_key); end if;
            else raise exception 'Invalid candidate transition'; end if;

            update public.candidates set status=applicant.status,interview_at=applicant.interview_at,
                interview_location=applicant.interview_location,interviewer_id=applicant.interviewer_id,
                rating=applicant.rating,assessment=applicant.assessment,evaluated_by=applicant.evaluated_by,
                approval=applicant.approval,requested_by=applicant.requested_by,reviewed_by=applicant.reviewed_by,
                review_note=applicant.review_note,rejection_reason=applicant.rejection_reason,
                hired_at=applicant.hired_at,start_date=applicant.start_date,onboarding=applicant.onboarding,
                revision=revision+1 where id=candidate_key;
        end if;
    end if;
    insert into public.recruitment_events(job_id,candidate_id,actor_id,action)
        values(job_key,candidate_key,actor,case when p_action='check' then 'check/' || step_key || '/' || (p_data->>'done') else p_action end);
    return coalesce(candidate_key,job_key);
end $$;
revoke execute on function public.recruitment_scope(),public.recruitment_action(text,jsonb) from public,anon;
grant execute on function public.recruitment_scope(),public.recruitment_action(text,jsonb) to authenticated;
commit;
