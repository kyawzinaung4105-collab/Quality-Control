-- Owner-editable scoring rubric (P/I/W points per category).
-- The app falls back to the workbook defaults in src/data/qualityRubric.ts
-- when this table is empty or the migration has not been applied yet.
CREATE TABLE IF NOT EXISTS public.rubric_config (
  id text PRIMARY KEY,
  config jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rubric_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rubric_config FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rubric_config TO authenticated;

DROP POLICY IF EXISTS "Authenticated workspace can read rubric config" ON public.rubric_config;
CREATE POLICY "Authenticated workspace can read rubric config"
  ON public.rubric_config FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated workspace can add rubric config" ON public.rubric_config;
CREATE POLICY "Authenticated workspace can add rubric config"
  ON public.rubric_config FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated workspace can update rubric config" ON public.rubric_config;
CREATE POLICY "Authenticated workspace can update rubric config"
  ON public.rubric_config FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated workspace can delete rubric config" ON public.rubric_config;
CREATE POLICY "Authenticated workspace can delete rubric config"
  ON public.rubric_config FOR DELETE TO authenticated USING (true);

-- Scores for owner-added categories that have no dedicated column.
ALTER TABLE public.call_quality_records
  ADD COLUMN IF NOT EXISTS extra_scores jsonb;
