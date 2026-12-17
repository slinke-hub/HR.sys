-- Isolated staging only. No emails, login credentials or committed fixtures.
begin;
set local statement_timeout='15s';
do $test$
declare
  manager uuid:=gen_random_uuid(); former uuid:=gen_random_uuid(); inactive uuid:=gen_random_uuid();
  recruit uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); alias_id uuid:=gen_random_uuid();
  first_no integer; next_no integer; alias_no integer; got integer; preview jsonb;
begin
  insert into auth.users(id,email)
  select id,id::text||'@example.invalid' from unnest(array[manager,former,inactive,recruit,other,alias_id]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    values(manager,'Number test admin','ADMIN',true,'Administrative Assistant');
  insert into public.profiles(id,full_name,role,is_active,job_title,emp_index)
    values(former,'Number test former','EMPLOYEE',true,'Administrative Assistant',null)
    returning emp_index into first_no;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    values(inactive,'Number test inactive','EMPLOYEE',false,'Administrative Assistant')
    returning emp_index into next_no;
  if first_no>=next_no then raise exception 'Unexpected assignment order'; end if;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  preview:=public.admin_remove_employee(former);
  perform public.admin_remove_employee(former,preview->>'snapshot');
  if not exists(select from public.profiles p join employee_removal.accounts a on a.employee_id=p.id
      where p.id=former and p.is_active is false and p.emp_index is null and a.former_index=first_no)
    then raise exception 'Historical identity lost'; end if;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    values(recruit,'Number test replacement','EMPLOYEE',true,'Administrative Assistant')
    returning emp_index into got;
  if got is distinct from first_no then raise exception 'Gap was not filled'; end if;
  insert into public.profiles(id,full_name,role,is_active,job_title,emp_index)
    values(other,'Number test next','EMPLOYEE',true,'Administrative Assistant',null)
    returning emp_index into alias_no;
  if alias_no<=next_no then raise exception 'Inactive number reused'; end if;
  preview:=public.admin_remove_employee(other);
  perform public.admin_remove_employee(other,preview->>'snapshot');
  insert into payroll_private.people(full_name,source_code,created_by)
    values('Synthetic '||alias_id,'MQ-'||alias_no,manager);
  foreach got in array array[7,first_no,next_no,alias_no] loop
    begin
      insert into public.profiles(id,emp_index,full_name,role,is_active,job_title)
        values(alias_id,got,'Conflict test','EMPLOYEE',true,'Administrative Assistant');
      raise exception 'Conflicting explicit number allowed';
    exception when unique_violation then null; end;
  end loop;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    values(alias_id,'Alias test','EMPLOYEE',true,'Administrative Assistant')
    returning emp_index into got;
  if got<=alias_no then raise exception 'Payroll alias reused'; end if;
end $test$;
rollback;
