-- Retain the workbook identifiers needed to locate a recording during authorized QA.
ALTER TABLE public.call_quality_records
  ADD COLUMN IF NOT EXISTS client_id text,
  ADD COLUMN IF NOT EXISTS phone_number text;

-- Snapshot the exact audit references discussed in each coaching session so history
-- remains meaningful if a raw audit is later edited or removed.
ALTER TABLE public.coaching_sessions
  ADD COLUMN IF NOT EXISTS evidence jsonb NOT NULL DEFAULT '[]'::jsonb;
