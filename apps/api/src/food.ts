import type { Hono } from 'hono';
import { z } from 'zod';

import { pool } from './db.js';
import { me, type AppEnv } from './people.js';
import { local } from './time.js';

// Vision provider: Gemini via the plain generateContent REST call. The model only lists what it
// sees (items, grams, typical macros per 100 g); the phone does the arithmetic and the user confirms.
const GEMINI_API_KEY = process.env.GEMINI_API_KEY ?? '';
const GEMINI_MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.8-flash';

const Per100 = {
  kcal: { type: 'number' },
  protein_g: { type: 'number' },
  carbs_g: { type: 'number' },
  fat_g: { type: 'number' },
} as const;

const MEAL_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, grams: { type: 'number' }, match: { type: 'string' }, ...Per100 },
        required: ['name', 'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g'],
      },
    },
  },
  required: ['items'],
};

const LABEL_SCHEMA = {
  type: 'object',
  properties: { name: { type: 'string' }, serving_g: { type: 'number' }, ...Per100 },
  required: ['name', 'kcal', 'protein_g', 'carbs_g', 'fat_g'],
};

const MEAL_PROMPT = `You log meals for a food diary in Colombia.
List every distinct food you can see on the plate or in the photo, one entry per food (rice, beans, chicken, arepa, egg, sauce, drink...).
For each: a short Spanish-or-English common name as a Colombian would say it, the estimated edible grams on the plate (cooked weight),
and typical nutrition per 100 g of that food as served (kcal, protein, carbs, fat).
Use plate size, cutlery and hands for scale. Do not merge foods. Do not invent foods you cannot see. Round grams to 5.`;

const LABEL_PROMPT = `This is a nutrition facts label (tabla nutricional) of a food product.
Return the product name (brand + product if visible), the serving size in grams if shown, and the values PER 100 g.
If the label only shows per serving, convert to per 100 g using the serving size. Energy in kcal (not kJ).`;

const MealOut = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      grams: z.number(),
      match: z.string().nullable().optional(),
      kcal: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    }),
  ),
});
const LabelOut = z.object({
  name: z.string(),
  serving_g: z.number().nullable().optional(),
  kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
});

async function gemini(image: Buffer, mime: string, prompt: string, schema: object) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: image.toString('base64') } }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.2 },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  return JSON.parse(text) as unknown;
}

// ---------- sync shapes ----------
const Food = z.object({
  id: z.number().int(),
  name: z.string(),
  kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  serving_g: z.number().nullable(),
  source: z.string(),
  created_at: z.string(),
});
const Meal = z.object({
  id: z.string(),
  eaten_at: z.string(),
  slot: z.string(),
  note: z.string().nullable(),
  source: z.string(),
  created_at: z.string(),
});
const MealItem = z.object({
  meal_id: z.string(),
  name: z.string(),
  grams: z.number(),
  kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
});
const FoodSync = z.object({
  foods: z.array(Food),
  meals: z.array(Meal),
  items: z.array(MealItem),
  deleted_meals: z.array(z.string()).default([]),
});

export function foodRoutes(app: Hono<AppEnv>) {
  // Photo of a meal or a nutrition label → structured guess for the phone to confirm.
  app.post('/v1/food/analyze', async (c) => {
    if (!GEMINI_API_KEY) return c.json({ error: 'GEMINI_API_KEY is not set on the server' }, 503);
    const form = await c.req.parseBody();
    const file = form.file;
    const kind = String(form.kind ?? 'meal');
    const hint = String(form.hint ?? '').slice(0, 300);
    // The user's own foods (scanned labels, recipes, cooked batches): the model names one when it sees it.
    let pantry: string[] = [];
    try {
      pantry = z.array(z.string().max(120)).max(800).parse(JSON.parse(String(form.pantry ?? '[]')));
    } catch {
      pantry = [];
    }
    if (!(file instanceof File)) return c.json({ error: 'file is required' }, 400);
    if (file.size > 8 * 1024 * 1024) return c.json({ error: 'photo too large (max 8 MB)' }, 413);
    const buf = Buffer.from(await file.arrayBuffer());
    const own = pantry.length
      ? `\nThe user's own foods (scanned packages and home recipes):\n${pantry.map((p) => `- ${p}`).join('\n')}\n` +
        'If an item on the plate is one of these (same kind of food, e.g. chopped sausage vs a sausage package, chia pudding vs a chia pudding recipe), set "match" to that exact name. Otherwise set "match" to an empty string.'
      : '';
    const extra = (hint ? `\nThe user says: "${hint}".` : '') + (kind === 'meal' ? own : '');
    const mime = file.type.startsWith('image/') ? file.type : 'image/jpeg';
    try {
      if (kind === 'label') return c.json(LabelOut.parse(await gemini(buf, mime, LABEL_PROMPT + extra, LABEL_SCHEMA)));
      return c.json(MealOut.parse(await gemini(buf, mime, MEAL_PROMPT + extra, MEAL_SCHEMA)));
    } catch (e) {
      console.error('food/analyze', e);
      return c.json({ error: 'could not read the photo' }, 502);
    }
  });

  // The phone is the source of truth: meals are upserted and their items replaced as a whole.
  app.post('/v1/sync/food', async (c) => {
    const body = FoodSync.parse(await c.req.json());
    const person = me(c);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const f of body.foods) {
        await client.query(
          `INSERT INTO food (person, client_id, name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at)
           VALUES ($10,$1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (person, client_id) DO UPDATE SET name=EXCLUDED.name, kcal=EXCLUDED.kcal, protein_g=EXCLUDED.protein_g,
             carbs_g=EXCLUDED.carbs_g, fat_g=EXCLUDED.fat_g, serving_g=EXCLUDED.serving_g, source=EXCLUDED.source, synced_at=now()`,
          [`${f.id}:${f.created_at}`, f.name, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.serving_g, f.source, local(f.created_at), person],
        );
      }
      if (body.deleted_meals.length)
        await client.query('DELETE FROM meal WHERE person = $1 AND id = ANY($2)', [person, body.deleted_meals]);
      const mine = new Set<string>();
      for (const m of body.meals) {
        const r = await client.query(
          `INSERT INTO meal (id, person, eaten_at, slot, note, source, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (id) DO UPDATE SET eaten_at=EXCLUDED.eaten_at, slot=EXCLUDED.slot, note=EXCLUDED.note,
             source=EXCLUDED.source, created_at=EXCLUDED.created_at, synced_at=now()
           WHERE meal.person = EXCLUDED.person`,
          [m.id, person, local(m.eaten_at), m.slot, m.note, m.source, local(m.created_at)],
        );
        if (!r.rowCount) continue;
        mine.add(m.id);
        await client.query('DELETE FROM meal_item WHERE meal_id = $1', [m.id]);
      }
      for (const i of body.items) {
        if (!mine.has(i.meal_id)) continue;
        await client.query(
          'INSERT INTO meal_item (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [i.meal_id, i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    return c.json({ ok: true, foods: body.foods.length, meals: body.meals.length, items: body.items.length });
  });
}
