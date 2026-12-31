-- Preserve category-level outcome codes and the source workbook's summary flags.
ALTER TABLE public.call_quality_records
  ADD COLUMN IF NOT EXISTS rubric_results jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS incomplete_count integer NOT NULL DEFAULT 0 CHECK (incomplete_count >= 0),
  ADD COLUMN IF NOT EXISTS wrong_count integer NOT NULL DEFAULT 0 CHECK (wrong_count >= 0);
