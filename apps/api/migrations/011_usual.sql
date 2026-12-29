-- Meals eaten often, one tap to add. Written by the phone, per person.
CREATE TABLE IF NOT EXISTS usual (
  person text NOT NULL REFERENCES person(id),
  id text NOT NULL,
  name text NOT NULL DEFAULT '',
  items jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (person, id)
);
