import { File as FsFile } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { syncFood } from './food';

// Baked in at build time from apps/mobile/.env.local (gitignored). Reached over Tailscale.
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
export const API_TOKEN = process.env.EXPO_PUBLIC_API_TOKEN ?? '';
export const OPENSCALE_WEBHOOK = `${API_URL}/v1/webhooks/openscale`;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_URL) throw new Error('API not configured');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_TOKEN}`, ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function getMeta(db: SQLiteDatabase, key: string) {
  return (await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key))?.value ?? null;
}
export async function setMeta(db: SQLiteDatabase, key: string, value: string) {
  await db.runAsync('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

/** Push every workout + set to the server. The phone is the source of truth. */
export async function syncWorkouts(db: SQLiteDatabase) {
  const workouts = await db.getAllAsync('SELECT id, session_key, block_week, started_at, finished_at, notes FROM workout');
  const sets = await db.getAllAsync(
    'SELECT workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in FROM workout_set',
  );
  const cardio = await db.getAllAsync(
    'SELECT id, workout_id, kind, minutes, speed, incline, level, distance_km, notes, created_at FROM cardio',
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
  const photos = await syncPhotos(db).catch((e: Error) => `failed (${e.message})`);
  const food = await syncFood(db).catch(() => null);
  return { ...r, photos, meals: food?.meals ?? null };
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
        headers: { Authorization: `Bearer ${API_TOKEN}` },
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
