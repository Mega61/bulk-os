import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { Hono } from 'hono';

import type { AppEnv } from './people.js';

test('recipes survive Tandoor failing, and a change shows up right away', async () => {
  let down = false;
  let name = 'Chia pudding';
  let reads = 0;
  const server = createServer((req, res) => {
    const url = req.url ?? '';
    res.setHeader('Content-Type', 'application/json');
    if (down) {
      res.statusCode = 500;
      return res.end('{}');
    }
    if (req.method === 'PATCH') name = 'New name';
    if (url.startsWith('/api/recipe/1/')) return res.end(JSON.stringify({ id: 1, name, servings: 1, keywords: [], steps: [] }));
    if (url.startsWith('/api/recipe/')) reads++;
    res.end(JSON.stringify({ results: url.startsWith('/api/recipe/') ? [{ id: 1 }] : [], next: null }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.TANDOOR_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.TANDOOR_TOKEN = 't';
  const { tandoorRoutes } = await import('./tandoor.js');
  const app = new Hono<AppEnv>();
  tandoorRoutes(app);
  const list = async () => {
    const r = await app.request('/v1/recipes');
    return [r.status, r.ok ? ((await r.json()) as { name: string }[]).map((x) => x.name) : null];
  };
  try {
    down = true;
    assert.equal((await list())[0], 500);
    down = false;
    assert.deepEqual(await list(), [200, ['Chia pudding']]);
    assert.deepEqual(await list(), [200, ['Chia pudding']]);
    assert.equal(reads, 1);
    const body = JSON.stringify({ name: 'New name', servings: 1, batch: false, ingredients: [{ name: 'x', grams: 1 }] });
    assert.equal((await app.request('/v1/recipes/1', { method: 'PUT', body })).status, 200);
    assert.deepEqual(await list(), [200, ['New name']]);
    assert.equal((await app.request('/v1/recipes/1', { method: 'PUT', body })).status, 200);
    down = true;
    assert.deepEqual(await list(), [200, ['New name']]); // stale, but there
  } finally {
    server.close();
  }
});
