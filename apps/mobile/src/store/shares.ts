import type { SQLiteDatabase } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';

import { mealKey, type Item, type SlotKey } from '@/domain/food';

import { request } from './api';
import { saveMeal, type Meal } from './food';
import { getMeta, setMeta } from './meta';
import { currentPerson, PEOPLE } from './profile';
import type { Usual } from './usuals';

// "They ate this too": the meal waits on the other phone and counts only after they say yes, with their own
// grams. Sending and answering work offline; both go out with the next sync.
export type Share = { id: string; from: string; eaten_at: string; slot: SlotKey; items: Item[] };
type Out = { id: string; to: string; eaten_at: string; slot: string; items: Item[] };
type Answer = { id: string; status: 'accepted' | 'declined' };
type Inbox = { meals: Share[]; usuals: (Usual & { from: string })[] };

export const others = () => PEOPLE.filter((p) => p.id !== currentPerson()?.id);

const read = async <T>(db: SQLiteDatabase, key: string, none: T): Promise<T> => JSON.parse((await getMeta(db, key)) ?? 'null') ?? none;
const write = (db: SQLiteDatabase, key: string, v: unknown) => setMeta(db, key, JSON.stringify(v));

let waiting: Share[] = [];
const listeners = new Set<() => void>();
/** Meals someone says you ate too, still to confirm. */
export const useShares = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => waiting,
  );

export async function loadShares(db: SQLiteDatabase): Promise<Share[]> {
  const inbox = await read<Inbox>(db, 'shares', { meals: [], usuals: [] });
  const answered = new Set((await read<Answer[]>(db, 'share_answers', [])).map((a) => a.id));
  const meals = inbox.meals.filter((m) => !answered.has(m.id));
  waiting = meals;
  listeners.forEach((l) => l());
  return meals;
}

/** The others' usual meals, without the ones you already have with your own portions. */
export async function sharedUsuals(db: SQLiteDatabase, mine: Usual[]) {
  const have = new Set(mine.map((u) => mealKey(u.items)));
  return (await read<Inbox>(db, 'shares', { meals: [], usuals: [] })).usuals.filter((u) => !have.has(mealKey(u.items)));
}

export async function shareMeal(db: SQLiteDatabase, m: Pick<Meal, 'id' | 'eaten_at' | 'slot' | 'items'>, to: string) {
  const id = `${m.id}:${to}`;
  const out = (await read<Out[]>(db, 'share_out', [])).filter((o) => o.id !== id);
  await write(db, 'share_out', [...out, { id, to, eaten_at: m.eaten_at, slot: m.slot, items: m.items }]);
}

/** Yes (with the meal as they ate it) or no. The meal takes the share's id, so it can't be added twice. */
export async function answerShare(db: SQLiteDatabase, id: string, meal: Omit<Meal, 'id'> | null) {
  if (meal) await saveMeal(db, { ...meal, id });
  await write(db, 'share_answers', [...(await read<Answer[]>(db, 'share_answers', [])), { id, status: meal ? 'accepted' : 'declined' }]);
  await loadShares(db);
}

export async function syncShares(db: SQLiteDatabase) {
  for (const o of await read<Out[]>(db, 'share_out', [])) {
    await request('/v1/shares', { method: 'POST', body: JSON.stringify(o) });
    // Shared again meanwhile with other grams: that one still has to go.
    const sent = JSON.stringify(o);
    await write(db, 'share_out', (await read<Out[]>(db, 'share_out', [])).filter((x) => JSON.stringify(x) !== sent));
  }
  const answers = await read<Answer[]>(db, 'share_answers', []);
  for (const a of answers) await request('/v1/shares/answer', { method: 'POST', body: JSON.stringify(a) });
  await write(db, 'shares', await request<Inbox>('/v1/shares'));
  // Forgotten only once the fresh list no longer has them.
  const done = new Set(answers.map((a) => a.id));
  await write(db, 'share_answers', (await read<Answer[]>(db, 'share_answers', [])).filter((a) => !done.has(a.id)));
  await loadShares(db);
}
