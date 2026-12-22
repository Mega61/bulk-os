import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dailyFirst, ema, weeklyRate } from './trend.ts';

test('dailyFirst keeps the first reading per local day', () => {
  const pts = dailyFirst([
    { measured_at: new Date('2026-12-15T12:05:00Z'), weight_kg: 64.1 }, // 07:05 Bogotá
    { measured_at: new Date('2026-12-15T12:07:00Z'), weight_kg: 66.4 }, // + cat
    { measured_at: new Date('2026-12-16T04:30:00Z'), weight_kg: 65.0 }, // 23:30 on the 15th locally
  ]);
  assert.deepEqual(pts, [{ day: '2026-12-15', weight: 64.1 }]);
});

test('ema smooths and scales over gaps', () => {
  const s = ema([
    { day: '2026-12-01', weight: 64 },
    { day: '2026-12-02', weight: 65 },
    { day: '2026-12-12', weight: 65 },
  ]);
  assert.equal(s[0].trend, 64);
  assert.equal(s[1].trend, 64.1);
  assert.ok(s[2].trend > 64.5 && s[2].trend < 65); // 10-day gap moves it much further
});

const daily = (n: number, w: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ day: new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10), weight: w(i) }));

test('weeklyRate waits for two weeks of weigh-ins', () => {
  assert.equal(weeklyRate([]), null);
  assert.equal(weeklyRate(daily(9, () => 62)), null);
  assert.equal(weeklyRate(daily(14, () => 62)), 0);
});

test('weeklyRate is the slope of the weigh-ins, whatever happened before the window', () => {
  assert.equal(weeklyRate(daily(21, (i) => 62 + i * 0.03)), 0.21);
  // An old, heavier reading months earlier must not read as a loss (the EMA difference did).
  const old = [{ day: '2026-10-01', weight: 65 }, ...daily(21, (i) => 62 + i * 0.03)];
  assert.equal(weeklyRate(old), 0.21);
});
