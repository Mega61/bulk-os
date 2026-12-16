import assert from 'node:assert/strict';
import { test } from 'node:test';

import { macros, tokenMap, trendStatus } from './people.js';

test('tokens: API_TOKENS pairs plus the legacy single token for juan', () => {
  const m = tokenMap({ API_TOKENS: 'juan:aaa, ana:b:c', API_TOKEN: 'old' });
  assert.equal(m.get('aaa'), 'juan');
  assert.equal(m.get('b:c'), 'ana');
  assert.equal(m.get('old'), 'juan');
  assert.equal(m.size, 3);
});

test('status follows the goal', () => {
  const lose = { goal: 'lose' as const, rate_min_kg: -0.5, rate_max_kg: -0.2 };
  assert.equal(trendStatus(lose, -0.3), 'on track');
  assert.equal(trendStatus(lose, -0.8), 'losing too fast');
  assert.equal(trendStatus(lose, 0.1), 'not losing yet');
  assert.equal(trendStatus(lose, -0.1), 'losing slower than planned');
  const gain = { goal: 'gain' as const, rate_min_kg: 0.15, rate_max_kg: 0.3 };
  assert.equal(trendStatus(gain, 0.5), 'gaining too fast');
  assert.equal(trendStatus(gain, null), 'not enough weigh-ins yet');
});

test('macros: protein from trend weight, carbs fill the rest', () => {
  assert.deepEqual(macros({ kcal: 2700, protein_g_per_kg: 1.9, fat_g: 75 }, 64), {
    kcal: 2700,
    protein_g: 122,
    fat_g: 75,
    carbs_g: 384,
    protein_per_meal_g: 31,
  });
  assert.equal(macros({ kcal: 900, protein_g_per_kg: 2, fat_g: 60 }, 60).carbs_g, 0);
});
