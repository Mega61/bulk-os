import type { SQLiteDatabase } from 'expo-sqlite';

import { blockOver, todayIso } from '@/domain/plan';
import { nextBlock } from '@/domain/program';

import { request } from './api';
import { getMeta, setMeta } from './meta';
import { currentProgram, refreshProfile } from './profile';

export type Coach = {
  action: 'wait' | 'eat_plan' | 'keep' | 'raise' | 'lower' | 'move_more';
  title: string;
  body: string;
  kcal: number | null;
  weekly_rate_kg: number | null;
  intake_kcal: number | null;
  protein_g: number | null;
  logged_days: number;
  expenditure_kcal: number | null;
};

export async function loadCoach(db: SQLiteDatabase): Promise<Coach | null> {
  try {
    const c = await request<Coach>('/v1/coach');
    await setMeta(db, 'coach', JSON.stringify(c));
    return c;
  } catch {
    const raw = await getMeta(db, 'coach');
    return raw ? { ...(JSON.parse(raw) as Coach), kcal: null } : null; // offline: nothing to apply
  }
}

/** Only ever called from a tap: the coach suggests, the person decides. */
export async function applyKcal(kcal: number) {
  await request('/v1/me', { method: 'PATCH', body: JSON.stringify({ kcal }) });
}

/** Run the same block again from this week. Saved on the server, so the other devices follow. */
export async function startNextBlock(db: SQLiteDatabase, now = new Date()) {
  if (!blockOver(now)) return;
  const monday = new Date(now);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  await request('/v1/me/program', { method: 'PUT', body: JSON.stringify(nextBlock(currentProgram(), todayIso(monday))) });
  await refreshProfile(db);
}
