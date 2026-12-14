-- Disposable, empty local PostgreSQL database ONLY. No production connections.
\set ON_ERROR_STOP on
do $$begin if current_user <> 'payroll_fixture' or inet_server_addr() <> '127.0.0.1' then raise exception 'Fixture required'; end if; end$$;
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
grant usage on schema auth to authenticated;
create table profiles (id uuid primary key, full_name text, role text, job_title text, department_id uuid, is_active boolean, base_salary numeric);
create table role_permissions(role text,allowed_pages jsonb);
create table user_permissions(user_id uuid,allowed_pages jsonb);
create table payroll_settings(id integer, is_overtime_enabled boolean);
create table attendance(employee_id uuid,date date,clock_in_time timestamptz,clock_out_time timestamptz,clock_out_type text,overtime_hours numeric);
insert into profiles(id,full_name,role,job_title,is_active,base_salary) values
 ('00000000-0000-0000-0000-000000000001','Admin','ADMIN','Lead',true,150),
 ('00000000-0000-0000-0000-000000000002','Employee','EMPLOYEE','Area Manager',true,100),
 ('00000000-0000-0000-0000-000000000003','Fin','MANAGER','Finance Manager',true,200);
insert into payroll_settings values (1,true);
insert into attendance values
 ('00000000-0000-0000-0000-000000000002','2026-12-31','2026-12-31 07:00','2026-12-31 18:00','NORMAL',2.5),
 ('00000000-0000-0000-0000-000000000002','2027-01-01','2027-01-01 07:00','2027-01-01 18:00','NORMAL',9),
 ('00000000-0000-0000-0000-000000000003','2026-12-01','2026-12-01 07:00',null,null,3);
grant select on profiles,payroll_settings to authenticated;
alter table payroll_settings enable row level security;
create policy legacy on payroll_settings for all to authenticated using(true);
\ir ../released_payslips_migration.sql
insert into released_payslips(employee_id,employee_name,month_year) select id, full_name,'2026-11' from profiles;
\ir ../supabase/migrations/20261214150000_reviewed_payroll.sql
set role authenticated;
set test.actor='00000000-0000-0000-0000-000000000002';
do $$
begin
    assert (select count(*) from released_payslips)=1;
    assert (select count(*) from payroll_settings)=0;
    begin perform payroll_review_inputs('2026-12'); raise exception 'read allowed'; exception when insufficient_privilege then null; end;
    begin perform release_reviewed_payslips('2026-12','[]'); raise exception 'write allowed'; exception when insufficient_privilege then null; end;
    begin insert into released_payslips default values; raise exception 'insert allowed'; exception when insufficient_privilege then null; end;
end $$;
set test.actor='00000000-0000-0000-0000-000000000003';
do $$begin assert not payroll_manager_allowed(); end$$;
reset role;
insert into role_permissions values ('MANAGER','["payroll"]');
set role authenticated;
do $$begin assert payroll_manager_allowed(); end$$;
set test.actor='00000000-0000-0000-0000-000000000001';
do $$
declare
    r jsonb := '{"employee_id":"00000000-0000-0000-0000-000000000002","employee_name":"Employee","month_year":"2026-12","base_salary":100.05,"housing_allowance":5,"transportation_allowance":6,"other_allowances":0,"commission":2,"overtime_hours":2.5,"overtime_pay":10,"deductions":1.04,"net_pay":122.01}';
    bad jsonb;
begin
    assert payroll_manager_allowed();
    assert (select count(*) from released_payslips)=3;
    assert (payroll_review_inputs('2026-12')->1->>'overtime_hours')::numeric=2.5;
    assert payroll_review_inputs('2026-12')->2->>'overtime_hours' is null;
    for bad in select value from jsonb_array_elements('[{"net_pay":1},{"deductions":-1},{"overtime_hours":4},{"commission":2.001},{"employee_name":"Other"},{"month_year":"2026-11"}]')
    loop
        begin
            perform release_reviewed_payslips('2026-12',jsonb_build_array(r,r||bad));
            raise exception 'invalid accepted';
        exception when raise_exception then if sqlerrm <> 'Recheck payroll inputs' then raise; end if;
        end;
        assert (select count(*) from released_payslips)=3;
    end loop;
    begin perform release_reviewed_payslips('2026-12',jsonb_build_array(r,r)); raise exception 'duplicate accepted'; exception when unique_violation then null; end;
    assert release_reviewed_payslips('2026-12',jsonb_build_array(r))=1;
    begin perform release_reviewed_payslips('2026-12',jsonb_build_array(r)); raise exception 'second release accepted';
    exception when raise_exception then if sqlerrm <> 'Recheck payroll inputs' then raise; end if; end;
    assert (select net_pay from released_payslips where month_year='2026-12')=122.01;
end $$;
set test.actor='00000000-0000-0000-0000-000000000002';
do $$begin assert (select count(*) from released_payslips)=2; end$$;
reset role;
update payroll_settings set is_overtime_enabled=false;
update profiles set is_active=false where full_name='Employee';
set role authenticated;
do $$begin assert (select count(*) from released_payslips)=0; end$$;
set test.actor='00000000-0000-0000-0000-000000000001';
do $$
declare
    r jsonb := '{"employee_id":"00000000-0000-0000-0000-000000000001","employee_name":"Admin","month_year":"2026-12","base_salary":100,"housing_allowance":0,"transportation_allowance":0,"other_allowances":0,"commission":0,"overtime_hours":null,"overtime_pay":10,"deductions":0,"net_pay":110}';
begin
    assert jsonb_array_length(payroll_review_inputs('2026-12'))=2;
    begin perform release_reviewed_payslips('2026-12',jsonb_build_array(r)); raise exception 'unconfirmed overtime';
    exception when raise_exception then if sqlerrm <> 'Recheck payroll inputs' then raise; end if; end;
    r := r || '{"overtime_pay":0,"net_pay":100}'::jsonb;
    begin perform release_reviewed_payslips('2026-11',jsonb_build_array(r || '{"month_year":"2026-11"}'::jsonb));
        raise exception 'legacy duplicate';
    exception when raise_exception then if sqlerrm <> 'Recheck payroll inputs' then raise; end if; end;
    assert release_reviewed_payslips('2026-12',jsonb_build_array(r))=1;
end $$;
\echo Payroll database tests passed
