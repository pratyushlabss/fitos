-- health_daily: a metric the source didn't record is unknown (null), not zero. Zero steps or zero sleep would be a
-- false measurement in imports and in the daily score. Relaxing NOT NULL keeps every existing row as it is.
ALTER TABLE public.health_daily
  ALTER COLUMN steps DROP NOT NULL,
  ALTER COLUMN active_calories DROP NOT NULL,
  ALTER COLUMN sleep_hours DROP NOT NULL,
  ALTER COLUMN readiness_score DROP NOT NULL;
