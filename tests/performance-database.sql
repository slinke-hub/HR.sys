-- Use only in a new disposable loopback PostgreSQL cluster.
\set ON_ERROR_STOP on
do $$begin if current_user <> 'performance_fixture' or inet_server_addr() is distinct from '127.0.0.1'::inet then raise exception 'Fixture required'; end if; end$$;
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key);
create table profiles(id uuid primary key,role text,department_id uuid,manager_id uuid,is_active boolean default true);
create table role_permissions(role text,allowed_pages jsonb);
create table user_permissions(user_id uuid,allowed_pages jsonb);
insert into profiles(id,role,manager_id) values
 ('00000000-0000-0000-0000-000000000001','ADMIN',null),
 ('00000000-0000-0000-0000-000000000002','MANAGER',null),
 ('00000000-0000-0000-0000-000000000003','EMPLOYEE','00000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000004','EMPLOYEE',null);
insert into auth.users select id from profiles;
insert into role_permissions values ('EMPLOYEE','["performance","lms_beta","appraisals_beta"]'),('MANAGER','["performance","lms_beta","appraisals_beta"]');
-- Exercise an older permissive review table and an existing employee goal.
create table performance_reviews(id uuid primary key default gen_random_uuid(),employee_id uuid,reviewer_id uuid,
    review_period varchar(50),rating integer,comments text,status varchar(50),created_at timestamptz default now());
grant all on performance_reviews to authenticated;
create policy legacy on performance_reviews for all to authenticated using(true) with check(true);
create table performance_goals(id uuid primary key default gen_random_uuid(),employee_id uuid,title varchar(255),
    description text,due_date date,status varchar(20),rating integer,created_at timestamptz default now());
insert into performance_goals(employee_id,title,due_date,status) select id,'Existing',current_date,'COMPLETED' from profiles;
\ir ../supabase/migrations/20261214190000_performance_development.sql

set role authenticated;
set test.actor='00000000-0000-0000-0000-000000000002';
do $$
declare
    target uuid:='00000000-0000-0000-0000-000000000003';
    goal jsonb:=jsonb_build_object('title','Cases','due',current_date+30,'unit','cases','value',12);
begin
    assert (select count(*) from performance_goals)=2;
    assert (select count(*) from performance_goals where target_value is null)=2;
    begin perform record_performance_action('goal','00000000-0000-0000-0000-000000000004',goal);
        raise exception 'outside team'; exception when insufficient_privilege then null; end;
    begin perform record_performance_action('draft',auth.uid(),'{}'); raise exception 'self review'; exception when insufficient_privilege then null; end;
    begin perform record_performance_action('goal',target,goal || '{"value":0}'::jsonb);
        raise exception 'zero target accepted'; exception when raise_exception then if sqlerrm<>'Invalid goal' then raise; end if; end;
    perform record_performance_action('goal',target,goal);
    perform record_performance_action('assign',target,goal || '{"required":true}'::jsonb);
    begin perform record_performance_action('publish',target,'{"period":"2026 Q4","rating":4,"notes":"Initial"}');
        raise exception 'publish without draft';
        exception when raise_exception then if sqlerrm<>'Save a draft before publication' then raise; end if; end;
    perform record_performance_action('draft',target,'{"period":"2026 Q4","rating":4,"notes":"Initial"}');
    assert (select count(*) from performance_reviews)=1;
    begin update performance_reviews set status='PUBLISHED'; raise exception 'direct write'; exception when insufficient_privilege then null; end;
end $$;
set test.actor='00000000-0000-0000-0000-000000000001';
do $$begin assert (select count(*) from performance_reviews)=0; end$$;
set test.actor='00000000-0000-0000-0000-000000000003';
do $$
declare
    g uuid; course uuid;
begin
    assert (select count(*) from performance_reviews)=0;
    select id into g from performance_goals where target_value is not null;
    select id into course from employee_training;
    perform record_performance_action('progress',auth.uid(),jsonb_build_object('id',g,'revision',0,'value',12));
    assert (select status from performance_goals where id=g)='COMPLETED';
    begin perform record_performance_action('progress',auth.uid(),jsonb_build_object('id',g,'revision',0,'value',9));
        raise exception 'stale'; exception when raise_exception then if sqlerrm<>'Record unavailable or stale' then raise; end if; end;
    begin perform record_performance_action('complete',auth.uid(),jsonb_build_object('id',course,'revision',0));
        raise exception 'skipped start'; exception when raise_exception then if sqlerrm<>'Record unavailable or stale' then raise; end if; end;
    perform record_performance_action('start',auth.uid(),jsonb_build_object('id',course,'revision',0));
    perform record_performance_action('complete',auth.uid(),jsonb_build_object('id',course,'revision',1));
    assert (select completion_date from employee_training)=(now() at time zone 'Asia/Riyadh')::date;
end $$;
set test.actor='00000000-0000-0000-0000-000000000002';
do $$
declare
    target uuid:='00000000-0000-0000-0000-000000000003';
    r uuid;
    payload jsonb:='{"period":"2026 Q4","rating":5,"notes":"Final"}';
begin
    select id into r from performance_reviews;
    begin perform record_performance_action('draft',target,payload); raise exception 'duplicate review';
        exception when raise_exception then if sqlerrm<>'Review already exists' then raise; end if; end;
    perform record_performance_action('publish',target,payload||jsonb_build_object('id',r,'revision',0));
    begin perform record_performance_action('draft',target,payload||jsonb_build_object('id',r,'revision',1)); raise exception 'reopened';
        exception when raise_exception then if sqlerrm<>'Record unavailable or stale' then raise; end if; end;
    begin perform record_performance_action('acknowledge',target,'{}'); raise exception 'manager acknowledged'; exception when insufficient_privilege then null; end;
end $$;
set test.actor='00000000-0000-0000-0000-000000000004';
do $$begin assert (select count(*) from performance_reviews)=0; end$$;
set test.actor='00000000-0000-0000-0000-000000000003';
do $$
declare r uuid;
begin
    select id into r from performance_reviews where status='PUBLISHED';
    perform record_performance_action('acknowledge',auth.uid(),jsonb_build_object('id',r,'revision',1,'notes','Thanks'));
    assert (select count(*) from performance_reviews where comments='Final' and rating=5
        and employee_feedback='Thanks' and status='ACKNOWLEDGED')=1;
end $$;
reset role;
update role_permissions set allowed_pages='["performance"]' where role='EMPLOYEE';
set role authenticated;
do $$begin
    assert (select count(*) from performance_reviews)=0;
    assert (select count(*) from employee_training)=0;
    assert (select count(*) from performance_goals)=2;
end $$;
reset role;
update profiles set is_active=false where id=auth.uid();
set role authenticated;
do $$begin assert (select count(*) from performance_goals)=0; end$$;
\echo Performance database tests passed
