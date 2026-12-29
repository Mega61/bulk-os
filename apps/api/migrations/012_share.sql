-- A meal one person says another ate too. It counts for them only after they confirm it on their phone.
CREATE TABLE IF NOT EXISTS meal_share (
  id text PRIMARY KEY,
  from_person text NOT NULL REFERENCES person(id),
  to_person text NOT NULL REFERENCES person(id),
  eaten_at timestamptz NOT NULL,
  slot text NOT NULL,
  items jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz
);
CREATE INDEX IF NOT EXISTS meal_share_to_idx ON meal_share (to_person, status);

-- 3 mph is 4.828 km/h: one decimal would come back as 2.98 mph on a new phone.
ALTER TABLE cardio ALTER COLUMN speed TYPE numeric(8,3), ALTER COLUMN distance_km TYPE numeric(8,3);
