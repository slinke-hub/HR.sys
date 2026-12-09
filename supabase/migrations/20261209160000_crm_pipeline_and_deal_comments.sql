BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '120s';

-- Pipeline presentation is handled in the client. Production currently has
-- active DISCUSSION deals, and internal approval/design workflows still write
-- NEGOTIATION. Preserve the deployed database constraints and security-gated
-- workflow functions; this migration only adds collaboration storage/RPCs.

CREATE TABLE IF NOT EXISTS public.crm_deal_watchers (
  deal_id uuid NOT NULL REFERENCES public.crm_deals(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deal_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.crm_deal_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.crm_deals(id) ON DELETE CASCADE,
  parent_comment_id uuid,
  author_id uuid NOT NULL REFERENCES public.profiles(id),
  content text NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, deal_id),
  CONSTRAINT crm_deal_comments_parent_same_deal_fk
    FOREIGN KEY (parent_comment_id, deal_id)
    REFERENCES public.crm_deal_comments(id, deal_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS crm_deal_comments_deal_created_idx
  ON public.crm_deal_comments(deal_id, created_at, id);
CREATE INDEX IF NOT EXISTS crm_deal_watchers_user_idx
  ON public.crm_deal_watchers(user_id, deal_id);
ALTER TABLE public.crm_deal_watchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_deal_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_deal_watchers, public.crm_deal_comments FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_comment_on_crm_deal(p_deal_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_user_id IS NOT NULL
     AND public.can_access_crm(p_user_id)
     AND EXISTS (
       SELECT 1
         FROM public.crm_deals deal
         JOIN public.profiles viewer ON viewer.id = p_user_id AND viewer.is_active IS DISTINCT FROM false
         LEFT JOIN public.profiles assignee ON assignee.id = deal.assigned_to
         LEFT JOIN public.departments department ON department.id = assignee.department_id
        WHERE deal.id = p_deal_id
          AND (
            deal.assigned_to = p_user_id
            OR EXISTS (SELECT 1 FROM public.crm_deal_watchers watcher WHERE watcher.deal_id = deal.id AND watcher.user_id = p_user_id)
            OR (
              viewer.id = assignee.manager_id
              OR viewer.id = department.head_id
            )
          )
     );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_crm_deal_watchers(p_deal_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_user_id IS NOT NULL
     AND public.can_access_crm(p_user_id)
     AND EXISTS (
       SELECT 1
         FROM public.crm_deals deal
         JOIN public.profiles viewer ON viewer.id = p_user_id AND viewer.is_active IS DISTINCT FROM false
         LEFT JOIN public.profiles assignee ON assignee.id = deal.assigned_to
         LEFT JOIN public.departments department ON department.id = assignee.department_id
        WHERE deal.id = p_deal_id
          AND (
            deal.assigned_to = p_user_id
            OR (
              viewer.id = assignee.manager_id
              OR viewer.id = department.head_id
            )
          )
     );
$$;

CREATE OR REPLACE FUNCTION public.get_crm_deal_collaboration_secure(p_deal_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_can_comment boolean := public.can_comment_on_crm_deal(p_deal_id, auth.uid());
  v_can_manage boolean := public.can_manage_crm_deal_watchers(p_deal_id, auth.uid());
  v_comments jsonb := '[]'::jsonb;
  v_watchers jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_crm(auth.uid()) THEN
    RAISE EXCEPTION 'CRM access denied' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.crm_deals WHERE id = p_deal_id) THEN
    RAISE EXCEPTION 'CRM deal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_can_comment THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object('id', comment.id, 'deal_id', comment.deal_id,
        'parent_comment_id', comment.parent_comment_id, 'author_id', comment.author_id,
        'content', comment.content, 'created_at', comment.created_at,
        'profiles', jsonb_build_object('id', author.id, 'full_name', author.full_name,
          'display_name_ar', author.display_name_ar, 'job_title', author.job_title, 'emp_index', author.emp_index))
      ORDER BY comment.created_at, comment.id
    ), '[]'::jsonb)
      INTO v_comments
      FROM public.crm_deal_comments comment
      JOIN public.profiles author ON author.id = comment.author_id
     WHERE comment.deal_id = p_deal_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', profile.id, 'full_name', profile.full_name,
      'display_name_ar', profile.display_name_ar, 'job_title', profile.job_title, 'emp_index', profile.emp_index)
      ORDER BY profile.emp_index), '[]'::jsonb)
      INTO v_watchers
      FROM public.crm_deal_watchers watcher
      JOIN public.profiles profile ON profile.id = watcher.user_id
     WHERE watcher.deal_id = p_deal_id;
  END IF;
  RETURN jsonb_build_object('can_comment', v_can_comment, 'can_manage_watchers', v_can_manage,
    'comments', v_comments, 'watchers', v_watchers);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_crm_deal_comment_secure(
  p_deal_id uuid, p_content text, p_parent_comment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_content text := BTRIM(COALESCE(p_content, ''));
  v_comment public.crm_deal_comments%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_comment_on_crm_deal(p_deal_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized to comment on this deal' USING ERRCODE = '42501';
  END IF;
  IF length(v_content) < 1 OR length(v_content) > 4000 THEN
    RAISE EXCEPTION 'Comment must contain between 1 and 4000 characters' USING ERRCODE = '22023';
  END IF;
  IF p_parent_comment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.crm_deal_comments WHERE id = p_parent_comment_id AND deal_id = p_deal_id
  ) THEN
    RAISE EXCEPTION 'Reply target not found on this deal' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.crm_deal_comments(deal_id, parent_comment_id, author_id, content)
  VALUES (p_deal_id, p_parent_comment_id, auth.uid(), v_content)
  RETURNING * INTO v_comment;
  INSERT INTO public.crm_deal_activity(deal_id, action, note, actor_id)
  VALUES (p_deal_id, CASE WHEN p_parent_comment_id IS NULL THEN 'COMMENT_ADDED' ELSE 'COMMENT_REPLY_ADDED' END,
    'Deal comment added', auth.uid());
  RETURN to_jsonb(v_comment);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_crm_deal_watcher_secure(p_deal_id uuid, p_user_id uuid, p_is_watching boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_crm_deal_watchers(p_deal_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized to manage watchers for this deal' USING ERRCODE = '42501';
  END IF;
  IF p_is_watching THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND is_active IS DISTINCT FROM false)
       OR NOT public.can_access_crm(p_user_id) THEN
      RAISE EXCEPTION 'Watcher must be an active CRM-authorized employee' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.crm_deal_watchers(deal_id, user_id, added_by)
    VALUES (p_deal_id, p_user_id, auth.uid())
    ON CONFLICT (deal_id, user_id) DO NOTHING;
  ELSE
    DELETE FROM public.crm_deal_watchers WHERE deal_id = p_deal_id AND user_id = p_user_id;
  END IF;
  INSERT INTO public.crm_deal_activity(deal_id, action, note, actor_id)
  VALUES (p_deal_id, CASE WHEN p_is_watching THEN 'WATCHER_ADDED' ELSE 'WATCHER_REMOVED' END,
    'Deal watcher list updated', auth.uid());
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.can_comment_on_crm_deal(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_manage_crm_deal_watchers(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_crm_deal_collaboration_secure(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_crm_deal_comment_secure(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_crm_deal_watcher_secure(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_deal_collaboration_secure(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_crm_deal_comment_secure(uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_crm_deal_watcher_secure(uuid, uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
