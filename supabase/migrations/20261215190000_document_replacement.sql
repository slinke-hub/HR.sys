-- Keep direct file column writes blocked. Only the scoped RPC can replace a file.
begin;
set local lock_timeout='4s';
do $check$
begin
  if has_column_privilege('authenticated','public.employee_documents','doc_base64','update')
      or has_column_privilege('authenticated','public.employee_documents','doc_type','update')
      or not exists(select from pg_trigger where tgrelid='public.employee_documents'::regclass
                    and tgname='queue_document_review' and tgenabled='O')
  then raise exception 'Expected document protections missing'; end if;
end $check$;

-- Invoker identity distinguishes the privileged replacement from an authenticated table write.
create or replace function public.protect_employee_document_system_fields()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  editable text[]:=array['doc_name','owner_name','owner_email','responsible_name',
                         'responsible_email','expiration_date','owner_phone'];
begin
  if auth.uid() is not null then
    if current_user='postgres' and current_setting('sys_hr.replacing_document',true)=old.id::text then
      editable:=editable||array['doc_type','doc_base64'];
    end if;
    if (to_jsonb(new)-editable) is distinct from (to_jsonb(old)-editable) then
      raise exception 'System-managed document fields cannot be changed from the app' using errcode='42501';
    end if;
  end if;
  return new;
end $$;

create function public.replace_employee_document(
  p_document uuid, p_version uuid, p_type text, p_file text, p_fields jsonb
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); prefix text:='data:'||p_type||';base64,';
  payload text; bytes bytea; previous text:=current_setting('sys_hr.replacing_document',true);
begin
  -- Match both document_scope and employee_documents_scoped_update.
  if actor is null then raise insufficient_privilege; end if;
  perform 1 from public.employee_documents d where d.id=p_document
    and public.document_owner_visible(d.employee_id)
    and (d.employee_id=actor or public.is_system_admin(actor)
         or public.is_department_manager_for(actor,d.employee_id)) for update;
  if not found then raise insufficient_privilege; end if;
  if not exists(select from public.employee_document_reviews
      where id=p_version and document_id=p_document and superseded_at is null) then
    raise exception 'Refresh the document before replacing it' using errcode='P1001';
  end if;
  if p_type is null or p_type not in ('application/pdf','image/png','image/jpeg')
     or p_file is null or octet_length(p_file)>6990540 or not starts_with(p_file,prefix)
     or exists(select from unnest(array['documentName','ownerName','responsibleName','responsibleEmail','expirationDate']) k
               where nullif(btrim(p_fields->>k),'') is null)
  then raise invalid_parameter_value; end if;
  payload:=substr(p_file,length(prefix)+1);
  if length(payload)>6990508 or length(payload)%4<>0 or payload ~ '[^A-Za-z0-9+/=]' then
    raise invalid_parameter_value;
  end if;
  bytes:=decode(payload,'base64');
  if octet_length(bytes)>5242880 or not (
       (p_type='application/pdf' and substr(bytes,1,5)=decode('255044462d','hex')) or
       (p_type='image/png' and substr(bytes,1,8)=decode('89504e470d0a1a0a','hex')) or
       (p_type='image/jpeg' and substr(bytes,1,3)=decode('ffd8ff','hex')))
  then raise invalid_parameter_value; end if;

  -- One write keeps the existing ID, expiry automation and review history intact.
  perform set_config('sys_hr.replacing_document',p_document::text,true);
  update public.employee_documents set
    doc_type=p_type, doc_base64=p_file,
    doc_name=btrim(p_fields->>'documentName'), owner_name=btrim(p_fields->>'ownerName'),
    owner_email=nullif(btrim(p_fields->>'ownerEmail'),''),
    owner_phone=nullif(btrim(p_fields->>'ownerPhone'),''),
    responsible_name=btrim(p_fields->>'responsibleName'),
    responsible_email=btrim(p_fields->>'responsibleEmail'),
    expiration_date=(p_fields->>'expirationDate')::date
  where id=p_document;
  if not found then raise exception 'Document update failed'; end if;
  perform set_config('sys_hr.replacing_document',coalesce(previous,''),true);
  return true;
end $$;
revoke all on function public.replace_employee_document(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.replace_employee_document(uuid,uuid,text,text,jsonb) to authenticated;
commit;
