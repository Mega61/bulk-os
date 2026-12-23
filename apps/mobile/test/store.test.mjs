// The phone's real store code. The sync half also needs an empty Postgres: TEST_DATABASE_URL=… npm test
import './hooks.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 18788;
process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${PORT}`;
process.env.EXPO_PUBLIC_PEOPLE = 'juan:Juan:tj,maria:Maria:tm';

const { openDb } = await import('./native.mjs');
const S = (f) => import(`../src/${f}.ts`);
const [dbm, meta, food, sets, sync, weights, photos, machines, history, profile, recipes, health, D, plan, prog, next, session] = await Promise.all(
  ['store/db', 'store/meta', 'store/food', 'store/sets', 'store/sync', 'store/weights', 'store/photos', 'store/machines', 'store/history', 'store/profile', 'store/recipes', 'store/health', 'domain/food', 'domain/plan', 'domain/program', 'surfaces/next', 'store/sessionPlan'].map(S),
);

async function phone(person = 'juan') {
  const db = openDb();
  await dbm.migrate(db);
  await meta.setMeta(db, 'person', person);
  await profile.initProfile(db);
  return db;
}
const stamp = (d = 0, t = '18:00:00') => `${D.addDays(food.today(), -d)}T${t}`;
async function workout(db, id, { key = 'upper_a', at = stamp(), done = true } = {}) {
  await db.runAsync('INSERT INTO workout (id, session_key, block_week, started_at, finished_at) VALUES (?, ?, 1, ?, ?)', id, key, at, done ? at : null);
}
const addSet = (db, w, i, o = {}) =>
  db.runAsync(
    'INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, machine) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    w, o.slot ?? 0, o.exercise ?? 'Hack Squat', i, o.kg ?? 60, o.reps ?? 8, 2, o.at ?? stamp(), o.machine ?? '',
  );
const item = (name, grams = 100) => ({ name, grams, kcal: 100, protein_g: 10, carbs_g: 10, fat_g: 2 });
const meal = (o = {}) => ({ eaten_at: stamp(), slot: 'lunch', note: null, source: 'manual', photo_uri: null, items: [item('Arroz')], ...o });

test('an installed phone upgrades without losing anything, and repeated labels collapse', async () => {
  const db = openDb();
  await dbm.migrate(db);
  // Take it back to what version 7 looked like.
  await db.execAsync(`DROP TABLE weigh_in; ALTER TABLE food DROP COLUMN client_id; ALTER TABLE cardio DROP COLUMN client_id;
    ALTER TABLE exercise_photo DROP COLUMN client_id; ALTER TABLE exercise_photo DROP COLUMN machine; PRAGMA user_version = 7;`);
  for (let i = 0; i < 37; i++) await db.runAsync("INSERT INTO food (name, kcal, protein_g, carbs_g, fat_g, source, created_at) VALUES ('Arepa de yuca', 200, 5, 40, 2, 'label', ?)", `t${i}`);
  await db.runAsync("INSERT INTO food (name, kcal, protein_g, carbs_g, fat_g, source, created_at) VALUES ('Olla', 100, 5, 4, 2, 'batch', 'b')");
  await db.runAsync("INSERT INTO exercise_photo (exercise, uri, created_at) VALUES ('Hack Squat', 'file:///a.jpg', 't')");
  await dbm.migrate(db);
  assert.deepEqual((await db.getAllAsync('SELECT name FROM food ORDER BY id')).map((f) => f.name), ['Arepa de yuca', 'Olla']);
  assert.equal((await meta.deletedIds(db, 'food_deleted')).length, 36);
  assert.equal((await photos.photosFor(db, 'Hack Squat'))[0].machine, '');
  await dbm.migrate(db); // again is a no-op
});

test('every food can be found, in either language', async () => {
  const db = await phone();
  await meta.setMeta(db, 'pantry', JSON.stringify([
    { id: 1, name: 'Huevo (Grande)', per100: { kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5 } },
    { id: 2, name: 'Papa Criolla Lavada', per100: null },
    { id: 3, name: 'Limón Tahití', per100: { kcal: 30, protein_g: 1, carbs_g: 10, fat_g: 0 } },
  ]));
  const all = await food.catalog(db);
  const find = (q) => D.searchFoods(all, q).map((f) => f.name);
  assert.ok(find('huevos').includes('Huevo (Grande)'));
  assert.ok(find('limones').includes('Limón Tahití'));
  assert.ok(find('lavada').includes('Papa Criolla Lavada')); // no nutrition: shown and marked, not hidden
  assert.equal(D.searchFoods(all, 'lavada')[0].nodata, true);
  assert.ok(!find('').includes('Papa Criolla Lavada'));
  assert.ok(find('arroz blanco')[0].startsWith('White rice'));
  assert.ok(find('chicken').some((n) => n.startsWith('Chicken breast')));
  assert.ok(find('platano').length > 1);
  assert.equal(find('zzzz').length, 0);
});

test('saving a food twice updates it; recents come first with the last grams', async () => {
  const db = await phone();
  const f = { name: 'Arepa', kcal: 200, protein_g: 5, carbs_g: 40, fat_g: 2 };
  await food.saveFood(db, f, 'label');
  await food.saveFood(db, { ...f, name: ' arepa ', kcal: 210 }, 'custom');
  const rows = await db.getAllAsync('SELECT * FROM food');
  assert.deepEqual([rows.length, rows[0].kcal], [1, 210]);
  await food.saveMeal(db, meal({ items: [item('Arepa', 135)] }));
  const [first] = D.searchFoods(await food.catalog(db), '');
  assert.deepEqual([first.name.toLowerCase(), first.serving_g, first.kcal], ['arepa', 135, 210]);
});

test('a food still answers to its Spanish name after being logged or saved', async () => {
  const db = await phone();
  const find = async (q) => D.searchFoods(await food.catalog(db), q).map((f) => f.name);
  await food.saveMeal(db, meal({ items: [item('White rice (cooked)', 150)] }));
  assert.equal((await find('arroz'))[0], 'White rice (cooked)');
  await food.saveFood(db, { name: 'Banana', kcal: 90, protein_g: 1, carbs_g: 23, fat_g: 0 }, 'custom');
  assert.ok((await find('banano')).includes('Banana'));
});

test('dry rice is for recipes: cooked comes first, and photos never match the dry one', async () => {
  const db = await phone();
  const per100 = { kcal: 360, protein_g: 7, carbs_g: 79, fat_g: 0.6 };
  await meta.setMeta(db, 'pantry', JSON.stringify([{ id: 1, name: 'Arroz', per100 }, { id: 2, name: 'Arroz con leche', per100: { ...per100, kcal: 130 } }]));
  const names = D.searchFoods(await food.catalog(db), 'arroz').map((f) => f.name);
  assert.ok(names.indexOf('White rice (cooked)') < names.indexOf('Arroz'));
  const seen = (await recipes.pantry(db)).map((p) => p.name);
  assert.deepEqual([seen.includes('Arroz'), seen.includes('Arroz con leche')], [false, true]);
});

test('a meal can be logged for yesterday, moved, and repeated', async () => {
  const db = await phone();
  const y = D.addDays(food.today(), -1);
  await food.saveMeal(db, meal({ eaten_at: D.slotStamp(y, 'dinner'), slot: 'dinner' }));
  assert.equal((await food.mealsOn(db)).length, 0);
  const [m] = await food.mealsOn(db, y);
  assert.equal(m.items.length, 1);
  await food.saveMeal(db, { ...m, eaten_at: stamp() });
  assert.deepEqual([(await food.mealsOn(db)).length, (await food.mealsOn(db, y)).length], [1, 0]);
  await food.saveMeal(db, meal());
  assert.equal((await food.recentMeals(db)).length, 1); // same foods once
});

test('the plate: tap on, tap off, and a refresh never moves the rows', () => {
  const [egg, rice] = [item('Huevo', 50), item('Arroz', 150)];
  let p = D.toggleOnPlate([], [egg]);
  p = D.toggleOnPlate(p, [{ ...egg, grams: 200 }, rice]); // a meal adds only what's missing
  assert.deepEqual(p.map((i) => [i.name, i.grams]), [['Huevo', 50], ['Arroz', 150]]);
  assert.deepEqual(D.toggleOnPlate(p, [item('HUEVO')]).map((i) => i.name), ['Arroz']);
  assert.deepEqual(D.toggleOnPlate(p, [egg, rice]), []);
  const twice = [{ ...item('Leche', 100), kcal: 60 }, { ...item('leche', 300), kcal: 40 }];
  const [milk, ...rest] = D.plateOf(twice);
  assert.equal(rest.length, 0);
  assert.equal(milk.grams, 400);
  assert.equal(D.totals([milk]).kcal, D.totals(twice).kcal);
  const c = (name, kcal = 1) => ({ ...item(name), kcal, source: 'pantry' });
  const kept = D.keepOrder([c('a'), c('b'), c('gone')], [c('new'), c('b', 9), c('a')]);
  assert.deepEqual(kept.map((f) => [f.name, f.kcal]), [['a', 1], ['b', 9], ['new', 1]]);
});

test('saving while something else is writing does not fail', async () => {
  const db = await phone();
  await Promise.all(Array.from({ length: 8 }, (_, i) => food.saveMeal(db, meal({ items: [item(`f${i}`)] }))));
  assert.equal((await food.mealsOn(db)).length, 8);
});

test('machines keep their own photos, loads and names', async () => {
  const db = await phone();
  const E = 'Hack Squat';
  const blue = await machines.addMachine(db, E, 'Blue');
  await photos.addPhoto(db, E, '', 'file:///usual.jpg');
  await photos.addPhoto(db, E, blue, 'file:///blue.jpg');
  assert.equal(await photos.latestPhoto(db, E, ''), 'file:///usual.jpg');
  assert.equal(await photos.latestPhoto(db, E, 'Blue'), 'file:///blue.jpg');
  await workout(db, 'a', { at: stamp(3) });
  await addSet(db, 'a', 0, { kg: 60 });
  await workout(db, 'b', { at: stamp(1) });
  await addSet(db, 'b', 0, { kg: 100, machine: 'Blue' });
  assert.equal((await history.lastPerformance(db, E, undefined, '')).sets[0].weight_kg, 60);
  assert.equal((await history.lastPerformance(db, E, undefined, 'Blue')).sets[0].weight_kg, 100);
  await machines.setCurrentMachine(db, E, 'Blue');
  await machines.renameMachine(db, E, 'Blue', 'Blue one');
  assert.deepEqual(await machines.machinesFor(db, E), ['Blue one']);
  assert.equal(await machines.currentMachine(db, E), 'Blue one');
  assert.equal(await photos.latestPhoto(db, E, 'Blue one'), 'file:///blue.jpg');
  assert.equal((await history.lastPerformance(db, E, undefined, 'Blue one')).sets[0].weight_kg, 100);
  const [p] = (await photos.photosFor(db, E)).filter((x) => x.machine === '');
  await photos.movePhoto(db, p.id, 'Blue one');
  assert.equal(await photos.latestPhoto(db, E, ''), null);
  assert.equal((await history.liftTrends(db)).length, 2);
});

test('removing a set closes the gap; a forgotten session ends at its last set', async () => {
  const db = await phone();
  await workout(db, 'w', { at: stamp(1), done: false });
  for (let i = 0; i < 3; i++) await addSet(db, 'w', i, { reps: 10 - i, at: stamp(1, `18:0${i}:00`) });
  const rows = await db.getAllAsync('SELECT id FROM workout_set ORDER BY set_index');
  await sets.removeSet(db, rows[1].id);
  assert.deepEqual((await db.getAllAsync('SELECT set_index, reps FROM workout_set ORDER BY set_index')).map((s) => [s.set_index, s.reps]), [[0, 10], [1, 8]]);
  await sets.finishWorkout(db, 'w');
  assert.equal((await db.getFirstAsync('SELECT finished_at AS f FROM workout')).f, stamp(1, '18:02:00'));
});

test('the notification follows the order chosen in the plan', async () => {
  const db = await phone();
  const key = Object.keys(prog.SESSIONS)[0];
  await workout(db, 'w', { key, done: false });
  const p = await session.loadPlan(db, key);
  await session.savePlan(db, key, { ...p, order: [...p.order].reverse() });
  const n = await next.nextSet(db, await next.activeWorkout(db));
  assert.equal(n.slotIndex, p.order.at(-1));
});

test('block end, next block, split sleep, times', () => {
  const [y, m, d] = prog.BLOCK.start.split('-').map(Number);
  assert.equal(plan.blockOver(new Date(y, m - 1, d + prog.BLOCK.weeks * 7 - 1, 23)), false);
  assert.equal(plan.blockOver(new Date(y, m - 1, d + prog.BLOCK.weeks * 7, 1)), true);
  assert.equal(prog.nextBlock({ name: 'Block 1', start: 'x' }, '2027-01-25').name, 'Block 2');
  const s = (a, b, min) => ({ start_at: a, end_at: b, asleep_min: min, wake_day: '2026-12-22', deep_min: null, light_min: null, rem_min: null, awake_min: null, hr_min: null });
  const night = [s('2026-12-22T00:00:00Z', '2026-12-22T04:20:00Z', 259), s('2026-12-22T05:00:00Z', '2026-12-22T06:30:00Z', 86), s('2026-12-22T19:00:00Z', '2026-12-22T19:40:00Z', 40)];
  assert.equal(health.mergeNight(night).asleep_min, 345);
  assert.deepEqual(['7', '19.30', '1930', '25:00', 'x'].map(D.parseTime), ['07:00', '19:30', '19:30', null, null]);
});

test('sync with the real server', { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  let api;
  const files = mkdtempSync(path.join(tmpdir(), 'bulk-'));
  const start = async () => {
    api = spawn('node', ['--import', 'tsx', 'src/index.ts'], {
      cwd: path.resolve(import.meta.dirname, '../../api'),
      env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, API_TOKEN: 'tj', API_TOKENS: 'maria:tm', PORT: String(PORT), PHOTO_DIR: files, TANDOOR_URL: '', GEMINI_API_KEY: '' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let i = 0; i < 80; i++) {
      if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('api did not start');
  };
  before(start);
  after(() => api.kill());
  const ok = (r) => assert.deepEqual(Object.entries(r.state).filter(([, p]) => p.error), []);
  const old = await (async () => phone())();

  await t.test('everything comes back on a new phone', async () => {
    await workout(old, 'w1');
    await addSet(old, 'w1', 0, { machine: 'Blue' });
    await addSet(old, 'w1', 1);
    await old.runAsync("INSERT INTO cardio (workout_id, kind, minutes, created_at) VALUES (NULL, 'treadmill', 20, ?)", stamp(1));
    await food.saveFood(old, { name: 'Arepa', kcal: 200, protein_g: 5, carbs_g: 40, fat_g: 2, serving_g: 90 }, 'label');
    await food.saveMeal(old, meal({ eaten_at: stamp(1, '23:30:00') }));
    const jpg = path.join(tmpdir(), `bulk-${process.pid}.jpg`);
    writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    await photos.addPhoto(old, 'Hack Squat', 'Blue', `file://${jpg}`);
    await weights.addWeighIn(old, 70.4, stamp());
    ok(await sync.syncAll(old));

    const fresh = await phone();
    ok(await sync.syncAll(fresh));
    const dump = async (db) => ({
      w: await db.getAllAsync('SELECT * FROM workout'),
      s: await db.getAllAsync('SELECT slot_index, exercise, set_index, weight_kg, reps, machine, created_at FROM workout_set ORDER BY set_index'),
      c: await db.getAllAsync('SELECT kind, minutes, created_at FROM cardio'),
      f: await db.getAllAsync('SELECT name, kcal, serving_g FROM food'),
      m: await db.getAllAsync('SELECT id, eaten_at, slot FROM meal'),
      i: await db.getAllAsync('SELECT name, grams, kcal FROM meal_item'),
    });
    assert.deepEqual(await dump(fresh), await dump(old));
    const uri = await photos.latestPhoto(fresh, 'Hack Squat', 'Blue');
    assert.ok(existsSync(uri.replace('file://', '')));
    assert.equal((await weights.loadWeights(fresh)).data.entries[0].weight_kg, 70.4);
    // Syncing both again duplicates nothing.
    ok(await sync.syncAll(fresh));
    ok(await sync.syncAll(old));
    assert.deepEqual(await dump(old), await dump(fresh));
    assert.equal((await old.getAllAsync('SELECT * FROM exercise_photo')).length, 1);
  });

  await t.test('deletions reach the server and stay deleted', async () => {
    for (const m of await old.getAllAsync('SELECT id FROM meal')) await food.deleteMeal(old, m.id);
    const f = await old.getFirstAsync('SELECT id FROM food');
    await food.deleteFood(old, f.id);
    await photos.deletePhoto(old, (await photos.photosFor(old, 'Hack Squat'))[0].id);
    await sets.deleteWorkout(old, 'w1');
    ok(await sync.syncAll(old));
    const fresh = await phone();
    ok(await sync.syncAll(fresh));
    for (const x of ['meal', 'food', 'workout', 'exercise_photo']) assert.equal((await fresh.getAllAsync(`SELECT * FROM ${x}`)).length, 0, x);
  });

  await t.test('a photo moved to another machine moves on the server', async () => {
    const jpg = path.join(tmpdir(), `bulk-m-${process.pid}.jpg`);
    writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9]));
    await photos.addPhoto(old, 'Leg Press', '', `file://${jpg}`);
    ok(await sync.syncAll(old));
    await photos.movePhoto(old, (await photos.photosFor(old, 'Leg Press'))[0].id, 'Red');
    ok(await sync.syncAll(old));
    const fresh = await phone();
    ok(await sync.syncAll(fresh));
    assert.deepEqual((await photos.photosFor(fresh, 'Leg Press')).map((p) => p.machine), ['Red']);
  });

  await t.test('logging during a sync is not missed; two people stay apart', async () => {
    const a = sync.syncAll(old);
    await food.saveMeal(old, meal({ note: 'late' }));
    await sync.syncAll(old);
    await a;
    const maria = await phone('maria');
    ok(await sync.syncAll(maria));
    assert.equal((await maria.getAllAsync('SELECT * FROM meal')).length, 0);
    const fresh = await phone();
    ok(await sync.syncAll(fresh));
    assert.equal((await fresh.getAllAsync("SELECT * FROM meal WHERE note = 'late'")).length, 1);
  });

  await t.test('offline: says so, keeps weigh-ins, sends them later', async () => {
    api.kill();
    await new Promise((r) => api.once('exit', r));
    const db = await phone();
    await weights.addWeighIn(db, 61, stamp());
    const r = await sync.syncAll(db);
    assert.ok(Object.values(r.state).every((p) => p.error));
    const w = await weights.loadWeights(db);
    assert.deepEqual([w.offline, w.waiting.length], [true, 1]);
    await start();
    ok(await sync.syncAll(db));
    const back = await weights.loadWeights(db);
    assert.deepEqual([back.offline, back.waiting.length], [false, 0]);
    assert.ok(back.data.entries.some((e) => e.weight_kg === 61));
  });
});
