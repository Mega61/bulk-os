import type { SQLiteDatabase } from 'expo-sqlite';

import type { FoodDef, Item, Per100 } from '@/domain/food';

import { API_URL, getMeta, setMeta } from './api';
import { apiToken } from './profile';
import { catalog, fold, saveFood } from './food';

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
};
export type RecipeDraft = { name: string; servings: number; batch: boolean; ingredients: { name: string; grams: number }[] };
export type Ingredient = { id: number; name: string; per100: Per100 | null };
export type Pot = { name: string; grams: number };

async function call<T>(path: string, init: RequestInit = {}, timeout = 20000): Promise<T> {
  if (!API_URL) throw new Error('Server not configured');
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken()}` },
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new Error("Can't reach the server. Is Tailscale on?");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error ?? `Server error ${res.status}`);
  return body as T;
}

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
  const rows = (await cachedPantry(db)).filter((r) => r.id !== ing.id && fold(r.name) !== fold(ing.name));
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

/** A label scanned before the pantry was shared: copy it to Tandoor without making anyone wait. */
export function shareLater(db: SQLiteDatabase, f: FoodDef) {
  postIngredient(f)
    .then((ing) => cacheIngredient(db, ing))
    .catch(() => {});
}

/**
 * A scanned label: saved to your foods right away and shared to the household pantry (Tandoor), so the
 * other phone sees it too. Returns the pantry ingredient, or a local stand-in when offline.
 */
export async function saveIngredient(db: SQLiteDatabase, f: FoodDef): Promise<Ingredient> {
  await saveFood(db, f, 'label');
  const per100 = { kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g };
  try {
    const ing = await postIngredient(f);
    await cacheIngredient(db, ing);
    return ing;
  } catch {
    return { id: 0, name: f.name, per100 };
  }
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

/** Foods the photo step should recognise as yours: scanned labels, batches in the fridge, servings recipes. */
export async function pantry(db: SQLiteDatabase): Promise<PantryFood[]> {
  const mine = (await catalog(db)).filter((f) => ['label', 'batch', 'custom', 'pantry'].includes(f.source));
  const recipes: Recipe[] = JSON.parse((await getMeta(db, 'recipes')) ?? '[]');
  const out = new Map<string, PantryFood>();
  for (const f of mine) out.set(f.name.toLowerCase(), { name: f.name, per100: { kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g } });
  for (const r of recipes) if (!r.batch && r.raw_g > 0 && !out.has(r.name.toLowerCase())) out.set(r.name.toLowerCase(), { name: r.name, per100: serving(r).per100 });
  return [...out.values()];
}

export async function loadPots(db: SQLiteDatabase): Promise<Pot[]> {
  return JSON.parse((await getMeta(db, 'pots')) ?? '[]');
}
export async function savePots(db: SQLiteDatabase, pots: Pot[]) {
  await setMeta(db, 'pots', JSON.stringify(pots));
}
