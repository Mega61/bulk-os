import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused';
const { review, liftChanges } = await import('./progress.ts');
const { advise } = await import('./coach.ts');
const { fit } = await import('./trend.ts');

const gain = { goal: 'gain' as const, kcal: 2700, rate_min_kg: 0.15, rate_max_kg: 0.3, protein_g_per_kg: 1.9, fat_g: 75, steps_target: null };
const lose = { goal: 'lose' as const, kcal: 1600, rate_min_kg: -0.4, rate_max_kg: -0.15, protein_g_per_kg: 2, fat_g: 50, steps_target: 9000 };
const food = (kcal: number, protein_g: number) => Array.from({ length: 12 }, (_, i) => ({ day: `2026-12-${10 + i}`, kcal, protein_g, meals: 4 }));
function run(p: typeof gain | typeof lose, o: { rate: number | null; margin?: number; kcal?: number; protein?: number; lifts?: number[]; sleep?: number }) {
  const days = food(o.kcal ?? p.kcal, o.protein ?? 125);
  const trendKg = p.goal === 'gain' ? 62.5 : 55.5;
  const f = o.rate === null ? null : { rate: o.rate, margin: o.margin ?? 0.05, since: '2026-12-01', days: 28, points: 14 };
  return review(p, {
    fit: f, weighIns: 14, trendKg, days,
    coach: advise(p, { rate: o.rate, margin: f?.margin, trendKg, days, daysSinceChange: null }),
    lifts: (o.lifts ?? [1.08, 1.07, 1.06, 1, 1]).map((last, i) => ({ name: `L${i}`, first: 1, last, sessions: 3, jump: Math.abs(last - 1) })),
    sessions: { done: 10, planned: 10, minutes: 68 }, sleep: Array(14).fill(o.sleep ?? 440), steps: [],
  });
}

test('the verdict follows the goal, not just the direction', () => {
  assert.match(run(gain, { rate: 0.2 }).verdict.title, /On track: gaining/);
  assert.match(run(gain, { rate: 0.7 }).verdict.title, /faster than planned/);
  assert.match(run(gain, { rate: -0.2 }).verdict.title, /Not gaining: .*down/);
  assert.match(run(lose, { rate: -0.3 }).verdict.title, /On track: losing/);
  assert.match(run(lose, { rate: 0.38 }).verdict.title, /Not losing: .*up/);
  assert.match(run(lose, { rate: 0 }).verdict.title, /^Not losing yet$/);
  assert.match(run(lose, { rate: -0.8 }).verdict.title, /Losing, but faster/);
  assert.equal(run(gain, { rate: null }).verdict.tone, 'info');
});

test('says when it is not sure, and then acts on something certain', () => {
  const r = run(lose, { rate: 0.38, margin: 0.7, kcal: 1514, protein: 75 });
  assert.equal(r.verdict.title, 'Probably not losing yet');
  assert.match(r.verdict.body, /jumps around/);
  assert.match(r.todos[0].title, /protein/);
  assert.equal(r.todos[0].kcal, null);
  assert.doesNotMatch(run(gain, { rate: 0.7, margin: 0.1 }).verdict.body, /jumps around/);
});

test('at most three things to do: calories first when they are the problem, else the biggest gap', () => {
  assert.equal(run(gain, { rate: 0, kcal: 2700 }).todos[0].kcal, 2850);
  assert.match(run(gain, { rate: 0.2, sleep: 360 }).todos[0].title, /Sleep 60 min more/);
  assert.equal(run(gain, { rate: 0.2 }).todos[0].title, 'Keep doing this');
  assert.equal(run(gain, { rate: 0, protein: 60, sleep: 300, lifts: [0.9, 0.9, 0.9] }).todos.length, 3);
  assert.equal(run(gain, { rate: 0.2, lifts: [0.9, 0.9, 0.9] }).rows.find((x) => x.key === 'strength')?.tone, 'warn');
});

test('lifts compare the best set of the first and latest session', () => {
  const jump = liftChanges([10, 11, 25].map((e1rm, i) => ({ name: 'A', workout: `${i}`, e1rm })))[0].jump;
  assert.ok(jump > 1);
  const odd = run(gain, { rate: 0.2, lifts: [1.08, 2.8] }).rows.find((x) => x.key === 'strength')!;
  assert.deepEqual([odd.value, /not compared: L1/.test(odd.note)], ['1 up · 0 down', true]);
  const l = liftChanges([{ name: 'A', workout: '1', e1rm: 50 }, { name: 'A', workout: '1', e1rm: 60 }, { name: 'A', workout: '2', e1rm: 66 }, { name: 'B', workout: '1', e1rm: 5 }]);
  assert.deepEqual(l, [{ name: 'A', first: 60, last: 66, sessions: 2, jump: 66 / 60 - 1 }]);
});

test('a steady climb is certain, a jumpy scale is not', () => {
  const s = (f: (i: number) => number) => Array.from({ length: 15 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, weight: f(i) }));
  const steady = fit(s((i) => 60 + i * 0.1))!;
  assert.deepEqual([steady.rate, steady.margin], [0.7, 0]);
  assert.ok(fit(s((i) => 60 + (i % 2)))!.margin > 0.4);
});
