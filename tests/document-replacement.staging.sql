-- Synthetic staging data only. Roll back all changes.
begin;
set local statement_timeout='18s';
do $setup$
declare
  staff uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid();
  item uuid; revision uuid;
begin
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(array[staff,peer,admin_id]) id;
  insert into public.profiles(id,full_name,role,is_active,job_title)
    select id,'Replacement test',case when id=admin_id then 'ADMIN' else 'EMPLOYEE' end,true,'Administrative Assistant'
    from unnest(array[staff,peer,admin_id]) id on conflict(id) do update set
      full_name=excluded.full_name,role=excluded.role,is_active=true,job_title=excluded.job_title;
  insert into public.user_permissions(user_id,allowed_pages)
    values (staff,'["documents"]'),(peer,'["documents"]')
    on conflict(user_id) do update set allowed_pages=excluded.allowed_pages;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  insert into public.employee_documents(employee_id,doc_name,owner_name,doc_type,doc_base64,expiration_date)
    values(staff,'Passport','Test','application/pdf','data:application/pdf;base64,JVBERi0xLjQ=',current_date+40)
    returning id into item;
  select id into strict revision from public.employee_document_reviews where document_id=item;
  perform set_config('test.doc',jsonb_build_object('staff',staff,'peer',peer,'admin',admin_id,'id',item,'v',revision)::text,true);
end $setup$;
set local role authenticated;
do $checks$
declare
  d jsonb:=current_setting('test.doc')::jsonb;
  item uuid:=(d->>'id')::uuid; v uuid:=(d->>'v')::uuid; next_v uuid;
  f jsonb:=jsonb_build_object('documentName','New name','ownerName','Test','responsibleName','Test',
                           'responsibleEmail','test@example.invalid','expirationDate',current_date+60);
  png text:='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
begin
  perform set_config('request.jwt.claim.sub',d->>'admin',true);
  perform public.review_employee_document(item,v,'approved',null);
  perform set_config('request.jwt.claim.sub',d->>'peer',true);
  begin
    perform public.replace_employee_document(item,v,'image/png',png,f);
    raise exception 'Peer replacement allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',d->>'staff',true);
  begin
    update public.employee_documents set doc_base64=png where id=item;
    raise exception 'Direct write allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.replace_employee_document(item,v,'image/png','data:image/png;base64,JVBERi0xLjQ=',f);
    raise exception 'Invalid PNG accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.replace_employee_document(item,v,'application/pdf','data:application/pdf;base64,JVBERi0x'||repeat('A',6990500),f);
    raise exception 'Oversize file accepted';
  exception when invalid_parameter_value then null; end;
  if not exists(select from public.employee_documents where id=item and doc_name='Passport' and doc_type='application/pdf')
    then raise exception 'Invalid update changed the original'; end if;
  perform public.replace_employee_document(item,v,'image/png',png,f);
  if not exists(select from public.employee_documents where id=item and employee_id=auth.uid()
      and doc_base64=png and doc_type='image/png' and doc_name='New name' and expiration_date=current_date+60)
    then raise exception 'Update not saved'; end if;
  if not exists(select from public.employee_document_reviews where id=v and decision='approved' and superseded_at is not null)
    then raise exception 'History lost'; end if;
  select id into strict next_v from public.employee_document_reviews
    where document_id=item and decision='pending' and submitted_by=auth.uid() and superseded_at is null;
  begin
    perform public.replace_employee_document(item,v,'image/png',png,f);
    raise exception 'Stale write allowed';
  exception when sqlstate 'P1001' then null; end;
  update public.employee_documents set doc_name='Metadata edit' where id=item;
  if not exists(select from public.employee_documents where id=item and doc_name='Metadata edit' and doc_base64=png)
    then raise exception 'Metadata-only edit failed'; end if;
  perform set_config('request.jwt.claim.sub',d->>'admin',true);
  select id into strict next_v from public.employee_document_reviews where document_id=item and superseded_at is null;
  perform public.replace_employee_document(item,next_v,'application/pdf','data:application/pdf;base64,JVBERi0xLjQ=',f);
  if not exists(select from public.employee_document_reviews where document_id=item and submitted_by=auth.uid()
      and superseded_at is null and decision='pending') then raise exception 'Admin attribution failed'; end if;
end $checks$;
reset role;
select 'PASS owner and admin, scope, signatures, size, stale writes, review history, metadata' as tests;
rollback;
