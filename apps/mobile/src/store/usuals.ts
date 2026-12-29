import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, mealKey, type Item } from '@/domain/food';

import { newId } from './db';
import { localStamp, mealsBetween, today } from './food';
import { getMeta, markDeleted, setMeta } from './meta';

// Meals eaten often: one tap puts the whole meal on the plate, with its grams.
export type Usual = { id: string; name: string; items: Item[] };

export const usualTitle = (u: { name: string; items: { name: string }[] }) => u.name || u.items.map((i) => i.name).join(', ');

export async function loadUsuals(db: SQLiteDatabase): Promise<Usual[]> {
  const rows = await db.getAllAsync<{ id: string; name: string; items: string }>('SELECT id, name, items FROM usual ORDER BY created_at, id');
  return rows.map((r) => ({ ...r, items: JSON.parse(r.items) }));
}

/** Save a meal as a usual. The same foods again update its grams instead of adding a copy. */
export async function saveUsual(db: SQLiteDatabase, items: Item[], name = '') {
  const clean = items.filter((i) => i.grams > 0).map(({ name: n, grams, kcal, protein_g, carbs_g, fat_g }) => ({ name: n, grams, kcal, protein_g, carbs_g, fat_g }));
  if (!clean.length) return;
  const same = (await loadUsuals(db)).find((u) => mealKey(u.items) === mealKey(clean));
  if (same) await db.runAsync('UPDATE usual SET items = ? WHERE id = ?', JSON.stringify(clean), same.id);
  else await db.runAsync('INSERT INTO usual (id, name, items, created_at) VALUES (?, ?, ?, ?)', newId(), name, JSON.stringify(clean), new Date().toISOString());
}

export async function deleteUsual(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM usual WHERE id = ?', id);
  await markDeleted(db, 'usual_deleted', [id]);
}

const declined = async (db: SQLiteDatabase): Promise<string[]> => JSON.parse((await getMeta(db, 'usual_no')) ?? '[]');

/** A meal of two or more foods logged three times in two months and not a usual yet: worth offering once. */
export async function usualIdea(db: SQLiteDatabase): Promise<{ items: Item[]; times: number } | null> {
  const meals = await mealsBetween(db, `${addDays(today(), -60)}T00:00:00`, localStamp(new Date(Date.now() + 86_400_000)));
  const skip = new Set([...(await declined(db)), ...(await loadUsuals(db)).map((u) => mealKey(u.items))]);
  const seen = new Map<string, { items: Item[]; times: number }>();
  for (const m of meals) {
    const k = mealKey(m.items);
    if (!k.includes('|') || skip.has(k)) continue;
    seen.set(k, { items: m.items, times: (seen.get(k)?.times ?? 0) + 1 }); // the grams of the last time
  }
  const best = [...seen.values()].sort((a, b) => b.times - a.times)[0];
  return best && best.times >= 3 ? best : null;
}

export async function declineUsual(db: SQLiteDatabase, items: Item[]) {
  await setMeta(db, 'usual_no', JSON.stringify([...(await declined(db)), mealKey(items)]));
}
