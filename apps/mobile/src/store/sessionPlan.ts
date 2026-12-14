import type { SQLiteDatabase } from 'expo-sqlite';

import type { SessionKey } from '@/domain/program';
import { SESSIONS } from '@/domain/program';

import { getMeta, setMeta } from './api';

/** Order + swaps chosen in the preview, used by the next session of that kind. */
export type SessionPlan = { order: number[]; names: Record<number, string> };

const key = (k: SessionKey) => `plan:${k}`;

export function defaultPlan(k: SessionKey): SessionPlan {
  return { order: SESSIONS[k].slots.map((_, i) => i), names: {} };
}

export async function loadPlan(db: SQLiteDatabase, k: SessionKey): Promise<SessionPlan> {
  const raw = await getMeta(db, key(k));
  if (!raw) return defaultPlan(k);
  try {
    const p = JSON.parse(raw) as SessionPlan;
    const n = SESSIONS[k].slots.length;
    if (p.order.length !== n || new Set(p.order).size !== n) return defaultPlan(k);
    return p;
  } catch {
    return defaultPlan(k);
  }
}

export async function savePlan(db: SQLiteDatabase, k: SessionKey, p: SessionPlan) {
  await setMeta(db, key(k), JSON.stringify(p));
}

export async function clearPlan(db: SQLiteDatabase, k: SessionKey) {
  await db.runAsync('DELETE FROM meta WHERE key = ?', key(k));
}
