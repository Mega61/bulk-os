import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused';
const { advise } = await import('./coach.ts');

const gain = { goal: 'gain' as const, kcal: 2700, rate_min_kg: 0.15, rate_max_kg: 0.3 };
const lose = { goal: 'lose' as const, kcal: 1600, rate_min_kg: -0.4, rate_max_kg: -0.15 };
const days = (kcal: number, n = 10, meals = 4) => Array.from({ length: n }, (_, i) => ({ day: `d${i}`, kcal, protein_g: 120, meals }));
const base = { trendKg: 62, daysSinceChange: null };

test('waits without a trend, keeps when on track', () => {
  assert.equal(advise(gain, { ...base, rate: null, days: days(2700) }).action, 'wait');
  const ok = advise(gain, { ...base, rate: 0.2, days: days(2700) });
  assert.equal(ok.action, 'keep');
  assert.equal(ok.expenditure_kcal, 2480);
});

test('raises only when the current target is really being eaten', () => {
  assert.equal(advise(gain, { ...base, rate: 0, days: days(2300) }).action, 'eat_plan');
  const r = advise(gain, { ...base, rate: 0, days: days(2680) });
  assert.deepEqual([r.action, r.kcal], ['raise', 2850]);
});

test('half-logged days do not count as eating little', () => {
  const r = advise(gain, { ...base, rate: 0, days: [...days(2700, 6), ...days(600, 6, 1)] });
  assert.equal(r.intake_kcal, 2700);
  assert.equal(r.action, 'raise');
});

test('one change at a time', () => {
  assert.equal(advise(gain, { ...base, rate: 0, days: days(2700), daysSinceChange: 5 }).action, 'wait');
  assert.equal(advise(gain, { ...base, rate: 0, days: days(2700), daysSinceChange: 15 }).action, 'raise');
});

test('losing: lowers above the floor, never under it', () => {
  assert.deepEqual([advise(lose, { ...base, trendKg: 55, rate: 0.1, days: days(1600) })].map((r) => [r.action, r.kcal]), [['lower', 1450]]);
  assert.equal(advise({ ...lose, kcal: 1450 }, { ...base, trendKg: 55, rate: -0.05, days: days(1450) }).action, 'move_more');
  assert.equal(advise(lose, { ...base, trendKg: 55, rate: -0.8, days: days(1600) }).action, 'raise');
});

test('no calorie change when the numbers cannot be true, or are not clear yet', () => {
  // 2,278 kcal logged while gaining 0.7 kg a week would mean burning 1,510.
  const r = advise(gain, { ...base, rate: 0.7, margin: 0.2, days: days(2278) });
  assert.deepEqual([r.action, r.kcal], ['check_log', null]);
  assert.equal(advise(lose, { ...base, trendKg: 55, rate: 0.38, margin: 0.7, days: days(1514) }).action, 'wait');
  assert.equal(advise(gain, { ...base, rate: 0.5, margin: 0.1, days: days(2800) }).action, 'lower');
});
