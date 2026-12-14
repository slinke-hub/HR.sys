-- Preserve the existing goal and enterprise records. No ratings or KPI targets are
-- inferred for historical data. Existing task policies continue to apply.
begin;

create table if not exists public.performance_goals (
    id uuid primary key default gen_random_uuid(),
    employee_id uuid not null references auth.users(id),
    title varchar(255) not null, description text, due_date date not null,
    status varchar(20) default 'ACTIVE' check (status in ('ACTIVE','COMPLETED','OVERDUE')),
    rating integer check (rating between 1 and 5), created_at timestamptz default now()
);
create table if not exists public.performance_reviews (
    id uuid primary key default gen_random_uuid(),
    employee_id uuid not null references auth.users(id), reviewer_id uuid not null references auth.users(id),
    review_period varchar(50), rating integer check (rating between 1 and 5), comments text,
    status varchar(50) default 'DRAFT' check (status in ('DRAFT','PUBLISHED','ACKNOWLEDGED')),
    created_at timestamptz default now()
);
create table if not exists public.training_courses (
    id uuid primary key default gen_random_uuid(), title varchar(255) not null, description text,
    is_mandatory boolean default false, created_at timestamptz default now()
);
create table if not exists public.employee_training (
    id uuid primary key default gen_random_uuid(),
    employee_id uuid not null references auth.users(id), course_id uuid references public.training_courses(id),
    status varchar(50) default 'ENROLLED' check (status in ('ENROLLED','IN_PROGRESS','COMPLETED')),
    completion_date date, created_at timestamptz default now()
);

alter table public.performance_goals
    add column target_value numeric(14,2) check (target_value>0),
    add column current_value numeric(14,2) check (current_value>=0),
    add column metric_unit varchar(30),
    add column assigned_by uuid,
    add column revision integer not null default 0;
alter table public.performance_reviews
    add column employee_feedback text,
    add column published_at timestamptz,
    add column acknowledged_at timestamptz,
    add column revision integer not null default 0;
alter table public.employee_training
    add column activity_title varchar(255),
    add column learning_plan text,
    add column required_training boolean,
    add column due_date date,
    add column assigned_by uuid,
    add column revision integer not null default 0;

create index performance_goals_owner on public.performance_goals(employee_id,due_date);
create index performance_reviews_owner on public.performance_reviews(employee_id,review_period);
create index employee_training_owner on public.employee_training(employee_id,due_date);

-- Every module keeps its own page grant. An active manager or supervisor can
-- manage direct reports only. Personal actions are checked separately below.
create function public.performance_access(p_employee uuid, p_page text) returns boolean
language sql stable security definer set search_path = '' as $$
    select p_page in ('performance','appraisals_beta','lms_beta') and exists (
        select from public.profiles viewer join public.profiles employee on employee.id=p_employee
        where viewer.id=auth.uid() and viewer.is_active is true and employee.is_active is true
        and (
            regexp_replace(upper(trim(viewer.role::text)), '[ _-]+',' ','g')
                in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR')
            or (
                (employee.id=viewer.id or (employee.manager_id=viewer.id and upper(viewer.role::text) in ('MANAGER','SUPERVISOR')))
                and (exists (select from public.user_permissions u where u.user_id=viewer.id and u.allowed_pages::jsonb ? p_page)
                  or exists (select from public.role_permissions r where (upper(r.role)=upper(viewer.role::text)
                       or r.role='DEPT_' || viewer.department_id::text) and r.allowed_pages::jsonb ? p_page))
            )
        )
    );
$$;

-- Do not inherit legacy employee write access or draft visibility from permissive policies.
do $$
declare
    t text;
    page text;
    extra text;
begin
    for t,page in select * from (values ('performance_goals','performance'),
        ('performance_reviews','appraisals_beta'),('employee_training','lms_beta')) as areas(tbl,grant_name)
    loop
        execute format('alter table public.%I enable row level security',t);
        execute format('revoke all on public.%I from public,anon,authenticated',t);
        execute format('grant select on public.%I to authenticated',t);
        extra := case when t='performance_reviews' then
            ' and (status in (''PUBLISHED'',''ACKNOWLEDGED'') or (status=''DRAFT'' and reviewer_id=auth.uid() and employee_id<>auth.uid()))'
            else '' end;
        execute format('create policy performance_visible on public.%I for select to authenticated using (true)',t);
        execute format('create policy performance_scope on public.%I as restrictive for select to authenticated
            using (public.performance_access(employee_id,%L)%s)',t,page,extra);
        execute format('create policy block_insert on public.%I as restrictive for insert to authenticated with check (false)',t);
        execute format('create policy block_update on public.%I as restrictive for update to authenticated using (false)',t);
        execute format('create policy block_delete on public.%I as restrictive for delete to authenticated using (false)',t);
    end loop;
end $$;
alter table public.training_courses enable row level security;
revoke all on public.training_courses from public,anon;
grant select on public.training_courses to authenticated;
create policy course_catalog_read on public.training_courses for select to authenticated
    using (public.performance_access(auth.uid(),'lms_beta'));

create function public.record_performance_action(p_action text,p_employee uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
    actor uuid := auth.uid();
    page text;
    result uuid;
    today date := (now() at time zone 'Asia/Riyadh')::date;
    goal_title text := nullif(btrim(p_data->>'title'),'');
    body text := nullif(btrim(p_data->>'notes', E' \t\r\n'),'');
    amount numeric;
    unit text;
    cycle text;
    stars integer;
    deadline date;
begin
    page := case
        when p_action in ('goal','progress') then 'performance'
        when p_action in ('draft','publish','acknowledge') then 'appraisals_beta'
        when p_action in ('assign','start','complete') then 'lms_beta' end;
    if actor is null or page is null or public.performance_access(p_employee,page) is not true
       or (p_action in ('draft','publish') and actor=p_employee)
       or (p_action in ('acknowledge','start','complete') and actor<>p_employee)
       or (p_action='assign' and actor=p_employee)
    then raise insufficient_privilege; end if;
    if p_data is null or jsonb_typeof(p_data)<>'object' or length(body)>2000 then
        raise exception 'Invalid details'; end if;

    if p_action in ('goal','assign') then
        deadline := (p_data->>'due')::date;
        if goal_title is null or length(goal_title)>255 or deadline is null or not isfinite(deadline)
           or deadline<today then raise exception 'Check title and deadline'; end if;
    end if;
    if p_action in ('goal','progress') then
        amount := (p_data->>'value')::numeric;
        if amount is null or amount < 0 or amount > 999999999999.99 or amount<>round(amount,2)
            then raise exception 'Invalid metric'; end if;
    end if;

    if p_action='goal' then
        unit := nullif(btrim(p_data->>'unit'),'');
        if amount=0 or unit is null or length(unit)>30 then raise exception 'Invalid goal'; end if;
        insert into public.performance_goals(employee_id,title,description,due_date,assigned_by,
            target_value,current_value,metric_unit,status)
            values(p_employee,goal_title,body,deadline,actor,amount,0,unit,'ACTIVE') returning id into result;
    elsif p_action='progress' then
        update public.performance_goals set current_value=amount, revision=revision+1,
            status=case when amount>=target_value then 'COMPLETED' else 'ACTIVE' end
            where id=(p_data->>'id')::uuid and employee_id=p_employee and revision=(p_data->>'revision')::integer
            and target_value is not null returning id into result;
    elsif p_action='assign' then
        insert into public.employee_training(employee_id,activity_title,learning_plan,required_training,due_date,assigned_by,status)
            values(p_employee,goal_title,body,coalesce((p_data->>'required')::boolean,false),deadline,actor,'ENROLLED')
            returning id into result;
    elsif p_action in ('start','complete') then
        update public.employee_training set status=case when p_action='start' then 'IN_PROGRESS' else 'COMPLETED' end,
            completion_date=case when p_action='complete' then today end, revision=revision+1
            where id=(p_data->>'id')::uuid and employee_id=actor and revision=(p_data->>'revision')::integer
            and status=case when p_action='start' then 'ENROLLED' else 'IN_PROGRESS' end returning id into result;
    elsif p_action='acknowledge' then
        update public.performance_reviews set employee_feedback=body, acknowledged_at=now(),
            status='ACKNOWLEDGED',revision=revision+1 where employee_id=actor and status='PUBLISHED'
            and id=(p_data->>'id')::uuid and revision=(p_data->>'revision')::integer returning id into result;
    else
        stars := (p_data->>'rating')::integer;
        cycle := nullif(btrim(p_data->>'period'),'');
        if body is null or stars is null or stars not between 1 and 5 or cycle is null or length(cycle)>50
            then raise exception 'Review needs a rating, period and comments'; end if;
        perform pg_advisory_xact_lock(hashtext(p_employee::text),hashtext(lower(cycle)));
        if exists (select from public.performance_reviews where employee_id=p_employee and reviewer_id=actor
            and lower(trim(review_period))=lower(cycle) and id is distinct from (p_data->>'id')::uuid)
            then raise exception 'Review already exists'; end if;
        if p_data->>'id' is null then
            if p_action <> 'draft' then raise exception 'Save a draft before publication'; end if;
            insert into public.performance_reviews(employee_id,reviewer_id,review_period,rating,comments,status)
                values(p_employee,actor,cycle,stars,body,'DRAFT') returning id into result;
        else
            update public.performance_reviews set review_period=cycle,comments=body,rating=stars,revision=revision+1,
                status=case when p_action='draft' then 'DRAFT' else 'PUBLISHED' end,
                published_at=case when p_action='publish' then now() end
                where employee_id=p_employee and reviewer_id=actor and status='DRAFT'
                and id=(p_data->>'id')::uuid and revision=(p_data->>'revision')::integer
                and (nullif(trim(review_period),'') is null or trim(review_period)=cycle) returning id into result;
        end if;
    end if;
    if result is null then raise exception 'Record unavailable or stale'; end if;
    return result;
end $$;
revoke execute on function public.performance_access(uuid,text),public.record_performance_action(text,uuid,jsonb)
    from public,anon;
grant execute on function public.performance_access(uuid,text),public.record_performance_action(text,uuid,jsonb)
    to authenticated;
commit;
