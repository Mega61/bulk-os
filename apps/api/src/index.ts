import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import { z } from 'zod';

import { coachRoutes } from './coach.js';
import { attempt, migrate, pool, tx, validRows, waitForDb, type Failure } from './db.js';
import { foodRoutes } from './food.js';
import { healthRoutes } from './health.js';
import { auth, getPerson, macros, me, personRoutes, tokenMap, trendStatus, type AppEnv } from './people.js';
import { tandoorRoutes, warmFoods } from './tandoor.js';
import { renumber } from './sets.js';
import { progressRoutes } from './progress.js';
import { shareRoutes } from './share.js';
import { statusRoutes } from './status.js';
import { local } from './time.js';
import { weeklyRate } from './trend.js';
import { trendSeries, weightRoutes } from './weights.js';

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
  // older app builds don't send these
  kind: z.enum(['work', 'warmup']).default('work'),
  gear: z.string().max(60).default(''),
});
const Cardio = z.object({
  id: z.number().int(),
  client_id: z.string().nullable().optional(), // set on rows restored from the server; else id:created_at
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
  workouts: z.array(z.unknown()),
  sets: z.array(z.unknown()),
  cardio: z.array(z.unknown()).default([]),
  // client ids ("<id>:<created_at>") / workout ids deleted on the phone since the last sync
  deleted_cardio: z.array(z.string()).default([]),
  deleted_workouts: z.array(z.string()).default([]),
});

// The phone is the source of truth for a workout: its sets are replaced as a whole. Each workout and
// cardio block is saved on its own, so one bad row is reported in `failed` instead of blocking the rest.
app.post('/v1/sync/workouts', async (c) => {
  const raw = SyncBody.parse(await c.req.json());
  const person = me(c);
  const failed: Failure[] = [];
  const body = {
    ...raw,
    workouts: validRows(Workout, raw.workouts, failed, 'workout'),
    sets: validRows(WorkoutSet, raw.sets, failed, 'set in workout'),
    cardio: validRows(Cardio, raw.cardio, failed, 'cardio'),
  };
  await tx(async (client) => {
    if (body.deleted_cardio.length)
      await client.query('DELETE FROM cardio WHERE person = $1 AND client_id = ANY($2)', [person, body.deleted_cardio]);
    if (body.deleted_workouts.length) {
      const mine = 'SELECT id FROM workout WHERE person = $1 AND id = ANY($2)';
      const args = [person, body.deleted_workouts];
      await client.query(`DELETE FROM cardio WHERE workout_id IN (${mine})`, args);
      await client.query(`DELETE FROM workout_set WHERE workout_id IN (${mine})`, args);
      await client.query('DELETE FROM workout WHERE person = $1 AND id = ANY($2)', args);
    }
    const mine = new Set<string>();
    for (const w of body.workouts) {
      await attempt(client, failed, `workout ${w.id}`, async () => {
        // Workout ids are random per phone; never let one person's sync touch another's row.
        const r = await client.query(
          `INSERT INTO workout (id, person, session_key, block_week, started_at, finished_at, notes, synced_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7, now())
           ON CONFLICT (id) DO UPDATE SET session_key=EXCLUDED.session_key, block_week=EXCLUDED.block_week,
             started_at=EXCLUDED.started_at, finished_at=EXCLUDED.finished_at, notes=EXCLUDED.notes, synced_at=now()
           WHERE workout.person = EXCLUDED.person`,
          [w.id, person, w.session_key, w.block_week, local(w.started_at), local(w.finished_at), w.notes ?? null],
        );
        if (!r.rowCount) return;
        await client.query('DELETE FROM workout_set WHERE workout_id = $1', [w.id]);
        for (const s of renumber(body.sets.filter((s) => s.workout_id === w.id))) {
          await client.query(
            `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in, machine, kind, gear)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [s.workout_id, s.slot_index, s.exercise, s.set_index, s.weight_kg, s.reps, s.rir, local(s.created_at), s.unit, s.weight_in ?? null, s.machine, s.kind, s.gear],
          );
        }
        mine.add(w.id);
      });
    }
    for (const c of body.cardio) {
      await attempt(client, failed, `cardio ${c.id}`, () =>
        client.query(
          `INSERT INTO cardio (person, client_id, workout_id, kind, minutes, speed, incline, level, distance_km, notes, created_at, steps)
           VALUES ($11,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$12)
           ON CONFLICT (person, client_id) DO UPDATE SET workout_id=EXCLUDED.workout_id, kind=EXCLUDED.kind, minutes=EXCLUDED.minutes,
             speed=EXCLUDED.speed, incline=EXCLUDED.incline, level=EXCLUDED.level, distance_km=EXCLUDED.distance_km, steps=EXCLUDED.steps,
             notes=EXCLUDED.notes, created_at=EXCLUDED.created_at, synced_at=now()`,
          [c.client_id ?? `${c.id}:${c.created_at}`, c.workout_id && mine.has(c.workout_id) ? c.workout_id : null, c.kind, c.minutes, c.speed,
            c.incline, c.level, c.distance_km, c.notes ?? null, local(c.created_at), person, c.steps == null ? null : Math.round(c.steps)],
        ),
      );
    }
  });
  if (failed.length) console.error('sync/workouts', person, failed);
  return c.json({ ok: !failed.length, workouts: body.workouts.length, sets: body.sets.length, cardio: body.cardio.length, failed });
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
      `SELECT workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, ${stamp('created_at')} AS created_at, unit, weight_in, machine, kind, gear
       FROM workout_set WHERE workout_id = ANY($1) ORDER BY workout_id, slot_index, set_index`,
      [ids],
    ),
    pool.query(
      `SELECT client_id, workout_id, kind, minutes, speed, incline, level, distance_km, steps, notes, ${stamp('created_at')} AS created_at
       FROM cardio WHERE person = $1 AND (workout_id = ANY($2) OR (workout_id IS NULL AND created_at > now() - make_interval(days => $3)))`,
      [person, ids, days],
    ),
  ]);
  return c.json({ workouts, sets: sets.rows, cardio: cardio.rows });
});

// ---------- food (phone → server, photo → Gemini) ----------
personRoutes(app);
foodRoutes(app);
tandoorRoutes(app);
healthRoutes(app);
weightRoutes(app);
coachRoutes(app);
progressRoutes(app);
shareRoutes(app);
statusRoutes(app);

// ---------- machine photos (phone → server) ----------
app.post('/v1/photos', async (c) => {
  const form = await c.req.parseBody();
  const file = form.file;
  const clientId = String(form.client_id ?? '');
  const exercise = String(form.exercise ?? '');
  const machine = String(form.machine ?? '').slice(0, 60);
  const createdAt = String(form.created_at ?? new Date().toISOString());
  if (!(file instanceof File) || !clientId || !exercise) return c.json({ error: 'file, client_id and exercise are required' }, 400);
  if (file.size > 8 * 1024 * 1024) return c.json({ error: 'photo too large (max 8 MB)' }, 413);
  const person = me(c);
  // Juan's older photos keep their bare names; everyone else's are prefixed so phones can't collide.
  const name = `${person === 'juan' ? '' : `${person}_`}${clientId.replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
  await mkdir(PHOTO_DIR, { recursive: true });
  await writeFile(path.join(PHOTO_DIR, name), Buffer.from(await file.arrayBuffer()));
  await pool.query(
    `INSERT INTO exercise_photo (person, client_id, exercise, file, bytes, created_at, machine) VALUES ($6,$1,$2,$3,$4,$5,$7)
     ON CONFLICT (person, client_id) DO UPDATE SET exercise=EXCLUDED.exercise, machine=EXCLUDED.machine, file=EXCLUDED.file, bytes=EXCLUDED.bytes, synced_at=now()`,
    [clientId, exercise, name, file.size, createdAt, person, machine],
  );
  return c.json({ ok: true, file: name });
});

app.get('/v1/photos', async (c) => {
  const { rows } = await pool.query(
    'SELECT client_id, exercise, machine, file, created_at FROM exercise_photo WHERE person = $1 ORDER BY created_at DESC',
    [me(c)],
  );
  return c.json(rows);
});

app.delete('/v1/photos/:client_id', async (c) => {
  const { rows } = await pool.query<{ file: string }>('DELETE FROM exercise_photo WHERE person = $1 AND client_id = $2 RETURNING file', [
    me(c),
    c.req.param('client_id'),
  ]);
  for (const r of rows) await unlink(path.join(PHOTO_DIR, path.basename(r.file))).catch(() => {});
  return c.json({ ok: true, deleted: rows.length });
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

// ---------- errors ----------
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  if (err instanceof z.ZodError) return c.json({ error: 'invalid body', issues: err.issues }, 400);
  console.error(err);
  return c.json({ error: 'internal error' }, 500);
});

await waitForDb();
await migrate();
warmFoods();
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (i) => console.log(`bulk-os api on :${i.port}`));
