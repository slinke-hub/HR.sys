-- A quotation is sufficient for a file submission from Discussion.
-- Preserve the separate Design task checks, caller checks, transaction guard and grants.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';
do $migration$
declare
  fn regprocedure;
  baseline text;
  expected text;
  body text;
  ddl text;
  patched text;
  prior_acl aclitem[];
  previous text;
  updated text;
begin
  for fn,baseline,expected,previous,updated in select * from (values
    ('hrsys_private.crm_quote_proposal_submission_ready(uuid)'::regprocedure,
     'b74c706debaa15958749f7b00b0042ce','272d9651658fa02779f6f86b06e1ab00',
     $old$          AND context.deal_id = p_deal_id
          AND EXISTS (
            SELECT 1 FROM public.crm_deal_attachments source_file
            WHERE source_file.deal_id = p_deal_id AND source_file.category = 'QUOTATION'
              AND source_file.is_archived = false AND NULLIF(BTRIM(source_file.file_url), '') IS NOT NULL
          )
          AND EXISTS (
            SELECT 1 FROM public.crm_deal_attachments source_file
            WHERE source_file.deal_id = p_deal_id AND source_file.category = 'PROPOSAL'
              AND source_file.is_archived = false AND NULLIF(BTRIM(source_file.file_url), '') IS NOT NULL
              AND NULLIF(BTRIM(source_file.description), '') IS NOT NULL AND source_file.file_type LIKE 'image/%'
          )$old$,
     $new$          AND context.deal_id = p_deal_id
          AND EXISTS (
            SELECT 1 FROM public.crm_deal_attachments source_file
            WHERE source_file.deal_id = p_deal_id AND source_file.category = 'QUOTATION'
              AND source_file.is_archived = false AND NULLIF(BTRIM(source_file.file_url), '') IS NOT NULL
          )$new$),
    ('public.start_crm_quote_proposal_and_advance(uuid)'::regprocedure,
     'c4f1ae9646ab257c5ef5d9e306b53afb','023b41d836f08a5b144ec4ab82557669',
     $old$      ) OR NOT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id = p_deal_id AND category = 'PROPOSAL' AND is_archived = false
           AND NULLIF(BTRIM(file_url), '') IS NOT NULL
           AND NULLIF(BTRIM(description), '') IS NOT NULL
           AND file_type LIKE 'image/%'
      ) THEN
        RAISE EXCEPTION 'Quote and described proposal image are required' USING ERRCODE = '23514';
      END IF;$old$,
     $new$      ) THEN
        RAISE EXCEPTION 'Quotation required' USING ERRCODE = '23514';
      END IF;$new$)
  ) as changes(signature,revision,expected_revision,old_text,new_text) loop
    select replace(prosrc,chr(13),''),replace(pg_get_functiondef(oid),chr(13),''),proacl
      into strict body,ddl,prior_acl from pg_proc where oid=fn and prosecdef
      and proowner='postgres'::regrole and proconfig=array['search_path=public, pg_temp'];
    if md5(body)=expected then continue; end if;
    previous:=replace(previous,chr(13),'');
    updated:=replace(updated,chr(13),'');
    if md5(body)<>baseline or array_length(string_to_array(body,previous),1)<>2 then
      raise exception 'Unexpected quotation workflow definition %',fn;
    end if;
    patched:=replace(body,previous,updated);
    if fn='public.start_crm_quote_proposal_and_advance(uuid)'::regprocedure then
      patched:=replace(patched,'deal_row public.crm_deals%ROWTYPE;',
        'deal_row public.crm_deals%ROWTYPE; has_proposal boolean;');
      patched:=replace(patched,'INSERT INTO hrsys_private.crm_quote_proposal_file_handoff_context',
        replace($check$SELECT EXISTS (
        SELECT 1 FROM public.crm_deal_attachments
         WHERE deal_id=p_deal_id AND category='PROPOSAL' AND NOT is_archived
           AND NULLIF(BTRIM(file_url),'') IS NOT NULL
      ) INTO has_proposal;
      INSERT INTO hrsys_private.crm_quote_proposal_file_handoff_context$check$,chr(13),''));
      patched:=replace(patched,$a$approval_type = 'QUOTE_PROPOSAL'$a$,
        $b$approval_type = CASE WHEN has_proposal THEN 'QUOTE_PROPOSAL' ELSE 'QUOTE' END$b$);
      patched:=replace(patched,$a$workflow_status = 'DESIGN_IN_PROGRESS'$a$,
        $b$workflow_status = CASE WHEN has_proposal THEN 'DESIGN_IN_PROGRESS' ELSE workflow_status END$b$);
      patched:=replace(patched,$a$'Required Quote & Proposal files uploaded; no Design task was created.'$a$,
        $b$CASE WHEN has_proposal THEN 'Quotation and proposal submitted.' ELSE 'Quotation submitted.' END$b$);
    end if;
    if md5(patched)<>expected then raise exception 'Unexpected SQL change %',fn; end if;
    execute replace(ddl,body,patched);
    if not exists(select 1 from pg_proc where oid=fn and prosrc=patched
        and proacl is not distinct from prior_acl and prosecdef and proowner='postgres'::regrole
        and proconfig=array['search_path=public, pg_temp']) then
      raise exception 'Quotation workflow verification failed %',fn;
    end if;
  end loop;
end $migration$;
commit;
