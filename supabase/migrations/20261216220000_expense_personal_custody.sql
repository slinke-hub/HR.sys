-- Personal custody is independent of company reporting, including for
-- previously provisioned full-access accounts. Financial history is unchanged.
begin;
set local lock_timeout='5s';

create or replace view expense_private.active_members with (security_invoker=true) as
 select m.account,m.employee_no,(m.full_access and m.duty<>'custodian') as full_access
 from expense_private.members m join public.profiles p
   on p.id=m.account and p.emp_index=m.employee_no
 where p.is_active and (not m.requires_admin or upper(btrim(p.role))='ADMIN');

create or replace view expense_private.participants with (security_invoker=true) as
 select a.*,p.full_name,
 case when m.duty='management' and not a.full_access then 'viewer' else m.duty end duty
 from expense_private.active_members a join expense_private.members m using(account)
 join public.profiles p on p.id=a.account;

update expense_private.members set full_access=false where duty='custodian' and full_access;

-- Resolve the sender on the authorized receipt, even after staff changes.
create or replace function public.expense_overview(actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 manager boolean:=expense_private.scope(actor);
 me expense_private.participants;
 w expense_private.period;
 today date:=(now() at time zone 'Asia/Riyadh')::date;
begin
 select * into strict me from expense_private.participants where account=actor;
 select * into strict w from expense_private.period;
 return expense_private.expense_overview(actor)||jsonb_build_object('custody',jsonb_build_object(
   'role',me.duty,'week',w.starts,'end',w.starts+6,'due',today>=w.starts+7,
   'version',case when manager then w.version end,
   'targets',coalesce((select jsonb_agg(to_jsonb(t) order by code) from expense_private.targets(actor) t),'[]'),
   'wallets',coalesce((select jsonb_agg(to_jsonb(b)||jsonb_build_object('code',p.emp_index,'person',p.full_name)
     order by p.emp_index nulls first) from expense_private.wallets b left join public.profiles p on p.id=b.holder
     where b.holder=actor or (manager and (b.holder is null or b.received<>0 or b.reserved<>0 or b.spent<>0 or b.distributed<>0))),'[]'),
   'records',coalesce((select jsonb_agg(to_jsonb(h)||jsonb_build_object('fromName',case when me.duty='custodian' and h.recipient=actor then s.full_name end,
      'fromCode',s.emp_index,'toCode',r.emp_index,
      'day',(h.sent at time zone 'Asia/Riyadh')::date,'resolved',(h.answered at time zone 'Asia/Riyadh')::date)
      order by h.sent desc) from expense_private.handovers h
      left join public.profiles s on s.id=h.sender left join public.profiles r on r.id=h.recipient
      where manager or actor in (h.sender,h.recipient)),'[]'),
   'blocked',case when manager then expense_private.blockers() end,
   'counts',coalesce((select jsonb_agg(to_jsonb(b) order by b.code nulls first) from expense_private.week_balances b
      where manager or b.holder=actor),'[]'),
   'closed',case when manager then coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('byCode',p.emp_index)
      order by c.closed_at desc) from expense_private.closings c left join public.profiles p on p.id=c.closed_by),'[]') end,
   'linked',case when manager then coalesce((select jsonb_agg(e.id) from expense_private.entries e
     join expense_private.handovers h on h.id=e.request_key where e.kind='funds'),'[]') end,
   'frozen',coalesce((select jsonb_agg(id) from expense_private.entries
      where (manager or owner_id=actor) and removed_at is null and (not individual or day<w.starts)),'[]')
 ));
end $$;

-- Prompt open sessions to discard their previous company view.
insert into public.expense_refresh(viewer)
 select account from expense_private.participants where duty='custodian'
 on conflict(viewer) do update set change_token=gen_random_uuid();
commit;
