import { File as FsFile } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { API_URL, OFFLINE, request } from './api';
import { CLIENT_ID, inTx, type WorkoutRow } from './db';
import { deletedIds, forgetDeleted, getMeta, setMeta } from './meta';
import { downloadPhotos, notifyPhotos } from './photos';
import { apiToken } from './profile';
import { flushPantry } from './recipes';
import { syncShares } from './shares';
import { syncWeighIns } from './weights';

// Everything the phone logs goes to the server from here. Each part runs on its own and remembers when it
// last worked and what went wrong, so one failing part never hides or blocks the others.

export type SyncPart = 'workouts' | 'food' | 'weight' | 'photos';
export type PartState = { at: string | null; error: string | null };
export type SyncState = Partial<Record<SyncPart, PartState>>;
type Failure = { what: string; error: string };

export async function syncState(db: SQLiteDatabase): Promise<SyncState> {
  return JSON.parse((await getMeta(db, 'sync_state')) ?? '{}');
}

const rejected = (failed?: Failure[]) => {
  if (failed?.length) throw new Error(`${failed.length} not saved: ${failed[0].what} (${failed[0].error})`);
};

let running: Promise<{ pulled: number; state: SyncState }> | null = null;
let again = false;

/** Sync everything. Calls while one is running share one more run afterwards, so nothing logged meanwhile is missed. */
export function syncAll(db: SQLiteDatabase) {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let out = await runOnce(db);
    while (again) {
      again = false;
      const next = await runOnce(db);
      out = { ...next, pulled: out.pulled + next.pulled };
    }
    return out;
  })().finally(() => {
    running = null;
    again = false;
  });
  return running;
}

async function runOnce(db: SQLiteDatabase) {
  let pulled = 0;
  const state = await syncState(db);
  const part = async (name: SyncPart, fn: () => Promise<void>) => {
    try {
      await fn();
      state[name] = { at: new Date().toISOString(), error: null };
    } catch (e) {
      state[name] = { at: state[name]?.at ?? null, error: (e as Error).message || 'failed' };
    }
  };
  await part('workouts', async () => {
    const failed = await pushWorkouts(db);
    pulled = await pullWorkouts(db);
    rejected(failed);
  });
  // Unreachable: the rest would only wait for the same timeout.
  if (state.workouts?.error === OFFLINE) {
    for (const p of ['food', 'weight', 'photos'] as const) state[p] = { at: state[p]?.at ?? null, error: OFFLINE };
  } else {
    await part('food', async () => {
      const failed = await pushFood(db);
      pulled += await pullFood(db);
      await flushPantry(db);
      await syncShares(db);
      rejected(failed);
    });
    await part('weight', () => syncWeighIns(db));
    await part('photos', () => syncPhotos(db));
  }
  await setMeta(db, 'sync_state', JSON.stringify(state));
  return { pulled, state };
}

// ---------- workouts ----------

/** Push every workout, set and cardio block. The phone is the source of truth. */
async function pushWorkouts(db: SQLiteDatabase) {
  const workouts = await db.getAllAsync('SELECT id, session_key, block_week, started_at, finished_at, notes FROM workout');
  const sets = await db.getAllAsync(
    'SELECT workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in, machine, kind, gear FROM workout_set',
  );
  const cardio = await db.getAllAsync(
    `SELECT id, ${CLIENT_ID} AS client_id, workout_id, kind, minutes, speed, incline, level, distance_km, steps, notes, created_at FROM cardio`,
  );
  const deleted_cardio = await deletedIds(db, 'cardio_deleted');
  const deleted_workouts = await deletedIds(db, 'workout_deleted');
  const r = await request<{ failed?: Failure[] }>(
    '/v1/sync/workouts',
    { method: 'POST', body: JSON.stringify({ workouts, sets, cardio, deleted_cardio, deleted_workouts }) },
    20000,
  );
  await forgetDeleted(db, 'cardio_deleted', deleted_cardio);
  await forgetDeleted(db, 'workout_deleted', deleted_workouts);
  return r.failed;
}

type PulledSet = { workout_id: string; slot_index: number; exercise: string; set_index: number; weight_kg: number; reps: number; rir: number | null; created_at: string; unit: string; weight_in: number | null; machine?: string; kind?: string; gear?: string };
type PulledCardio = { client_id: string; workout_id: string | null; kind: string; minutes: number; speed: number | null; incline: number | null; level: number | null; distance_km: number | null; steps?: number | null; notes: string | null; created_at: string };

/**
 * Workouts and cardio the server has and this phone doesn't: imported from other apps, or everything after
 * a reinstall (the first pull asks for the full history). Runs after the push, so rows deleted here are
 * already gone from the server.
 */
async function pullWorkouts(db: SQLiteDatabase) {
  const first = !(await getMeta(db, 'pulled_workouts'));
  const r = await request<{ workouts: WorkoutRow[]; sets: PulledSet[]; cardio: PulledCardio[] }>(`/v1/workouts?days=${first ? 3650 : 120}`, {}, 20000);
  const have = new Set((await db.getAllAsync<{ id: string }>('SELECT id FROM workout')).map((w) => w.id));
  const haveCardio = new Set((await db.getAllAsync<{ c: string }>(`SELECT ${CLIENT_ID} AS c FROM cardio`)).map((c) => c.c));
  // Deleted while the pull was on its way.
  const goneW = new Set(await deletedIds(db, 'workout_deleted'));
  const goneC = new Set(await deletedIds(db, 'cardio_deleted'));
  const fresh = r.workouts.filter((w) => !have.has(w.id) && !goneW.has(w.id));
  const cardio = r.cardio.filter((c) => !haveCardio.has(c.client_id) && !goneC.has(c.client_id) && !(c.workout_id && goneW.has(c.workout_id)));
  if (fresh.length || cardio.length) {
    await inTx(db, async () => {
      for (const w of fresh) {
        await db.runAsync(
          'INSERT INTO workout (id, session_key, block_week, started_at, finished_at, notes) VALUES (?, ?, ?, ?, ?, ?)',
          w.id, w.session_key, w.block_week, w.started_at, w.finished_at, w.notes,
        );
        for (const x of r.sets.filter((x) => x.workout_id === w.id)) {
          await db.runAsync(
            `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in, machine, kind, gear)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            x.workout_id, x.slot_index, x.exercise, x.set_index, x.weight_kg, x.reps, x.rir, x.created_at, x.unit, x.weight_in, x.machine ?? '', x.kind ?? 'work', x.gear ?? '',
          );
        }
      }
      for (const c of cardio) {
        await db.runAsync(
          `INSERT INTO cardio (client_id, workout_id, kind, minutes, speed, incline, level, distance_km, steps, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          c.client_id, c.workout_id, c.kind, c.minutes, c.speed, c.incline, c.level, c.distance_km, c.steps ?? null, c.notes, c.created_at,
        );
      }
    });
  }
  await setMeta(db, 'pulled_workouts', '1');
  return fresh.length;
}

// ---------- food ----------

async function pushFood(db: SQLiteDatabase) {
  const foods = await db.getAllAsync(
    `SELECT id, ${CLIENT_ID} AS client_id, name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at FROM food`,
  );
  const meals = await db.getAllAsync('SELECT id, eaten_at, slot, note, source, created_at FROM meal');
  const items = await db.getAllAsync('SELECT meal_id, name, grams, kcal, protein_g, carbs_g, fat_g FROM meal_item ORDER BY id');
  const usuals = (await db.getAllAsync<{ items: string }>('SELECT id, name, items, created_at FROM usual')).map((u) => ({ ...u, items: JSON.parse(u.items) }));
  const deleted_usuals = await deletedIds(db, 'usual_deleted');
  const deleted_meals = await deletedIds(db, 'meal_deleted');
  const deleted_foods = await deletedIds(db, 'food_deleted');
  const r = await request<{ failed?: Failure[] }>(
    '/v1/sync/food',
    { method: 'POST', body: JSON.stringify({ foods, meals, items, usuals, deleted_meals, deleted_foods, deleted_usuals }) },
    20000,
  );
  await forgetDeleted(db, 'meal_deleted', deleted_meals);
  await forgetDeleted(db, 'food_deleted', deleted_foods);
  await forgetDeleted(db, 'usual_deleted', deleted_usuals);
  return r.failed;
}

type PulledFood = { client_id: string; name: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number; serving_g: number | null; source: string; created_at: string };
type PulledMeal = { id: string; eaten_at: string; slot: string; note: string | null; source: string; created_at: string };
type PulledItem = { meal_id: string; name: string; grams: number; kcal: number; protein_g: number; carbs_g: number; fat_g: number };

/** Once per install: meals and foods logged before a reinstall come back. */
async function pullFood(db: SQLiteDatabase) {
  if (await getMeta(db, 'pulled_food')) return 0;
  const r = await request<{ foods: PulledFood[]; meals: PulledMeal[]; items: PulledItem[]; usuals?: { id: string; name: string; items: unknown; created_at: string }[] }>('/v1/food', {}, 30000);
  const haveM = new Set((await db.getAllAsync<{ id: string }>('SELECT id FROM meal')).map((m) => m.id));
  const haveF = new Set((await db.getAllAsync<{ c: string }>(`SELECT ${CLIENT_ID} AS c FROM food`)).map((f) => f.c));
  const goneM = new Set(await deletedIds(db, 'meal_deleted'));
  const goneF = new Set(await deletedIds(db, 'food_deleted'));
  const goneU = new Set(await deletedIds(db, 'usual_deleted'));
  const meals = r.meals.filter((m) => !haveM.has(m.id) && !goneM.has(m.id));
  await inTx(db, async () => {
    for (const f of r.foods.filter((f) => !haveF.has(f.client_id) && !goneF.has(f.client_id))) {
      await db.runAsync(
        'INSERT INTO food (client_id, name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        f.client_id, f.name, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.serving_g, f.source, f.created_at,
      );
    }
    for (const u of (r.usuals ?? []).filter((u) => !goneU.has(u.id)))
      await db.runAsync('INSERT OR IGNORE INTO usual (id, name, items, created_at) VALUES (?, ?, ?, ?)', u.id, u.name, JSON.stringify(u.items), u.created_at);
    for (const m of meals) {
      await db.runAsync(
        'INSERT INTO meal (id, eaten_at, slot, note, source, photo_uri, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)',
        m.id, m.eaten_at, m.slot, m.note, m.source, m.created_at,
      );
      for (const i of r.items.filter((i) => i.meal_id === m.id)) {
        await db.runAsync(
          'INSERT INTO meal_item (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g) VALUES (?, ?, ?, ?, ?, ?, ?)',
          i.meal_id, i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g,
        );
      }
    }
  });
  await setMeta(db, 'pulled_food', '1');
  return meals.length;
}

// ---------- machine photos ----------

async function syncPhotos(db: SQLiteDatabase) {
  const gone = await deletedIds(db, 'photo_deleted');
  for (const id of gone) {
    await request(`/v1/photos/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await forgetDeleted(db, 'photo_deleted', [id]);
  }
  const rows = await db.getAllAsync<{ id: number; client_id: string; exercise: string; machine: string; uri: string; created_at: string }>(
    `SELECT id, ${CLIENT_ID} AS client_id, exercise, machine, uri, created_at FROM exercise_photo WHERE synced = 0 ORDER BY id`,
  );
  let error: Error | null = null;
  for (const p of rows) {
    // One unreadable photo must not hold back the rest.
    try {
      await uploadPhoto(p);
      // Moved to another machine during the upload? Then it goes up again next time.
      await db.runAsync('UPDATE exercise_photo SET synced = 1 WHERE id = ? AND machine = ? AND exercise = ?', p.id, p.machine, p.exercise);
    } catch (e) {
      error = e as Error;
    }
  }
  if (!(await getMeta(db, 'pulled_photos'))) {
    if (await downloadPhotos(db)) notifyPhotos();
    await setMeta(db, 'pulled_photos', '1');
  }
  if (error) throw error;
}

async function uploadPhoto(p: { client_id: string; exercise: string; machine: string; uri: string; created_at: string }) {
  const form = new FormData();
  // expo/fetch only takes Blob-like parts; expo-file-system's File is one (the { uri, name, type } trick is gone).
  form.append('file', new FsFile(p.uri) as unknown as Blob);
  form.append('client_id', p.client_id);
  form.append('exercise', p.exercise);
  form.append('machine', p.machine);
  form.append('created_at', p.created_at);
  const res = await fetch(`${API_URL}/v1/photos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiToken()}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Photo upload failed (${res.status})`);
}
