import type { Hono } from 'hono';
import { z } from 'zod';

import { pool } from './db.js';
import { me, type AppEnv } from './people.js';
import { local } from './time.js';
import { dailyFirst, ema, weeklyRate } from './trend.js';

type OpenScaleMeasurement = {
  id: number;
  userId: number;
  username?: string;
  date: string;
  weight: number;
  body_fat?: number;
  water?: number;
  muscle?: number;
};

// openScale usernames are free text ("First Last"). One scale serves the household, so a reading
// belongs to whichever person's openscale_match is in the name, whoever's phone sent it.
async function personFor(m: OpenScaleMeasurement) {
  const name = (m.username || `user${m.userId}`).trim().toLowerCase();
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM person WHERE openscale_match <> '' AND strpos($1, openscale_match) > 0 ORDER BY length(openscale_match) DESC LIMIT 1",
    [name],
  );
  return rows[0]?.id ?? name;
}

async function upsertOpenScale(m: OpenScaleMeasurement) {
  if (!m?.date || typeof m.weight !== 'number') {
    console.warn('openscale: skipped measurement without date/weight', JSON.stringify(m).slice(0, 300));
    return false;
  }
  await pool.query(
    `INSERT INTO body_weight (measured_at, weight_kg, body_fat_pct, water_pct, muscle_pct, source, source_id, person)
     VALUES ($1,$2,$3,$4,$5,'openscale',$6,$7)
     ON CONFLICT (source, source_id) DO UPDATE SET measured_at=EXCLUDED.measured_at, weight_kg=EXCLUDED.weight_kg,
       body_fat_pct=EXCLUDED.body_fat_pct, water_pct=EXCLUDED.water_pct, muscle_pct=EXCLUDED.muscle_pct, person=EXCLUDED.person`,
    [
      m.date,
      m.weight,
      m.body_fat ?? null,
      m.water ?? null,
      m.muscle ?? null,
      `${m.userId}:${m.id}`,
      await personFor(m),
    ],
  );
  return true;
}

const ImportWeights = z.array(
  z.object({
    measured_at: z.string(),
    weight_kg: z.number(),
    source: z.enum(['zepp', 'manual']),
    source_id: z.string(),
    is_excluded: z.boolean().default(false),
    exclude_reason: z.string().nullable().optional(),
  }),
);

export async function trendSeries(person: string, days: number) {
  const { rows } = await pool.query<{ measured_at: Date; weight_kg: number }>(
    `SELECT measured_at, weight_kg FROM body_weight
     WHERE person = $1 AND NOT is_excluded AND measured_at > now() - make_interval(days => $2)
     ORDER BY measured_at`,
    [person, days],
  );
  return ema(dailyFirst(rows));
}

// Weigh-ins typed on the phone. `id` is the phone's, so a retry after a lost reply doesn't add a copy.
const Manual = z.object({
  weight_kg: z.number().min(30).max(250),
  measured_at: z.string().optional(),
  id: z.string().max(80).optional(),
});

export function weightRoutes(app: Hono<AppEnv>) {
  // openScale sync "Webhook" backend: {event: test|insert|update|delete|clear|<batch>, ...}
  app.post('/v1/webhooks/openscale', async (c) => {
    const body = await c.req.json<OpenScaleMeasurement & { event?: string; measurements?: OpenScaleMeasurement[] }>();
    switch (body.event) {
      case 'test':
        break;
      case 'insert':
      case 'update':
        await upsertOpenScale(body);
        break;
      case 'delete':
        await pool.query(
          "DELETE FROM body_weight WHERE source='openscale' AND source_id LIKE $1 AND measured_at = $2",
          [`${body.userId}:%`, body.date],
        );
        break;
      case 'clear':
        // Never wipe history from a remote "clear"; just log it.
        console.warn('openscale clear event ignored for user', body.userId);
        break;
      default:
        if (Array.isArray(body.measurements)) for (const m of body.measurements) await upsertOpenScale(m);
    }
    return c.json({ ok: true });
  });

  app.post('/v1/weights/import', async (c) => {
    const rows = ImportWeights.parse(await c.req.json());
    const person = me(c);
    for (const r of rows) {
      await pool.query(
        `INSERT INTO body_weight (measured_at, weight_kg, source, source_id, person, is_excluded, exclude_reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (source, source_id) DO NOTHING`,
        [r.measured_at, r.weight_kg, r.source, r.source_id, person, r.is_excluded, r.exclude_reason ?? null],
      );
    }
    return c.json({ ok: true, received: rows.length });
  });

  app.post('/v1/weights', async (c) => {
    const b = Manual.parse(await c.req.json());
    const at = local(b.measured_at ?? new Date().toISOString());
    const person = me(c);
    await pool.query(
      `INSERT INTO body_weight (measured_at, weight_kg, source, source_id, person) VALUES ($1,$2,'manual',$3,$4)
       ON CONFLICT (source, source_id) DO UPDATE SET measured_at=EXCLUDED.measured_at, weight_kg=EXCLUDED.weight_kg`,
      [at, b.weight_kg, `manual:${person}:${b.id ?? at}`, person],
    );
    return c.json({ ok: true });
  });

  // Hide a wrong reading (someone else on the scale, holding the cat). Kept in the table, out of the trend.
  app.delete('/v1/weights/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id)) return c.json({ error: 'bad id' }, 400);
    const r = await pool.query(
      "UPDATE body_weight SET is_excluded = true, exclude_reason = 'removed on the phone' WHERE id = $1 AND person = $2",
      [id, me(c)],
    );
    return r.rowCount ? c.json({ ok: true }) : c.json({ error: 'not found' }, 404);
  });

  app.get('/v1/weights', async (c) => {
    const days = Math.min(Number(c.req.query('days') ?? 120) || 120, 3650);
    const person = me(c);
    const series = await trendSeries(person, days);
    // Raw readings, newest first, so a wrong one can be found and removed.
    const { rows: entries } = await pool.query(
      `SELECT id::int AS id, measured_at, weight_kg, source FROM body_weight
       WHERE person = $1 AND NOT is_excluded AND measured_at > now() - make_interval(days => $2) ORDER BY measured_at DESC LIMIT 60`,
      [person, days],
    );
    return c.json({ series, weekly_rate_kg: weeklyRate(series), entries });
  });
}
