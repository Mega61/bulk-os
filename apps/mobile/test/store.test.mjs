// The phone's real store code. The sync half also needs an empty Postgres: TEST_DATABASE_URL=… npm test
import './hooks.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 18788;
process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${PORT}`;
process.env.EXPO_PUBLIC_PEOPLE = 'juan:Juan:tj,maria:Maria:tm';

const { openDb } = await import('./native.mjs');
const S = (f) => import(`../src/${f}.ts`);
const [dbm, meta, food, sets, sync, weights, photos, machines, history, profile, recipes, health, D, plan, prog, next, session, loads, gear, fixes, usuals, shares, cardio] = await Promise.all(
  ['store/db', 'store/meta', 'store/food', 'store/sets', 'store/sync', 'store/weights', 'store/photos', 'store/machines', 'store/history', 'store/profile', 'store/recipes', 'store/health', 'domain/food', 'domain/plan', 'domain/program', 'surfaces/next', 'store/sessionPlan', 'domain/loads', 'store/gear', 'store/fixes', 'store/usuals', 'store/shares', 'domain/cardio'].map(S),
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
    'INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, machine, kind, gear, unit, weight_in) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    w, o.slot ?? 0, o.exercise ?? 'Hack Squat', i, o.kg ?? 60, o.reps ?? 8, 2, o.at ?? stamp(), o.machine ?? '', o.kind ?? 'work', o.gear ?? '', o.unit ?? 'kg', o.weight_in ?? null,
  );
const item = (name, grams = 100) => ({ name, grams, kcal: 100, protein_g: 10, carbs_g: 10, fat_g: 2 });
const meal = (o = {}) => ({ eaten_at: stamp(), slot: 'lunch', note: null, source: 'manual', photo_uri: null, items: [item('Arroz')], ...o });

test('an installed phone upgrades without losing anything, and repeated labels collapse', async () => {
  const db = openDb();
  await dbm.migrate(db);
  // Take it back to what version 7 looked like.
  await db.execAsync(`DROP TABLE weigh_in; ALTER TABLE food DROP COLUMN client_id; ALTER TABLE cardio DROP COLUMN client_id;
    ALTER TABLE exercise_photo DROP COLUMN client_id; ALTER TABLE exercise_photo DROP COLUMN machine;
    ALTER TABLE workout_set DROP COLUMN kind; ALTER TABLE workout_set DROP COLUMN gear; PRAGMA user_version = 7;`);
  // A ramp-up set, two hard ones, and a lighter back-off set.
  await db.runAsync("INSERT INTO workout (id, session_key, block_week, started_at) VALUES ('w', 'legs', 1, 't')");
  for (const [i, kg] of [30, 60, 60, 40].entries()) await db.runAsync("INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, created_at) VALUES ('w', 0, 'Hack Squat', ?, ?, 8, 't')", i, kg);
  for (let i = 0; i < 37; i++) await db.runAsync("INSERT INTO food (name, kcal, protein_g, carbs_g, fat_g, source, created_at) VALUES ('Arepa de yuca', 200, 5, 40, 2, 'label', ?)", `t${i}`);
  await db.runAsync("INSERT INTO food (name, kcal, protein_g, carbs_g, fat_g, source, created_at) VALUES ('Olla', 100, 5, 4, 2, 'batch', 'b')");
  await db.runAsync("INSERT INTO exercise_photo (exercise, uri, created_at) VALUES ('Hack Squat', 'file:///a.jpg', 't')");
  await dbm.migrate(db);
  assert.deepEqual((await db.getAllAsync('SELECT name FROM food ORDER BY id')).map((f) => f.name), ['Arepa de yuca', 'Olla']);
  assert.equal((await meta.deletedIds(db, 'food_deleted')).length, 36);
  assert.equal((await photos.photosFor(db, 'Hack Squat'))[0].machine, '');
  assert.deepEqual((await db.getAllAsync('SELECT kind FROM workout_set ORDER BY set_index')).map((x) => x.kind), ['warmup', 'work', 'work', 'work']);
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

test('foods without a label are found however they are typed', async () => {
  const all = await food.catalog(await phone());
  const first = (q) => (D.searchFoods(all, q)[0] ?? D.closestFoods(all, q)[0])?.name;
  for (const [q, name] of [
    ['green grapes', 'Grapes'], ['uvas verdes', 'Grapes'], ['fresh green grapes', 'Grapes'], ['jugo de mandarina', 'Mandarin juice'],
    ['mandarin juice made from fruit pulp', 'Mandarin juice'], ['guayaba', 'Guava'], ['almendras', 'Almonds'], ['sandía', 'Watermelon'], ['bandeja paisa', 'Bandeja paisa'],
    ['papa', 'Potato (boiled)'], ['empanada de carne', 'Empanada'], ['te', 'Tea'], ['pan', 'Bread'],
  ]) assert.equal(first(q), name, q);
  assert.deepEqual(D.closestFoods(all, 'zzzz qqqq'), []);
  assert.deepEqual(D.closestFoods(all, 'de la'), []);
  const names = D.STANDARD.map((f) => D.fold(f.name));
  assert.equal(new Set(names).size, names.length);
  assert.ok(D.STANDARD.every((f) => D.plausible(f) && f.serving_g > 0));
  assert.equal(D.plausible({ kcal: 1500, protein_g: 1, carbs_g: 1, fat_g: 1 }), false);
});

test('usuals: saved once, grams updated, offered after three times, never again after no', async () => {
  const db = await phone();
  const two = (g) => [item('Tortilla', g), item('Queso', 40)];
  await food.saveMeal(db, meal({ items: two(60) }));
  await food.saveMeal(db, meal({ items: two(60), eaten_at: stamp(3) }));
  assert.equal(await usuals.usualIdea(db), null);
  await food.saveMeal(db, meal({ items: two(55).reverse(), eaten_at: stamp(5) }));
  for (let i = 0; i < 4; i++) await food.saveMeal(db, meal({ items: [item('Manzana')], eaten_at: stamp(i) })); // one food is already one tap
  const idea = await usuals.usualIdea(db);
  assert.deepEqual([idea.times, idea.items.length, idea.items.find((i) => i.name === 'Tortilla').grams], [3, 2, 60]);
  await usuals.saveUsual(db, idea.items);
  assert.equal(await usuals.usualIdea(db), null);
  await usuals.saveUsual(db, two(80).reverse());
  const [u, ...rest] = await usuals.loadUsuals(db);
  assert.deepEqual([rest.length, u.items.find((i) => i.name === 'Tortilla').grams], [0, 80]);
  await usuals.deleteUsual(db, u.id);
  assert.equal((await usuals.usualIdea(db)).times, 3);
  await usuals.declineUsual(db, idea.items);
  assert.equal(await usuals.usualIdea(db), null);
  await workout(db, 'w');
  const f = { id: 'u', person: 'juan', sets: [], usuals: [{ id: 'a', name: 'Yogurt', items: two(1) }] };
  await fixes.applyFixes(db, 'juan', f);
  await fixes.applyFixes(db, 'juan', f);
  assert.deepEqual((await usuals.loadUsuals(db)).map((x) => usuals.usualTitle(x)), ['Yogurt']);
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

test('Start starts the clock; open sessions are resumed, closed or dropped', async () => {
  const db = await phone();
  const all = () => db.getAllAsync('SELECT * FROM workout ORDER BY started_at');
  const at = (h, m = 0) => new Date(`${food.today()}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`);
  const key = prog.SESSION_ORDER?.[0] ?? Object.keys(prog.SESSIONS)[0];
  const other = Object.keys(prog.SESSIONS).find((k) => k !== key);
  await session.savePlan(db, key, { order: prog.SESSIONS[key].slots.map((_, i) => i), names: { 0: 'Pec Deck' } });
  const a = await sets.startWorkout(db, key, 1, at(10));
  assert.deepEqual([a.started_at.slice(11), a.finished_at], ['10:00:00', null]);
  assert.equal(await meta.getMeta(db, `swap:${a.id}:0`), 'Pec Deck');
  assert.equal((await sets.startWorkout(db, key, 1, at(10, 20))).id, a.id); // pressed again: same workout, same clock
  const b = await sets.startWorkout(db, other, 1, at(10, 30)); // wrong one first, nothing logged: gone
  assert.deepEqual((await all()).map((w) => w.id), [b.id]);
  assert.deepEqual(await meta.deletedIds(db, 'workout_deleted'), [a.id]);
  await addSet(db, b.id, 0, { at: `${food.today()}T11:15:00` });
  const c = await sets.startWorkout(db, key, 1, at(12)); // recent one with sets stays open
  assert.equal((await all()).filter((w) => !w.finished_at).length, 2);
  await sets.finishWorkout(db, c.id, at(13));
  await sets.startWorkout(db, key, 1, at(18)); // forgotten: ended at its last set
  assert.equal((await all()).find((w) => w.id === b.id).finished_at.slice(11), '11:15:00');
  const w = (await all()).find((x) => x.id === b.id);
  assert.equal(await sets.setWorkoutTimes(db, w, '10:15', '11:20'), true);
  assert.equal(await sets.setWorkoutTimes(db, w, '11:20', '10:15'), false);
  assert.equal(await sets.setWorkoutTimes(db, w, '23:30', '00:40'), true);
  const late = (await all()).find((x) => x.id === b.id);
  assert.equal(sets.minutesBetween(late.started_at, late.finished_at), 70);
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

const lb = (n, reps, o = {}) => ({ weight_kg: n / 2.20462, weight_in: n, unit: 'lb', reps, rir: 1, kind: 'work', ...o });
const bench = { exercise: 'Dumbbell Bench Press', sets: 2, warmups: 1, reps: [8, 10], kind: 'compound' };
const ask = (o = {}) => plan.planNext({ slot: bench, week: 2, unit: 'lb', mode: 'dumbbell', sessions: [], logged: [], ...o });

test('what to do next: up, stay, back off, deload', () => {
  const v = (sessions, o = {}) => plan.verdict(o.slot ?? bench, o.week ?? 2, sessions, 'lb', o.mode ?? 'dumbbell');
  assert.deepEqual(v([]), { move: 'find', weight: null, reps: [8] });
  assert.deepEqual(v([[lb(65, 10), lb(65, 10)]]), { move: 'up', weight: 70, reps: [8] });
  assert.deepEqual(v([[lb(65, 8), lb(65, 6)]]), { move: 'same', weight: 65, reps: [9, 7] });
  // One bad day is not a reason to go lighter; two without progress are.
  assert.equal(v([[lb(65, 7), lb(65, 5)], [lb(65, 9), lb(65, 8)]]).move, 'same');
  assert.deepEqual(v([[lb(65, 7), lb(65, 5)], [lb(65, 7), lb(65, 6)]]), { move: 'down', weight: 55, reps: [8] });
  assert.equal(v([[lb(65, 7), lb(65, 7)], [lb(65, 7), lb(65, 5)]]).move, 'same'); // short, but improving
  assert.equal(v([[lb(65, 7)], [lb(60, 7)]]).move, 'same'); // it just went up
  assert.deepEqual(v([[lb(65, 10), lb(65, 10)]], { week: prog.BLOCK.weeks }), { move: 'deload', weight: 65, reps: [8] });
  // A warm-up at the top of the range doesn't count, and neither does a lighter one nobody marked.
  assert.equal(v([[lb(45, 10, { kind: 'warmup' }), lb(65, 8), lb(65, 8)]]).weight, 65);
  assert.equal(v([[lb(45, 10, { kind: undefined }), lb(65, 10), lb(65, 10)]]).move, 'up');
  // 10 lb more on a 20 lb pin is too big a jump: reps first.
  const curl = { ...bench, reps: [10, 12] };
  assert.deepEqual(v([[lb(20, 12, { rir: 0 })]], { slot: curl, mode: 'pin' }), { move: 'same', weight: 20, reps: [13] });
  // Bodyweight counts as a load on pull-ups.
  assert.deepEqual(v([[lb(0, 10), lb(0, 10)]], { mode: 'added' }), { move: 'up', weight: 5, reps: [8] });
});

test('after the warm-up comes the real weight, not a copy of the warm-up', () => {
  const sessions = [[lb(65, 8), lb(65, 7)]];
  const w = ask({ sessions });
  assert.deepEqual([w.kind, w.weight, w.reps, w.rir, w.number, w.of], ['warmup', 35, 8, null, 1, 1]);
  const warm = lb(35, 8, { kind: 'warmup' });
  const a = ask({ sessions, logged: [warm] });
  assert.deepEqual([a.kind, a.weight, a.reps, a.number, a.of], ['work', 65, 9, 1, 2]);
  const b = ask({ sessions, logged: [warm, lb(65, 9)] });
  assert.deepEqual([b.kind, b.weight, b.reps, b.number], ['work', 65, 8, 2]);
  assert.equal(ask({ sessions, skipWarmup: true }).kind, 'work');
  assert.deepEqual([ask({ sessions, logged: [warm, lb(60, 9)] }).weight, ask({ sessions, logged: [warm, lb(60, 9)] }).reps], [60, 9]); // chose lighter today
  const squat = { ...bench, exercise: 'Hack Squat', warmups: 2 };
  const s2 = [[lb(270, 8)]];
  assert.deepEqual([0, 1, 2].map((n) => ask({ slot: squat, mode: 'plates', sessions: s2, logged: Array(n).fill(lb(135, 8, { kind: 'warmup' })) }).weight), [135, 205, 270]);
  assert.equal(plan.instruction(ask({ sessions: [[lb(65, 10), lb(65, 10)]], skipWarmup: true })), 'Go up to 70 lb');
  // Programs without warm-ups behave as before.
  assert.equal(ask({ slot: { ...bench, warmups: undefined }, sessions }).kind, 'work');
});

test('a third hard set is only offered on arms, from week 3, when reps hold', () => {
  const arm = { ...bench, priority: true };
  const last = [lb(30, 10), lb(30, 10)];
  const f = (o = {}) => plan.bonusSet(o.slot ?? arm, o.week ?? 3, o.muscles ?? ['biceps'], o.today ?? last, last);
  assert.deepEqual([f(), f({ week: 2 }), f({ muscles: ['quads'] }), f({ slot: bench }), f({ today: [lb(30, 8), lb(30, 8)] }), f({ week: prog.BLOCK.weeks })], [true, false, false, false, false, false]);
});

test('every exercise says which number to type, and slips are caught', () => {
  const m = loads.countMode;
  assert.deepEqual(
    ['Dumbbell Bench Press', 'Hammer Curl', 'Cable Hammer Curl', 'Hack Squat', 'Sled Leg Press', 'Lying Leg Curl', 'Incline Machine Bench Press', 'Bench Press', 'Romanian Deadlift', 'Bayesian Curl', 'Pull Ups', 'Machine Row'].map(m),
    ['dumbbell', 'dumbbell', 'pin', 'plates', 'plates', 'pin', 'pin', 'barbell', 'barbell', 'side', 'added', 'pin'],
  );
  assert.deepEqual([loads.oddJump(65, 29.5), loads.oddJump(31.8, 29.5), loads.oddJump(13, 29.5), loads.oddJump(65, null)], ['heavier', null, 'lighter', null]);
});

test('belt sets compare with belt sets, and warm-ups count nowhere', async () => {
  const db = await phone();
  const E = 'Hack Squat';
  await workout(db, 'a', { at: stamp(6) });
  await addSet(db, 'a', 0, { kg: 100 });
  await workout(db, 'b', { at: stamp(3) });
  await addSet(db, 'b', 0, { kg: 60, kind: 'warmup' });
  await addSet(db, 'b', 1, { kg: 120, gear: 'belt' });
  const load = async () => (await history.exerciseContext(db, E));
  assert.equal((await load()).sessions[0][0].weight_kg, 100);
  await gear.setCurrentGear(db, E, 'belt');
  assert.deepEqual([(await load()).sessions[0][0].weight_kg, (await load()).newGear], [120, false]);
  await gear.setCurrentGear(db, E, 'belt,straps');
  assert.deepEqual([(await load()).sessions[0][0].weight_kg, (await load()).newGear], [120, true]);
  assert.equal((await history.liftTrends(db)).length, 2);
  assert.deepEqual((await history.setsBetween(db, stamp(9), stamp(-1))).map((x) => x.sets), [2]);
});

test('the notification moves from warm-up to the real weight', async () => {
  const db = await phone();
  await workout(db, 'old', { key: 'push', at: stamp(7) });
  const E = prog.SESSIONS.push.slots[0].exercise;
  await addSet(db, 'old', 0, { exercise: E, kg: 50, reps: 11 });
  await workout(db, 'w', { key: 'push', done: false });
  const now = async () => next.plannedLabel((await next.nextSet(db, await next.activeWorkout(db))).planned);
  assert.match(await now(), /^Warm-up · \d+ kg × 8$/);
  await addSet(db, 'w', 0, { exercise: E, kg: 30, kind: 'warmup' });
  assert.match(await now(), /50 kg × /);
  assert.equal((await next.snapshot(db)).kicker.includes(' 0/') || (await next.snapshot(db)).kicker.includes('· 0/'), true);
});

test('one-off corrections change only the exact sets, once', async () => {
  const db = await phone();
  await workout(db, 'w');
  await addSet(db, 'w', 0, { kg: 20, unit: 'lb', weight_in: 45 });
  await addSet(db, 'w', 1, { kg: 65, unit: 'kg', weight_in: 65 });
  const f = { id: 't', person: 'juan', sets: [{ workout_id: 'w', exercise: 'Hack Squat', unit: 'kg', weight_in: 65, to: { unit: 'lb' } }], meta: { 'unit:Hack Squat': 'lb' } };
  await fixes.applyFixes(db, 'maria', f);
  assert.equal((await db.getAllAsync("SELECT * FROM workout_set WHERE unit = 'kg'")).length, 1);
  await fixes.applyFixes(db, 'juan', f);
  const got = await db.getAllAsync('SELECT weight_kg, unit FROM workout_set ORDER BY set_index');
  assert.deepEqual(got.map((x) => [x.weight_kg, x.unit]), [[20, 'lb'], [29.48, 'lb']]);
  await db.runAsync("UPDATE workout_set SET unit = 'kg' WHERE set_index = 1");
  await fixes.applyFixes(db, 'juan', f);
  assert.equal((await db.getFirstAsync('SELECT unit FROM workout_set WHERE set_index = 1')).unit, 'kg');
});

test('a food logged with wrong numbers is corrected, others stay', async () => {
  const db = await phone();
  await workout(db, 'w');
  const egg = (kcal, name = 'Huevo') => ({ ...item(name, 50), kcal });
  await food.saveMeal(db, meal({ items: [egg(55), egg(148), egg(55, 'Clara')] }));
  const f = { id: 'egg', person: 'juan', sets: [], foods: [{ name: 'Huevo', kcal: 55, to: { kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5 } }] };
  await fixes.applyFixes(db, 'maria', f);
  assert.equal((await food.mealsOn(db))[0].items[0].kcal, 55);
  await fixes.applyFixes(db, 'juan', f);
  const [m] = await food.mealsOn(db);
  assert.deepEqual(m.items.map((i) => [i.kcal, i.grams]), [[143, 50], [148, 50], [55, 50]]);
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

test('cardio is kept in km and shown in the unit of the machine', () => {
  const c = { kind: 'treadmill', minutes: 10, speed: 4.828, incline: null, level: null, distance_km: 0.805 };
  assert.equal(cardio.cardioLabel(c, 'mi'), 'Treadmill · 10 min · 3 mph · 0.5 mi');
  assert.equal(cardio.cardioLabel(c), 'Treadmill · 10 min · 4.828 km/h · 0.805 km');
  assert.deepEqual([cardio.storeField('speed', 3, 'mi'), cardio.storeField('distance_km', 0.5, 'mi'), cardio.storeField('incline', 5, 'mi')], [4.828, 0.805, 5]);
  for (let v = 0.05; v < 15; v += 0.05) assert.equal(cardio.showField('distance_km', cardio.storeField('distance_km', +v.toFixed(2), 'mi'), 'mi'), +v.toFixed(2));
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
    await addSet(old, 'w1', 0, { machine: 'Blue', kind: 'warmup' });
    await addSet(old, 'w1', 2, { machine: 'Blue', gear: 'belt' });
    await addSet(old, 'w1', 1);
    await old.runAsync("INSERT INTO cardio (workout_id, kind, minutes, speed, distance_km, created_at) VALUES (NULL, 'treadmill', 20, 4.828, 0.805, ?)", stamp(1));
    await food.saveFood(old, { name: 'Arepa', kcal: 200, protein_g: 5, carbs_g: 40, fat_g: 2, serving_g: 90 }, 'label');
    await food.saveMeal(old, meal({ eaten_at: stamp(1, '23:30:00'), note: '2 tortillas' }));
    await usuals.saveUsual(old, [item('Tortilla', 60), item('Queso', 40)]);
    const jpg = path.join(tmpdir(), `bulk-${process.pid}.jpg`);
    writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    await photos.addPhoto(old, 'Hack Squat', 'Blue', `file://${jpg}`);
    await weights.addWeighIn(old, 70.4, stamp());
    ok(await sync.syncAll(old));

    const fresh = await phone();
    ok(await sync.syncAll(fresh));
    const dump = async (db) => ({
      w: await db.getAllAsync('SELECT * FROM workout'),
      s: await db.getAllAsync('SELECT slot_index, exercise, set_index, weight_kg, reps, machine, kind, gear, created_at FROM workout_set ORDER BY set_index'),
      c: await db.getAllAsync('SELECT kind, minutes, speed, distance_km, created_at FROM cardio'),
      f: await db.getAllAsync('SELECT name, kcal, serving_g FROM food'),
      m: await db.getAllAsync('SELECT id, eaten_at, slot, note FROM meal'),
      u: await usuals.loadUsuals(db),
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
    await usuals.deleteUsual(old, (await usuals.loadUsuals(old))[0].id);
    await photos.deletePhoto(old, (await photos.photosFor(old, 'Hack Squat'))[0].id);
    await sets.deleteWorkout(old, 'w1');
    ok(await sync.syncAll(old));
    const fresh = await phone();
    ok(await sync.syncAll(fresh));
    for (const x of ['meal', 'food', 'usual', 'workout', 'exercise_photo']) assert.equal((await fresh.getAllAsync(`SELECT * FROM ${x}`)).length, 0, x);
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

  await t.test('a shared meal counts only after the other person confirms it, with their grams', async () => {
    const pg = createRequire(new URL('../../api/package.json', import.meta.url))('pg');
    const c = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await c.connect();
    await c.query("INSERT INTO person (id, name, goal, kcal, protein_g_per_kg, fat_g, rate_min_kg, rate_max_kg) VALUES ('maria', 'Maria', 'lose', 1600, 2, 50, -0.4, -0.15) ON CONFLICT (id) DO NOTHING");
    await c.end();
    const [juan, maria] = [await phone('juan'), await phone('maria')];
    const as = async (db, id) => (await meta.setMeta(db, 'person', id), await profile.initProfile(db), ok(await sync.syncAll(db)));
    const m = { ...meal({ items: [item('Arroz', 200), item('Pollo', 150)] }), id: 'shared1' };
    await food.saveMeal(juan, m);
    await usuals.saveUsual(juan, m.items, 'Almuerzo');
    await shares.shareMeal(juan, m, 'maria');
    await as(juan, 'juan');
    await as(maria, 'maria');
    const [got] = await shares.loadShares(maria);
    assert.deepEqual([got.from, got.slot, got.eaten_at, got.items.map((i) => i.grams)], ['Juan', 'lunch', m.eaten_at, [200, 150]]);
    assert.equal((await food.mealsOn(maria)).length, 0);
    assert.equal((await shares.sharedUsuals(maria, [])).find((u) => u.name === 'Almuerzo').from, 'Juan');
    const mine = got.items.map((i) => ({ ...i, grams: 100 }));
    await usuals.saveUsual(maria, mine, 'Almuerzo'); // her own portions replace his in the list
    assert.ok(!(await shares.sharedUsuals(maria, await usuals.loadUsuals(maria))).some((u) => u.name === 'Almuerzo'));
    await shares.answerShare(maria, got.id, { ...got, note: null, source: 'shared', photo_uri: null, items: mine });
    assert.equal((await shares.loadShares(maria)).length, 0);
    await as(maria, 'maria');
    await as(maria, 'maria');
    assert.deepEqual((await food.mealsOn(maria)).map((x) => x.items.map((i) => i.grams)), [[100, 100]]);
    assert.equal((await shares.loadShares(maria)).length, 0);
    await shares.shareMeal(maria, { ...m, id: 'back1' }, 'juan'); // and the other way
    await as(maria, 'maria');
    await as(juan, 'juan');
    const [back] = await shares.loadShares(juan);
    assert.equal(back.from, 'Maria');
    await shares.answerShare(juan, back.id, null);
    await as(juan, 'juan');
    assert.deepEqual([(await shares.loadShares(juan)).length, (await food.mealsOn(juan)).some((x) => x.id === back.id)], [0, false]);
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
