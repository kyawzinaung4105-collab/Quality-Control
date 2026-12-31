/*
# Create call quality records for the management dashboard

1. New Tables
- `call_quality_records` stores one scored call per row so the dashboard can show raw records and calculated quality insights.
- `call_date` is the date the call was handled.
- `agent_name` is the agent who handled the call.
- `team_name` is the team or queue the agent belongs to.
- `customer_name` is an optional customer reference.
- `call_type` describes the call category.
- `duration_seconds` stores the call duration in seconds.
- `greeting_score`, `verification_score`, `communication_score`, `resolution_score`, `closing_score`, and `compliance_score` store 0-100 quality dimensions.
- `overall_score` stores the final 0-100 quality score.
- `result` stores the review outcome.
- `risk_level` stores the management risk signal.
- `notes` stores reviewer notes and coaching context.
- `created_at` stores when the record was added.

2. Security
- Enable row level security on the shared single-tenant table.
- Grant the anon and authenticated roles only the CRUD operations used by this no-login dashboard.
- Add separate policies for SELECT, INSERT, UPDATE, and DELETE. This app is intentionally single-tenant and used by the owner, so each policy permits the shared workspace rows.

3. Important Notes
- No sign-in or user ownership is added because the requested tool is for one internal workspace.
- Check constraints keep imported score values within the expected 0-100 range and prevent negative call durations.
*/

CREATE TABLE IF NOT EXISTS public.call_quality_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_date date NOT NULL DEFAULT CURRENT_DATE,
  agent_name text NOT NULL,
  team_name text NOT NULL DEFAULT 'Customer Care',
  customer_name text,
  call_type text NOT NULL DEFAULT 'Inbound',
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  greeting_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (greeting_score >= 0 AND greeting_score <= 100),
  verification_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (verification_score >= 0 AND verification_score <= 100),
  communication_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (communication_score >= 0 AND communication_score <= 100),
  resolution_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (resolution_score >= 0 AND resolution_score <= 100),
  closing_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (closing_score >= 0 AND closing_score <= 100),
  compliance_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (compliance_score >= 0 AND compliance_score <= 100),
  overall_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (overall_score >= 0 AND overall_score <= 100),
  result text NOT NULL DEFAULT 'Pass' CHECK (result IN ('Pass', 'Needs coaching', 'Critical')),
  risk_level text NOT NULL DEFAULT 'Low' CHECK (risk_level IN ('Low', 'Medium', 'High')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS call_quality_records_call_date_idx ON public.call_quality_records (call_date DESC);
CREATE INDEX IF NOT EXISTS call_quality_records_agent_name_idx ON public.call_quality_records (agent_name);
CREATE INDEX IF NOT EXISTS call_quality_records_team_name_idx ON public.call_quality_records (team_name);

ALTER TABLE public.call_quality_records ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.call_quality_records TO anon, authenticated;

DROP POLICY IF EXISTS "Shared workspace can read call records" ON public.call_quality_records;
CREATE POLICY "Shared workspace can read call records"
ON public.call_quality_records FOR SELECT
TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Shared workspace can add call records" ON public.call_quality_records;
CREATE POLICY "Shared workspace can add call records"
ON public.call_quality_records FOR INSERT
TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Shared workspace can update call records" ON public.call_quality_records;
CREATE POLICY "Shared workspace can update call records"
ON public.call_quality_records FOR UPDATE
TO anon, authenticated
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Shared workspace can delete call records" ON public.call_quality_records;
CREATE POLICY "Shared workspace can delete call records"
ON public.call_quality_records FOR DELETE
TO anon, authenticated
USING (true);