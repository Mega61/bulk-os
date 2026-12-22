import type { SQLiteDatabase } from 'expo-sqlite';

import { e1rm, todayIso, type DoneWorkout } from '@/domain/plan';

import type { SetRow } from './db';

import { currentMachine } from './machines';
import { lastFromOtherApps, type LastSets } from './profile';

/**
 * Most recent performance for an exercise from a finished session, on the machine in use (defaults to
 * the one picked last): this app's log first, then Liftoff history for the usual machine.
 */
export async function lastPerformance(
  db: SQLiteDatabase,
  exercise: string,
  excludeWorkoutId?: string,
  machine?: string,
  before = '9999', // only sessions started earlier (looking back at an old one)
): Promise<LastSets | undefined> {
  const m = machine ?? (await currentMachine(db, exercise));
  const latest = await db.getFirstAsync<{ workout_id: string; started_at: string }>(
    `SELECT s.workout_id, w.started_at FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE s.exercise = ? AND s.machine = ? AND s.workout_id != ? AND w.finished_at IS NOT NULL AND w.started_at < ?
     ORDER BY w.started_at DESC LIMIT 1`,
    exercise,
    m,
    excludeWorkoutId ?? '',
    before,
  );
  if (latest) {
    const sets = await db.getAllAsync<SetRow>(
      'SELECT * FROM workout_set WHERE workout_id = ? AND exercise = ? AND machine = ? ORDER BY set_index',
      latest.workout_id,
      exercise,
      m,
    );
    return { date: latest.started_at.slice(0, 10), sets };
  }
  return m === '' ? lastFromOtherApps(exercise) : undefined;
}

/** Finished workouts since Monday (local stamps), for matching against the planned week. */
export async function thisWeek(db: SQLiteDatabase, now = new Date()) {
  const monday = new Date(now);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return db.getAllAsync<DoneWorkout>(
    'SELECT session_key, started_at FROM workout WHERE finished_at IS NOT NULL AND started_at >= ? ORDER BY started_at',
    todayIso(monday),
  );
}

export type LiftTrend = { exercise: string; machine: string; points: { day: string; e1rm: number }[]; best: SetRow };

/** Best estimated 1RM per session for each exercise and machine, most recently trained first. */
export async function liftTrends(db: SQLiteDatabase): Promise<LiftTrend[]> {
  const rows = await db.getAllAsync<SetRow & { started_at: string }>(
    `SELECT s.*, w.started_at FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE w.finished_at IS NOT NULL AND s.weight_kg > 0 AND s.reps <= 15 ORDER BY w.started_at`,
  );
  const by = new Map<string, LiftTrend>();
  const score = (r: SetRow) => e1rm(r.weight_kg, r.reps, r.rir ?? 0);
  for (const r of rows) {
    const k = `${r.exercise}|${r.machine ?? ''}`;
    const day = r.started_at.slice(0, 10);
    const t = by.get(k) ?? { exercise: r.exercise, machine: r.machine ?? '', points: [], best: r };
    const last = t.points.at(-1);
    if (last?.day === day) last.e1rm = Math.max(last.e1rm, score(r));
    else t.points.push({ day, e1rm: score(r) });
    if (score(r) > score(t.best)) t.best = r;
    by.set(k, t);
  }
  return [...by.values()].sort((a, b) => b.points.at(-1)!.day.localeCompare(a.points.at(-1)!.day) || b.points.length - a.points.length);
}

/** Sets logged per exercise since a day (inclusive) and before another. */
export async function setsBetween(db: SQLiteDatabase, from: string, to: string) {
  return db.getAllAsync<{ exercise: string; sets: number }>(
    `SELECT s.exercise, COUNT(*) AS sets FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE w.started_at >= ? AND w.started_at < ? GROUP BY s.exercise`,
    from,
    to,
  );
}
