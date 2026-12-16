import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import { z } from 'zod';

import { migrate, pool } from './db.js';
import { foodRoutes } from './food.js';
import { healthRoutes } from './health.js';
import { auth, getPerson, macros, me, personRoutes, tokenMap, trendStatus, type AppEnv } from './people.js';
import { tandoorRoutes, warmFoods } from './tandoor.js';
import { local } from './time.js';
import { dailyFirst, ema, weeklyRate } from './trend.js';

const TOKENS = tokenMap();
if (!TOKENS.size) throw new Error('API_TOKENS (or API_TOKEN) is required');
const PHOTO_DIR = process.env.PHOTO_DIR ?? '/data/photos';

const app = new Hono<AppEnv>();
app.use(logger());
app.get('/health', async (c) => {
  await pool.query('SELECT 1');
  return c.json({ ok: true });
});
app.use('/v1/*', auth(TOKENS));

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
  machine: z.string().max(60).default(''),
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
  steps: z.number().nullable().optional(),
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
  const person = me(c);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (body.deleted_cardio.length)
      await client.query('DELETE FROM cardio WHERE person = $1 AND client_id = ANY($2)', [person, body.deleted_cardio]);
    if (body.deleted_workouts.length) {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM workout WHERE person = $1 AND id = ANY($2)', [
        person,
        body.deleted_workouts,
      ]);
      const ids = rows.map((r) => r.id);
      await client.query('DELETE FROM cardio WHERE workout_id = ANY($1)', [ids]);
      await client.query('DELETE FROM workout_set WHERE workout_id = ANY($1)', [ids]);
      await client.query('DELETE FROM workout WHERE id = ANY($1)', [ids]);
    }
    const mine = new Set<string>();
    for (const w of body.workouts) {
      // Workout ids are random per phone; never let one person's sync touch another's row.
      const r = await client.query(
        `INSERT INTO workout (id, person, session_key, block_week, started_at, finished_at, notes, synced_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7, now())
         ON CONFLICT (id) DO UPDATE SET session_key=EXCLUDED.session_key, block_week=EXCLUDED.block_week,
           started_at=EXCLUDED.started_at, finished_at=EXCLUDED.finished_at, notes=EXCLUDED.notes, synced_at=now()
         WHERE workout.person = EXCLUDED.person`,
        [w.id, person, w.session_key, w.block_week, local(w.started_at), local(w.finished_at), w.notes ?? null],
      );
      if (!r.rowCount) continue;
      mine.add(w.id);
      await client.query('DELETE FROM workout_set WHERE workout_id = $1', [w.id]);
    }
    for (const s of body.sets) {
      if (!mine.has(s.workout_id)) continue;
      await client.query(
        `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in, machine)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [s.workout_id, s.slot_index, s.exercise, s.set_index, s.weight_kg, s.reps, s.rir, local(s.created_at), s.unit, s.weight_in ?? null, s.machine],
      );
    }
    for (const c of body.cardio) {
      await client.query(
        `INSERT INTO cardio (person, client_id, workout_id, kind, minutes, speed, incline, level, distance_km, notes, created_at, steps)
         VALUES ($11,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$12)
         ON CONFLICT (person, client_id) DO UPDATE SET workout_id=EXCLUDED.workout_id, kind=EXCLUDED.kind, minutes=EXCLUDED.minutes,
           speed=EXCLUDED.speed, incline=EXCLUDED.incline, level=EXCLUDED.level, distance_km=EXCLUDED.distance_km, steps=EXCLUDED.steps,
           notes=EXCLUDED.notes, created_at=EXCLUDED.created_at, synced_at=now()`,
        [`${c.id}:${c.created_at}`, c.workout_id && mine.has(c.workout_id) ? c.workout_id : null, c.kind, c.minutes, c.speed,
          c.incline, c.level, c.distance_km, c.notes ?? null, local(c.created_at), person, c.steps ?? null],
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

// Workouts the phone doesn't have (imported from other apps, or after a reinstall). Stamps are local wall-clock.
app.get('/v1/workouts', async (c) => {
  const days = Math.min(Number(c.req.query('days') ?? 120) || 120, 3650);
  const stamp = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS')`;
  const person = me(c);
  const { rows: workouts } = await pool.query(
    `SELECT id, session_key, block_week, ${stamp('started_at')} AS started_at, ${stamp('finished_at')} AS finished_at, notes
     FROM workout WHERE person = $1 AND started_at > now() - make_interval(days => $2) ORDER BY started_at`,
    [person, days],
  );
  const ids = workouts.map((w) => w.id);
  const [sets, cardio] = await Promise.all([
    pool.query(
      `SELECT workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, ${stamp('created_at')} AS created_at, unit, weight_in, machine
       FROM workout_set WHERE workout_id = ANY($1) ORDER BY workout_id, slot_index, set_index`,
      [ids],
    ),
    pool.query(
      `SELECT client_id, workout_id, kind, minutes, speed, incline, level, distance_km, steps, notes, ${stamp('created_at')} AS created_at
       FROM cardio WHERE person = $1 AND workout_id = ANY($2)`,
      [person, ids],
    ),
  ]);
  return c.json({ workouts, sets: sets.rows, cardio: cardio.rows });
});

// ---------- food (phone → server, photo → Gemini) ----------
personRoutes(app);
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
  const person = me(c);
  // Juan's older photos keep their bare names; everyone else's are prefixed so phones can't collide.
  const name = `${person === 'juan' ? '' : `${person}_`}${clientId.replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
  await mkdir(PHOTO_DIR, { recursive: true });
  await writeFile(path.join(PHOTO_DIR, name), Buffer.from(await file.arrayBuffer()));
  await pool.query(
    `INSERT INTO exercise_photo (person, client_id, exercise, file, bytes, created_at) VALUES ($6,$1,$2,$3,$4,$5)
     ON CONFLICT (person, client_id) DO UPDATE SET exercise=EXCLUDED.exercise, file=EXCLUDED.file, bytes=EXCLUDED.bytes, synced_at=now()`,
    [clientId, exercise, name, file.size, createdAt, person],
  );
  return c.json({ ok: true, file: name });
});

app.get('/v1/photos', async (c) => {
  const { rows } = await pool.query(
    'SELECT client_id, exercise, file, created_at FROM exercise_photo WHERE person = $1 ORDER BY created_at DESC',
    [me(c)],
  );
  return c.json(rows);
});

app.get('/v1/photos/:file', async (c) => {
  const name = path.basename(c.req.param('file'));
  const own = await pool.query('SELECT 1 FROM exercise_photo WHERE person = $1 AND file = $2', [me(c), name]);
  if (!own.rowCount) return c.json({ error: 'not found' }, 404);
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

// openScale usernames are free text ("Juan Daza"). One scale serves the household, so a reading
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
  }),
);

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
  const b = z.object({ weight_kg: z.number().min(30).max(200), measured_at: z.string().optional() }).parse(await c.req.json());
  const at = b.measured_at ?? new Date().toISOString();
  const person = me(c);
  await pool.query(
    "INSERT INTO body_weight (measured_at, weight_kg, source, source_id, person) VALUES ($1,$2,'manual',$3,$4)",
    [at, b.weight_kg, `manual:${person}:${at}`, person],
  );
  return c.json({ ok: true });
});

async function trendSeries(person: string, days: number) {
  const { rows } = await pool.query<{ measured_at: Date; weight_kg: number }>(
    `SELECT measured_at, weight_kg FROM body_weight
     WHERE person = $1 AND NOT is_excluded AND measured_at > now() - make_interval(days => $2)
     ORDER BY measured_at`,
    [person, days],
  );
  return ema(dailyFirst(rows));
}

app.get('/v1/weights', async (c) => {
  const days = Number(c.req.query('days') ?? 120);
  const series = await trendSeries(me(c), days);
  return c.json({ series, weekly_rate_kg: weeklyRate(series) });
});

// Phase-1 targets: the person's fixed kcal until the adaptive TDEE lands (#8); protein from the trend weight.
app.get('/v1/targets/today', async (c) => {
  const p = await getPerson(me(c));
  const series = await trendSeries(p.id, 60);
  const weight = series.at(-1)?.trend ?? null;
  const rate = weeklyRate(series);
  return c.json({
    ...macros(p, weight),
    goal: p.goal,
    trend_weight_kg: weight,
    weekly_rate_kg: rate,
    rate_band_kg_week: [p.rate_min_kg, p.rate_max_kg],
    // older app builds read this name
    gain_band_kg_week: [p.rate_min_kg, p.rate_max_kg],
    steps_target: p.steps_target,
    status: trendStatus(p, rate),
  });
});

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  if (err instanceof z.ZodError) return c.json({ error: 'invalid body', issues: err.issues }, 400);
  console.error(err);
  return c.json({ error: 'internal error' }, 500);
});

await migrate();
warmFoods();
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (i) => console.log(`bulk-os api on :${i.port}`));
