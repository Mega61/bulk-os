import assert from 'node:assert/strict';
import { test } from 'node:test';

import { local } from './time.js';

test('naive phone stamps get the Bogota offset', () => {
  assert.equal(local('2026-12-14T23:02:40'), '2026-12-14T23:02:40-05:00');
});

test('stamps that already carry a zone are left alone', () => {
  assert.equal(local('2026-12-15T02:02:39.474Z'), '2026-12-15T02:02:39.474Z');
  assert.equal(local('2026-12-14T21:02:39-05:00'), '2026-12-14T21:02:39-05:00');
  assert.equal(local(null), null);
});
