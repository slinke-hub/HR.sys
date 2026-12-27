-- Stop dispatch and hide the controls. Keep the V2 board, saved rules and run history.
begin;
set local lock_timeout='3s';
update tm2_web.gate set schedule_until=null where singleton and version='tm2-web-1';
select cron.unschedule(jobid) from cron.job where jobname='tm2-web-schedules'
 and command='select tm2_web.run_due()' and username=current_user;
select staging,coalesce(enabled_until>now(),false) as board,coalesce(schedule_until>now(),false) as enabled,
 (select count(*) from cron.job where jobname='tm2-web-schedules' and active and command='select tm2_web.run_due()') as jobs,
 (select count(*) from tm2_web.rule) as rules,
 (select count(*) from tm2_web.execution) as executions,
 has_function_privilege('authenticated','tm2_web.run_due()','execute') as public_worker
 from tm2_web.gate;
commit;
