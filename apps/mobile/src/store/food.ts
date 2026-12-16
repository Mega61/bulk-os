import { File as FsFile } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { GENERIC, totals, type FoodDef, type Item, type SlotKey, type TrainingDay } from '@/domain/food';

import { API_URL, getMeta, setMeta } from './api';
import { apiToken } from './profile';
import { newId } from './db';

export type Meal = { id: string; eaten_at: string; slot: SlotKey; note: string | null; source: string; photo_uri: string | null; items: Item[] };
export type SavedFood = FoodDef & { id: number; source: string; created_at: string };

export function localStamp(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}
export const today = () => localStamp().slice(0, 10);

/** Accent- and case-insensitive key ("Chía" = "chia"). */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

type PantryRow = { id: number; name: string; per100: { kcal: number; protein_g: number; carbs_g: number; fat_g: number } | null };

/**
 * Batches still in the fridge, then your saved foods (newest first), then the household pantry
 * (Tandoor ingredients with nutrition, cached by refreshPantry: what either of you scanned), then the
 * generic table.
 */
export async function catalog(db: SQLiteDatabase): Promise<(FoodDef & { source: string })[]> {
  const mine = await db.getAllAsync<SavedFood>(
    "SELECT * FROM food WHERE source != 'batch' OR created_at >= ? ORDER BY source = 'batch' DESC, created_at DESC",
    new Date(Date.now() - 5 * 86_400_000).toISOString(),
  );
  const seen = new Set(mine.map((f) => fold(f.name)));
  const shared: PantryRow[] = JSON.parse((await getMeta(db, 'pantry')) ?? '[]');
  const out: (FoodDef & { source: string })[] = [...mine];
  for (const p of shared) {
    if (!p.per100 || seen.has(fold(p.name))) continue;
    seen.add(fold(p.name));
    out.push({ name: p.name, ...p.per100, source: 'pantry' });
  }
  for (const g of GENERIC) if (!seen.has(fold(g.name))) out.push({ ...g, source: 'generic' });
  return out;
}

export async function saveFood(db: SQLiteDatabase, f: FoodDef, source: 'label' | 'ai' | 'custom' | 'batch') {
  await db.runAsync(
    'INSERT INTO food (name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    f.name,
    f.kcal,
    f.protein_g,
    f.carbs_g,
    f.fat_g,
    f.serving_g ?? null,
    source,
    new Date().toISOString(),
  );
}

/** Insert or replace a meal and all its items. */
export async function saveMeal(db: SQLiteDatabase, m: Omit<Meal, 'id'> & { id?: string }) {
  const id = m.id ?? newId();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO meal (id, eaten_at, slot, note, source, photo_uri, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET eaten_at = excluded.eaten_at, slot = excluded.slot, note = excluded.note`,
      id,
      m.eaten_at,
      m.slot,
      m.note,
      m.source,
      m.photo_uri,
      localStamp(),
    );
    await db.runAsync('DELETE FROM meal_item WHERE meal_id = ?', id);
    for (const i of m.items) {
      await db.runAsync(
        'INSERT INTO meal_item (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id,
        i.name,
        i.grams,
        i.kcal,
        i.protein_g,
        i.carbs_g,
        i.fat_g,
      );
    }
  });
  return id;
}

export async function deleteMeal(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM meal_item WHERE meal_id = ?', id);
  await db.runAsync('DELETE FROM meal WHERE id = ?', id);
  const gone: string[] = JSON.parse((await getMeta(db, 'meal_deleted')) ?? '[]');
  await setMeta(db, 'meal_deleted', JSON.stringify([...gone, id]));
}

/** Meals eaten on a local day (YYYY-MM-DD), oldest first. */
export async function mealsOn(db: SQLiteDatabase, day = today()): Promise<Meal[]> {
  const meals = await db.getAllAsync<Omit<Meal, 'items'>>(
    "SELECT * FROM meal WHERE substr(eaten_at, 1, 10) = ? ORDER BY eaten_at",
    day,
  );
  const out: Meal[] = [];
  for (const m of meals) {
    const items = await db.getAllAsync<Item>('SELECT name, grams, kcal, protein_g, carbs_g, fat_g FROM meal_item WHERE meal_id = ? ORDER BY id', m.id);
    out.push({ ...m, items });
  }
  return out;
}

/** Whether a workout was finished today (local day), for picking meal slots. */
export async function trainingToday(db: SQLiteDatabase): Promise<TrainingDay> {
  const w = await db.getFirstAsync<{ finished_at: string }>(
    'SELECT finished_at FROM workout WHERE finished_at IS NOT NULL AND substr(started_at, 1, 10) = ? ORDER BY finished_at DESC',
    today(),
  );
  // Stamps are local wall-clock without an offset, which Date parses as local time.
  return w ? { trained: true, finishedAt: new Date(w.finished_at) } : { trained: false };
}

export async function dayTotals(db: SQLiteDatabase, day = today()) {
  const meals = await mealsOn(db, day);
  return { ...totals(meals.flatMap((m) => m.items)), slots: new Set(meals.map((m) => m.slot)) };
}

/** Push foods and meals to the server (phone is the source of truth). */
export async function syncFood(db: SQLiteDatabase) {
  if (!API_URL) return null;
  const foods = await db.getAllAsync('SELECT id, name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at FROM food');
  const meals = await db.getAllAsync('SELECT id, eaten_at, slot, note, source, created_at FROM meal');
  const items = await db.getAllAsync('SELECT meal_id, name, grams, kcal, protein_g, carbs_g, fat_g FROM meal_item');
  const deleted: string[] = JSON.parse((await getMeta(db, 'meal_deleted')) ?? '[]');
  const res = await fetch(`${API_URL}/v1/sync/food`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken()}` },
    body: JSON.stringify({ foods, meals, items, deleted_meals: deleted }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  await setMeta(db, 'meal_deleted', '[]');
  return (await res.json()) as { meals: number };
}

export type MealGuess = { items: (Item & { match?: string | null })[] };
export type LabelGuess = FoodDef;

/** Send a photo to the server's vision step. Throws with a readable message. */
export async function analyzePhoto(uri: string, kind: 'meal', hint?: string, pantry?: string[]): Promise<MealGuess>;
export async function analyzePhoto(uri: string, kind: 'label', hint?: string): Promise<LabelGuess>;
export async function analyzePhoto(uri: string, kind: 'meal' | 'label', hint = '', pantry: string[] = []) {
  if (!API_URL) throw new Error('Server not configured');
  const form = new FormData();
  // expo/fetch only takes Blob-like parts; expo-file-system's File is one (the { uri, name, type } trick is gone).
  form.append('file', new FsFile(uri) as unknown as Blob);
  form.append('kind', kind);
  form.append('hint', hint);
  if (pantry.length) form.append('pantry', JSON.stringify(pantry.slice(0, 200)));
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/food/analyze`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken()}` },
      body: form,
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new Error("Can't reach the server. Is Tailscale on?");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error ?? `Server error ${res.status}`);
  return body;
}
