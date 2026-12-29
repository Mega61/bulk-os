import type { SQLiteDatabase } from 'expo-sqlite';

import { blockOver, todayIso } from '@/domain/plan';
import { nextBlock, WEEKDAY_SESSION } from '@/domain/program';

import { request } from './api';
import { getMeta, setMeta } from './meta';
import { currentProgram, refreshProfile } from './profile';

type Tone = 'good' | 'warn' | 'info';
export type Review = {
  verdict: { tone: Tone; title: string; body: string };
  todos: { title: string; body: string; kcal: number | null }[];
  rows: { key: string; label: string; value: string; note: string; tone: Tone }[];
};

/** Is it working? The server compares weight, food, lifts, sleep and steps with the person's goal. */
export async function loadReview(db: SQLiteDatabase): Promise<Review | null> {
  try {
    const r = await request<Review>(`/v1/progress?planned=${WEEKDAY_SESSION.filter(Boolean).length}`);
    await setMeta(db, 'review', JSON.stringify(r));
    return r;
  } catch {
    const raw = await getMeta(db, 'review');
    const r = raw ? (JSON.parse(raw) as Review) : null;
    return r && { ...r, todos: r.todos.map((t) => ({ ...t, kcal: null })) }; // offline: nothing to apply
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
