-- More than one person: everyone gets their own token, goal, targets, program and history.
-- Existing rows all belong to Juan. Tandoor recipes/ingredients stay shared (one kitchen).
CREATE TABLE IF NOT EXISTS person (
  id               text PRIMARY KEY,             -- also the token owner in API_TOKENS (id:token)
  name             text NOT NULL,
  goal             text NOT NULL CHECK (goal IN ('gain', 'lose', 'maintain')),
  kcal             int NOT NULL,                 -- calorie target until the adaptive TDEE lands (#8)
  protein_g_per_kg numeric NOT NULL,             -- × trend weight
  fat_g            int NOT NULL,
  rate_min_kg      numeric NOT NULL,             -- weekly trend-weight change band (negative = losing)
  rate_max_kg      numeric NOT NULL,
  steps_target     int,
  openscale_match  text,                         -- lower-case piece of the openScale username
  program          jsonb,                        -- training block the phone runs (sessions, weekdays, RIR weeks)
  last             jsonb,                        -- "last time" per exercise from older apps (Liftoff)
  created_at       timestamptz NOT NULL DEFAULT now()
);

INSERT INTO person (id, name, goal, kcal, protein_g_per_kg, fat_g, rate_min_kg, rate_max_kg, openscale_match)
VALUES ('juan', 'Juan', 'gain', 2700, 1.9, 75, 0.15, 0.3, 'juan')
ON CONFLICT (id) DO NOTHING;

-- Owner column on everything the phone syncs. Defaults backfill Juan, then go away so code must say who.
ALTER TABLE workout        ADD COLUMN IF NOT EXISTS person text NOT NULL DEFAULT 'juan' REFERENCES person(id);
ALTER TABLE cardio         ADD COLUMN IF NOT EXISTS person text NOT NULL DEFAULT 'juan' REFERENCES person(id);
ALTER TABLE exercise_photo ADD COLUMN IF NOT EXISTS person text NOT NULL DEFAULT 'juan' REFERENCES person(id);
ALTER TABLE food           ADD COLUMN IF NOT EXISTS person text NOT NULL DEFAULT 'juan' REFERENCES person(id);
ALTER TABLE meal           ADD COLUMN IF NOT EXISTS person text NOT NULL DEFAULT 'juan' REFERENCES person(id);
ALTER TABLE health_day     ADD COLUMN IF NOT EXISTS person text NOT NULL DEFAULT 'juan' REFERENCES person(id);
ALTER TABLE sleep_session  ADD COLUMN IF NOT EXISTS person text NOT NULL DEFAULT 'juan' REFERENCES person(id);
ALTER TABLE workout        ALTER COLUMN person DROP DEFAULT;
ALTER TABLE cardio         ALTER COLUMN person DROP DEFAULT;
ALTER TABLE exercise_photo ALTER COLUMN person DROP DEFAULT;
ALTER TABLE food           ALTER COLUMN person DROP DEFAULT;
ALTER TABLE meal           ALTER COLUMN person DROP DEFAULT;
ALTER TABLE health_day     ALTER COLUMN person DROP DEFAULT;
ALTER TABLE sleep_session  ALTER COLUMN person DROP DEFAULT;

-- Phone row ids ("<sqlite id>:<created_at>") are only unique per phone.
ALTER TABLE cardio         DROP CONSTRAINT IF EXISTS cardio_client_id_key;
ALTER TABLE exercise_photo DROP CONSTRAINT IF EXISTS exercise_photo_client_id_key;
ALTER TABLE food           DROP CONSTRAINT IF EXISTS food_client_id_key;
ALTER TABLE cardio         ADD CONSTRAINT cardio_person_client_key UNIQUE (person, client_id);
ALTER TABLE exercise_photo ADD CONSTRAINT exercise_photo_person_client_key UNIQUE (person, client_id);
ALTER TABLE food           ADD CONSTRAINT food_person_client_key UNIQUE (person, client_id);

-- One activity row per person per day.
ALTER TABLE health_day DROP CONSTRAINT IF EXISTS health_day_pkey;
ALTER TABLE health_day ADD PRIMARY KEY (person, day);

CREATE INDEX IF NOT EXISTS workout_person_idx ON workout (person, started_at);
CREATE INDEX IF NOT EXISTS meal_person_idx ON meal (person, eaten_at);
CREATE INDEX IF NOT EXISTS body_weight_person_idx ON body_weight (person, measured_at);
