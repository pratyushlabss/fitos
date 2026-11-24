-- Manual activities (typed in, no GPS track) have no elevation. Unknown is null, not 0 m of climb.
-- Relaxing NOT NULL keeps every existing row as it is.
ALTER TABLE public.activities ALTER COLUMN elevation_gain_m DROP NOT NULL;
