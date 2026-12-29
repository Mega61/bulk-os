import type { Hono } from 'hono';

import { pool } from './db.js';
import { getPerson, me, type AppEnv, type Person } from './people.js';
import { ZONE } from './time.js';
import { fit } from './trend.js';
import { trendSeries } from './weights.js';

// Fixed rules, no model: it only ever suggests; the phone applies a change when the person taps it.
const STEP = 150; // kcal per change (nutrition1.md)
const WAIT_DAYS = 14; // let the scale react before changing again
const KCAL_PER_KG = 7700;
// Nobody who trains burns less than this a day. Below it, the food log or the scale is off, not the target.
const MIN_BURN_PER_KG = 27;

export type DayIntake = { day: string; kcal: number; protein_g: number; meals: number };
export type Coach = {
  action: 'wait' | 'eat_plan' | 'keep' | 'check_log' | 'raise' | 'lower' | 'move_more';
  title: string;
  body: string;
  kcal: number | null; // the new target to apply, when there is one
  weekly_rate_kg: number | null;
  intake_kcal: number | null; // average of fully logged days
  protein_g: number | null;
  logged_days: number;
  expenditure_kcal: number | null; // intake minus what the trend says was stored
};

const n = (x: number) => Math.round(x).toLocaleString('en-US');
const dayName = (day: string) => {
  const t = Date.parse(day);
  return Number.isNaN(t) ? day : new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};
export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function advise(
  p: Pick<Person, 'goal' | 'kcal' | 'rate_min_kg' | 'rate_max_kg'>,
  input: { rate: number | null; margin?: number; trendKg: number | null; days: DayIntake[]; daysSinceChange: number | null },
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
  if (rate >= p.rate_min_kg && rate <= p.rate_max_kg) return out('keep', 'On track', `Your weight is moving as planned. Keep ${n(p.kcal)} kcal.`);
  if (input.daysSinceChange !== null && input.daysSinceChange < WAIT_DAYS)
    return out('wait', 'Give the change time', `Your target changed ${Math.floor(input.daysSinceChange)} days ago. The next check is after ${WAIT_DAYS}.`);
  const up = rate < p.rate_min_kg; // needs more food
  // The scale jumps around: only act when the real rate is very likely outside the plan.
  const margin = input.margin ?? 0;
  if (up ? rate + margin >= p.rate_min_kg : rate - margin <= p.rate_max_kg)
    return out('wait', 'Too early to change calories', `Your weight is still jumping around. Keep ${n(p.kcal)} kcal and weigh in most mornings.`);
  const burn = enough ? intake! - (rate * KCAL_PER_KG) / 7 : null;
  if (burn !== null && burn < (input.trendKg ?? 60) * MIN_BURN_PER_KG) {
    const low = full.reduce((a, b) => (b.kcal < a.kcal ? b : a));
    return out(
      'check_log',
      'Log everything for a week',
      `Your food log says ${n(intake!)} kcal a day, too little for how your weight is moving. Drinks, oil, sauces and bites are easy to miss; part of it can also be water. Lowest day: ${dayName(low.day)}, ${n(low.kcal)} kcal. Keep ${n(p.kcal)} kcal until then.`,
    );
  }
  // Not eating the current plan yet: changing the number wouldn't fix that.
  if (enough && up && intake! < p.kcal * 0.93)
    return out('eat_plan', 'Reach your target first', `You average ${n(intake!)} of ${n(p.kcal)} kcal on logged days. Close that gap before raising it.`);
  if (enough && !up && intake! > p.kcal * 1.07)
    return out('eat_plan', 'Get back to your target first', `You average ${n(intake!)} of ${n(p.kcal)} kcal on logged days.`);
  if (up) return out('raise', `Add ${STEP} kcal`, 'Your weight is moving below your planned range.', p.kcal + STEP);
  // Never push someone below a sensible floor; moving more is the lever then.
  const floor = Math.max(1300, Math.round((input.trendKg ?? 60) * 25));
  if (p.kcal - STEP < floor) return out('move_more', 'Walk more, not eat less', 'Calories are already low enough. Add about 2,000 steps a day.');
  return out('lower', `Remove ${STEP} kcal`, 'Your weight is moving above your planned range.', p.kcal - STEP);
}

/** Food per day over the last two weeks, without today. */
export async function intakeDays(person: string) {
  const { rows } = await pool.query<DayIntake>(
    `SELECT to_char(m.eaten_at AT TIME ZONE '${ZONE}', 'YYYY-MM-DD') AS day, sum(i.grams * i.kcal / 100)::float8 AS kcal,
            sum(i.grams * i.protein_g / 100)::float8 AS protein_g, count(DISTINCT m.id)::int AS meals
     FROM meal m JOIN meal_item i ON i.meal_id = m.id
     WHERE m.person = $1 AND (m.eaten_at AT TIME ZONE '${ZONE}')::date BETWEEN (now() AT TIME ZONE '${ZONE}')::date - 14 AND (now() AT TIME ZONE '${ZONE}')::date - 1
     GROUP BY 1 ORDER BY 1`,
    [person],
  );
  return rows;
}

export async function coachFor(person: Person) {
  const series = await trendSeries(person.id, 60);
  const days = await intakeDays(person.id);
  const ch = await pool.query<{ d: number | null }>('SELECT (extract(epoch FROM now() - kcal_changed_at) / 86400)::float8 AS d FROM person WHERE id = $1', [person.id]);
  const f = fit(series);
  const trendKg = series.at(-1)?.trend ?? null;
  return { coach: advise(person, { rate: f?.rate ?? null, margin: f?.margin, trendKg, days, daysSinceChange: ch.rows[0]?.d ?? null }), series, days, fit: f, trendKg };
}

export function coachRoutes(app: Hono<AppEnv>) {
  app.get('/v1/coach', async (c) => c.json((await coachFor(await getPerson(me(c)))).coach));
}
