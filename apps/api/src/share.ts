import type { Hono } from 'hono';
import { z } from 'zod';

import { pool } from './db.js';
import { MealItem } from './food.js';
import { me, type AppEnv } from './people.js';
import { local, ZONE } from './time.js';

const Share = z.object({
  id: z.string().min(1).max(120), // made on the phone, so a retry doesn't send it twice
  to: z.string(),
  eaten_at: z.string(),
  slot: z.string(),
  items: z.array(MealItem.omit({ meal_id: true })).min(1).max(60),
});

/** Meals and usuals between the people of the house. Nobody can write into someone else's day. */
export function shareRoutes(app: Hono<AppEnv>) {
  app.post('/v1/shares', async (c) => {
    const s = Share.parse(await c.req.json());
    const from = me(c);
    if (s.to === from) return c.json({ error: 'that is you' }, 400);
    if (!(await pool.query('SELECT 1 FROM person WHERE id = $1', [s.to])).rowCount) return c.json({ error: 'unknown person' }, 404);
    // Sent again before it was answered: the newer version. Already answered: leave it.
    await pool.query(
      `INSERT INTO meal_share (id, from_person, to_person, eaten_at, slot, items) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET eaten_at=EXCLUDED.eaten_at, slot=EXCLUDED.slot, items=EXCLUDED.items
       WHERE meal_share.from_person = EXCLUDED.from_person AND meal_share.to_person = EXCLUDED.to_person AND meal_share.status = 'pending'`,
      [s.id, from, s.to, local(s.eaten_at), s.slot, JSON.stringify(s.items)],
    );
    return c.json({ ok: true });
  });

  // What waits for me, and the others' usual meals.
  app.get('/v1/shares', async (c) => {
    const [meals, usuals] = await Promise.all([
      pool.query(
        `SELECT s.id, p.name AS "from", to_char(s.eaten_at AT TIME ZONE '${ZONE}', 'YYYY-MM-DD"T"HH24:MI:SS') AS eaten_at, s.slot, s.items
         FROM meal_share s JOIN person p ON p.id = s.from_person WHERE s.to_person = $1 AND s.status = 'pending' ORDER BY s.eaten_at`,
        [me(c)],
      ),
      pool.query('SELECT u.id, p.name AS "from", u.name, u.items FROM usual u JOIN person p ON p.id = u.person WHERE u.person <> $1 ORDER BY u.created_at', [me(c)]),
    ]);
    return c.json({ meals: meals.rows, usuals: usuals.rows });
  });

  app.post('/v1/shares/answer', async (c) => {
    const b = z.object({ id: z.string(), status: z.enum(['accepted', 'declined']) }).parse(await c.req.json());
    await pool.query("UPDATE meal_share SET status = $3, answered_at = now() WHERE id = $1 AND to_person = $2 AND status = 'pending'", [b.id, me(c), b.status]);
    return c.json({ ok: true });
  });
}
