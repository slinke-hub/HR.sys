-- Preserve the existing authorization, financial redaction and EXECUTE grants.
-- The left join also covers creators whose employee accounts are now inactive.
CREATE OR REPLACE FUNCTION public.list_crm_deals_secure()
RETURNS SETOF JSONB
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        to_jsonb(deal)
        || jsonb_build_object(
            'amount', CASE
                WHEN public.can_view_business_financials(auth.uid()) THEN to_jsonb(deal.amount)
                ELSE 'null'::JSONB
            END,
            'created_by_employee', CASE WHEN creator.id IS NULL THEN NULL ELSE
                jsonb_build_object('full_name', creator.full_name, 'display_name_ar', creator.display_name_ar)
            END,
            'crm_clients', CASE WHEN client.id IS NULL THEN NULL ELSE to_jsonb(client) END
        )
    FROM public.crm_deals deal
    LEFT JOIN public.profiles creator ON creator.id = deal.created_by
    LEFT JOIN public.crm_clients client ON client.id = deal.client_id
    WHERE auth.uid() IS NOT NULL
      AND public.can_access_crm(auth.uid())
    ORDER BY deal.created_at DESC;
$$;
