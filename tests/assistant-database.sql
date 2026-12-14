-- Disposable local cluster only. Authentication is simulated for synthetic profiles.
\set ON_ERROR_STOP on
do $$begin if current_user <> 'assistant_fixture' or inet_server_addr() is distinct from '127.0.0.1'::inet then raise exception 'Fixture required'; end if; end$$;
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
create table profiles(id uuid primary key,role text,department_id uuid,is_active boolean default true,
    annual_leave_allowance integer default 21,sick_leave_allowance integer default 10);
create table role_permissions(role text,allowed_pages jsonb,disabled_features jsonb,disabled_pages jsonb);
create table user_permissions(user_id uuid,allowed_pages jsonb,disabled_features jsonb,disabled_pages jsonb);
create table attendance(employee_id uuid,date date,clock_in_time timestamptz,clock_out_time timestamptz);
create table leave_requests(employee_id uuid,start_date date,end_date date,leave_type text,status text,created_at timestamptz);
create table requests(like leave_requests,number_of_days numeric,request_type text);
create function public.get_my_request_statuses() returns table(request_status text) language sql stable as $$
    select status from public.requests where employee_id=auth.uid()$$;
insert into profiles(id,role,department_id) values
 ('00000000-0000-0000-0000-000000000001','EMPLOYEE','00000000-0000-0000-0000-000000000003'),
 ('00000000-0000-0000-0000-000000000002','ADMIN',null);
insert into role_permissions values ('EMPLOYEE','["leave","time"]','[]','[]'),
    ('DEPT_00000000-0000-0000-0000-000000000003','[]','[]','[]');
set test.actor='00000000-0000-0000-0000-000000000001';
insert into user_permissions values (auth.uid(),'["requests"]','[]','[]');
insert into attendance values(auth.uid(),(now() at time zone 'Asia/Riyadh')::date,now(),null);
insert into requests values(auth.uid(),null,null,'Annual/Vacation','PENDING_MANAGER',now(),2,'Leave Request'),
 (auth.uid(),null,null,'Sick Leave','PENDING_ARCHIVED',now(),5,'Leave Request'),
 ('00000000-0000-0000-0000-000000000002',null,null,'Annual Leave','PENDING',now(),15,'Leave Request');
insert into leave_requests
 select auth.uid(),d-2,d+2,'Annual Leave','APPROVED',now()
 from (select date_trunc('year',now() at time zone 'Asia/Riyadh')::date d) x;
\ir ../supabase/migrations/20261214220000_assistant_summary.sql

create function assert_denied(topic text) returns void language plpgsql as $$
begin
    perform my_assistant_summary(topic);
    raise exception 'Expected denial for %', topic;
exception when insufficient_privilege then return;
end $$;
set role authenticated;
do $$begin
    assert my_assistant_summary('annual') @> '{"approved":3,"pending":2,"allowance":21,"viewer":"00000000-0000-0000-0000-000000000001"}';
    assert my_assistant_summary('sick') @> '{"approved":0,"pending":0,"allowance":10}';
    assert my_assistant_summary('requests') @> '{"pending":1,"total":2}';
    assert my_assistant_summary('attendance')->>'state'='in';
end$$;
select assert_denied('payroll'),assert_denied(null);
reset role;
update role_permissions set disabled_features='["assistant_personal"]' where role like 'DEPT_%';
select assert_denied('annual');
update role_permissions set disabled_features='[]',allowed_pages='[]';
select assert_denied('annual');
update user_permissions set disabled_features='["hr_assistant"]';
select assert_denied('requests');
update user_permissions set disabled_features='[]',disabled_pages='["requests"]';
select assert_denied('requests');
update user_permissions set disabled_pages='[]';
update profiles set is_active=false where role='EMPLOYEE';
select assert_denied('requests');
set test.actor='00000000-0000-0000-0000-000000000002';
set role authenticated;
do $$begin
    assert my_assistant_summary('attendance')->>'state'='none';
    assert my_assistant_summary('annual') @> '{"approved":0,"pending":15}';
end$$;
reset role;
set role anon;
select assert_denied('annual');
reset role;
\echo Assistant database checks passed
