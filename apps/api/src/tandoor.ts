import type { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv } from './people.js';

// Tandoor is the recipe + ingredient store; nobody opens its UI. The phone talks to these routes,
// which read and write Tandoor's REST API and do the nutrition maths here.
const TANDOOR_URL = (process.env.TANDOOR_URL ?? '').replace(/\/$/, '');
const TANDOOR_TOKEN = process.env.TANDOOR_TOKEN ?? '';
// Recipes cooked as a batch (weighed in grams per plate) carry this keyword; the rest are eaten by servings.
export const BATCH_KEYWORD = 'bulk-os-batch';

export type Macros = { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
const ZERO: Macros = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
const MACRO_SLUG: Record<string, keyof Macros> = {
  'property-calories': 'kcal',
  'property-proteins': 'protein_g',
  'property-carbohydrates': 'carbs_g',
  'property-fats': 'fat_g',
};

// ---------- Tandoor shapes (only the fields we use) ----------
type TUnit = { id: number; name: string; base_unit?: string | null };
type TProperty = { property_type: { id: number; name: string; open_data_slug?: string | null }; property_amount: number | null };
export type TFood = {
  id: number;
  name: string;
  properties?: TProperty[];
  properties_food_amount?: number | null;
  properties_food_unit?: TUnit | null;
};
type TIngredient = { food: TFood | null; unit: TUnit | null; amount: number; is_header?: boolean };
type TRecipe = {
  id: number;
  name: string;
  servings: number;
  keywords: { name: string }[];
  steps: { ingredients: TIngredient[] }[];
  updated_at?: string;
};
export type TConversion = {
  base_amount: number;
  base_unit: TUnit;
  converted_amount: number;
  converted_unit: TUnit;
  food: { id: number } | null;
};

async function t<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${TANDOOR_URL}/api/${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TANDOOR_TOKEN}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`tandoor ${init.method ?? 'GET'} ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (res.status === 204 ? null : await res.json()) as T;
}

async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = `${path}${path.includes('?') ? '&' : '?'}page_size=200`;
  while (next) {
    const page: { results: T[]; next: string | null } = await t(next);
    out.push(...page.results);
    next = page.next ? page.next.replace(/^.*\/api\//, '') : null;
  }
  return out;
}

// ---------- maths (pure, tested) ----------
const MASS_G: Record<string, number> = { g: 1, kg: 1000, pound: 453.6, ounce: 28.35 };
// Volume → ml; used with density 1 only when there is no food-specific conversion (marked approximate).
const VOLUME_ML: Record<string, number> = { ml: 1, l: 1000, tsp: 4.93, tbsp: 14.79, us_cup: 236.6, fluid_ounce: 29.57 };
const unitKey = (u: TUnit | null) => (u?.base_unit ?? u?.name ?? '').toLowerCase();

/** Macros per 100 g from a food's Tandoor properties, or null when it has none (or they aren't per a mass unit). */
export function per100(food: TFood | null): Macros | null {
  if (!food?.properties?.length) return null;
  const per = MASS_G[unitKey(food.properties_food_unit ?? null)] ?? (food.properties_food_unit ? undefined : 1);
  const amount = food.properties_food_amount ?? 100;
  if (!per || !amount) return null;
  const out = { ...ZERO };
  const seen = new Set<keyof Macros>();
  for (const p of food.properties) {
    const key = MACRO_SLUG[p.property_type.open_data_slug ?? ''];
    if (!key || p.property_amount == null) continue;
    out[key] = (p.property_amount * 100) / (amount * per);
    seen.add(key);
  }
  if (!seen.size) return null;
  // Some imported foods only carry macros; fill energy with Atwater factors.
  if (!seen.has('kcal')) out.kcal = 4 * out.protein_g + 4 * out.carbs_g + 9 * out.fat_g;
  return out;
}

// "2 dientes de ajo", "1 huevo": edible grams of one piece, for lines counted in pieces (marked approximate).
const PIECE_UNIT = /^(un|uds?|unid|unidad(es)?|dientes?|piezas?|piece|scoops?)\.?$/i;
const PIECE_G: [RegExp, number][] = [
  [/\bajos?\b/, 5],
  [/\bhuevos?\b/, 50],
  [/\bcebollas?\b/, 110],
  [/\btomates? cherr/, 15],
  [/\btomates?\b/, 120],
  [/\bplatanos?\b/, 180],
  [/\b(bananos?|banana)\b/, 110],
  [/\baguacates?\b/, 200],
  [/\b(limon|limones)\b/, 60],
  [/\bpapas? criollas?\b/, 40],
  [/\bpapas?\b/, 170],
  [/\bproteina\b|\bwhey\b/, 30],
];
function pieceGrams(unit: string, food: string) {
  if (!PIECE_UNIT.test(unit.trim())) return null;
  const name = fold(food);
  return PIECE_G.find(([re]) => re.test(name))?.[1] ?? null;
}

/** Grams for an ingredient line: mass units directly, then a food-specific conversion, then a generic one, then volume at 1 g/ml. */
export function toGrams(ing: Pick<TIngredient, 'amount' | 'unit' | 'food'>, conversions: TConversion[]): { grams: number | null; approx: boolean } {
  const k = unitKey(ing.unit);
  if (MASS_G[k]) return { grams: ing.amount * MASS_G[k], approx: false };
  if (ing.unit) {
    const sameUnit = (u: TUnit) => u.id === ing.unit!.id;
    const ranked = [...conversions.filter((c) => c.food?.id === ing.food?.id), ...conversions.filter((c) => !c.food)];
    for (const c of ranked) {
      if (sameUnit(c.base_unit) && MASS_G[unitKey(c.converted_unit)])
        return { grams: (ing.amount * c.converted_amount * MASS_G[unitKey(c.converted_unit)]) / c.base_amount, approx: false };
      if (sameUnit(c.converted_unit) && MASS_G[unitKey(c.base_unit)])
        return { grams: (ing.amount * c.base_amount * MASS_G[unitKey(c.base_unit)]) / c.converted_amount, approx: false };
    }
  }
  if (VOLUME_ML[k]) return { grams: ing.amount * VOLUME_ML[k], approx: true };
  const piece = pieceGrams(ing.unit?.name ?? '', ing.food?.name ?? '');
  if (piece) return { grams: ing.amount * piece, approx: true };
  return { grams: null, approx: false };
}

export type Ingredient = {
  food_id: number | null;
  name: string;
  amount: number;
  unit: string | null;
  grams: number | null;
  approx: boolean;
  per100: Macros | null;
};
export type Recipe = {
  id: number;
  name: string;
  servings: number;
  batch: boolean;
  ingredients: Ingredient[];
  total: Macros; // whole recipe, from the ingredients that have both grams and nutrition
  raw_g: number; // sum of known ingredient grams (before cooking)
  missing: string[]; // ingredients left out of the total (no nutrition or no amount)
  no_grams: string[]; // the ones whose amount was never filled in
};

const FREE = /^(sal|agua|pimienta( negra| blanca)?|paprika|oregano( en polvo)?|cilantro|pe?rejil|laurel|comino|canela|bicarbonato de sodio|bolsa de sal)$/;

export function summarize(r: TRecipe, conversions: TConversion[]): Recipe {
  const ingredients: Ingredient[] = r.steps
    .flatMap((s) => s.ingredients)
    .filter((i) => !i.is_header && i.food)
    .map((i) => {
      const { grams, approx } = toGrams(i, conversions);
      return { food_id: i.food!.id, name: i.food!.name, amount: i.amount, unit: i.unit?.name ?? null, grams, approx, per100: per100(i.food) };
    });
  const total = { ...ZERO };
  let raw = 0;
  const missing: string[] = [];
  const no_grams: string[] = [];
  for (const i of ingredients) {
    if (i.grams != null) raw += i.grams;
    // Salt, water and spices don't change the total: never worth flagging.
    if (FREE.test(fold(i.name)) || (i.unit && /pizca/i.test(i.unit))) {
      if (!i.grams || !i.per100) continue;
    } else if (!i.grams) {
      // Saved with an amount of 0: counting it as nothing would make the recipe look light.
      if (!no_grams.includes(i.name)) no_grams.push(i.name);
      continue;
    }
    if (!i.per100) {
      if (!missing.includes(i.name)) missing.push(i.name);
      continue;
    }
    for (const k of Object.keys(total) as (keyof Macros)[]) total[k] += (i.per100[k] * i.grams) / 100;
  }
  return {
    id: r.id,
    name: r.name,
    servings: r.servings || 1,
    batch: r.keywords.some((k) => k.name === BATCH_KEYWORD),
    ingredients,
    total,
    raw_g: raw,
    missing: [...missing, ...no_grams],
    no_grams,
  };
}

// ---------- routes ----------
let convCache: { at: number; rows: TConversion[] } | null = null;
async function conversions() {
  if (!convCache || Date.now() - convCache.at > 5 * 60_000) convCache = { at: Date.now(), rows: await all<TConversion>('unit-conversion/') };
  return convCache.rows;
}

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Tandoor takes ~3 s per page of foods, so keep the list in memory: answer from the copy right away and
// refresh it in the background once it's a minute old. Only the very first call waits.
let foodCache: { at: number; rows: TFood[] } | null = null;
let refreshing: Promise<TFood[]> | null = null;
function refreshFoods() {
  refreshing ??= all<TFood>('food/')
    .then((rows) => {
      foodCache = { at: Date.now(), rows };
      return rows;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}
async function foods() {
  if (!foodCache) return refreshFoods();
  if (Date.now() - foodCache.at > 60_000) refreshFoods().catch((e) => console.warn('tandoor food refresh failed', e));
  return foodCache.rows;
}
/** After a write, patch the cached copy instead of re-reading 370 foods. */
function cacheFood(f: TFood) {
  if (!foodCache) return;
  foodCache.rows = [...foodCache.rows.filter((r) => r.id !== f.id), f];
}
export function warmFoods() {
  if (!TANDOOR_URL || !TANDOOR_TOKEN) return;
  refreshFoods()
    .then(refreshRecipes)
    .catch((e) => console.warn('tandoor warm-up failed', e));
}

// Same for recipes: Tandoor needs one request per recipe and sometimes times out. Answer from the last good
// copy, except right after a change, when the copy is only used if Tandoor doesn't answer.
type RecipeOut = ReturnType<typeof summarize>;
let recipeCache: { at: number; rows: RecipeOut[] } | null = null;
let recipesChanged = 0;
let loadingRecipes: { since: number; rows: Promise<RecipeOut[]> } | null = null;
function refreshRecipes() {
  // A read that started before the last change would bring the old version back.
  if (loadingRecipes?.since === recipesChanged) return loadingRecipes.rows;
  const since = recipesChanged;
  const rows = (async () => {
    // The list endpoint omits steps, so fetch each recipe; there are only a handful.
    const [list, conv] = await Promise.all([all<{ id: number }>('recipe/'), conversions()]);
    const full = await Promise.all(list.map((r) => t<TRecipe>(`recipe/${r.id}/`)));
    const out = full.map((r) => summarize(r, conv)).sort((a, b) => a.name.localeCompare(b.name));
    if (since === recipesChanged) recipeCache = { at: Date.now(), rows: out };
    return out;
  })().finally(() => {
    if (loadingRecipes?.rows === rows) loadingRecipes = null;
  });
  loadingRecipes = { since, rows };
  return rows;
}
async function recipes() {
  const old = recipeCache;
  if (!old) return refreshRecipes();
  if (old.at) {
    if (Date.now() - old.at > 60_000) refreshRecipes().catch((e) => console.warn('tandoor recipe refresh failed', e));
    return old.rows;
  }
  return refreshRecipes().catch((e) => {
    console.warn('tandoor recipes failed, using the last copy', e);
    return old.rows;
  });
}
/** A recipe or an ingredient's nutrition changed. */
function staleRecipes() {
  recipesChanged++;
  if (recipeCache) recipeCache = { ...recipeCache, at: 0 };
}

const Per100Body = z.object({ kcal: z.number(), protein_g: z.number(), carbs_g: z.number(), fat_g: z.number() });
const IngredientBody = z.object({ name: z.string().min(1), per100: Per100Body });
const RecipeBody = z.object({
  name: z.string().min(1),
  servings: z.number().positive(),
  batch: z.boolean(),
  ingredients: z.array(z.object({ name: z.string().min(1), grams: z.number().positive() })).min(1),
});

type PropType = { id: number; name: string };
let typeIds: Record<keyof Macros, PropType> | null = null;
async function propertyTypes() {
  if (!typeIds) {
    const rows = await all<PropType & { open_data_slug: string | null }>('property-type/');
    const ids: Partial<Record<keyof Macros, PropType>> = {};
    for (const r of rows) if (r.open_data_slug && MACRO_SLUG[r.open_data_slug]) ids[MACRO_SLUG[r.open_data_slug]] = { id: r.id, name: r.name };
    if (Object.keys(ids).length < 4) throw new Error('Tandoor is missing one of the kcal/protein/carbs/fat property types');
    typeIds = ids as Record<keyof Macros, PropType>;
  }
  return typeIds;
}

const recipePayload = (b: z.infer<typeof RecipeBody>) => ({
  name: b.name,
  servings: b.servings,
  internal: true,
  keywords: b.batch ? [{ name: BATCH_KEYWORD }] : [],
  steps: [{ instruction: '', ingredients: b.ingredients.map((i) => ({ food: { name: i.name }, unit: { name: 'g' }, amount: i.grams })) }],
});

const foodOut = (f: TFood) => ({ id: f.id, name: f.name, per100: per100(f) });

export function tandoorRoutes(app: Hono<AppEnv>) {
  app.use('/v1/*', async (c, next) => {
    if (!/^\/v1\/(recipes|ingredients)\b/.test(c.req.path) || (TANDOOR_URL && TANDOOR_TOKEN)) return next();
    return c.json({ error: 'TANDOOR_URL/TANDOOR_TOKEN not set on the server' }, 503);
  });

  app.get('/v1/recipes', async (c) => {
    return c.json(await recipes());
  });

  app.get('/v1/recipes/:id', async (c) => c.json(summarize(await t<TRecipe>(`recipe/${Number(c.req.param('id'))}/`), await conversions())));

  app.post('/v1/recipes', async (c) => {
    const b = RecipeBody.parse(await c.req.json());
    const r = await t<TRecipe>('recipe/', { method: 'POST', body: JSON.stringify(recipePayload(b)) });
    staleRecipes();
    return c.json(summarize(await t<TRecipe>(`recipe/${r.id}/`), await conversions()));
  });

  // Replaces name, servings, mode and the whole ingredient list (always in grams).
  app.put('/v1/recipes/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const b = RecipeBody.parse(await c.req.json());
    await t(`recipe/${id}/`, { method: 'PATCH', body: JSON.stringify(recipePayload(b)) });
    staleRecipes();
    return c.json(summarize(await t<TRecipe>(`recipe/${id}/`), await conversions()));
  });

  app.delete('/v1/recipes/:id', async (c) => {
    await t(`recipe/${Number(c.req.param('id'))}/`, { method: 'DELETE' });
    staleRecipes();
    return c.json({ ok: true });
  });

  // Tandoor's own search is accent-sensitive ("chia" misses "Chía"), so filter the (small) food list here.
  app.get('/v1/ingredients', async (c) => {
    const q = fold((c.req.query('q') ?? '').trim());
    const rows = await foods();
    const hits = q ? rows.filter((f) => q.split(/\s+/).every((w) => fold(f.name).includes(w))) : rows;
    return c.json(hits.slice(0, q ? 60 : 5000).map(foodOut));
  });

  // Upsert an ingredient's nutrition per 100 g (from a scanned label), matched by exact name.
  app.post('/v1/ingredients', async (c) => {
    const b = IngredientBody.parse(await c.req.json());
    const ids = await propertyTypes();
    const props = {
      properties_food_amount: 100,
      properties_food_unit: { name: 'g' },
      properties: (Object.keys(ids) as (keyof Macros)[]).map((k) => ({ property_type: ids[k], property_amount: b.per100[k] })),
    };
    const same = (await foods()).find((f) => fold(f.name).trim() === fold(b.name).trim());
    const food = same
      ? await t<TFood>(`food/${same.id}/`, { method: 'PATCH', body: JSON.stringify(props) })
      : await t<TFood>('food/', { method: 'POST', body: JSON.stringify({ name: b.name, ...props }) });
    cacheFood(food);
    staleRecipes();
    return c.json(foodOut(food));
  });
}
