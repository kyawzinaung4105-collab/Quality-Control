-- Store workbook defect descriptions per rubric category for coaching reviews.
ALTER TABLE public.call_quality_records
  ADD COLUMN IF NOT EXISTS defect_details jsonb NOT NULL DEFAULT '{}'::jsonb;
