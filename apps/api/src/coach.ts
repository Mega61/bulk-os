import type { Hono } from 'hono';

import { pool } from './db.js';
import { getPerson, me, type AppEnv, type Person } from './people.js';
import { ZONE } from './time.js';
import { weeklyRate } from './trend.js';
import { trendSeries } from './weights.js';

// Fixed rules, no model: it only ever suggests; the phone applies a change when the person taps it.
const STEP = 150; // kcal per change (nutrition1.md)
const WAIT_DAYS = 14; // let the scale react before changing again
const KCAL_PER_KG = 7700;

export type DayIntake = { day: string; kcal: number; protein_g: number; meals: number };
export type Coach = {
  action: 'wait' | 'eat_plan' | 'keep' | 'raise' | 'lower' | 'move_more';
  title: string;
  body: string;
  kcal: number | null; // the new target to apply, when there is one
  weekly_rate_kg: number | null;
  intake_kcal: number | null; // average of fully logged days
  protein_g: number | null;
  logged_days: number;
  expenditure_kcal: number | null; // intake minus what the trend says was stored
};

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function advise(
  p: Pick<Person, 'goal' | 'kcal' | 'rate_min_kg' | 'rate_max_kg'>,
  input: { rate: number | null; trendKg: number | null; days: DayIntake[]; daysSinceChange: number | null },
): Coach {
  // A day with fewer than three meals was probably not logged in full; it would drag the average down.
  const full = input.days.filter((d) => d.meals >= 3);
  const intake = avg(full.map((d) => d.kcal));
  const protein = avg(full.map((d) => d.protein_g));
  const { rate } = input;
  const enough = full.length >= 5;
  const out = (action: Coach['action'], title: string, body: string, kcal: number | null = null): Coach => ({
    action,
    title,
    body,
    kcal,
    weekly_rate_kg: rate,
    intake_kcal: intake === null ? null : Math.round(intake),
    protein_g: protein === null ? null : Math.round(protein),
    logged_days: full.length,
    expenditure_kcal: rate !== null && intake !== null && enough ? Math.round((intake - (rate * KCAL_PER_KG) / 7) / 10) * 10 : null,
  });
  if (rate === null) return out('wait', 'Reading your trend', 'Two weeks of weigh-ins are needed before calories change.');
  if (rate >= p.rate_min_kg && rate <= p.rate_max_kg) return out('keep', 'On track', `Your weight is moving as planned. Keep ${p.kcal} kcal.`);
  if (input.daysSinceChange !== null && input.daysSinceChange < WAIT_DAYS)
    return out('wait', 'Give the change time', `Your target changed ${Math.floor(input.daysSinceChange)} days ago. The next check is after ${WAIT_DAYS}.`);
  const up = rate < p.rate_min_kg; // needs more food
  // Not eating the current plan yet: changing the number wouldn't fix that.
  if (enough && up && intake! < p.kcal * 0.93)
    return out('eat_plan', 'Reach your target first', `You average ${Math.round(intake!)} of ${p.kcal} kcal on logged days. Close that gap before raising it.`);
  if (enough && !up && intake! > p.kcal * 1.07)
    return out('eat_plan', 'Get back to your target first', `You average ${Math.round(intake!)} of ${p.kcal} kcal on logged days.`);
  if (up) return out('raise', `Add ${STEP} kcal`, 'Your weight is moving below your planned range.', p.kcal + STEP);
  // Never push someone below a sensible floor; moving more is the lever then.
  const floor = Math.max(1300, Math.round((input.trendKg ?? 60) * 25));
  if (p.kcal - STEP < floor) return out('move_more', 'Walk more, not eat less', 'Calories are already low enough. Add about 2,000 steps a day.');
  return out('lower', `Remove ${STEP} kcal`, 'Your weight is moving above your planned range.', p.kcal - STEP);
}

export function coachRoutes(app: Hono<AppEnv>) {
  app.get('/v1/coach', async (c) => {
    const person = await getPerson(me(c));
    const series = await trendSeries(person.id, 60);
    const { rows } = await pool.query<DayIntake>(
      `SELECT to_char(m.eaten_at AT TIME ZONE '${ZONE}', 'YYYY-MM-DD') AS day, sum(i.grams * i.kcal / 100)::float8 AS kcal,
              sum(i.grams * i.protein_g / 100)::float8 AS protein_g, count(DISTINCT m.id)::int AS meals
       FROM meal m JOIN meal_item i ON i.meal_id = m.id
       WHERE m.person = $1 AND (m.eaten_at AT TIME ZONE '${ZONE}')::date BETWEEN (now() AT TIME ZONE '${ZONE}')::date - 14 AND (now() AT TIME ZONE '${ZONE}')::date - 1
       GROUP BY 1 ORDER BY 1`,
      [person.id],
    );
    const ch = await pool.query<{ d: number | null }>('SELECT (extract(epoch FROM now() - kcal_changed_at) / 86400)::float8 AS d FROM person WHERE id = $1', [person.id]);
    return c.json(advise(person, { rate: weeklyRate(series), trendKg: series.at(-1)?.trend ?? null, days: rows, daysSinceChange: ch.rows[0]?.d ?? null }));
  });
}
