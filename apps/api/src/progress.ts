import type { Hono } from 'hono';

import { avg, coachFor, type Coach, type DayIntake } from './coach.js';
import { pool } from './db.js';
import { getPerson, macros, me, type AppEnv, type Person } from './people.js';
import { ZONE } from './time.js';
import type { Fit } from './trend.js';

// "Is it working?" One verdict against the person's goal, at most three things to do, and the numbers behind it.
// Fixed rules on their own data. What the data can't show yet is said, not guessed.

export type Tone = 'good' | 'warn' | 'info';
export type Row = { key: string; label: string; value: string; note: string; tone: Tone };
export type Todo = { title: string; body: string; kcal: number | null };
export type Review = { verdict: { tone: Tone; title: string; body: string }; todos: Todo[]; rows: Row[] };
export type Lift = { name: string; first: number; last: number; sessions: number; jump: number };
export type ReviewInput = {
  fit: Fit | null;
  weighIns: number; // in the last 28 days
  trendKg: number | null;
  days: DayIntake[];
  coach: Coach;
  lifts: Lift[];
  sessions: { done: number; planned: number | null; minutes: number | null };
  sleep: number[]; // minutes per night
  steps: number[];
};

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
const int = (n: number) => Math.round(n).toLocaleString('en-US');
const shortDay = (day: string) => new Date(Date.parse(day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const FLAT = 0.05; // kg a week: as good as no change
const SAME = 0.05; // under 5% is how close to failure you stopped that day, not strength
const JUMP = 0.25; // from one session to the next: another machine, setting or unit

function verdictFor(p: Pick<Person, 'goal' | 'rate_min_kg' | 'rate_max_kg'>, i: ReviewInput, up: number, down: number, lifts: number): Review['verdict'] {
  const f = i.fit;
  if (!f) return { tone: 'info', title: 'Too early to tell', body: `Two weeks of weigh-ins are needed. ${i.weighIns} so far this month: step on the scale most mornings.` };
  const { rate } = f;
  const below = rate < p.rate_min_kg;
  const above = rate > p.rate_max_kg;
  const plain =
    p.goal === 'gain'
      ? above ? 'Gaining, but faster than planned' : !below ? 'On track: gaining at the right pace' : rate > FLAT ? 'Gaining, but slower than planned' : rate + f.margin < 0 ? 'Not gaining: your weight is going down' : 'Not gaining yet'
      : p.goal === 'lose'
        ? below ? 'Losing, but faster than planned' : !above ? 'On track: losing at the right pace' : rate < -FLAT ? 'Losing, but slower than planned' : rate - f.margin > 0 ? 'Not losing: your weight is going up' : 'Not losing yet'
        : below ? 'Your weight is going down' : above ? 'Your weight is going up' : 'On track: your weight is steady';
  const sure = below ? rate + f.margin < p.rate_min_kg : above ? rate - f.margin > p.rate_max_kg : f.margin < 0.25;
  const title = sure ? plain : `Probably ${plain[0].toLowerCase()}${plain.slice(1)}`;
  const parts = [`${signed(rate)} kg a week since ${shortDay(f.since)}. The plan is ${signed(p.rate_min_kg)} to ${signed(p.rate_max_kg)}.`];
  if (!sure) parts.push('Your weight still jumps around, so this can change in the next two weeks.');
  else if (above && f.days < 28) parts.push('Over a few weeks, part of it can be water.');
  if (lifts >= 5) {
    if (p.goal === 'lose') {
      if (rate < -FLAT && down <= lifts / 3) parts.push('Your strength is holding, a good sign that you are keeping muscle.');
    } else parts.push(up > down ? 'You are getting stronger, which is the point.' : 'Your strength is not going up yet.');
  }
  return { tone: !below && !above ? 'good' : 'warn', title, body: parts.join(' ') };
}

export function review(p: Pick<Person, 'goal' | 'kcal' | 'rate_min_kg' | 'rate_max_kg' | 'protein_g_per_kg' | 'fat_g' | 'steps_target'>, i: ReviewInput): Review {
  const jumped = i.lifts.filter((l) => l.jump > JUMP);
  const change = i.lifts.filter((l) => l.jump <= JUMP).map((l) => ({ ...l, pct: l.last / l.first - 1 }));
  const up = change.filter((l) => l.pct > SAME);
  const down = change.filter((l) => l.pct < -SAME);
  const verdict = verdictFor(p, i, up.length, down.length, change.length);
  const rows: Row[] = [];
  const fixes: { gap: number; title: string; body: string }[] = [];

  if (i.fit)
    rows.push({
      key: 'weight',
      label: 'Weight',
      value: `${signed(i.fit.rate)} kg/week`,
      note: `Plan ${signed(p.rate_min_kg)} to ${signed(p.rate_max_kg)} · ${i.fit.points} weigh-ins`,
      tone: verdict.tone,
    });

  const full = i.days.filter((d) => d.meals >= 3);
  const kcal = avg(full.map((d) => d.kcal));
  const protein = avg(full.map((d) => d.protein_g));
  if (kcal !== null && protein !== null && full.length >= 3) {
    const off = kcal / p.kcal - 1;
    rows.push({ key: 'food', label: 'Food', value: `${int(kcal)} kcal`, note: `Target ${int(p.kcal)} · ${full.length} of 14 days with 3+ meals`, tone: Math.abs(off) <= 0.07 ? 'good' : 'warn' });
    const goal = macros(p, i.trendKg).protein_g;
    const short = goal - protein;
    rows.push({ key: 'protein', label: 'Protein', value: `${int(protein)} g`, note: `Target ${goal} g a day`, tone: short > goal * 0.1 ? 'warn' : 'good' });
    if (short > goal * 0.1)
      fixes.push({ gap: short / goal, title: `Eat ${Math.ceil(short / 5) * 5} g more protein a day`, body: `You average ${int(protein)} g and need ${goal} g${p.goal === 'lose' ? ' to keep muscle while losing' : ' to build muscle'}. Whey with milk is about 30 g, Greek yogurt 17 g, a can of tuna 25 g.` });
  }

  if (change.length) {
    const best = [...change].sort((a, b) => b.pct - a.pct)[0];
    const worst = [...change].sort((a, b) => a.pct - b.pct)[0];
    const show = (l: typeof best) => `${l.name} ${signed(Math.round(l.pct * 100))}%`;
    rows.push({
      key: 'strength',
      label: 'Strength',
      value: `${up.length} up · ${down.length} down`,
      note: [`${change.length - up.length - down.length} steady`, up.length ? `${show(best)}` : '', down.length ? show(worst) : '', jumped.length ? `not compared: ${jumped.map((l) => l.name).join(', ')} (weight jumped)` : ''].filter(Boolean).join(' · '),
      tone: down.length > up.length ? 'warn' : up.length > down.length ? 'good' : 'info',
    });
    const slipping = down.filter((l) => l.sessions >= 3).length;
    if (slipping > up.length && slipping >= 3) fixes.push({ gap: 0.25, title: 'Get your strength back', body: `${slipping} lifts went down. Sleep and food come first; if it lasts two weeks, take the deload early.` });
  }

  const { done, planned, minutes } = i.sessions;
  if (done || planned) {
    const missed = planned ? 1 - done / planned : 0;
    rows.push({ key: 'training', label: 'Training', value: planned ? `${done} of ${planned} sessions` : `${done} sessions`, note: `Last two weeks${minutes ? ` · ${Math.round(minutes)} min each` : ''}`, tone: missed > 0.2 ? 'warn' : 'good' });
    if (planned && missed > 0.2) fixes.push({ gap: missed, title: 'Do not miss sessions', body: `You trained ${done} of ${planned} times in two weeks. Every planned session counts more than any single set.` });
  }

  const night = avg(i.sleep);
  if (night !== null && i.sleep.length >= 5) {
    rows.push({ key: 'sleep', label: 'Sleep', value: `${Math.floor(night / 60)} h ${String(Math.round(night % 60)).padStart(2, '0')}`, note: `Average of ${i.sleep.length} nights · aim for 7 h or more`, tone: night >= 415 ? 'good' : 'warn' });
    if (night < 415) fixes.push({ gap: (420 - night) / 420, title: `Sleep ${Math.max(10, Math.round((420 - night) / 5) * 5)} min more`, body: 'Under 7 hours, recovery and appetite both get worse. Go to bed earlier on training days first.' });
  }
  const walk = avg(i.steps);
  if (walk !== null && i.steps.length >= 5) {
    const low = p.steps_target ? 1 - walk / p.steps_target : 0;
    rows.push({ key: 'steps', label: 'Steps', value: int(walk), note: p.steps_target ? `Target ${int(p.steps_target)} a day` : 'Average a day', tone: !p.steps_target ? 'info' : low > 0.1 ? 'warn' : 'good' });
    if (low > 0.1) fixes.push({ gap: low, title: `Walk ${int(Math.ceil((p.steps_target! - walk) / 500) * 500)} more steps a day`, body: `You average ${int(walk)} of ${int(p.steps_target!)}.` });
  }

  // Calories first when they really need a decision, then the biggest gaps.
  const { coach } = i;
  const quiet = coach.action === 'keep' || coach.action === 'wait';
  const gaps = fixes.sort((a, b) => b.gap - a.gap).map(({ title, body }): Todo => ({ title, body, kcal: null }));
  const calories: Todo = { title: coach.action === 'keep' ? 'Keep doing this' : coach.title, body: coach.body, kcal: coach.kcal };
  return { verdict, todos: (quiet ? (gaps.length ? gaps : [calories]) : [calories, ...gaps]).slice(0, 3), rows };
}

/** Best estimated 1RM per session, first against latest, for lifts done at least twice in six weeks. */
export function liftChanges(rows: { name: string; workout: string; e1rm: number }[]): Lift[] {
  const by = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const s = by.get(r.name) ?? new Map<string, number>();
    s.set(r.workout, Math.max(s.get(r.workout) ?? 0, r.e1rm));
    by.set(r.name, s);
  }
  return [...by]
    .filter(([, s]) => s.size > 1)
    .map(([name, s]) => {
      const v = [...s.values()];
      const jump = Math.max(...v.slice(1).map((x, i) => Math.max(x / v[i], v[i] / x) - 1));
      return { name, first: v[0], last: v.at(-1)!, sessions: v.length, jump };
    });
}

export function progressRoutes(app: Hono<AppEnv>) {
  // ?planned= sessions a week, from the phone: Juan's built-in program isn't stored here.
  app.get('/v1/progress', async (c) => {
    const p = await getPerson(me(c));
    const perWeek = Number(c.req.query('planned')) || null;
    const day = `(now() AT TIME ZONE '${ZONE}')::date`;
    const [{ coach, series, days, fit, trendKg }, sets, done, sleep, steps] = await Promise.all([
      coachFor(p),
      pool.query<{ name: string; workout: string; e1rm: number }>(
        `SELECT s.exercise || CASE WHEN s.machine <> '' THEN ' (' || s.machine || ')' ELSE '' END || CASE WHEN s.gear <> '' THEN ' + ' || s.gear ELSE '' END AS name,
                s.workout_id AS workout, (s.weight_kg * (1 + (s.reps + coalesce(s.rir, 0)) / 30.0))::float8 AS e1rm
         FROM workout_set s JOIN workout w ON w.id = s.workout_id
         WHERE w.person = $1 AND w.finished_at IS NOT NULL AND w.started_at > ${day} - 42 AND s.kind <> 'warmup' AND s.weight_kg > 0 AND s.reps <= 15
         ORDER BY w.started_at, s.set_index`,
        [p.id],
      ),
      pool.query<{ n: number; min: number | null; since: number | null }>(
        `SELECT count(*)::int AS n, (SELECT ${day} - min(started_at)::date FROM workout WHERE person = $1) AS since, (avg(extract(epoch FROM finished_at - started_at)) / 60)::float8 AS min FROM workout w
         WHERE person = $1 AND finished_at IS NOT NULL AND started_at::date BETWEEN ${day} - 14 AND ${day} - 1`,
        [p.id],
      ),
      pool.query<{ min: number }>(`SELECT sum(asleep_min)::float8 AS min FROM sleep_session WHERE person = $1 AND wake_day > ${day} - 14 GROUP BY wake_day`, [p.id]),
      pool.query<{ steps: number }>(`SELECT steps::float8 AS steps FROM health_day WHERE person = $1 AND steps > 0 AND day BETWEEN ${day} - 14 AND ${day} - 1`, [p.id]),
    ]);
    const since = Date.now() - 28 * 86_400_000;
    return c.json(
      review(p, {
        fit,
        weighIns: series.filter((s) => Date.parse(s.day) >= since).length,
        trendKg,
        days,
        coach,
        lifts: liftChanges(sets.rows),
        // Nobody has missed anything in their first two weeks.
        sessions: { done: done.rows[0].n, planned: perWeek && (done.rows[0].since ?? 0) >= 14 ? perWeek * 2 : null, minutes: done.rows[0].min },
        sleep: sleep.rows.map((r) => r.min),
        steps: steps.rows.map((r) => r.steps),
      }),
    );
  });
}
