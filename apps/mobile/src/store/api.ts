import { File as FsFile } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { WorkoutRow } from './db';
import { syncFood } from './food';
import { getMeta, setMeta } from './meta';
import { apiToken } from './profile';

export { getMeta, setMeta };

// Baked in at build time from apps/mobile/.env.local (gitignored). Reached over Tailscale.
// The token belongs to whoever uses this phone (store/profile).
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
export const OPENSCALE_WEBHOOK = `${API_URL}/v1/webhooks/openscale`;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_URL) throw new Error('API not configured');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken()}`, ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}


/** Push every workout + set to the server. The phone is the source of truth. */
export async function syncWorkouts(db: SQLiteDatabase) {
  const workouts = await db.getAllAsync('SELECT id, session_key, block_week, started_at, finished_at, notes FROM workout');
  const sets = await db.getAllAsync(
    'SELECT workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in, machine FROM workout_set',
  );
  const cardio = await db.getAllAsync(
    'SELECT id, workout_id, kind, minutes, speed, incline, level, distance_km, steps, notes, created_at FROM cardio',
  );
  const deletedCardio: string[] = JSON.parse((await getMeta(db, 'cardio_deleted')) ?? '[]');
  const deletedWorkouts: string[] = JSON.parse((await getMeta(db, 'workout_deleted')) ?? '[]');
  const r = await request<{ workouts: number; sets: number; cardio: number }>('/v1/sync/workouts', {
    method: 'POST',
    body: JSON.stringify({ workouts, sets, cardio, deleted_cardio: deletedCardio, deleted_workouts: deletedWorkouts }),
  });
  await setMeta(db, 'cardio_deleted', '[]');
  await setMeta(db, 'workout_deleted', '[]');
  await setMeta(db, 'last_sync', new Date().toISOString());
  const pulled = await pullWorkouts(db).catch(() => 0);
  const photos = await syncPhotos(db).catch((e: Error) => `failed (${e.message})`);
  const food = await syncFood(db).catch(() => null);
  return { ...r, pulled, photos, meals: food?.meals ?? null };
}

type PulledSet = { workout_id: string; slot_index: number; exercise: string; set_index: number; weight_kg: number; reps: number; rir: number | null; created_at: string; unit: string; weight_in: number | null; machine?: string };
type PulledCardio = { client_id: string; workout_id: string; kind: string; minutes: number; speed: number | null; incline: number | null; level: number | null; distance_km: number | null; steps?: number | null; notes: string | null; created_at: string };

/**
 * Workouts the server has and this phone doesn't: sessions imported from other apps, or everything
 * after a reinstall. Runs after the push, so workouts deleted here are already gone from the server.
 */
export async function pullWorkouts(db: SQLiteDatabase) {
  const r = await request<{ workouts: WorkoutRow[]; sets: PulledSet[]; cardio: PulledCardio[] }>('/v1/workouts?days=120');
  const have = new Set((await db.getAllAsync<{ id: string }>('SELECT id FROM workout')).map((w) => w.id));
  const fresh = r.workouts.filter((w) => !have.has(w.id));
  if (!fresh.length) return 0;
  await db.withTransactionAsync(async () => {
    for (const w of fresh) {
      await db.runAsync(
        'INSERT INTO workout (id, session_key, block_week, started_at, finished_at, notes) VALUES (?, ?, ?, ?, ?, ?)',
        w.id, w.session_key, w.block_week, w.started_at, w.finished_at, w.notes,
      );
      for (const x of r.sets.filter((x) => x.workout_id === w.id)) {
        await db.runAsync(
          `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in, machine)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          x.workout_id, x.slot_index, x.exercise, x.set_index, x.weight_kg, x.reps, x.rir, x.created_at, x.unit, x.weight_in, x.machine ?? '',
        );
      }
      // Keep the server's cardio row id so the next push updates it instead of adding a copy.
      for (const c of r.cardio.filter((c) => c.workout_id === w.id)) {
        const id = Number(c.client_id.slice(0, c.client_id.indexOf(':')));
        if (!Number.isInteger(id) || (await db.getFirstAsync('SELECT 1 FROM cardio WHERE id = ?', id))) continue;
        await db.runAsync(
          `INSERT INTO cardio (id, workout_id, kind, minutes, speed, incline, level, distance_km, steps, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, c.workout_id, c.kind, c.minutes, c.speed, c.incline, c.level, c.distance_km, c.steps ?? null, c.notes, c.created_at,
        );
      }
    }
  });
  return fresh.length;
}

/** Upload machine photos the server doesn't have yet. Returns how many went up. */
export async function syncPhotos(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<{ id: number; exercise: string; uri: string; created_at: string }>(
    'SELECT id, exercise, uri, created_at FROM exercise_photo WHERE synced = 0 ORDER BY id',
  );
  let sent = 0;
  for (const p of rows) {
    const form = new FormData();
    // expo/fetch only takes Blob-like parts; expo-file-system's File is one (the { uri, name, type } trick is gone).
    form.append('file', new FsFile(p.uri) as unknown as Blob);
    form.append('client_id', `${p.id}:${p.created_at}`);
    form.append('exercise', p.exercise);
    form.append('created_at', p.created_at);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(`${API_URL}/v1/photos`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken()}` },
        body: form,
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      await db.runAsync('UPDATE exercise_photo SET synced = 1 WHERE id = ?', p.id);
      sent++;
    } finally {
      clearTimeout(timer);
    }
  }
  return sent;
}

export type Targets = {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  protein_per_meal_g: number;
  trend_weight_kg: number | null;
  weekly_rate_kg: number | null;
  status: string;
  goal?: 'gain' | 'lose' | 'maintain';
  steps_target?: number | null;
};

/** Fetch today's targets; fall back to the last cached copy when offline. */
export async function loadTargets(db: SQLiteDatabase): Promise<{ targets: Targets | null; offline: boolean }> {
  try {
    const t = await request<Targets>('/v1/targets/today');
    await setMeta(db, 'targets', JSON.stringify(t));
    return { targets: t, offline: false };
  } catch {
    const cached = await getMeta(db, 'targets');
    return { targets: cached ? (JSON.parse(cached) as Targets) : null, offline: true };
  }
}

export type WeightPoint = { day: string; weight: number; trend: number };

export async function loadWeights(days = 120): Promise<{ series: WeightPoint[]; weekly_rate_kg: number | null } | null> {
  try {
    return await request(`/v1/weights?days=${days}`);
  } catch {
    return null;
  }
}
