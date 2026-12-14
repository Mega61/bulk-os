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

test('weeklyRate needs at least a week of span', () => {
  const s = ema([
    { day: '2026-12-01', weight: 64 },
    { day: '2026-12-03', weight: 64.2 },
  ]);
  assert.equal(weeklyRate(s), null);
});
