-- Machine photos belong to one of the gym's machines ('' = the usual one), like workout_set.machine.
ALTER TABLE exercise_photo ADD COLUMN IF NOT EXISTS machine text NOT NULL DEFAULT '';
-- The coach waits two weeks after a calorie change before suggesting another.
ALTER TABLE person ADD COLUMN IF NOT EXISTS kcal_changed_at timestamptz;
