import type { Hono } from 'hono';

import { pool } from './db.js';
import { me, type AppEnv } from './people.js';

/** What the server last received per kind of data, so the phone can show whether each one is really arriving. */
export function statusRoutes(app: Hono<AppEnv>) {
  app.get('/v1/status', async (c) => {
    const { rows } = await pool.query(
      `SELECT
         (SELECT json_build_object('last', measured_at, 'received', created_at, 'source', source, 'weight_kg', weight_kg)
            FROM body_weight WHERE person = $1 AND NOT is_excluded ORDER BY measured_at DESC LIMIT 1) AS weight,
         (SELECT json_build_object('count', count(*), 'received', max(synced_at)) FROM workout WHERE person = $1) AS workouts,
         (SELECT json_build_object('count', count(*), 'received', max(synced_at)) FROM meal WHERE person = $1) AS meals,
         (SELECT json_build_object('count', count(*), 'received', max(synced_at)) FROM exercise_photo WHERE person = $1) AS photos,
         (SELECT json_build_object('last', max(day), 'received', max(synced_at)) FROM health_day WHERE person = $1) AS health`,
      [me(c)],
    );
    return c.json(rows[0]);
  });
}
