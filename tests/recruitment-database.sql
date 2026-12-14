-- Empty disposable loopback PostgreSQL only.
\set ON_ERROR_STOP on
do $$begin if current_user <> 'recruitment_fixture' or inet_server_addr() is distinct from '127.0.0.1'::inet then raise exception 'Fixture required'; end if; end$$;
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
grant usage on schema auth to authenticated;
create table departments(id uuid primary key);
create table profiles(id uuid primary key,role text,department_id uuid,is_active boolean default true);
create table role_permissions(role text,allowed_pages jsonb);
create table user_permissions(user_id uuid,allowed_pages jsonb);
insert into profiles(id,role) values
 ('00000000-0000-0000-0000-000000000001','ADMIN'),
 ('00000000-0000-0000-0000-000000000002','MANAGER'),
 ('00000000-0000-0000-0000-000000000003','MANAGER'),
 ('00000000-0000-0000-0000-000000000004','HR_MANAGER'),
 ('00000000-0000-0000-0000-000000000005','EMPLOYEE');
insert into role_permissions values ('EMPLOYEE','["ats_beta"]'),('MANAGER','["ats_beta"]'),('HR_MANAGER','["ats_beta"]');
-- Include legacy policies allowing any manager to read and write all applicants.
create table jobs(id uuid primary key default gen_random_uuid(), title varchar(255) not null,description text,
    department_id uuid,status varchar(50),created_at timestamptz default now());
create table candidates(id uuid primary key default gen_random_uuid(),job_id uuid references jobs(id),
    first_name text,last_name text,email text,phone text,status text,created_at timestamptz default now());
grant all on jobs,candidates to authenticated;
create policy legacy on jobs for all to authenticated using(true) with check(true);
create policy legacy on candidates for all to authenticated using(true) with check(true);
\ir ../supabase/migrations/20261214210000_recruitment_onboarding.sql
set role authenticated;
set test.actor='00000000-0000-0000-0000-000000000002';
do $$
declare j uuid; a uuid; b uuid; req jsonb; entry jsonb;
begin
    assert recruitment_scope()='own';
    j:=recruitment_action('create','{"title":"Analyst","status":"DRAFT"}');
    entry:=jsonb_build_object('job_id',j,'first_name','Leen','last_name','Ali','email','Leen@example.test');
    begin perform recruitment_action('apply',entry); raise exception 'draft'; exception when raise_exception then if sqlerrm<>'Check application' then raise; end if; end;
    perform recruitment_action('open',jsonb_build_object('job_id',j,'revision',0));
    a:=recruitment_action('apply',entry);
    begin perform recruitment_action('apply',entry||'{"email":" leen@example.test "}'); raise exception 'duplicate'; exception when unique_violation then null; end;
    b:=recruitment_action('apply',entry||'{"email":"other@example.test"}');
    req:=jsonb_build_object('job_id',j,'id',a,'revision',0);
    begin perform recruitment_action('hire',req); raise exception 'skipped approval'; exception when raise_exception then if sqlerrm<>'Invalid candidate transition' then raise; end if; end;
    perform recruitment_action('screen',req);
    begin perform recruitment_action('screen',req); raise exception 'stale'; exception when raise_exception then if sqlerrm<>'Refresh this record' then raise; end if; end;
    perform recruitment_action('screen',req||jsonb_build_object('id',b));
    req:=req||jsonb_build_object('interview_at',now()+interval '1 day','revision',1,'note','Room 1');
    perform recruitment_action('schedule',req);
    begin perform recruitment_action('schedule',req||jsonb_build_object('id',b)); raise exception 'double booked'; exception when raise_exception then if sqlerrm<>'Interview conflict' then raise; end if; end;
    begin perform recruitment_action('evaluate',req||'{"revision":2,"rating":5}'); raise exception 'premature evaluation'; exception when raise_exception then if sqlerrm<>'Invalid candidate transition' then raise; end if; end;
    begin update candidates set status='HIRED'; raise exception 'direct write'; exception when insufficient_privilege then null; end;
end $$;
set test.actor='00000000-0000-0000-0000-000000000003';
do $$begin assert (select count(*) from jobs)=0; assert (select count(*) from candidates)=0; end$$;
reset role;
update candidates set interview_at=now()-interval '1 day' where status='INTERVIEW';
set role authenticated;
set test.actor='00000000-0000-0000-0000-000000000004';
do $$
declare req jsonb;
begin
    assert recruitment_scope()='company';
    select jsonb_build_object('job_id',job_id,'id',id) into req from candidates where status='INTERVIEW';
    perform recruitment_action('evaluate',req||'{"revision":2,"rating":4,"note":"Examples verified"}');
    perform recruitment_action('request',req||'{"revision":3}');
    begin perform recruitment_action('approve',req||'{"revision":4}'); raise exception 'self approval'; exception when insufficient_privilege then null; end;
end $$;
set test.actor='00000000-0000-0000-0000-000000000001';
do $$
declare req jsonb;
begin
    select jsonb_build_object('job_id',job_id,'id',id) into req from candidates where status='INTERVIEW';
    perform recruitment_action('approve',req||'{"revision":4}');
    perform recruitment_action('offer',req||'{"revision":5}');
    perform recruitment_action('hire',req||jsonb_build_object('revision',6,'start_date',current_date+7));
    perform recruitment_action('check',req||'{"revision":7,"step":"documents","done":true}');
    assert (select onboarding=array['documents'] from candidates where status='HIRED');
    perform recruitment_action('check',req||'{"revision":8,"step":"documents","done":false}');
    assert (select cardinality(onboarding)=0 from candidates where status='HIRED');
    begin perform recruitment_action('check',req||'{"revision":9,"step":"unknown","done":true}'); raise exception 'step'; exception when raise_exception then if sqlerrm<>'Invalid step' then raise; end if; end;
    perform recruitment_action('close',jsonb_build_object('job_id',req->>'job_id','revision',1));
    select jsonb_build_object('job_id',job_id,'id',id,'revision',revision,'note','Vacancy closed') into req from candidates where status='SCREENING';
    perform recruitment_action('reject',req);
    assert (select count(*) from candidates where status='REJECTED')=1;
end $$;
set test.actor='00000000-0000-0000-0000-000000000005';
do $$begin
    assert recruitment_scope() is null;
    assert (select count(*) from candidates)=0;
    begin perform recruitment_action('create','{"title":"Unauthorized","status":"OPEN"}'); raise exception 'unauthorized'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update profiles set is_active=false where role='ADMIN';
do $$begin assert (select count(*) from recruitment_events where action='hire')=1; end$$;
set role authenticated;
set test.actor='00000000-0000-0000-0000-000000000001';
do $$begin assert (select count(*) from jobs)=0; end$$;
\echo Recruitment database tests passed
