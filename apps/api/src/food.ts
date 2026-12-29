import type { Hono } from 'hono';
import { z } from 'zod';

import { attempt, pool, tx, validRows, type Failure } from './db.js';
import { me, type AppEnv } from './people.js';
import { local, ZONE } from './time.js';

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

const ESTIMATE_PROMPT = `Give typical nutrition for a food eaten in Colombia, PER 100 g as it is normally eaten (cooked if it is normally cooked,
unless the name says raw or it is clearly a dry ingredient). kcal, protein, carbs and fat must be consistent with each other.
serving_g is one usual portion or piece in grams. Return the name unchanged.`;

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

async function gemini(image: { data: Buffer; mime: string } | null, prompt: string, schema: object) {
  const photo = image ? [{ inline_data: { mime_type: image.mime, data: image.data.toString('base64') } }] : [];
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }, ...photo] }],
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
  client_id: z.string().nullable().optional(), // set on rows restored from the server; else id:created_at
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
export const MealItem = z.object({
  meal_id: z.string(),
  name: z.string(),
  grams: z.number(),
  kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
});
const Usual = z.object({ id: z.string(), name: z.string(), items: z.array(MealItem.omit({ meal_id: true })), created_at: z.string() });
const FoodSync = z.object({
  foods: z.array(z.unknown()),
  meals: z.array(z.unknown()),
  items: z.array(z.unknown()),
  deleted_meals: z.array(z.string()).default([]),
  deleted_foods: z.array(z.string()).default([]), // client ids
  usuals: z.array(z.unknown()).default([]),
  deleted_usuals: z.array(z.string()).default([]),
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
    const extra = (hint
        ? `\nThe person who ate it says: ${JSON.stringify(hint)}. Trust this over the photo for what each food is and how much there was, and list foods they name even if they are hard to see.`
        : '') + (kind === 'meal' ? own : '');
    const mime = file.type.startsWith('image/') ? file.type : 'image/jpeg';
    try {
      if (kind === 'label') return c.json(LabelOut.parse(await gemini({ data: buf, mime }, LABEL_PROMPT + extra, LABEL_SCHEMA)));
      return c.json(MealOut.parse(await gemini({ data: buf, mime }, MEAL_PROMPT + extra, MEAL_SCHEMA)));
    } catch (e) {
      console.error('food/analyze', e);
      return c.json({ error: 'could not read the photo' }, 502);
    }
  });

  // The phone is the source of truth: meals are upserted and their items replaced as a whole.
  // Rows are saved one by one; a bad one is reported in `failed` and doesn't block the rest.
  app.post('/v1/sync/food', async (c) => {
    const raw = FoodSync.parse(await c.req.json());
    const person = me(c);
    const failed: Failure[] = [];
    const body = {
      ...raw,
      foods: validRows(Food, raw.foods, failed, 'food'),
      meals: validRows(Meal, raw.meals, failed, 'meal'),
      items: validRows(MealItem, raw.items, failed, 'item in meal'),
      usuals: validRows(Usual, raw.usuals, failed, 'usual'),
    };
    await tx(async (client) => {
      if (body.deleted_foods.length)
        await client.query('DELETE FROM food WHERE person = $1 AND client_id = ANY($2)', [person, body.deleted_foods]);
      for (const f of body.foods) {
        await attempt(client, failed, `food ${f.name}`, () =>
          client.query(
            `INSERT INTO food (person, client_id, name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at)
             VALUES ($10,$1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (person, client_id) DO UPDATE SET name=EXCLUDED.name, kcal=EXCLUDED.kcal, protein_g=EXCLUDED.protein_g,
               carbs_g=EXCLUDED.carbs_g, fat_g=EXCLUDED.fat_g, serving_g=EXCLUDED.serving_g, source=EXCLUDED.source, synced_at=now()`,
            [f.client_id ?? `${f.id}:${f.created_at}`, f.name, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.serving_g, f.source, local(f.created_at), person],
          ),
        );
      }
      if (body.deleted_usuals.length)
        await client.query('DELETE FROM usual WHERE person = $1 AND id = ANY($2)', [person, body.deleted_usuals]);
      for (const u of body.usuals) {
        await attempt(client, failed, `usual ${u.id}`, () =>
          client.query(
            `INSERT INTO usual (person, id, name, items, created_at) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (person, id) DO UPDATE SET name=EXCLUDED.name, items=EXCLUDED.items`,
            [person, u.id, u.name, JSON.stringify(u.items), u.created_at],
          ),
        );
      }
      if (body.deleted_meals.length)
        await client.query('DELETE FROM meal WHERE person = $1 AND id = ANY($2)', [person, body.deleted_meals]);
      for (const m of body.meals) {
        await attempt(client, failed, `meal ${m.id}`, async () => {
          const r = await client.query(
            `INSERT INTO meal (id, person, eaten_at, slot, note, source, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (id) DO UPDATE SET eaten_at=EXCLUDED.eaten_at, slot=EXCLUDED.slot, note=EXCLUDED.note,
               source=EXCLUDED.source, created_at=EXCLUDED.created_at, synced_at=now()
             WHERE meal.person = EXCLUDED.person`,
            [m.id, person, local(m.eaten_at), m.slot, m.note, m.source, local(m.created_at)],
          );
          if (!r.rowCount) return;
          await client.query('DELETE FROM meal_item WHERE meal_id = $1', [m.id]);
          for (const i of body.items.filter((i) => i.meal_id === m.id)) {
            await client.query(
              'INSERT INTO meal_item (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g) VALUES ($1,$2,$3,$4,$5,$6,$7)',
              [i.meal_id, i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g],
            );
          }
        });
      }
    });
    if (failed.length) console.error('sync/food', person, failed);
    return c.json({ ok: !failed.length, foods: body.foods.length, meals: body.meals.length, items: body.items.length, failed });
  });

  // Everything logged, for a phone that lost it (reinstall, new phone). Stamps are local wall-clock.
  app.get('/v1/food', async (c) => {
    const person = me(c);
    const stamp = (col: string) => `to_char(${col} AT TIME ZONE '${ZONE}', 'YYYY-MM-DD"T"HH24:MI:SS')`;
    const [foods, meals, items, usuals] = await Promise.all([
      pool.query('SELECT client_id, name, kcal, protein_g, carbs_g, fat_g, serving_g, source, created_at FROM food WHERE person = $1 ORDER BY id', [person]),
      pool.query(
        `SELECT id, ${stamp('eaten_at')} AS eaten_at, slot, note, source, ${stamp('created_at')} AS created_at FROM meal WHERE person = $1 ORDER BY eaten_at`,
        [person],
      ),
      pool.query(
        `SELECT i.meal_id, i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g
         FROM meal_item i JOIN meal m ON m.id = i.meal_id WHERE m.person = $1 ORDER BY i.id`,
        [person],
      ),
      pool.query('SELECT id, name, items, created_at FROM usual WHERE person = $1 ORDER BY created_at', [person]),
    ]);
    return c.json({ foods: foods.rows, meals: meals.rows, items: items.rows, usuals: usuals.rows });
  });

  // Typical nutrition for a food by name, to prefill the "new food" form. The person confirms it.
  app.post('/v1/food/estimate', async (c) => {
    if (!GEMINI_API_KEY) return c.json({ error: 'GEMINI_API_KEY is not set on the server' }, 503);
    const { name } = z.object({ name: z.string().trim().min(2).max(120) }).parse(await c.req.json());
    try {
      const out = LabelOut.parse(await gemini(null, `${ESTIMATE_PROMPT}\nFood: ${JSON.stringify(name)}`, LABEL_SCHEMA));
      return c.json({ ...out, name });
    } catch (e) {
      console.error('food/estimate', e);
      return c.json({ error: 'could not estimate that food' }, 502);
    }
  });
}
