-- Which machine a set was done on ('' = the usual one), and stairmaster steps (log the outcome, not the level).
ALTER TABLE workout_set ADD COLUMN IF NOT EXISTS machine text NOT NULL DEFAULT '';
ALTER TABLE cardio ADD COLUMN IF NOT EXISTS steps integer;
