-- Replace the prototype's public shared-table access with authenticated access.
-- Existing Supabase projects should run this migration before using shared mode.
REVOKE ALL ON TABLE public.call_quality_records FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.call_quality_records TO authenticated;

DROP POLICY IF EXISTS "Shared workspace can read call records" ON public.call_quality_records;
DROP POLICY IF EXISTS "Shared workspace can add call records" ON public.call_quality_records;
DROP POLICY IF EXISTS "Shared workspace can update call records" ON public.call_quality_records;
DROP POLICY IF EXISTS "Shared workspace can delete call records" ON public.call_quality_records;
DROP POLICY IF EXISTS "Authenticated workspace can read call records" ON public.call_quality_records;
DROP POLICY IF EXISTS "Authenticated workspace can add call records" ON public.call_quality_records;
DROP POLICY IF EXISTS "Authenticated workspace can update call records" ON public.call_quality_records;
DROP POLICY IF EXISTS "Authenticated workspace can delete call records" ON public.call_quality_records;

CREATE POLICY "Authenticated workspace can read call records"
ON public.call_quality_records FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated workspace can add call records"
ON public.call_quality_records FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated workspace can update call records"
ON public.call_quality_records FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated workspace can delete call records"
ON public.call_quality_records FOR DELETE TO authenticated USING (true);
