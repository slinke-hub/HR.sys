\ir payroll-database.sql
reset role;
alter table profiles add column emp_index int, add column task_email_notifications boolean;
create table auth.users(id uuid primary key,email text);
insert into auth.users values(gen_random_uuid(),'test.manager@hrsys-staging.invalid');
create or replace function auth.uid() returns uuid language sql as $$select current_setting('request.jwt.claim.sub')::uuid$$;
\ir ../supabase/migrations/20261216230000_monthly_payroll.sql
\ir payroll-sheet.staging.sql
reset role;
do $$begin if exists(select from profiles where emp_index is not null) then raise exception 'fixtures retained'; end if; end$$;
