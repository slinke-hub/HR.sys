-- Empty loopback PostgreSQL fixture only.
\set ON_ERROR_STOP on
do $$begin if current_user <> 'documents_fixture' or inet_server_addr() is distinct from '127.0.0.1'::inet then raise exception 'Fixture required'; end if; end$$;
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
grant usage on schema auth to authenticated;
create table profiles(id uuid primary key,role text,department_id uuid,manager_id uuid,is_active boolean default true);
create table role_permissions(role text,allowed_pages jsonb);
create table user_permissions(user_id uuid,allowed_pages jsonb);
create table reminders(id uuid default gen_random_uuid(),user_id uuid,status text);
create table employee_documents(
    id uuid primary key default gen_random_uuid(),employee_id uuid references profiles(id),
    doc_name text,doc_base64 text,doc_type text,owner_name text,owner_email text,owner_phone text,
    responsible_name text,responsible_email text,expiration_date date,status text,
    last_notification_status text,last_notified_at timestamptz,last_notification_error text
);
grant all on employee_documents to authenticated;
create policy legacy on employee_documents for all to authenticated using(true) with check(true);
insert into profiles(id,role,manager_id) values
 ('00000000-0000-0000-0000-000000000001','ADMIN',null),
 ('00000000-0000-0000-0000-000000000002','MANAGER',null),
 ('00000000-0000-0000-0000-000000000003','EMPLOYEE','00000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000004','EMPLOYEE',null);
insert into role_permissions values ('EMPLOYEE','["documents"]'),('MANAGER','["documents"]');
insert into employee_documents(id,employee_id,doc_name,expiration_date) select id,id,'Passport',current_date+40 from profiles;
\ir ../supabase/migrations/20260913120000_fix_employee_document_update_trigger.sql
\ir ../supabase/migrations/20261214170000_document_review.sql
set role authenticated;
set test.actor='00000000-0000-0000-0000-000000000003';
do $$
declare revision uuid;
begin
    assert (select count(doc_name) from employee_documents)=1;
    assert (select count(*) from employee_document_reviews)=1;
    select id into revision from employee_document_reviews;
    begin perform review_employee_document(auth.uid(),revision,'approved',''); raise exception 'self approval'; exception when insufficient_privilege then null; end;
    begin update employee_document_reviews set decision='approved'; raise exception 'direct approval'; exception when insufficient_privilege then null; end;
    begin update employee_documents set doc_base64='x'; raise exception 'file mutation'; exception when insufficient_privilege then null; end;
    begin insert into employee_documents(employee_id,doc_type,doc_base64) values(auth.uid(),'application/pdf','data:text/html;base64,AAA'); raise exception 'invalid upload'; exception when insufficient_privilege then null; end;
    insert into employee_documents(employee_id,doc_name,doc_type,doc_base64,expiration_date)
        values(auth.uid(),'Iqaman','application/pdf','data:application/pdf;base64,JVBERi0xLjQ=',current_date-1);
    assert (select count(*) from employee_document_reviews)=2;
end $$;
set test.actor='00000000-0000-0000-0000-000000000002';
do $$
declare
    target uuid:='00000000-0000-0000-0000-000000000003';
    revision uuid;
    expired uuid;
begin
    assert (select count(*) from employee_documents)=3;
    assert (select count(*) from employee_document_reviews)=3;
    assert (select count(*) from employee_documents where employee_id='00000000-0000-0000-0000-000000000004')=0;
    select id into revision from employee_document_reviews where document_id=target;
    begin perform review_employee_document('00000000-0000-0000-0000-000000000004',revision,'approved',''); raise exception 'outside team'; exception when insufficient_privilege then null; end;
    begin perform review_employee_document(target,revision,'returned',' '); raise exception 'blank accepted'; exception when raise_exception then if sqlerrm<>'Invalid document decision' then raise; end if; end;
    assert review_employee_document(target,revision,'approved','OK');
    begin perform review_employee_document(target,revision,'returned','late'); raise exception 'second approval'; exception when raise_exception then if sqlerrm<>'Review no longer available' then raise; end if; end;
    update employee_documents set owner_name='New name' where id=target;
    assert (select count(*) from employee_document_reviews where document_id=target and superseded_at is null and decision='pending')=1;
    begin perform review_employee_document(target,revision,'approved',''); raise exception 'stale'; exception when raise_exception then if sqlerrm<>'Review no longer available' then raise; end if; end;
    select id into revision from employee_document_reviews where document_id=target and superseded_at is null;
    begin perform review_employee_document(target,revision,'approved',''); raise exception 'own edit'; exception when raise_exception then if sqlerrm<>'Review no longer available' then raise; end if; end;
    select id into expired from employee_documents where doc_name='Iqaman';
    select id into revision from employee_document_reviews where document_id=expired;
    begin perform review_employee_document(expired,revision,'approved',''); raise exception 'expired'; exception when raise_exception then if sqlerrm<>'Invalid document decision' then raise; end if; end;
    assert review_employee_document(expired,revision,'returned','Renew');
end $$;
set test.actor='00000000-0000-0000-0000-000000000001';
do $$begin assert (select count(*) from employee_documents)=5; end$$;
reset role;
update profiles set is_active=false where id=auth.uid();
insert into reminders(user_id,status,renewal_key) values(auth.uid(),'pending','doc1');
do $$begin
    begin insert into reminders(user_id,status,renewal_key) values(auth.uid(),'pending','doc1'); raise exception 'duplicate'; exception when unique_violation then null; end;
end$$;
set role authenticated;
do $$begin assert (select count(*) from employee_documents)=0; end$$;
\echo Document database tests passed
