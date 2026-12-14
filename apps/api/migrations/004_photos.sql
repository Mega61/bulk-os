-- Machine photos taken on the phone; files live in PHOTO_DIR on the server volume.
CREATE TABLE IF NOT EXISTS exercise_photo (
  id          bigserial PRIMARY KEY,
  client_id   text NOT NULL UNIQUE,      -- phone row id + created_at
  exercise    text NOT NULL,
  file        text NOT NULL,             -- file name inside PHOTO_DIR
  bytes       int NOT NULL,
  created_at  timestamptz NOT NULL,
  synced_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS exercise_photo_ex_idx ON exercise_photo (exercise);
