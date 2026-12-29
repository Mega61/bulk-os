import { File as FsFile } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, fold, mealKey, plausible, STANDARD, totals, type CatalogFood, type FoodDef, type Item, type Per100, type SlotKey, type TrainingDay } from '@/domain/food';

import { API_URL, OFFLINE, request } from './api';
import { CLIENT_ID, inTx, newId } from './db';
import { getMeta, markDeleted } from './meta';
import { apiToken } from './profile';

export type Meal = { id: string; eaten_at: string; slot: SlotKey; note: string | null; source: string; photo_uri: string | null; items: Item[] };
export type SavedFood = FoodDef & { id: number; source: string; created_at: string };

export function localStamp(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}
export const today = () => localStamp().slice(0, 10);

type PantryRow = { id: number; name: string; per100: Per100 | null };
type Recent = Item & { uses: number };

/** What you've logged in the last 60 days, most used first, with the numbers and grams of the last time. */
export async function recentFoods(db: SQLiteDatabase, limit = 60): Promise<Recent[]> {
  return db.getAllAsync<Recent>(
    // SQLite fills the other columns from the row that holds the MAX.
    `SELECT i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g, COUNT(*) AS uses, MAX(m.eaten_at) AS last
     FROM meal_item i JOIN meal m ON m.id = i.meal_id
     WHERE m.eaten_at >= ? AND i.grams > 0 GROUP BY lower(i.name) ORDER BY uses DESC, last DESC LIMIT ?`,
    localStamp(new Date(Date.now() - 60 * 86_400_000)),
    limit,
  );
}

/**
 * Every food there is to pick, once per name: batches still in the fridge, what you eat most, your saved
 * foods, the household pantry (Tandoor, cached by refreshPantry) and the basics. Pantry foods without
 * nutrition are included and marked, never silently left out.
 */
export async function catalog(db: SQLiteDatabase): Promise<CatalogFood[]> {
  const mine = await db.getAllAsync<SavedFood>(
    "SELECT * FROM food WHERE source != 'batch' OR created_at >= ? ORDER BY source = 'batch' DESC, created_at DESC",
    new Date(Date.now() - 5 * 86_400_000).toISOString(),
  );
  const shared: PantryRow[] = JSON.parse((await getMeta(db, 'pantry')) ?? '[]');
  const recent = await recentFoods(db);
  const uses = new Map(recent.map((r) => [fold(r.name), r]));
  const basics = new Map(STANDARD.map((g) => [fold(g.name), g]));
  const seen = new Set<string>();
  const out: CatalogFood[] = [];
  const add = (f: CatalogFood) => {
    const k = fold(f.name);
    if (seen.has(k)) return;
    seen.add(k);
    const r = uses.get(k);
    // Logged or saved under a basic's name: it keeps the other names it's searched by.
    if (!f.alt && basics.get(k)?.alt) f = { ...f, alt: basics.get(k)!.alt };
    // The portion you had last time is a better start than the package's serving.
    out.push(r ? { ...f, uses: r.uses, serving_g: r.grams } : f);
  };
  mine.filter((f) => f.source === 'batch').forEach(add);
  const saved = new Map(mine.map((f) => [fold(f.name), f]));
  const pantry = new Map(shared.filter((p) => p.per100).map((p) => [fold(p.name), p]));
  for (const r of recent) {
    // A label fixed since then wins over the numbers logged at the time.
    const s = saved.get(fold(r.name));
    const p = pantry.get(fold(r.name));
    if (s) add(s);
    else if (p) add({ name: p.name, ...p.per100!, source: 'pantry' });
    else add({ name: r.name, kcal: r.kcal, protein_g: r.protein_g, carbs_g: r.carbs_g, fat_g: r.fat_g, source: 'recent' });
  }
  mine.forEach(add);
  for (const p of pantry.values()) add({ name: p.name, ...p.per100!, source: 'pantry' });
  STANDARD.forEach((g) => add({ ...g, source: 'generic' }));
  for (const p of shared) if (!p.per100) add({ name: p.name, kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, source: 'pantry', nodata: true });
  return out;
}

/** Save a food. One entry per name: saving "Arepa" again updates it instead of adding a copy. */
export async function saveFood(db: SQLiteDatabase, f: FoodDef, source: 'label' | 'ai' | 'custom' | 'batch', id?: number) {
  const name = f.name.trim();
  let at = id;
  if (at === undefined && source !== 'batch') {
    const mine = await db.getAllAsync<{ id: number; name: string }>("SELECT id, name FROM food WHERE source != 'batch' ORDER BY id DESC");
    at = mine.find((m) => fold(m.name) === fold(name))?.id;
  }
  if (at !== undefined) {
    await db.runAsync(
      'UPDATE food SET name = ?, kcal = ?, protein_g = ?, carbs_g = ?, fat_g = ?, serving_g = ? WHERE id = ?',
      name, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.serving_g ?? null, at,
    );
    return;
  }
  await db.runAsync(
    'INSERT INTO food (name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    name, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.serving_g ?? null, source, new Date().toISOString(),
  );
}

export async function deleteFood(db: SQLiteDatabase, id: number) {
  const row = await db.getFirstAsync<{ c: string }>(`SELECT ${CLIENT_ID} AS c FROM food WHERE id = ?`, id);
  if (!row) return;
  await db.runAsync('DELETE FROM food WHERE id = ?', id);
  await markDeleted(db, 'food_deleted', [row.c]);
}

/** Typical nutrition per 100 g for a food by name, to check and save. */
export async function estimateFood(name: string): Promise<FoodDef> {
  const f = await request<FoodDef & { serving_g?: number | null }>('/v1/food/estimate', { method: 'POST', body: JSON.stringify({ name }) }, 45000);
  return { ...f, serving_g: f.serving_g ?? undefined };
}

/** A food nobody has: estimated and saved on this phone, ready to log. Throws when the numbers can't be right. */
export async function quickFood(db: SQLiteDatabase, name: string): Promise<FoodDef> {
  const f = { ...(await estimateFood(name)), name };
  if (!plausible(f) || !f.kcal && f.protein_g + f.carbs_g + f.fat_g > 2) throw new Error('That estimate looks wrong. Check the numbers.');
  await saveFood(db, f, 'ai');
  return f;
}

/** Meals of the last two weeks, one per combination of foods, newest first: "the same as yesterday" in one tap. */
export async function recentMeals(db: SQLiteDatabase, limit = 12): Promise<Meal[]> {
  const meals = await mealsBetween(db, localStamp(new Date(Date.now() - 14 * 86_400_000)), '9999');
  const seen = new Set<string>();
  const out: Meal[] = [];
  for (const m of meals.reverse()) {
    const k = mealKey(m.items);
    if (!m.items.length || seen.has(k)) continue;
    seen.add(k);
    out.push(m);
    if (out.length === limit) break;
  }
  return out;
}

/** Insert or replace a meal and all its items. */
export async function saveMeal(db: SQLiteDatabase, m: Omit<Meal, 'id'> & { id?: string }) {
  const id = m.id ?? newId();
  await inTx(db, async () => {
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
  await markDeleted(db, 'meal_deleted', [id]);
}

export async function mealsBetween(db: SQLiteDatabase, from: string, to: string): Promise<Meal[]> {
  const meals = await db.getAllAsync<Omit<Meal, 'items'>>('SELECT * FROM meal WHERE eaten_at >= ? AND eaten_at < ? ORDER BY eaten_at', from, to);
  const items = await db.getAllAsync<Item & { meal_id: string }>(
    `SELECT i.meal_id, i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g FROM meal_item i JOIN meal m ON m.id = i.meal_id
     WHERE m.eaten_at >= ? AND m.eaten_at < ? ORDER BY i.id`,
    from,
    to,
  );
  return meals.map((m) => ({ ...m, items: items.filter((i) => i.meal_id === m.id).map(({ meal_id: _, ...i }) => i) }));
}

/** Meals eaten on a local day (YYYY-MM-DD), oldest first. */
export const mealsOn = (db: SQLiteDatabase, day = today()) => mealsBetween(db, day, addDays(day, 1));

/** Whether a workout was finished on a local day, for picking meal slots. */
export async function trainingToday(db: SQLiteDatabase, day = today()): Promise<TrainingDay> {
  const w = await db.getFirstAsync<{ finished_at: string }>(
    'SELECT finished_at FROM workout WHERE finished_at IS NOT NULL AND substr(started_at, 1, 10) = ? ORDER BY finished_at DESC',
    day,
  );
  // Stamps are local wall-clock without an offset, which Date parses as local time.
  return w ? { trained: true, finishedAt: new Date(w.finished_at) } : { trained: false };
}

export async function dayTotals(db: SQLiteDatabase, day = today()) {
  const meals = await mealsOn(db, day);
  return { ...totals(meals.flatMap((m) => m.items)), slots: new Set(meals.map((m) => m.slot)) };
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
  if (pantry.length) form.append('pantry', JSON.stringify(pantry.slice(0, 700)));
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/food/analyze`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken()}` },
      body: form,
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error ?? `Server error ${res.status}`);
  return body;
}
