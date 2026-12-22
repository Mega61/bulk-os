import type { SQLiteDatabase } from 'expo-sqlite';

import { request } from './api';
import { newId } from './db';
import { localStamp } from './food';
import { deletedIds, forgetDeleted, getMeta, markDeleted, setMeta } from './meta';

export type WeightPoint = { day: string; weight: number; trend: number };
export type WeightEntry = { id: number; measured_at: string; weight_kg: number; source: string };
export type Weights = { series: WeightPoint[]; weekly_rate_kg: number | null; entries: WeightEntry[] };
export type LocalWeighIn = { id: string; measured_at: string; weight_kg: number };

/** Weigh-ins from the server, or the last copy when it can't be reached, plus the ones still waiting to go up. */
export async function loadWeights(db: SQLiteDatabase, days = 180): Promise<{ data: Weights | null; offline: boolean; waiting: LocalWeighIn[] }> {
  let data: Weights | null = null;
  let offline = false;
  try {
    data = await request<Weights>(`/v1/weights?days=${days}`);
    await setMeta(db, 'weights', JSON.stringify(data));
  } catch {
    offline = true;
    const raw = await getMeta(db, 'weights');
    data = raw ? (JSON.parse(raw) as Weights) : null;
  }
  const waiting = await db.getAllAsync<LocalWeighIn>('SELECT id, measured_at, weight_kg FROM weigh_in WHERE synced = 0 ORDER BY measured_at DESC');
  const hidden = new Set(await deletedIds(db, 'weight_deleted'));
  if (data) data = { ...data, entries: (data.entries ?? []).filter((e) => !hidden.has(String(e.id))) };
  return { data, offline, waiting };
}

/** Typed by hand (scale without openScale, or someone else's scale). Saved here first; the sync sends it. */
export async function addWeighIn(db: SQLiteDatabase, weight_kg: number, at = localStamp()) {
  await db.runAsync('INSERT INTO weigh_in (id, measured_at, weight_kg) VALUES (?, ?, ?)', newId(), at, weight_kg);
}

export async function removeWaiting(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM weigh_in WHERE id = ?', id);
}
export async function removeWeighIn(db: SQLiteDatabase, id: number) {
  await markDeleted(db, 'weight_deleted', [String(id)]);
}

export async function syncWeighIns(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<LocalWeighIn>('SELECT id, measured_at, weight_kg FROM weigh_in WHERE synced = 0 ORDER BY measured_at');
  for (const w of rows) {
    await request('/v1/weights', { method: 'POST', body: JSON.stringify(w) });
    await db.runAsync('UPDATE weigh_in SET synced = 1 WHERE id = ?', w.id);
  }
  for (const id of await deletedIds(db, 'weight_deleted')) {
    await request(`/v1/weights/${id}`, { method: 'DELETE' }).catch((e: Error) => {
      if (e.message !== 'not found') throw e;
    });
    await forgetDeleted(db, 'weight_deleted', [id]);
  }
}
