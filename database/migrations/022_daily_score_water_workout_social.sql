-- Additive only. Water tracking and personal goals, provenance for imported health data, deeper set logging,
-- comment replies and content reports. Existing tables daily_scores and health_daily are reused (they had no
-- code path yet) instead of adding parallel tables.

-- ---------- water ----------
CREATE TABLE IF NOT EXISTS public.water_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles (id) ON DELETE CASCADE,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  amount_ml INTEGER NOT NULL CHECK (amount_ml BETWEEN 1 AND 5000),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS water_logs_user_time_idx ON public.water_logs (user_id, logged_at DESC);
ALTER TABLE public.water_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS water_logs_own ON public.water_logs;
CREATE POLICY water_logs_own ON public.water_logs FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ---------- personal goals (rings, score, body) ----------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS water_target_ml INTEGER NOT NULL DEFAULT 2500 CHECK (water_target_ml BETWEEN 500 AND 8000),
  ADD COLUMN IF NOT EXISTS exercise_goal_min INTEGER NOT NULL DEFAULT 30 CHECK (exercise_goal_min BETWEEN 5 AND 300),
  ADD COLUMN IF NOT EXISTS active_days_goal INTEGER NOT NULL DEFAULT 4 CHECK (active_days_goal BETWEEN 1 AND 7),
  ADD COLUMN IF NOT EXISTS goal_weight_kg NUMERIC(5, 1) CHECK (goal_weight_kg IS NULL OR goal_weight_kg BETWEEN 25 AND 350),
  ADD COLUMN IF NOT EXISTS max_hr INTEGER CHECK (max_hr IS NULL OR max_hr BETWEEN 120 AND 230),
  ADD COLUMN IF NOT EXISTS max_hr_measured BOOLEAN NOT NULL DEFAULT FALSE;

-- ---------- imported / manual daily health values: every value carries its source ----------
ALTER TABLE public.health_daily
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS source_version TEXT,
  ADD COLUMN IF NOT EXISTS confidence NUMERIC(3, 2),
  ADD COLUMN IF NOT EXISTS hrv_ms NUMERIC(6, 1),
  ADD COLUMN IF NOT EXISTS distance_m NUMERIC(10, 1),
  ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ;
ALTER TABLE public.health_daily DROP CONSTRAINT IF EXISTS health_daily_source_check;
ALTER TABLE public.health_daily ADD CONSTRAINT health_daily_source_check CHECK (source IN ('manual', 'apple_health_export', 'csv'));

-- ---------- sets: type and reps in reserve ----------
ALTER TABLE public.workout_sets
  ADD COLUMN IF NOT EXISTS set_type TEXT NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS rir INTEGER CHECK (rir IS NULL OR rir BETWEEN 0 AND 10);
ALTER TABLE public.workout_sets DROP CONSTRAINT IF EXISTS workout_sets_set_type_check;
ALTER TABLE public.workout_sets ADD CONSTRAINT workout_sets_set_type_check CHECK (set_type IN ('normal', 'warmup', 'drop', 'failure'));
UPDATE public.workout_sets SET set_type = 'warmup' WHERE is_warmup AND set_type = 'normal';

-- ---------- comments: one level of replies, edits ----------
ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES public.comments (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS comments_parent_idx ON public.comments (parent_id) WHERE parent_id IS NOT NULL;

-- ---------- reports: users can file and see their own; moderation reads with the service role ----------
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles (id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'user', 'message')),
  target_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'inappropriate', 'misinformation', 'other')),
  details TEXT CHECK (details IS NULL OR length(details) <= 500),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, target_type, target_id)
);
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reports_insert_own ON public.reports;
CREATE POLICY reports_insert_own ON public.reports FOR INSERT TO authenticated WITH CHECK (reporter_id = auth.uid() AND status = 'open');
DROP POLICY IF EXISTS reports_select_own ON public.reports;
CREATE POLICY reports_select_own ON public.reports FOR SELECT TO authenticated USING (reporter_id = auth.uid());

-- A reply belongs to the same post as its parent, and replies don't nest further.
CREATE OR REPLACE FUNCTION private.comments_parent_check()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_post UUID;
  v_grandparent UUID;
BEGIN
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  SELECT post_id, parent_id INTO v_post, v_grandparent FROM public.comments WHERE id = NEW.parent_id;
  IF v_post IS NULL OR v_post <> NEW.post_id THEN RAISE EXCEPTION 'reply_parent_mismatch'; END IF;
  IF v_grandparent IS NOT NULL THEN NEW.parent_id := v_grandparent; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comments_parent_check ON public.comments;
CREATE TRIGGER comments_parent_check BEFORE INSERT OR UPDATE OF parent_id ON public.comments
  FOR EACH ROW EXECUTE FUNCTION private.comments_parent_check();
