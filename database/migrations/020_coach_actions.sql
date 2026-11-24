-- All-in-one coach: besides meals, the coach drafts workouts, weigh-ins and cardio. A draft is a pending row here;
-- nothing reaches workouts / body_measurements / activities until the user confirms (a "Save" tap or a "yes").

CREATE TABLE IF NOT EXISTS public.coach_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('workout', 'weight', 'activity')),
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'saved', 'discarded')),
  result_id UUID,
  source TEXT NOT NULL DEFAULT 'coach',
  source_version TEXT,
  confidence NUMERIC(3, 2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS coach_actions_user_idx ON public.coach_actions (user_id, created_at DESC);

ALTER TABLE public.coach_actions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coach_actions_own ON public.coach_actions;
CREATE POLICY coach_actions_own ON public.coach_actions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Runs and walks told to the coach have no GPS track.
ALTER TABLE public.activities DROP CONSTRAINT IF EXISTS activities_source_check;
ALTER TABLE public.activities ADD CONSTRAINT activities_source_check
  CHECK (source IN ('native_gps', 'apple_health', 'health_connect', 'gpx', 'fit', 'manual'));
