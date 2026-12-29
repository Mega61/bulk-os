-- Warm-ups are kept but never count as working sets; gear is what was worn ('belt', 'belt,straps', '' = nothing).
ALTER TABLE workout_set ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'work';
ALTER TABLE workout_set ADD COLUMN IF NOT EXISTS gear text NOT NULL DEFAULT '';
-- Older sets never said: a clearly lighter set before the heaviest one was the warm-up. Phones apply the same rule.
WITH top AS (
  SELECT DISTINCT ON (workout_id, slot_index, exercise, machine) workout_id, slot_index, exercise, machine, weight_kg AS kg, set_index AS at
  FROM workout_set ORDER BY workout_id, slot_index, exercise, machine, weight_kg DESC, set_index
)
UPDATE workout_set s SET kind = 'warmup' FROM top t
WHERE s.workout_id = t.workout_id AND s.slot_index = t.slot_index AND s.exercise = t.exercise AND s.machine = t.machine
  AND s.set_index < t.at AND s.weight_kg < t.kg * 0.9;
