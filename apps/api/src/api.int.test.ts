// The real server against a real Postgres. Skipped unless TEST_DATABASE_URL points at an empty database.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import pg from 'pg';

const DB = process.env.TEST_DATABASE_URL;
const PORT = 18787;
let proc: ChildProcess;

async function call(method: string, url: string, body?: unknown, token = 'tj') {
  const form = body instanceof FormData;
  const res = await fetch(`http://127.0.0.1:${PORT}${url}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
const set = (o: object) => ({ workout_id: 'w1', slot_index: 0, exercise: 'Hack Squat', set_index: 0, weight_kg: 60, reps: 8, rir: 2, created_at: '2026-12-22T18:00:00', ...o });
const wk = (o: object = {}) => ({ id: 'w1', session_key: 'legs', block_week: 2, started_at: '2026-12-22T18:00:00', finished_at: null, ...o });

/** The second person of the house, as set up by hand on the real server. */
async function second() {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  await db.query("INSERT INTO person (id, name, goal, kcal, protein_g_per_kg, fat_g, rate_min_kg, rate_max_kg) VALUES ('maria', 'Maria', 'lose', 1600, 2, 50, -0.4, -0.15) ON CONFLICT (id) DO NOTHING");
  await db.end();
}

test('api', { skip: !DB }, async (t) => {
  before(async () => {
    proc = spawn('node', ['--import', 'tsx', 'src/index.ts'], {
      env: { ...process.env, DATABASE_URL: DB, API_TOKEN: 'tj', API_TOKENS: 'maria:tm', PORT: String(PORT), PHOTO_DIR: await mkdtemp(path.join(tmpdir(), 'bulk-')), TANDOOR_URL: '', GEMINI_API_KEY: '' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let i = 0; i < 60; i++) {
      if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('api did not start');
  });
  after(() => proc.kill());

  await t.test('repeated set numbers sync and are renumbered', async () => {
    const r = await call('POST', '/v1/sync/workouts', { workouts: [wk()], sets: [set({ set_index: 1 }), set({ set_index: 1, reps: 7, created_at: '2026-12-22T18:03:00' })] });
    assert.deepEqual([r.status, r.body.ok], [200, true]);
    const g = await call('GET', '/v1/workouts');
    assert.deepEqual(g.body.sets.map((s: any) => [s.set_index, s.reps]), [[0, 8], [1, 7]]);
  });

  await t.test('one bad workout does not block the others', async () => {
    const r = await call('POST', '/v1/sync/workouts', {
      workouts: [wk({ id: 'bad' }), wk({ id: 'good' }), { id: 'broken' }],
      sets: [set({ workout_id: 'bad', weight_kg: 1e9 }), set({ workout_id: 'good' })],
      cardio: [{ id: 1, workout_id: null, kind: 'stairmaster', minutes: 10, speed: null, incline: null, level: null, distance_km: null, steps: 512.5, created_at: '2026-12-22T17:00:00' }],
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, false);
    assert.deepEqual(r.body.failed.map((f: any) => f.what).sort(), ['workout bad', 'workout broken']);
    const g = await call('GET', '/v1/workouts');
    assert.ok(g.body.workouts.some((w: any) => w.id === 'good'));
    assert.ok(!g.body.workouts.some((w: any) => w.id === 'bad'));
    assert.equal(g.body.cardio[0].steps, 513); // standalone cardio comes back too
  });

  await t.test('people never see or overwrite each other', async () => {
    await call('POST', '/v1/sync/workouts', { workouts: [wk({ session_key: 'hack' })], sets: [] }, 'tm');
    assert.equal((await call('GET', '/v1/workouts', undefined, 'tm')).body.workouts.length, 0);
    assert.equal((await call('GET', '/v1/workouts')).body.workouts.find((w: any) => w.id === 'w1').session_key, 'legs');
    assert.equal((await call('GET', '/v1/workouts', undefined, 'nope').catch(() => ({ status: 401 }))).status, 401);
  });

  await t.test('food round trip, wall-clock times intact, deletions', async () => {
    const food = { id: 3, name: 'Arepa', kcal: 200, protein_g: 5, carbs_g: 40, fat_g: 2, serving_g: 90, source: 'label', created_at: '2026-12-20T15:00:00.000Z' };
    const meal = { id: 'm1', eaten_at: '2026-12-21T23:30:00', slot: 'dinner', note: null, source: 'manual', created_at: '2026-12-22T08:00:00' };
    const item = { meal_id: 'm1', name: 'Arepa', grams: 90, kcal: 200, protein_g: 5, carbs_g: 40, fat_g: 2 };
    assert.equal((await call('POST', '/v1/sync/food', { foods: [food], meals: [meal], items: [item] })).body.ok, true);
    const g = (await call('GET', '/v1/food')).body;
    assert.equal(g.meals[0].eaten_at, '2026-12-21T23:30:00');
    assert.equal(g.foods[0].client_id, '3:2026-12-20T15:00:00.000Z');
    assert.equal(g.items.length, 1);
    await call('POST', '/v1/sync/food', { foods: [], meals: [], items: [], deleted_foods: [g.foods[0].client_id], deleted_meals: ['m1'] });
    const e = (await call('GET', '/v1/food')).body;
    assert.deepEqual([e.foods.length, e.meals.length, e.items.length], [0, 0, 0]);
  });

  await t.test('a shared meal waits for the other person, who alone can answer it', async () => {
    const item = { name: 'Arroz', grams: 150, kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3 };
    const share = { id: 'm9:maria', to: 'maria', eaten_at: '2026-12-22T13:05:00', slot: 'lunch', items: [item] };
    await second();
    assert.equal((await call('POST', '/v1/shares', share)).status, 200);
    await call('POST', '/v1/shares', { ...share, slot: 'dinner' }); // sent again: one, updated
    assert.equal((await call('POST', '/v1/shares', { ...share, id: 'x', to: 'juan' })).status, 400);
    assert.equal((await call('POST', '/v1/shares', { ...share, id: 'x', to: 'nobody' })).status, 404);
    const theirs = (await call('GET', '/v1/shares', undefined, 'tm')).body;
    assert.deepEqual(theirs.meals.map((m: any) => [m.from, m.eaten_at, m.slot, m.items[0].grams]), [['Juan', '2026-12-22T13:05:00', 'dinner', 150]]);
    assert.equal((await call('GET', '/v1/food', undefined, 'tm')).body.meals.length, 0); // nothing counted yet
    await call('POST', '/v1/shares/answer', { id: share.id, status: 'declined' }); // the sender can't answer
    assert.equal((await call('GET', '/v1/shares', undefined, 'tm')).body.meals.length, 1);
    await call('POST', '/v1/shares/answer', { id: share.id, status: 'accepted' }, 'tm');
    await call('POST', '/v1/shares', share); // answered: stays answered
    assert.equal((await call('GET', '/v1/shares', undefined, 'tm')).body.meals.length, 0);
    const usual = { id: 'u1', name: 'Yogurt', items: [item], created_at: '2026-12-22T15:00:00.000Z' };
    await call('POST', '/v1/sync/food', { foods: [], meals: [], items: [], usuals: [usual] });
    assert.deepEqual((await call('GET', '/v1/shares', undefined, 'tm')).body.usuals.map((u: any) => [u.from, u.name]), [['Juan', 'Yogurt']]);
    assert.equal((await call('GET', '/v1/shares')).body.usuals.length, 0);
    const pr = (await call('GET', '/v1/progress?planned=5')).body;
    assert.ok(pr.verdict.title && pr.todos.length && Array.isArray(pr.rows));
  });

  await t.test('manual weigh-ins: retry-safe, removable, own data only', async () => {
    const w = { weight_kg: 70.4, id: 'x1' };
    await call('POST', '/v1/weights', w);
    await call('POST', '/v1/weights', { ...w, weight_kg: 70.5 });
    let g = (await call('GET', '/v1/weights')).body;
    assert.deepEqual(g.entries.map((e: any) => e.weight_kg), [70.5]);
    assert.equal((await call('DELETE', `/v1/weights/${g.entries[0].id}`, undefined, 'tm')).status, 404);
    assert.equal((await call('DELETE', `/v1/weights/${g.entries[0].id}`)).status, 200);
    g = (await call('GET', '/v1/weights')).body;
    assert.deepEqual([g.entries.length, g.series.length], [0, 0]);
  });

  await t.test('photos keep their machine and can move to another', async () => {
    const up = (machine: string) => {
      const f = new FormData();
      f.append('file', new File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' }));
      for (const [k, v] of Object.entries({ client_id: '7:2026-12-22T00:00:00Z', exercise: 'Hack Squat', machine, created_at: '2026-12-22T00:00:00Z' })) f.append(k, v);
      return call('POST', '/v1/photos', f);
    };
    await up('');
    await up('Blue');
    const g = (await call('GET', '/v1/photos')).body;
    assert.deepEqual(g.map((p: any) => p.machine), ['Blue']);
    assert.equal((await call('DELETE', `/v1/photos/${encodeURIComponent(g[0].client_id)}`)).body.deleted, 1);
  });

  await t.test('status and coach answer', async () => {
    const s = (await call('GET', '/v1/status')).body;
    assert.equal(s.workouts.count, 2);
    assert.equal(s.weight, null);
    assert.equal((await call('GET', '/v1/coach')).body.action, 'wait');
    assert.equal((await call('PATCH', '/v1/me', { kcal: 2850 })).body.kcal, 2850);
  });
});
