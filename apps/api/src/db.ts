import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import pg from 'pg';
import { z } from 'zod';

// numeric -> number (values here are small and fit comfortably in a double)
pg.types.setTypeParser(1700, (v) => Number(v));

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
// An idle connection dropped by a Postgres restart must not take the API down.
pool.on('error', (e) => console.warn('postgres connection lost', e.message));

const MIGRATIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

export async function migrate() {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
  const done = new Set((await pool.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = await readFile(path.join(MIGRATIONS, f), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
      await client.query('COMMIT');
      console.log(`migration applied: ${f}`);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
}

/** Run `fn` in one transaction. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export type Failure = { what: string; error: string };

/** One row of a sync inside a savepoint: if it fails it's undone and reported, and the rest goes on. */
export async function attempt(client: pg.PoolClient, failed: Failure[], what: string, fn: () => Promise<unknown>) {
  await client.query('SAVEPOINT row');
  try {
    await fn();
    await client.query('RELEASE SAVEPOINT row');
  } catch (e) {
    await client.query('ROLLBACK TO SAVEPOINT row');
    failed.push({ what, error: (e as Error).message });
  }
}

/** The database container can come up after us (server reboot): wait instead of crash-looping. */
export async function waitForDb(tries = 30, ms = 2000) {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      if (i >= tries) throw e;
      console.warn(`database not ready (${(e as Error).message}), retry ${i}/${tries}`);
      await new Promise((r) => setTimeout(r, ms));
    }
  }
}

/** Validate a list row by row: a malformed row is reported and dropped, not the whole sync. */
export function validRows<S extends z.ZodType>(schema: S, rows: unknown[], failed: Failure[], what: string): z.infer<S>[] {
  const out: z.infer<S>[] = [];
  for (const r of rows) {
    const p = schema.safeParse(r);
    if (p.success) out.push(p.data);
    else {
      const id = (r as { id?: unknown; workout_id?: unknown; meal_id?: unknown } | null) ?? {};
      const i = p.error.issues[0];
      failed.push({ what: `${what} ${String(id.id ?? id.workout_id ?? id.meal_id ?? '?')}`, error: `${i?.path.join('.')}: ${i?.message}` });
    }
  }
  return out;
}
