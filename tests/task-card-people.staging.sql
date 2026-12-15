-- Staging only. Roll back every synthetic profile, task, comment and activity entry.
begin;
set local statement_timeout='20s';
do $setup$
declare
  team uuid:=gen_random_uuid(); other_team uuid:=gen_random_uuid();
  ids uuid[]:=array(select gen_random_uuid() from generate_series(1,10));
  item uuid; standalone uuid; list_id uuid; group_name text:='Card fixture '||team::text;
begin
  insert into public.departments(id,name) values(team,group_name),(other_team,group_name||' other');
  insert into public.job_titles(department_id,name) values(team,group_name),(other_team,group_name||' other');
  insert into auth.users(id,email) select id,id::text||'@example.invalid' from unnest(ids) id;
  insert into public.profiles(id,full_name,display_name_ar,role,is_active,department_id,job_title)
    select id,'Card fixture '||n,'موظف '||n,case when n=7 then 'ADMIN' else 'EMPLOYEE' end,
      n<>10,case when n in (9,10) then other_team else team end,case when n in (9,10) then group_name||' other' else group_name end
    from unnest(ids) with ordinality x(id,n) on conflict(id) do update set
      full_name=excluded.full_name,display_name_ar=excluded.display_name_ar,role=excluded.role,
      is_active=excluded.is_active,department_id=excluded.department_id,job_title=excluded.job_title;
  update public.departments set head_id=ids[6] where id=team;
  update public.departments set head_id=ids[9] where id=other_team;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  insert into public.task_lists(name,owner_id,visible_to_all,department_id)
    values('Card fixture',ids[1],false,team) returning id into list_id;
  insert into public.tasks(task_list_id,department,title,description,created_by,assignee_id,assignee_ids,
      watchers,supervisor_id,status,visibility)
    values(list_id,'Administrative','Card fixture','Private fixture',ids[1],ids[2],array[ids[2],ids[3]],
      array[ids[4]],ids[5],'in_progress','team') returning id into item;
  perform set_config('request.jwt.claim.sub',ids[7]::text,true);
  insert into public.tasks(department,title,created_by,assignee_id,supervisor_id,status)
    values('Administrative','Supervisor fixture',ids[7],ids[2],ids[5],'todo') returning id into standalone;
  perform set_config('test.task_card',jsonb_build_object('ids',ids,'item',item,'standalone',standalone)::text,true);
end $setup$;
set local role authenticated;
do $checks$
declare
  d jsonb:=current_setting('test.task_card')::jsonb;
  item uuid:=(d->>'item')::uuid; card jsonb; i int;
begin
  for i in 0..6 loop
    perform set_config('request.jwt.claim.sub',d->'ids'->>i,true);
    if i=4 then
      if public.get_task_secure((d->>'standalone')::uuid) is null then raise exception 'Supervisor denied'; end if;
      perform public.add_task_comment((d->>'standalone')::uuid,'Supervisor update','[]'::jsonb);
      continue;
    end if;
    select public.get_task_secure(item) into card;
    if card->>'description' is distinct from 'Private fixture' or card->>'can_open_task' is distinct from 'true'
      then raise exception 'Missing detail access for fixture %',i; end if;
    perform public.add_task_comment(item,'Synthetic update','[]'::jsonb);
  end loop;
  if (select count(*) from public.list_task_comments_secure(item))<>6 then raise exception 'Missing discussion'; end if;
  for i in 7..9 loop
    perform set_config('request.jwt.claim.sub',d->'ids'->>i,true);
    select r into card from public.list_accessible_tasks_secure() r where r->>'id'=item::text;
    if i=7 then
      if card->>'can_open_task' is distinct from 'false' or jsonb_array_length(card->'card_people')<>3
        or card ?| array['description','watchers','content_links','supervisor_id','submission_links','visible_to']
        or not (card->'card_people' @> '[{"full_name":"Card fixture 1"},{"full_name":"Card fixture 2"},{"display_name_ar":"موظف 3"}]'::jsonb)
        or exists(select from jsonb_array_elements(card->'card_people') p
                  where (p-array['id','full_name','display_name_ar'])<>'{}'::jsonb)
      then raise exception 'Card projection failed'; end if;
    elsif card is not null then raise exception 'Unrelated or inactive user received card'; end if;
    if public.get_task_secure(item) is not null or exists(select from public.tasks where id=item)
       or exists(select from public.list_task_comments_secure(item))
       or exists(select from public.task_comments where task_id=item)
      then raise exception 'Private detail exposed to fixture %',i; end if;
    begin
      perform public.add_task_comment(item,'Unauthorized','[]'::jsonb);
      raise exception 'Comment RPC allowed';
    exception when insufficient_privilege then null; end;
    begin
      insert into public.task_comments(task_id,user_id,content) values(item,auth.uid(),'Unauthorized');
      raise exception 'Direct comment allowed';
    exception when insufficient_privilege then null; end;
  end loop;
end $checks$;
reset role;
do $former$
declare
  d jsonb:=current_setting('test.task_card')::jsonb; card jsonb;
begin
  perform set_config('request.jwt.claim.sub',d->'ids'->>6,true);
  update public.profiles set is_active=false where id=(d->'ids'->>0)::uuid;
  perform set_config('request.jwt.claim.sub',d->'ids'->>7,true);
  select r into card from public.list_accessible_tasks_secure() r where r->>'id'=d->>'item';
  if (card->'card_people' @> '[{"full_name":"Card fixture 1"}]'::jsonb) is not true
    then raise exception 'Former creator missing'; end if;
end $former$;
select 'PASS creator, multiple assignees, watcher, supervisor, department head, admin, peers, former creator' as tests;
rollback;
