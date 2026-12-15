-- Health Connect (Samsung Health → Health Connect → phone → here). One row per local day + one per sleep.
CREATE TABLE IF NOT EXISTS health_day (
  day         date PRIMARY KEY,
  steps       integer,
  hr_min      numeric,
  hr_avg      numeric,
  hr_max      numeric,
  resting_hr  numeric,                  -- Samsung doesn't share it; filled if another source does
  hrv_ms      numeric,                  -- same
  synced_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sleep_session (
  id          text PRIMARY KEY,         -- Health Connect record id
  start_at    timestamptz NOT NULL,
  end_at      timestamptz NOT NULL,
  wake_day    date NOT NULL,            -- local day you woke up: the night "belongs" to it
  asleep_min  integer NOT NULL,         -- in bed minus awake/out-of-bed stages
  deep_min    integer,
  light_min   integer,
  rem_min     integer,
  awake_min   integer,
  hr_avg      numeric,                  -- heart rate while asleep; hr_min is the best resting-HR proxy we get
  hr_min      numeric,
  source      text,
  synced_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sleep_wake_idx ON sleep_session (wake_day);
