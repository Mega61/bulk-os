-- bulk-os v0: workouts synced from the phone + body weight.

CREATE TABLE IF NOT EXISTS workout (
  id           text PRIMARY KEY,               -- generated on the phone
  session_key  text NOT NULL,
  block_week   int  NOT NULL,
  started_at   timestamp NOT NULL,             -- local time (America/Bogota), as logged
  finished_at  timestamp,
  notes        text,
  synced_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workout_set (
  id           bigserial PRIMARY KEY,
  workout_id   text NOT NULL REFERENCES workout(id) ON DELETE CASCADE,
  slot_index   int  NOT NULL,
  exercise     text NOT NULL,
  set_index    int  NOT NULL,
  weight_kg    numeric(6,2) NOT NULL,
  reps         int  NOT NULL,
  rir          numeric(3,1),
  created_at   timestamp NOT NULL,
  UNIQUE (workout_id, slot_index, set_index)
);
CREATE INDEX IF NOT EXISTS workout_set_exercise_idx ON workout_set (exercise);

CREATE TABLE IF NOT EXISTS body_weight (
  id             bigserial PRIMARY KEY,
  measured_at    timestamptz NOT NULL,
  weight_kg      numeric(5,2) NOT NULL,
  body_fat_pct   numeric(4,1),
  water_pct      numeric(4,1),
  muscle_pct     numeric(4,1),
  source         text NOT NULL,                -- openscale | zepp | manual
  source_id      text,                         -- e.g. openScale "<userId>:<id>"
  person         text NOT NULL DEFAULT 'juan', -- shared scale: only 'juan' feeds the engines
  is_excluded    boolean NOT NULL DEFAULT false,
  exclude_reason text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, source_id)
);
CREATE INDEX IF NOT EXISTS body_weight_time_idx ON body_weight (person, measured_at);
