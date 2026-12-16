import type { Hono } from 'hono';
import { z } from 'zod';

import { pool } from './db.js';
import { me, type AppEnv } from './people.js';

const num = z.number().nullable().optional();
const Day = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  steps: num,
  hr_min: num,
  hr_avg: num,
  hr_max: num,
  resting_hr: num,
  hrv_ms: num,
});
const Sleep = z.object({
  id: z.string(),
  start_at: z.string(),
  end_at: z.string(),
  wake_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  asleep_min: z.number(),
  deep_min: num,
  light_min: num,
  rem_min: num,
  awake_min: num,
  hr_avg: num,
  hr_min: num,
  source: z.string().nullable().optional(),
});
const HealthSync = z.object({ days: z.array(Day), sleep: z.array(Sleep), deleted_sleep: z.array(z.string()).default([]) });

export function healthRoutes(app: Hono<AppEnv>) {
  // Health Connect stamps are UTC instants (with Z), so no local() pinning here.
  app.post('/v1/sync/health', async (c) => {
    const b = HealthSync.parse(await c.req.json());
    const person = me(c);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const d of b.days) {
        await client.query(
          `INSERT INTO health_day (person, day, steps, hr_min, hr_avg, hr_max, resting_hr, hrv_ms) VALUES ($8,$1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (person, day) DO UPDATE SET steps=EXCLUDED.steps, hr_min=EXCLUDED.hr_min, hr_avg=EXCLUDED.hr_avg, hr_max=EXCLUDED.hr_max,
             resting_hr=EXCLUDED.resting_hr, hrv_ms=EXCLUDED.hrv_ms, synced_at=now()`,
          [d.day, d.steps ?? null, d.hr_min ?? null, d.hr_avg ?? null, d.hr_max ?? null, d.resting_hr ?? null, d.hrv_ms ?? null, person],
        );
      }
      if (b.deleted_sleep.length)
        await client.query('DELETE FROM sleep_session WHERE person = $1 AND id = ANY($2)', [person, b.deleted_sleep]);
      for (const s of b.sleep) {
        await client.query(
          `INSERT INTO sleep_session (id, start_at, end_at, wake_day, asleep_min, deep_min, light_min, rem_min, awake_min, hr_avg, hr_min, source, person)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           ON CONFLICT (id) DO UPDATE SET start_at=EXCLUDED.start_at, end_at=EXCLUDED.end_at, wake_day=EXCLUDED.wake_day,
             asleep_min=EXCLUDED.asleep_min, deep_min=EXCLUDED.deep_min, light_min=EXCLUDED.light_min, rem_min=EXCLUDED.rem_min,
             awake_min=EXCLUDED.awake_min, hr_avg=EXCLUDED.hr_avg, hr_min=EXCLUDED.hr_min, source=EXCLUDED.source, synced_at=now()
           WHERE sleep_session.person = EXCLUDED.person`,
          [s.id, s.start_at, s.end_at, s.wake_day, s.asleep_min, s.deep_min ?? null, s.light_min ?? null, s.rem_min ?? null,
            s.awake_min ?? null, s.hr_avg ?? null, s.hr_min ?? null, s.source ?? null, person],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    return c.json({ ok: true, days: b.days.length, sleep: b.sleep.length });
  });

  // Last N days of activity + sleep, for analysis and the weekly coach.
  app.get('/v1/health', async (c) => {
    const days = Math.min(Number(c.req.query('days') ?? 30) || 30, 730);
    const [d, s] = await Promise.all([
      pool.query(`SELECT * FROM health_day WHERE person = $2 AND day >= current_date - $1::int ORDER BY day`, [days, me(c)]),
      pool.query(`SELECT * FROM sleep_session WHERE person = $2 AND wake_day >= current_date - $1::int ORDER BY start_at`, [days, me(c)]),
    ]);
    return c.json({ days: d.rows, sleep: s.rows });
  });
}
