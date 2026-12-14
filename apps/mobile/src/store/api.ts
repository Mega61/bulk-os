import type { SQLiteDatabase } from 'expo-sqlite';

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
    'SELECT workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at FROM workout_set',
  );
  const r = await request<{ workouts: number; sets: number }>('/v1/sync/workouts', {
    method: 'POST',
    body: JSON.stringify({ workouts, sets }),
  });
  await setMeta(db, 'last_sync', new Date().toISOString());
  return r;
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
