-- Keep a durable history of coaching delivered to each agent.
CREATE TABLE IF NOT EXISTS public.coaching_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_name text NOT NULL,
  coached_on date NOT NULL DEFAULT CURRENT_DATE,
  coach_name text,
  focus_areas text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS coaching_sessions_agent_date_idx
  ON public.coaching_sessions (agent_name, coached_on DESC, created_at DESC);

ALTER TABLE public.coaching_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.coaching_sessions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coaching_sessions TO authenticated;

DROP POLICY IF EXISTS "Authenticated workspace can read coaching sessions" ON public.coaching_sessions;
CREATE POLICY "Authenticated workspace can read coaching sessions"
  ON public.coaching_sessions FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated workspace can add coaching sessions" ON public.coaching_sessions;
CREATE POLICY "Authenticated workspace can add coaching sessions"
  ON public.coaching_sessions FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated workspace can update coaching sessions" ON public.coaching_sessions;
CREATE POLICY "Authenticated workspace can update coaching sessions"
  ON public.coaching_sessions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated workspace can delete coaching sessions" ON public.coaching_sessions;
CREATE POLICY "Authenticated workspace can delete coaching sessions"
  ON public.coaching_sessions FOR DELETE TO authenticated USING (true);
