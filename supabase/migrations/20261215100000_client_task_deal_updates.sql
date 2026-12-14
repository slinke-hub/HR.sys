create or replace function public.can_comment_on_crm_deal(p_deal_id uuid, p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select p_user_id is not null and public.can_access_crm(p_user_id) and exists (
    select 1 from public.crm_deals deal
    join public.profiles viewer on viewer.id = p_user_id and viewer.is_active is distinct from false
    left join public.profiles assignee on assignee.id = deal.assigned_to
    left join public.departments department on department.id = assignee.department_id
    where deal.id = p_deal_id and (
      deal.assigned_to = p_user_id or p_user_id = any(deal.assignee_ids)
      or exists (select 1 from public.crm_deal_watchers w where w.deal_id = deal.id and w.user_id = p_user_id)
      or viewer.id = assignee.manager_id or viewer.id = department.head_id
    )
  );
$$;

-- Keep general task access, file access and mutation permissions separate.
create or replace function public.my_watched_task_updates(p_task_id uuid default null, p_content text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or public.is_mq20_profile(viewer) or not exists (
    select 1 from public.profiles p where p.id = viewer and p.is_active is true
  ) then
    raise insufficient_privilege;
  end if;
  if p_task_id is null and p_content is null then
    return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title) order by t.title, t.id), '[]')
      from public.tasks t where t.archived_at is null and viewer = any(t.watchers));
  end if;
  perform 1 from public.tasks t where t.id = p_task_id and t.archived_at is null and viewer = any(t.watchers) for share;
  if not found then
    raise insufficient_privilege;
  end if;
  if p_content is not null then
    if p_content !~ '[^[:space:]]' or length(p_content) > 4000 then
      raise invalid_parameter_value;
    end if;
    insert into public.task_comments(task_id, user_id, content, attachments)
    values (p_task_id, viewer, btrim(p_content), '[]'::jsonb);
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'content', c.content, 'created_at', c.created_at,
    'profiles', jsonb_build_object('full_name', p.full_name, 'display_name_ar', p.display_name_ar)
  ) order by c.created_at, c.id), '[]')
    from public.task_comments c left join public.profiles p on p.id = c.user_id where c.task_id = p_task_id);
end;
$$;
revoke all on function public.my_watched_task_updates(uuid,text) from public, anon, authenticated;
grant execute on function public.my_watched_task_updates(uuid,text) to authenticated;
