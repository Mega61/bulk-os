import type { SQLiteDatabase } from 'expo-sqlite';

import { fold, isDry, type FoodDef, type Item, type Per100 } from '@/domain/food';

import { request } from './api';
import { catalog, saveFood } from './food';
import { getMeta, setMeta } from './meta';

// Recipes and ingredient nutrition live in Tandoor behind the API; the phone never talks to Tandoor.
export type RecipeIngredient = {
  food_id: number | null;
  name: string;
  amount: number;
  unit: string | null;
  grams: number | null;
  approx: boolean;
  per100: Per100 | null;
};
export type Recipe = {
  id: number;
  name: string;
  servings: number;
  batch: boolean;
  ingredients: RecipeIngredient[];
  total: Per100;
  raw_g: number;
  missing: string[];
  no_grams?: string[]; // of those, the ones saved with an amount of 0
};
export type RecipeDraft = { name: string; servings: number; batch: boolean; ingredients: { name: string; grams: number }[] };
export type Ingredient = { id: number; name: string; per100: Per100 | null };
export type Pot = { name: string; grams: number };

const call = <T>(path: string, init: RequestInit = {}, timeout = 20000) => request<T>(path, init, timeout);

/** Fresh list from the server, falling back to the last copy when offline. */
export async function loadRecipes(db: SQLiteDatabase): Promise<{ recipes: Recipe[]; offline: boolean }> {
  try {
    const recipes = await call<Recipe[]>('/v1/recipes', {}, 30000);
    await setMeta(db, 'recipes', JSON.stringify(recipes));
    return { recipes, offline: false };
  } catch {
    return { recipes: JSON.parse((await getMeta(db, 'recipes')) ?? '[]'), offline: true };
  }
}

export const saveRecipe = (d: RecipeDraft, id?: number) =>
  call<Recipe>(id ? `/v1/recipes/${id}` : '/v1/recipes', { method: id ? 'PUT' : 'POST', body: JSON.stringify(d) });
export const deleteRecipe = (id: number) => call(`/v1/recipes/${id}`, { method: 'DELETE' });
// ---------- the household pantry (Tandoor ingredients), cached on the phone and searched locally ----------

export async function cachedPantry(db: SQLiteDatabase): Promise<Ingredient[]> {
  return JSON.parse((await getMeta(db, 'pantry')) ?? '[]');
}

/** The whole pantry in one call (~35 KB); search then happens on the phone, instantly and offline. */
export async function refreshPantry(db: SQLiteDatabase): Promise<Ingredient[]> {
  const rows = await call<Ingredient[]>('/v1/ingredients', {}, 30000);
  await setMeta(db, 'pantry', JSON.stringify(rows));
  return rows;
}

async function cacheIngredient(db: SQLiteDatabase, ing: Ingredient) {
  const rows = (await cachedPantry(db)).filter((r) => (!ing.id || r.id !== ing.id) && fold(r.name) !== fold(ing.name));
  await setMeta(db, 'pantry', JSON.stringify([...rows, ing]));
}

/** Pantry matches for a search: every word must appear, accents ignored; ingredients with nutrition first. */
export function searchPantry(rows: Ingredient[], q: string, limit = 60) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const hits = words.length ? rows.filter((r) => words.every((w) => fold(r.name).includes(w))) : rows;
  return [...hits].sort((a, b) => Number(!!b.per100) - Number(!!a.per100) || a.name.localeCompare(b.name)).slice(0, limit);
}

/** Write an ingredient's nutrition per 100 g to Tandoor (created if the name is new). */
export function postIngredient(f: FoodDef) {
  const per100 = { kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g };
  return call<Ingredient>('/v1/ingredients', { method: 'POST', body: JSON.stringify({ name: f.name, per100 }) });
}

async function outbox(db: SQLiteDatabase): Promise<FoodDef[]> {
  return JSON.parse((await getMeta(db, 'pantry_outbox')) ?? '[]');
}

/** Share a food's nutrition with the household pantry. Queued, so being offline or Tandoor being slow never blocks. */
export async function shareLater(db: SQLiteDatabase, f: FoodDef) {
  const rest = (await outbox(db)).filter((x) => fold(x.name) !== fold(f.name));
  await setMeta(db, 'pantry_outbox', JSON.stringify([...rest, f]));
  flushPantry(db).catch(() => {});
}

let flushing: Promise<void> | null = null;
/** Send what's queued for the pantry. Also runs with every sync. */
export function flushPantry(db: SQLiteDatabase) {
  flushing ??= (async () => {
    for (const f of await outbox(db)) {
      const ing = await postIngredient(f);
      await cacheIngredient(db, ing);
      // Unless it was edited again meanwhile, it's done.
      const now = await outbox(db);
      await setMeta(db, 'pantry_outbox', JSON.stringify(now.filter((x) => JSON.stringify(x) !== JSON.stringify(f))));
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/**
 * A scanned or typed food: saved on the phone right away and shared to the household pantry in the
 * background, so the other phone sees it too.
 */
export async function saveIngredient(db: SQLiteDatabase, f: FoodDef, source: 'label' | 'custom' = 'label', id?: number): Promise<Ingredient> {
  await saveFood(db, f, source, id);
  const per100 = { kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g };
  const known = (await cachedPantry(db)).find((r) => fold(r.name) === fold(f.name));
  const ing = { id: known?.id ?? 0, name: known?.name ?? f.name.trim(), per100 };
  await cacheIngredient(db, ing);
  await shareLater(db, f);
  return ing;
}

const scale = (m: Per100, k: number): Per100 => ({ kcal: m.kcal * k, protein_g: m.protein_g * k, carbs_g: m.carbs_g * k, fat_g: m.fat_g * k });

/** Grams of one serving and macros per 100 g of the raw mix, for recipes eaten by servings. */
export function serving(r: Recipe) {
  const grams = Math.round(r.raw_g / r.servings);
  return { grams, per100: r.raw_g > 0 ? scale(r.total, 100 / r.raw_g) : scale(r.total, 0) };
}

/** Meal items for `n` servings of a portion recipe. */
export function servingItem(r: Recipe, n = 1): Item {
  const s = serving(r);
  return { name: r.name, grams: s.grams * n, ...s.per100 };
}

const batchName = (r: Recipe, d = new Date()) => `${r.name} · ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;

/** Cooked a batch: total macros spread over the weighed cooked food, saved as a food you log by grams. */
export async function cookBatch(db: SQLiteDatabase, r: Recipe, cookedGrams: number): Promise<FoodDef> {
  const f: FoodDef = { name: batchName(r), ...scale(r.total, 100 / cookedGrams), serving_g: 300 };
  await saveFood(db, f, 'batch');
  return f;
}

/** The batch of this recipe still in the fridge (cooked in the last 5 days), newest first. */
export async function openBatch(db: SQLiteDatabase, r: Recipe) {
  return db.getFirstAsync<FoodDef>(
    "SELECT name, kcal, protein_g, carbs_g, fat_g, serving_g FROM food WHERE source = 'batch' AND name LIKE ? AND created_at >= ? ORDER BY created_at DESC",
    `${r.name} · %`,
    new Date(Date.now() - 5 * 86_400_000).toISOString(),
  );
}

export type PantryFood = { name: string; per100: Per100 };

/**
 * Foods the photo step should recognise as yours. Only the first few hundred names are sent, so the
 * likeliest go first: batches and what you eat, your labels, your recipes, then the rest of the pantry.
 */
export async function pantry(db: SQLiteDatabase): Promise<PantryFood[]> {
  const all = (await catalog(db)).filter((f) => !f.nodata && f.source !== 'generic' && f.source !== 'recent' && !isDry(f));
  const recipes: Recipe[] = JSON.parse((await getMeta(db, 'recipes')) ?? '[]');
  const out = new Map<string, PantryFood>();
  const add = (name: string, per100: Per100) => {
    if (!out.has(fold(name))) out.set(fold(name), { name, per100 });
  };
  const food = (f: (typeof all)[number]) => add(f.name, { kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g });
  all.filter((f) => f.source !== 'pantry' || f.uses).forEach(food);
  // A recipe with ingredients left out would log too few calories; the photo's own estimate is closer.
  for (const r of recipes) if (!r.batch && r.raw_g > 0 && !r.missing.length) add(r.name, serving(r).per100);
  all.forEach(food);
  return [...out.values()];
}

export async function loadPots(db: SQLiteDatabase): Promise<Pot[]> {
  return JSON.parse((await getMeta(db, 'pots')) ?? '[]');
}
export async function savePots(db: SQLiteDatabase, pots: Pot[]) {
  await setMeta(db, 'pots', JSON.stringify(pots));
}
