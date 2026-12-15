-- Food logging. The phone is the source of truth; these mirror its tables.
-- Macros are stored per 100 g so grams can be edited after the fact.
CREATE TABLE IF NOT EXISTS food (
  id          bigserial PRIMARY KEY,
  client_id   text NOT NULL UNIQUE,      -- phone row id + created_at
  name        text NOT NULL,
  kcal        numeric NOT NULL,          -- per 100 g
  protein_g   numeric NOT NULL,
  carbs_g     numeric NOT NULL,
  fat_g       numeric NOT NULL,
  serving_g   numeric,
  source      text NOT NULL,             -- generic | label | ai | custom
  created_at  timestamptz NOT NULL,
  synced_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meal (
  id          text PRIMARY KEY,          -- phone id
  eaten_at    timestamptz NOT NULL,
  slot        text NOT NULL,             -- breakfast | snack | lunch | preworkout | dinner
  note        text,
  source      text NOT NULL,             -- photo | template | manual
  created_at  timestamptz NOT NULL,
  synced_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meal_eaten_idx ON meal (eaten_at);

CREATE TABLE IF NOT EXISTS meal_item (
  id          bigserial PRIMARY KEY,
  meal_id     text NOT NULL REFERENCES meal(id) ON DELETE CASCADE,
  name        text NOT NULL,
  grams       numeric NOT NULL,
  kcal        numeric NOT NULL,          -- per 100 g
  protein_g   numeric NOT NULL,
  carbs_g     numeric NOT NULL,
  fat_g       numeric NOT NULL
);
CREATE INDEX IF NOT EXISTS meal_item_meal_idx ON meal_item (meal_id);
