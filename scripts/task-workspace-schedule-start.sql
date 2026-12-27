-- Production only, after the web release and successful Staging checks.
begin;
set local lock_timeout='3s';
do $$ begin
 if not exists(select from tm2_web.gate where singleton and staging is false and version='tm2-web-1' and enabled_until>now() and schedule_until is null for update)
 or exists(select from cron.job where jobname='tm2-web-schedules')
 or not exists(select from pg_trigger where tgrelid='public.tasks'::regclass and tgname='zz_tm2_web_manual_only' and tgenabled='O')
 or has_function_privilege('authenticated','tm2_web.run_due()','execute')
 or has_function_privilege('anon','public.tm2_web(jsonb)','execute')
 or has_schema_privilege('authenticated','tm2_web','usage')
 then raise exception 'Check scheduler state'; end if;
 perform cron.schedule('tm2-web-schedules','*/5 * * * *','select tm2_web.run_due()');
 update tm2_web.gate set schedule_until='infinity' where singleton and staging is false;
end $$;
select staging,coalesce(enabled_until>now(),false) as board,coalesce(schedule_until>now(),false) as enabled,
 (select count(*) from cron.job where jobname='tm2-web-schedules' and active and command='select tm2_web.run_due()') as jobs,
 (select count(*) from tm2_web.rule) as rules,
 (select count(*) from tm2_web.execution) as executions,
 has_function_privilege('authenticated','tm2_web.run_due()','execute') as public_worker
 from tm2_web.gate;
commit;
