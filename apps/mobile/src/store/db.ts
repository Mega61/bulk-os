import type { SQLiteDatabase } from 'expo-sqlite';

export const DB_NAME = 'bulkos.db';

export async function migrate(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const v = row?.user_version ?? 0;
  if (v < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS workout (
        id TEXT PRIMARY KEY,
        session_key TEXT NOT NULL,
        block_week INTEGER NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        notes TEXT
      );
      CREATE TABLE IF NOT EXISTS workout_set (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workout_id TEXT NOT NULL REFERENCES workout(id) ON DELETE CASCADE,
        slot_index INTEGER NOT NULL,
        exercise TEXT NOT NULL,
        set_index INTEGER NOT NULL,
        weight_kg REAL NOT NULL,
        reps INTEGER NOT NULL,
        rir REAL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_set_workout ON workout_set(workout_id);
      CREATE INDEX IF NOT EXISTS idx_set_exercise ON workout_set(exercise);
      PRAGMA user_version = 1;
    `);
  }
  if (v < 2) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      PRAGMA user_version = 2;
    `);
  }
  if (v < 3) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS exercise_photo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exercise TEXT NOT NULL,
        uri TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_photo_exercise ON exercise_photo(exercise);
      PRAGMA user_version = 3;
    `);
  }
  if (v < 4) {
    await db.execAsync(`
      ALTER TABLE workout_set ADD COLUMN unit TEXT NOT NULL DEFAULT 'kg';
      ALTER TABLE workout_set ADD COLUMN weight_in REAL;
      CREATE TABLE IF NOT EXISTS cardio (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workout_id TEXT,
        kind TEXT NOT NULL,
        minutes REAL NOT NULL,
        speed REAL,
        incline REAL,
        level REAL,
        distance_km REAL,
        notes TEXT,
        created_at TEXT NOT NULL
      );
      PRAGMA user_version = 4;
    `);
  }
  if (v < 5) {
    await db.execAsync(`
      ALTER TABLE exercise_photo ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;
      PRAGMA user_version = 5;
    `);
  }
  if (v < 6) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS food (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        kcal REAL NOT NULL,
        protein_g REAL NOT NULL,
        carbs_g REAL NOT NULL,
        fat_g REAL NOT NULL,
        serving_g REAL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meal (
        id TEXT PRIMARY KEY,
        eaten_at TEXT NOT NULL,
        slot TEXT NOT NULL,
        note TEXT,
        source TEXT NOT NULL,
        photo_uri TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_meal_eaten ON meal(eaten_at);
      CREATE TABLE IF NOT EXISTS meal_item (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        meal_id TEXT NOT NULL REFERENCES meal(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        grams REAL NOT NULL,
        kcal REAL NOT NULL,
        protein_g REAL NOT NULL,
        carbs_g REAL NOT NULL,
        fat_g REAL NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_item_meal ON meal_item(meal_id);
      PRAGMA user_version = 6;
    `);
  }
  if (v < 7) {
    // machine: which of the gym's machines for this exercise ('' = the usual one, incl. Liftoff history).
    // steps: stairmaster console steps; distance_km already covers treadmill/bike/elliptical.
    await db.execAsync(`
      ALTER TABLE workout_set ADD COLUMN machine TEXT NOT NULL DEFAULT '';
      ALTER TABLE cardio ADD COLUMN steps REAL;
      PRAGMA user_version = 7;
    `);
  }
  if (v < 8) {
    // client_id: the id the server knows a row by, set on rows restored from it (else id:created_at).
    // exercise_photo.machine: which of the gym's machines is in the picture ('' = the usual one).
    await db.execAsync(`
      BEGIN;
      ALTER TABLE food ADD COLUMN client_id TEXT;
      ALTER TABLE cardio ADD COLUMN client_id TEXT;
      ALTER TABLE exercise_photo ADD COLUMN client_id TEXT;
      ALTER TABLE exercise_photo ADD COLUMN machine TEXT NOT NULL DEFAULT '';
      CREATE TABLE IF NOT EXISTS weigh_in (
        id TEXT PRIMARY KEY,
        measured_at TEXT NOT NULL,
        weight_kg REAL NOT NULL,
        synced INTEGER NOT NULL DEFAULT 0
      );
      -- One label saved several times (Save was tapped again while it waited): keep the newest.
      INSERT INTO meta (key, value)
        SELECT 'food_deleted', json_group_array(id || ':' || created_at) FROM food
        WHERE source = 'label' AND id NOT IN (SELECT MAX(id) FROM food WHERE source = 'label' GROUP BY lower(trim(name)))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value;
      DELETE FROM food WHERE source = 'label' AND id NOT IN (SELECT MAX(id) FROM food WHERE source = 'label' GROUP BY lower(trim(name)));
      PRAGMA user_version = 8;
      COMMIT;
    `);
  }
  if (v < 9) {
    // kind: 'work' or 'warmup' (never counts). gear: what was worn ('belt', 'belt,straps', '' = nothing).
    // Older sets never said: a clearly lighter set before the heaviest one was the warm-up.
    await db.execAsync(`
      BEGIN;
      ALTER TABLE workout_set ADD COLUMN kind TEXT NOT NULL DEFAULT 'work';
      ALTER TABLE workout_set ADD COLUMN gear TEXT NOT NULL DEFAULT '';
      UPDATE workout_set SET kind = 'warmup' WHERE EXISTS (
        SELECT 1 FROM workout_set t
        WHERE t.workout_id = workout_set.workout_id AND t.slot_index = workout_set.slot_index
          AND t.exercise = workout_set.exercise AND t.machine = workout_set.machine
          AND t.set_index > workout_set.set_index AND workout_set.weight_kg < t.weight_kg * 0.9
          AND t.weight_kg = (SELECT MAX(m.weight_kg) FROM workout_set m WHERE m.workout_id = t.workout_id
            AND m.slot_index = t.slot_index AND m.exercise = t.exercise AND m.machine = t.machine)
          AND NOT EXISTS (SELECT 1 FROM workout_set e WHERE e.workout_id = t.workout_id AND e.slot_index = t.slot_index
            AND e.exercise = t.exercise AND e.machine = t.machine AND e.weight_kg = t.weight_kg AND e.set_index < workout_set.set_index)
      );
      PRAGMA user_version = 9;
      COMMIT;
    `);
  }
  if (v < 10) {
    // usual: a meal eaten often, one tap to add. items: JSON of meal items with their grams.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS usual (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        items TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      PRAGMA user_version = 10;
    `);
  }
}

/** SQL for the id the server knows a row by. */
export const CLIENT_ID = "COALESCE(client_id, id || ':' || created_at)";

export type WorkoutRow = {
  id: string;
  session_key: string;
  block_week: number;
  started_at: string;
  finished_at: string | null;
  notes: string | null;
};

export type SetRow = {
  id: number;
  workout_id: string;
  slot_index: number;
  exercise: string;
  set_index: number;
  weight_kg: number;
  reps: number;
  rir: number | null;
  created_at: string;
  unit?: 'kg' | 'lb';
  weight_in?: number | null;
  machine?: string;
  kind?: 'work' | 'warmup';
  gear?: string;
};

export type CardioRow = {
  id: number;
  workout_id: string | null;
  kind: string;
  minutes: number;
  speed: number | null;
  incline: number | null;
  level: number | null;
  distance_km: number | null;
  notes: string | null;
  steps?: number | null;
  created_at: string;
  client_id?: string | null;
};

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

let txQueue: Promise<unknown> = Promise.resolve();
/**
 * One transaction at a time. The app shares one connection, so saving a meal while a restore is writing
 * would otherwise fail with "cannot start a transaction within a transaction".
 */
export function inTx(db: SQLiteDatabase, fn: () => Promise<void>): Promise<void> {
  const run = txQueue.then(() => db.withTransactionAsync(fn));
  txQueue = run.catch(() => {});
  return run;
}
