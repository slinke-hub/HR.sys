begin;
set local lock_timeout='2s';
set local statement_timeout='25s';
do $$ begin
 if current_database()<>'postgres' or
 (select md5(string_agg(oid::text||relname,',' order by relname)) from pg_class
 where relnamespace='public'::regnamespace and relname in ('tasks','profiles','task_activity','notifications','task_attachments','projects'))
 not in ('c04e0ca28e10fbbbe7bbc63bcb4cc70d','bac3e71ed66deb35a7690e730f551668')
 then raise exception 'Unknown HR.sys schema'; end if;
end $$;
lock table tm2_web.gate,tm2_web.detail,tm2_web.member,tm2_web.project,tm2_web.pref,
 tm2_web.receipt,tm2_web.intent,tm2_web.execution,tm2_web.rule,tm2_web.permit in access exclusive mode;
do $$ begin
 if not exists(select from tm2_web.gate where version='tm2-web-1' and enabled_until is null)
 then raise exception 'Disable pilot before removal'; end if;
 if exists(select from tm2_web.detail) or exists(select from tm2_web.member)
 or exists(select from tm2_web.project) or exists(select from tm2_web.pref)
 or exists(select from tm2_web.receipt) or exists(select from tm2_web.intent)
 or exists(select from tm2_web.execution) or exists(select from tm2_web.rule)
 or exists(select from tm2_web.permit)
 then raise exception 'Pilot history exists. Keep the gate closed and preserve the data'; end if;
end $$;
drop trigger tm2_web_notice on public.notifications;
drop trigger tm2_web_mail on public.task_email_outbox;
drop function tm2_web.isolate_notice();
drop trigger zz_tm2_web_manual_only on public.tasks;
drop function public.tm2_web(jsonb);
drop function tm2_web.v2(text,jsonb),tm2_web.access(uuid,text),tm2_web.page(uuid,uuid,integer),tm2_web.eligible(),tm2_web.guard();
drop table tm2_web.member,tm2_web.project,tm2_web.gate,tm2_web.permit,tm2_web.execution,tm2_web.rule,tm2_web.receipt,tm2_web.intent,tm2_web.pref,tm2_web.detail;
drop schema tm2_web restrict;

commit;
