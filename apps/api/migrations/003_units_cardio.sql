-- Per-set unit as entered at the gym (machines/dumbbells may be in lb), and cardio blocks.
ALTER TABLE workout_set ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'kg';
ALTER TABLE workout_set ADD COLUMN IF NOT EXISTS weight_in numeric(6,2);

CREATE TABLE IF NOT EXISTS cardio (
  id           bigserial PRIMARY KEY,
  client_id    text NOT NULL UNIQUE,          -- phone row id + created_at; stable across syncs
  workout_id   text REFERENCES workout(id) ON DELETE SET NULL,
  kind         text NOT NULL,                 -- stairmaster | treadmill | bike | elliptical | other
  minutes      numeric(5,1) NOT NULL,
  speed        numeric(4,1),                  -- km/h
  incline      numeric(4,1),                  -- %
  level        numeric(4,1),
  distance_km  numeric(5,2),
  notes        text,
  created_at   timestamp NOT NULL,
  synced_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cardio_created_idx ON cardio (created_at);
