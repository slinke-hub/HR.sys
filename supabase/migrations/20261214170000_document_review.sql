-- Requires the document tracker, expiry automation, permission and reminder tables.
begin;
lock table public.employee_documents in share row exclusive mode;

create function public.document_access_scope() returns text
language sql stable security definer set search_path = '' as $$
    select case
        when upper(p.role::text) in ('ADMIN','OWNER','ROLE SYSTEM ADMIN','SYSTEM ADMIN','SYSTEM ADMINISTRATOR') then 'company'
        when exists (select from public.user_permissions u where u.user_id=p.id and u.allowed_pages::jsonb ? 'documents')
          or exists (select from public.role_permissions r where (upper(r.role)=upper(p.role::text)
              or r.role='DEPT_' || p.department_id::text) and r.allowed_pages::jsonb ? 'documents')
        then case when upper(p.role::text) in ('MANAGER','SUPERVISOR') then 'team' else 'self' end
    end from public.profiles p where p.id=auth.uid() and p.is_active is true;
$$;

create function public.document_owner_visible(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select case public.document_access_scope()
        when 'company' then true
        when 'team' then p_owner=auth.uid() or exists (
            select from public.profiles e where e.id=p_owner and e.manager_id=auth.uid() and e.is_active is true)
        when 'self' then p_owner=auth.uid()
        else false end;
$$;

alter table public.employee_documents enable row level security;
revoke all on public.employee_documents from public, anon;
-- Restrictive policies constrain older broad grants, including reads of doc_base64.
create policy document_scope on public.employee_documents as restrictive for all to authenticated
    using (public.document_owner_visible(employee_id))
    with check (public.document_owner_visible(employee_id));
create policy document_read on public.employee_documents for select to authenticated
    using (public.document_owner_visible(employee_id));
create policy document_upload on public.employee_documents as restrictive for insert to authenticated
    with check (employee_id=auth.uid() and last_notified_at is null and last_notification_status is null
        and last_notification_error is null and doc_base64 is not null and length(doc_base64)<=6990540
        and ((doc_type='application/pdf' and doc_base64 like 'data:application/pdf;base64,JVBERi0%')
          or (doc_type='image/png' and doc_base64 like 'data:image/png;base64,iVBORw0KGgo%')
          or (doc_type='image/jpeg' and doc_base64 like 'data:image/jpeg;base64,/9j/%')));
revoke update on public.employee_documents from authenticated;
grant update(doc_name,owner_name,owner_email,responsible_name,responsible_email,owner_phone,expiration_date)
    on public.employee_documents to authenticated;

-- Keep expiry and approval independent. Notification-only writes do not reopen a review.
create table public.employee_document_reviews (
    id uuid primary key default gen_random_uuid(),
    document_id uuid not null references public.employee_documents(id) on delete cascade,
    submitted_by uuid,
    submitted_at timestamptz not null default now(),
    decision text not null default 'pending' check (decision in ('pending','approved','returned')),
    reviewer_id uuid,
    reviewed_at timestamptz,
    reason text check (length(reason)<=500),
    superseded_at timestamptz
);
create unique index document_one_current_review on public.employee_document_reviews(document_id)
    where superseded_at is null;
alter table public.employee_document_reviews enable row level security;
revoke all on public.employee_document_reviews from public,anon,authenticated;
grant select on public.employee_document_reviews to authenticated;
create policy read_visible_reviews on public.employee_document_reviews for select to authenticated
    using (exists (select from public.employee_documents d where d.id=employee_document_reviews.document_id
        and public.document_owner_visible(d.employee_id)));

insert into public.employee_document_reviews(document_id,submitted_by)
    select id,employee_id from public.employee_documents;

create function public.queue_document_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if tg_op='UPDATE' then
        if row(new.doc_name,new.owner_name,new.owner_email,new.owner_phone,new.responsible_name,
               new.responsible_email,new.expiration_date,new.doc_type,new.doc_base64,new.employee_id)
           is not distinct from
           row(old.doc_name,old.owner_name,old.owner_email,old.owner_phone,old.responsible_name,
               old.responsible_email,old.expiration_date,old.doc_type,old.doc_base64,old.employee_id)
        then return new; end if;
        update public.employee_document_reviews set superseded_at=now()
            where document_id=new.id and superseded_at is null;
    end if;
    insert into public.employee_document_reviews(document_id,submitted_by)
        values(new.id,coalesce(auth.uid(),new.employee_id));
    return new;
end $$;
create trigger queue_document_review after insert or update of doc_name,owner_name,owner_email,
    owner_phone,responsible_name,responsible_email,expiration_date,doc_type,doc_base64,employee_id
    on public.employee_documents for each row execute function public.queue_document_review();

create function public.review_employee_document(p_document uuid,p_version uuid,p_decision text,p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid;
    expires date;
    note text := nullif(btrim(p_reason, E' \t\n\r'), '');
begin
    if coalesce(public.document_access_scope(),'') not in ('company','team') then raise insufficient_privilege; end if;
    select employee_id,expiration_date into owner_id,expires from public.employee_documents
        where id=p_document and public.document_owner_visible(employee_id) for update;
    if not found or owner_id is null or owner_id=auth.uid() then raise insufficient_privilege; end if;
    if p_decision is null or p_decision not in ('approved','returned') or length(note)>500
       or (p_decision='returned' and note is null)
       or (p_decision='approved' and (expires is null or expires <= (now() at time zone 'Asia/Riyadh')::date))
    then raise exception 'Invalid document decision'; end if;
    update public.employee_document_reviews set decision=p_decision,reviewer_id=auth.uid(),reviewed_at=now(),reason=note
        where id=p_version and document_id=p_document and decision='pending'
          and superseded_at is null and submitted_by is distinct from auth.uid();
    if not found then raise exception 'Review no longer available'; end if;
    return true;
end $$;
revoke execute on function public.queue_document_review(), public.review_employee_document(uuid,uuid,text,text),
    public.document_access_scope(), public.document_owner_visible(uuid) from public,anon;
grant execute on function public.review_employee_document(uuid,uuid,text,text),
    public.document_access_scope(), public.document_owner_visible(uuid) to authenticated;

-- One pending personal reminder for a particular record and expiry date.
alter table public.reminders add column renewal_key text;
create unique index reminder_pending_renewal on public.reminders(user_id,renewal_key)
    where renewal_key is not null and status='pending';
commit;
