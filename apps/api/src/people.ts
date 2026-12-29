import type { Context, Hono, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

import { pool } from './db.js';

export type AppEnv = { Variables: { person: string } };

/**
 * Bearer token → person. API_TOKENS="juan:<token>,ana:<token>"; the older single API_TOKEN still
 * works and belongs to PERSON (juan), so phones built before multi-user keep syncing.
 */
export function tokenMap(env = process.env) {
  const map = new Map<string, string>();
  for (const pair of (env.API_TOKENS ?? '').split(',')) {
    const i = pair.indexOf(':');
    if (i > 0) map.set(pair.slice(i + 1).trim(), pair.slice(0, i).trim());
  }
  if (env.API_TOKEN) map.set(env.API_TOKEN, env.PERSON ?? 'juan');
  return map;
}

export function auth(tokens: Map<string, string>): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const header = c.req.header('Authorization') ?? '';
    const person = header.startsWith('Bearer ') ? tokens.get(header.slice(7).trim()) : undefined;
    if (!person) throw new HTTPException(401, { message: 'Unauthorized' });
    c.set('person', person);
    await next();
  };
}

export const me = (c: Context<AppEnv>) => c.get('person');

// ---------- profile ----------
export type Person = {
  id: string;
  name: string;
  goal: 'gain' | 'lose' | 'maintain';
  kcal: number;
  protein_g_per_kg: number;
  fat_g: number;
  rate_min_kg: number;
  rate_max_kg: number;
  steps_target: number | null;
  openscale_match: string | null;
};

export async function getPerson(id: string): Promise<Person> {
  const { rows } = await pool.query<Person>(
    `SELECT id, name, goal, kcal, protein_g_per_kg, fat_g, rate_min_kg, rate_max_kg, steps_target, openscale_match
     FROM person WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw new HTTPException(403, { message: `no profile for ${id}` });
  return rows[0];
}

/** Status line for the weekly trend against the person's band. */
export function trendStatus(p: Pick<Person, 'goal' | 'rate_min_kg' | 'rate_max_kg'>, rate: number | null) {
  if (rate === null) return 'not enough weigh-ins yet';
  if (p.goal === 'lose') {
    if (rate < p.rate_min_kg) return 'losing too fast';
    if (rate > p.rate_max_kg) return rate > 0 ? 'not losing yet' : 'losing slower than planned';
    return 'on track';
  }
  if (p.goal === 'maintain') return rate < p.rate_min_kg ? 'dropping' : rate > p.rate_max_kg ? 'creeping up' : 'on track';
  return rate < p.rate_min_kg ? 'below target gain' : rate > p.rate_max_kg ? 'gaining too fast' : 'on track';
}

/** Today's macros: protein from the trend weight, fixed fat, carbs fill the rest of the calories. */
export function macros(p: Pick<Person, 'kcal' | 'protein_g_per_kg' | 'fat_g'>, trendKg: number | null) {
  const protein = trendKg ? Math.round(trendKg * p.protein_g_per_kg) : 120;
  const carbs = Math.max(0, Math.round((p.kcal - protein * 4 - p.fat_g * 9) / 4));
  return { kcal: p.kcal, protein_g: protein, fat_g: p.fat_g, carbs_g: carbs, protein_per_meal_g: Math.round(protein / 4) };
}

// ---------- program (what the phone trains) ----------
const Slot = z.object({
  exercise: z.string(),
  sets: z.number().int().min(1), // hard sets
  warmups: z.number().int().min(0).max(2).optional(),
  reps: z.tuple([z.number().int(), z.number().int()]),
  kind: z.enum(['compound', 'isolation']),
  priority: z.boolean().optional(),
  note: z.string().optional(),
  supersetWith: z.number().int().optional(),
  alts: z.array(z.string()).optional(),
  // e.g. an injured shoulder: hold RIR 3 until week 3
  rirHold: z.object({ rir: z.string(), untilWeek: z.number().int() }).optional(),
});
// Cardio the session asks for before / after the lifting (kinds match the phone's machines).
const CardioPlan = z.object({
  kind: z.enum(['stairmaster', 'treadmill', 'bike', 'elliptical', 'other']),
  minutes: z.number().positive(),
  speed: z.number().optional(),
  incline: z.number().optional(),
  level: z.number().optional(),
  steps: z.number().optional(),
  distance_km: z.number().optional(),
  note: z.string().optional(),
});
const SessionCardio = z.object({ before: CardioPlan.optional(), after: CardioPlan.optional() });
const Week = z.object({
  label: z.string(),
  compoundRir: z.string(),
  isolationRir: z.string(),
  lastSetFailure: z.boolean(),
  deload: z.boolean(),
  note: z.string().optional(),
});
export const Program = z
  .object({
    name: z.string(),
    summary: z.string().optional(), // one line for the Train tab
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    weeks: z.array(Week).min(1),
    weekdays: z.array(z.string().nullable()).length(7), // 0 = Sunday
    sessions: z.record(z.string(), z.object({ name: z.string(), slots: z.array(Slot).min(1), cardio: SessionCardio.optional() })),
    primary: z.record(z.string(), z.array(z.string())).default({}),
  })
  .refine((p) => p.weekdays.every((k) => k === null || k in p.sessions), 'every weekday must name a session');

const LastSets = z.record(
  z.string(),
  z.object({
    date: z.string(),
    sets: z.array(z.object({ weight_kg: z.number(), reps: z.number(), rir: z.number().nullable().optional() })),
  }),
);

export function personRoutes(app: Hono<AppEnv>) {
  // Everything the phone needs to set itself up for whoever owns the token.
  app.get('/v1/me', async (c) => {
    const { rows } = await pool.query(
      `SELECT id, name, goal, kcal, protein_g_per_kg, fat_g, rate_min_kg, rate_max_kg, steps_target, program, last
       FROM person WHERE id = $1`,
      [me(c)],
    );
    if (!rows[0]) return c.json({ error: `no profile for ${me(c)}` }, 403);
    return c.json(rows[0]);
  });

  app.put('/v1/me/program', async (c) => {
    const program = Program.parse(await c.req.json());
    await pool.query('UPDATE person SET program = $2 WHERE id = $1', [me(c), JSON.stringify(program)]);
    return c.json({ ok: true, sessions: Object.keys(program.sessions) });
  });

  app.put('/v1/me/last', async (c) => {
    const last = LastSets.parse(await c.req.json());
    await pool.query('UPDATE person SET last = $2 WHERE id = $1', [me(c), JSON.stringify(last)]);
    return c.json({ ok: true, exercises: Object.keys(last).length });
  });

  // Goal + targets, set by hand (or by the coach) until the adaptive TDEE takes over.
  app.patch('/v1/me', async (c) => {
    const b = z
      .object({
        goal: z.enum(['gain', 'lose', 'maintain']),
        kcal: z.number().int().min(1000).max(5000),
        protein_g_per_kg: z.number().min(1).max(3),
        fat_g: z.number().int().min(30).max(200),
        rate_min_kg: z.number(),
        rate_max_kg: z.number(),
        steps_target: z.number().int().nullable(),
      })
      .partial()
      .parse(await c.req.json());
    const cols = Object.keys(b);
    if (cols.length) {
      await pool.query(`UPDATE person SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}${b.kcal ? ', kcal_changed_at = now()' : ''} WHERE id = $1`, [
        me(c),
        ...Object.values(b),
      ]);
    }
    return c.json(await getPerson(me(c)));
  });
}
