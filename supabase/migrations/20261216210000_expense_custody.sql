-- Personal cash custody. Roles are assigned separately to pinned memberships,
-- never from browser claims, page grants or an unverified employee number.
begin;
set local lock_timeout='5s';
lock table expense_private.entries in access exclusive mode;
do $guard$
begin
  if exists(select from expense_private.entries where removed_at is null and
    (status='pending' or (status='approved' and source='personal'))) or
    (select available from expense_private.cash_totals())<0 then
    raise exception 'Reconcile open V2 expenses before cutover';
  end if;
end $guard$;

alter table expense_private.members add column duty text not null default 'viewer'
  check(duty in ('viewer','management','custodian','recipient'));
create unique index one_custodian on expense_private.members(duty) where duty='custodian';
alter table expense_private.entries add column individual boolean not null default false;
alter table expense_private.entries alter column individual set default true;

create table expense_private.handovers(
 id uuid primary key, sender uuid not null, recipient uuid not null, check(sender<>recipient),
 flow text not null check(flow in ('issue','allocate','return','deposit')),
 fresh boolean not null default false check(not fresh or flow='issue'),
 amount numeric not null check(amount>0 and amount<100000000 and amount=round(amount,2)),
 sent timestamptz not null default clock_timestamp(), note text not null check(length(note)<=240),
 status text not null default 'pending' check(status in ('pending','accepted','declined','cancelled')),
 answered timestamptz, reason text check(length(reason)<=240), decided_by uuid,
 check((status='pending')=(answered is null))
);
create table expense_private.period(
 singleton boolean primary key check(singleton), first_day date not null, starts date not null,
 version bigint not null default 0, check(starts>=first_day and extract(dow from starts)=0)
);
insert into expense_private.period(singleton,first_day,starts)
 select true,d,d from (select (date_trunc('week',(now() at time zone 'Asia/Riyadh')+interval '1 day')-interval '1 day')::date d) s;
create table expense_private.counts(
 week date not null, account uuid not null, counted numeric not null check(counted>=0 and counted<10000000000 and round(counted,2)=counted),
 expected numeric not null, at_time timestamptz not null default clock_timestamp(), note text not null check(length(note)<=240)
);
create table expense_private.closings(
 id uuid primary key, week date not null, balances jsonb not null, closed_by uuid not null,
 closed_at timestamptz not null default clock_timestamp(), reopened_at timestamptz, reopened_by uuid, reason text
);
create unique index closed_week on expense_private.closings(week) where reopened_at is null;
alter table expense_private.handovers enable row level security;
alter table expense_private.period enable row level security;
alter table expense_private.counts enable row level security;
alter table expense_private.closings enable row level security;

create view expense_private.participants with (security_invoker=true) as
 select a.*,p.full_name,
 case when m.duty in ('management','custodian') and not a.full_access then 'viewer' else m.duty end duty
 from expense_private.active_members a join expense_private.members m using(account)
 join public.profiles p on p.id=a.account;

-- NULL represents the management reserve. A movement between holders always
-- creates equal and opposite postings. An invoice is debited only once.
create view expense_private.movements with (security_invoker=true) as
 select v.holder,(h.answered at time zone 'Asia/Riyadh')::date as day,v.delta,'transfer' as kind
 from expense_private.handovers h cross join lateral (values
   (case when h.flow<>'issue' then h.sender end,-h.amount),
   (case when h.flow<>'deposit' then h.recipient end,h.amount)
 ) v(holder,delta) where h.status='accepted'
 union all
 select case when individual and source='cash' then owner_id end,v.day,v.delta,e.kind
 from expense_private.entries e cross join lateral (values
   (e.posted_on,case when e.kind='funds' then e.amount else -e.amount end),
   (e.reversed_on,case when e.kind='funds' then -e.amount else e.amount end)
 ) v(day,delta) where v.day is not null and e.removed_at is null;

create view expense_private.wallets with (security_invoker=true) as
 with postings as (
   select holder,delta,kind,0::numeric held from expense_private.movements
   union all select owner_id,0,'invoice',amount from expense_private.entries
     where removed_at is null and source='cash' and status='pending'
   union all select case when flow<>'issue' then sender end,0,'transfer',amount
     from expense_private.handovers where status='pending' and not fresh
   union all select null::uuid,0,'opening',0
   union all select account,0,'opening',0 from expense_private.participants
 )
 select holder,coalesce(sum(delta) filter(where kind in ('funds','transfer') and delta>0),0) received,
   coalesce(-sum(delta) filter(where kind='transfer' and delta<0),0) distributed,
   coalesce(-sum(delta) filter(where kind='invoice'),0) spent,
   sum(held) reserved,sum(delta)-sum(held) available
 from postings group by holder;

-- Counts must match the Saturday balance. Later weeks can operate while an
-- earlier week is being reconciled. Keep each submission for audit.
create view expense_private.week_balances with (security_invoker=true) as
 with b as (
   select m.holder,sum(m.delta) balance from expense_private.movements m,expense_private.period w
   where m.day<w.starts+7 group by m.holder
   having sum(m.delta)<>0 or bool_or(m.day>=w.starts)
 )
 select b.*,p.emp_index code,c.counted,c.note,c.at_time,
   coalesce(c.expected=b.balance and c.counted=b.balance,false) confirmed
 from b left join public.profiles p on p.id=b.holder cross join expense_private.period w
 left join lateral (select * from expense_private.counts x where x.week=w.starts and x.account=b.holder
   order by at_time desc limit 1) c on true;

-- Keep the V2 invoice engine and its existing audit / attachment protections
-- private. Every public write must enter through the same serialization lock.
alter function public.expense_transition(uuid,text,jsonb) set schema expense_private;
alter function public.expense_overview(uuid) set schema expense_private;
revoke all on all tables in schema expense_private from public,anon,authenticated,service_role;
revoke all on all functions in schema expense_private from public,anon,authenticated,service_role;
create function expense_private.targets(actor uuid)
returns table(account uuid,code int,person text,flow text)
language sql stable set search_path='' as $$
  select b.account,b.employee_no::int,b.full_name,
    case when a.duty='management' then 'issue'
         when b.duty='management' then 'deposit'
         when a.duty='custodian' then 'allocate' else 'return' end
  from expense_private.participants a cross join expense_private.participants b
  where a.account=actor and ((a.duty='custodian' and b.duty in ('recipient','management'))
     or (a.duty in ('management','recipient') and b.duty='custodian'))
$$;

create function expense_private.blockers() returns integer language sql stable set search_path='' as $$
 select (select count(*) from expense_private.handovers h,expense_private.period w
    where status='pending' and (sent at time zone 'Asia/Riyadh')::date<w.starts+7)
  + (select count(*) from expense_private.entries e,expense_private.period w where e.removed_at is null
    and e.day<w.starts+7 and (e.status='pending' or (e.status='approved' and e.source='personal')))
$$;

create function public.expense_overview(actor uuid) returns jsonb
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
   'records',coalesce((select jsonb_agg(to_jsonb(h)||jsonb_build_object('fromCode',s.emp_index,'toCode',r.emp_index,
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

create function public.expense_transition(actor uuid, operation text, payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 manager boolean;
 me expense_private.participants;
 w expense_private.period;
 today date:=(now() at time zone 'Asia/Riyadh')::date;
 h expense_private.handovers;
 e expense_private.entries;
 result uuid;
 target uuid;
 dest record;
 qty numeric;
 expected numeric;
 msg text:=btrim(coalesce(payload->>'note',''));
 notify_user uuid;
begin
 -- The singleton write serializes all reservations, postings and closes.
 update expense_private.period set version=version+1 returning * into strict w;
 manager:=expense_private.scope(actor);
 select * into strict me from expense_private.participants where account=actor;
 if length(msg)>240 or operation is null or payload is null then raise check_violation; end if;
 if operation='send' then
   target:=(payload->>'recipient')::uuid;
   select * into dest from expense_private.targets(actor) where account=target;
   if not found or dest.flow is distinct from payload->>'flow' then raise insufficient_privilege; end if;
   qty:=(payload->>'amount')::numeric;
   insert into expense_private.handovers(id,sender,recipient,amount,flow,note,fresh)
     values((payload->>'key')::uuid,actor,target,qty,dest.flow,msg,coalesce((payload->>'fresh')::boolean,false)) returning * into h;
   result:=h.id;
   notify_user:=target;
 elsif operation in ('accept','decline','cancel') then
   select * into h from expense_private.handovers where id=(payload->>'id')::uuid
     and status='pending' and (case when operation='cancel' then sender else recipient end)=actor for update;
   if not found then raise no_data_found; end if;
   if operation='accept' and not exists(select from expense_private.targets(h.sender)
     where account=actor and flow=h.flow) then raise insufficient_privilege; end if;
   if operation='decline' and msg='' then raise check_violation; end if;
   -- New physical cash enters the company ledger only on receipt. A transfer
   -- out of existing management cash never creates a second funds entry.
   if operation='accept' and h.fresh then
     perform set_config('expense.action','funds',true);
     perform set_config('expense.note',h.note,true);
     insert into expense_private.entries(owner_id,day,kind,item,amount,changed_by,request_key,status,posted_on)
       values(h.sender,today,'funds','Cash handover · تسليم عهدة',h.amount,actor,h.id,'approved',today);
   end if;
   update expense_private.handovers set answered=clock_timestamp(),decided_by=actor,reason=msg,
     status=case operation when 'accept' then 'accepted' when 'decline' then 'declined' else 'cancelled' end
     where id=h.id;
   result:=h.id;
   notify_user:=case when operation='cancel' then h.recipient else h.sender end;
 elsif operation in ('count','close','reopen') then
   if w.starts is distinct from (payload->>'week')::date then raise no_data_found; end if;
   result:=(payload->>'key')::uuid;
   if result is null then raise check_violation; end if;
   if operation='reopen' then
     if me.duty<>'management' or msg='' then raise insufficient_privilege; end if;
     update expense_private.closings set reopened_by=actor,reopened_at=clock_timestamp(),reason=msg
       where week=w.starts-7 and reopened_at is null and id=(payload->>'id')::uuid;
     if not found then raise no_data_found; end if;
     update expense_private.period set starts=starts-7;
   elsif today<w.starts+7 then raise exception 'WEEK_OPEN' using errcode='P0001';
   elsif operation='count' then
     select balance into strict expected from expense_private.week_balances where holder=actor;
     if expected is distinct from (payload->>'expected')::numeric then raise no_data_found; end if;
     qty:=(payload->>'amount')::numeric;
     if qty<>expected and msg='' then raise exception 'COUNT_NOTE' using errcode='P0001'; end if;
     insert into expense_private.counts(week,account,counted,expected,note) values(w.starts,actor,qty,expected,msg);
   else
     if me.duty<>'management' then raise insufficient_privilege; end if;
     if (payload->>'version')::bigint is distinct from w.version-1 then raise no_data_found; end if;
     if expense_private.blockers()>0 or exists(select from expense_private.week_balances where holder is not null and not confirmed)
        then raise exception 'UNRESOLVED' using errcode='P0001'; end if;
     select coalesce(sum(balance),0) into expected from expense_private.week_balances where holder is null;
     if expected is distinct from (payload->>'amount')::numeric then raise exception 'RESERVE_COUNT' using errcode='P0001'; end if;
     insert into expense_private.closings(id,week,balances,closed_by)
       select result,w.starts,coalesce(jsonb_agg(to_jsonb(b) order by code nulls first),'[]'),actor from expense_private.week_balances b;
     update expense_private.period set starts=starts+7;
   end if;
 else
   if operation='funds' and me.duty<>'management' then raise insufficient_privilege; end if;
   if operation in ('invoice','edit','funds') and (payload->>'day')::date<w.starts then
     raise exception 'WEEK_LOCKED' using errcode='P0001';
   end if;
   if operation not in ('invoice','funds') then
     select * into e from expense_private.entries where id=(payload->>'id')::uuid and removed_at is null
       and (manager or owner_id=actor) for update;
     if not found then raise no_data_found; end if;
     if not e.individual or e.day<w.starts then raise exception 'WEEK_LOCKED' using errcode='P0001'; end if;
     if operation in ('approve','reject','reimburse','void') and e.owner_id=actor then
        raise exception 'SECOND_REVIEWER' using errcode='P0001';
     end if;
     if e.kind='funds' and (me.duty<>'management' or exists(select from expense_private.handovers where id=e.request_key)) then raise insufficient_privilege; end if;
     if operation='reimburse' and me.duty<>'management' then raise insufficient_privilege; end if;
   end if;
   result:=expense_private.expense_transition(actor,operation,payload);
 end if;

 if exists(select from expense_private.wallets where available<0) then
   raise exception 'INSUFFICIENT_CASH' using errcode='P0001';
 end if;
 if notify_user is not null and exists(select from expense_private.active_members where account=notify_user) then
   insert into public.notifications(user_id,message,event_type,action_url,push_sent_at)
   values(notify_user,case when operation='send' then
    'Confirm cash receipt in Expenses. · أكّد استلام العهدة في المصروفات.'
    else 'Cash handover updated. · تم تحديث تسليم العهدة.' end,
    'expense_handover','/?view=expenses',clock_timestamp());
 end if;
 if operation in ('send','accept','decline','cancel','count','close','reopen') then
   insert into public.expense_refresh(viewer)
     select account from expense_private.active_members where full_access or account in (actor,notify_user)
       or operation in ('close','reopen') order by account
     on conflict(viewer) do update set change_token=gen_random_uuid();
 end if;
 return result;
end $$;

revoke all on function expense_private.targets(uuid),expense_private.blockers() from public,anon,authenticated,service_role;
revoke all on function public.expense_overview(uuid),public.expense_transition(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.expense_overview(uuid),public.expense_transition(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
