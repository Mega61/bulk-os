import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import { z } from 'zod';

import { migrate, pool } from './db.js';
import { foodRoutes } from './food.js';
import { healthRoutes } from './health.js';
import { tandoorRoutes } from './tandoor.js';
import { local } from './time.js';
import { dailyFirst, ema, weeklyRate } from './trend.js';

const TOKEN = process.env.API_TOKEN;
if (!TOKEN) throw new Error('API_TOKEN is required');
const PERSON = process.env.PERSON ?? 'juan';
const TARGET_KCAL = Number(process.env.TARGET_KCAL ?? 2700);
const PHOTO_DIR = process.env.PHOTO_DIR ?? '/data/photos';

const app = new Hono();
app.use(logger());
app.get('/health', async (c) => {
  await pool.query('SELECT 1');
  return c.json({ ok: true });
});
app.use('/v1/*', bearerAuth({ token: TOKEN }));

// ---------- workouts (phone → server) ----------
const Workout = z.object({
  id: z.string(),
  session_key: z.string(),
  block_week: z.number().int(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  notes: z.string().nullable().optional(),
});
const WorkoutSet = z.object({
  workout_id: z.string(),
  slot_index: z.number().int(),
  exercise: z.string(),
  set_index: z.number().int(),
  weight_kg: z.number(),
  reps: z.number().int(),
  rir: z.number().nullable(),
  created_at: z.string(),
  unit: z.enum(['kg', 'lb']).default('kg'),
  weight_in: z.number().nullable().optional(),
});
const Cardio = z.object({
  id: z.number().int(),
  workout_id: z.string().nullable(),
  kind: z.string(),
  minutes: z.number(),
  speed: z.number().nullable(),
  incline: z.number().nullable(),
  level: z.number().nullable(),
  distance_km: z.number().nullable(),
  notes: z.string().nullable().optional(),
  created_at: z.string(),
});
// cardio is optional so older app builds keep syncing
const SyncBody = z.object({
  workouts: z.array(Workout),
  sets: z.array(WorkoutSet),
  cardio: z.array(Cardio).default([]),
  // client ids ("<id>:<created_at>") / workout ids deleted on the phone since the last sync
  deleted_cardio: z.array(z.string()).default([]),
  deleted_workouts: z.array(z.string()).default([]),
});

// The phone is the source of truth for a workout: its sets are replaced as a whole.
app.post('/v1/sync/workouts', async (c) => {
  const body = SyncBody.parse(await c.req.json());
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (body.deleted_cardio.length) await client.query('DELETE FROM cardio WHERE client_id = ANY($1)', [body.deleted_cardio]);
    if (body.deleted_workouts.length) {
      await client.query('DELETE FROM cardio WHERE workout_id = ANY($1)', [body.deleted_workouts]);
      await client.query('DELETE FROM workout_set WHERE workout_id = ANY($1)', [body.deleted_workouts]);
      await client.query('DELETE FROM workout WHERE id = ANY($1)', [body.deleted_workouts]);
    }
    for (const w of body.workouts) {
      await client.query(
        `INSERT INTO workout (id, session_key, block_week, started_at, finished_at, notes, synced_at)
         VALUES ($1,$2,$3,$4,$5,$6, now())
         ON CONFLICT (id) DO UPDATE SET session_key=EXCLUDED.session_key, block_week=EXCLUDED.block_week,
           started_at=EXCLUDED.started_at, finished_at=EXCLUDED.finished_at, notes=EXCLUDED.notes, synced_at=now()`,
        [w.id, w.session_key, w.block_week, local(w.started_at), local(w.finished_at), w.notes ?? null],
      );
      await client.query('DELETE FROM workout_set WHERE workout_id = $1', [w.id]);
    }
    for (const s of body.sets) {
      await client.query(
        `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [s.workout_id, s.slot_index, s.exercise, s.set_index, s.weight_kg, s.reps, s.rir, local(s.created_at), s.unit, s.weight_in ?? null],
      );
    }
    for (const c of body.cardio) {
      await client.query(
        `INSERT INTO cardio (client_id, workout_id, kind, minutes, speed, incline, level, distance_km, notes, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (client_id) DO UPDATE SET workout_id=EXCLUDED.workout_id, kind=EXCLUDED.kind, minutes=EXCLUDED.minutes,
           speed=EXCLUDED.speed, incline=EXCLUDED.incline, level=EXCLUDED.level, distance_km=EXCLUDED.distance_km,
           notes=EXCLUDED.notes, created_at=EXCLUDED.created_at, synced_at=now()`,
        [`${c.id}:${c.created_at}`, c.workout_id, c.kind, c.minutes, c.speed, c.incline, c.level, c.distance_km, c.notes ?? null, local(c.created_at)],
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  return c.json({ ok: true, workouts: body.workouts.length, sets: body.sets.length, cardio: body.cardio.length });
});

// ---------- food (phone → server, photo → Gemini) ----------
foodRoutes(app);
tandoorRoutes(app);
healthRoutes(app);

// ---------- machine photos (phone → server) ----------
app.post('/v1/photos', async (c) => {
  const form = await c.req.parseBody();
  const file = form.file;
  const clientId = String(form.client_id ?? '');
  const exercise = String(form.exercise ?? '');
  const createdAt = String(form.created_at ?? new Date().toISOString());
  if (!(file instanceof File) || !clientId || !exercise) return c.json({ error: 'file, client_id and exercise are required' }, 400);
  if (file.size > 8 * 1024 * 1024) return c.json({ error: 'photo too large (max 8 MB)' }, 413);
  const name = `${clientId.replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
  await mkdir(PHOTO_DIR, { recursive: true });
  await writeFile(path.join(PHOTO_DIR, name), Buffer.from(await file.arrayBuffer()));
  await pool.query(
    `INSERT INTO exercise_photo (client_id, exercise, file, bytes, created_at) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (client_id) DO UPDATE SET exercise=EXCLUDED.exercise, file=EXCLUDED.file, bytes=EXCLUDED.bytes, synced_at=now()`,
    [clientId, exercise, name, file.size, createdAt],
  );
  return c.json({ ok: true, file: name });
});

app.get('/v1/photos', async (c) => {
  const { rows } = await pool.query('SELECT client_id, exercise, file, created_at FROM exercise_photo ORDER BY created_at DESC');
  return c.json(rows);
});

app.get('/v1/photos/:file', async (c) => {
  const name = path.basename(c.req.param('file'));
  try {
    const buf = await readFile(path.join(PHOTO_DIR, name));
    return c.body(buf, 200, { 'Content-Type': 'image/jpeg' });
  } catch {
    return c.json({ error: 'not found' }, 404);
  }
});

// ---------- weights ----------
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

// openScale usernames are free text ("Juan Daza"); anyone whose name contains PERSON feeds the engines.
function personFor(m: OpenScaleMeasurement) {
  const name = (m.username || `user${m.userId}`).trim().toLowerCase();
  return name.includes(PERSON) ? PERSON : name;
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
      personFor(m),
    ],
  );
  return true;
}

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

const ImportWeights = z.array(
  z.object({
    measured_at: z.string(),
    weight_kg: z.number(),
    source: z.enum(['zepp', 'manual']),
    source_id: z.string(),
    is_excluded: z.boolean().default(false),
    exclude_reason: z.string().nullable().optional(),
    person: z.string().default(PERSON),
  }),
);

app.post('/v1/weights/import', async (c) => {
  const rows = ImportWeights.parse(await c.req.json());
  for (const r of rows) {
    await pool.query(
      `INSERT INTO body_weight (measured_at, weight_kg, source, source_id, person, is_excluded, exclude_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (source, source_id) DO NOTHING`,
      [r.measured_at, r.weight_kg, r.source, r.source_id, r.person, r.is_excluded, r.exclude_reason ?? null],
    );
  }
  return c.json({ ok: true, received: rows.length });
});

app.post('/v1/weights', async (c) => {
  const b = z.object({ weight_kg: z.number().min(30).max(200), measured_at: z.string().optional() }).parse(await c.req.json());
  const at = b.measured_at ?? new Date().toISOString();
  await pool.query(
    "INSERT INTO body_weight (measured_at, weight_kg, source, source_id, person) VALUES ($1,$2,'manual',$3,$4)",
    [at, b.weight_kg, `manual:${at}`, PERSON],
  );
  return c.json({ ok: true });
});

async function trendSeries(days: number) {
  const { rows } = await pool.query<{ measured_at: Date; weight_kg: number }>(
    `SELECT measured_at, weight_kg FROM body_weight
     WHERE person = $1 AND NOT is_excluded AND measured_at > now() - make_interval(days => $2)
     ORDER BY measured_at`,
    [PERSON, days],
  );
  return ema(dailyFirst(rows));
}

app.get('/v1/weights', async (c) => {
  const days = Number(c.req.query('days') ?? 120);
  const series = await trendSeries(days);
  return c.json({ series, weekly_rate_kg: weeklyRate(series) });
});

// Phase-1 targets: fixed kcal until the adaptive TDEE lands (#8); protein from the trend weight.
app.get('/v1/targets/today', async (c) => {
  const series = await trendSeries(60);
  const last = series.at(-1);
  const weight = last?.trend ?? null;
  const protein = weight ? Math.round(weight * 1.9) : 120;
  const fat = 75;
  const carbs = Math.round((TARGET_KCAL - protein * 4 - fat * 9) / 4);
  const rate = weeklyRate(series);
  const status =
    rate === null ? 'not enough weigh-ins yet' : rate < 0.1 ? 'below target gain' : rate > 0.4 ? 'gaining too fast' : 'on track';
  return c.json({
    kcal: TARGET_KCAL,
    protein_g: protein,
    fat_g: fat,
    carbs_g: carbs,
    protein_per_meal_g: Math.round(protein / 4),
    trend_weight_kg: weight,
    weekly_rate_kg: rate,
    gain_band_kg_week: [0.15, 0.3],
    status,
  });
});

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  if (err instanceof z.ZodError) return c.json({ error: 'invalid body', issues: err.issues }, 400);
  console.error(err);
  return c.json({ error: 'internal error' }, 500);
});

await migrate();
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (i) => console.log(`bulk-os api on :${i.port}`));
