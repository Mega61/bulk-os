import type { SQLiteDatabase } from 'expo-sqlite';

import type { CountMode } from '@/domain/loads';
import { e1rm, todayIso, type DoneWorkout, type PastSet } from '@/domain/plan';

import type { SetRow } from './db';

import { currentGear, loadCountMode } from './gear';
import { currentMachine } from './machines';
import { lastFromOtherApps, type LastSets } from './profile';

/**
 * The latest finished sessions of an exercise on one machine, newest first: this app's log, then the older
 * app's "last time" for the usual machine. With `gear`, only sessions whose hard sets wore exactly that.
 */
export async function recentSessions(
  db: SQLiteDatabase,
  exercise: string,
  o: { machine?: string; exclude?: string; before?: string; gear?: string; limit?: number } = {},
): Promise<(LastSets & { sets: PastSet[] })[]> {
  const m = o.machine ?? (await currentMachine(db, exercise));
  const limit = o.limit ?? 2;
  const found = await db.getAllAsync<{ workout_id: string; started_at: string }>(
    `SELECT s.workout_id, w.started_at FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE s.exercise = ? AND s.machine = ? AND s.workout_id != ? AND w.finished_at IS NOT NULL AND w.started_at < ?
       AND s.kind != 'warmup' AND (? IS NULL OR s.gear = ?)
     GROUP BY s.workout_id ORDER BY w.started_at DESC LIMIT ?`,
    exercise,
    m,
    o.exclude ?? '',
    o.before ?? '9999',
    o.gear ?? null,
    o.gear ?? null,
    limit,
  );
  const out: (LastSets & { sets: PastSet[] })[] = [];
  for (const f of found) {
    const sets = await db.getAllAsync<SetRow>(
      `SELECT * FROM workout_set WHERE workout_id = ? AND exercise = ? AND machine = ? AND kind != 'warmup' AND (? IS NULL OR gear = ?) ORDER BY set_index`,
      f.workout_id,
      exercise,
      m,
      o.gear ?? null,
      o.gear ?? null,
    );
    out.push({ date: f.started_at.slice(0, 10), sets });
  }
  if (out.length < limit && m === '' && !o.gear) {
    const old = lastFromOtherApps(exercise);
    if (old) out.push(old);
  }
  return out;
}

/** The last session's hard sets, whatever was worn. */
export async function lastPerformance(db: SQLiteDatabase, exercise: string, excludeWorkoutId?: string, machine?: string, before?: string) {
  const [last] = await recentSessions(db, exercise, { machine, exclude: excludeWorkoutId, before, limit: 1 });
  return last as (LastSets & { sets: PastSet[] }) | undefined;
}

export type ExerciseContext = {
  machine: string;
  gear: string;
  mode: CountMode;
  sessions: PastSet[][]; // newest first, same machine and same gear when there are any
  newGear: boolean; // history exists, but never with what's worn now
};

/** Everything the plan for one exercise depends on. */
export async function exerciseContext(db: SQLiteDatabase, exercise: string, excludeWorkoutId?: string): Promise<ExerciseContext> {
  const machine = await currentMachine(db, exercise);
  const gear = await currentGear(db, exercise);
  const mode = await loadCountMode(db, exercise, machine);
  // A belt makes a squat stronger: compare like with like. Never worn before: start from the usual load.
  const same = await recentSessions(db, exercise, { machine, gear, exclude: excludeWorkoutId });
  if (same.length) return { machine, gear, mode, sessions: same.map((s) => s.sets), newGear: false };
  const any = await recentSessions(db, exercise, { machine, exclude: excludeWorkoutId });
  return { machine, gear, mode, sessions: any.map((s) => s.sets), newGear: any.length > 0 && gear !== '' };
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

export type LiftTrend = { exercise: string; machine: string; gear: string; points: { day: string; e1rm: number }[]; best: SetRow };

/** Best estimated 1RM per session for each exercise, machine and gear, most recently trained first. */
export async function liftTrends(db: SQLiteDatabase): Promise<LiftTrend[]> {
  const rows = await db.getAllAsync<SetRow & { started_at: string }>(
    `SELECT s.*, w.started_at FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE w.finished_at IS NOT NULL AND s.kind != 'warmup' AND s.weight_kg > 0 AND s.reps <= 15 ORDER BY w.started_at`,
  );
  const by = new Map<string, LiftTrend>();
  const score = (r: SetRow) => e1rm(r.weight_kg, r.reps, r.rir ?? 0);
  for (const r of rows) {
    const k = `${r.exercise}|${r.machine ?? ''}|${r.gear ?? ''}`;
    const day = r.started_at.slice(0, 10);
    const t = by.get(k) ?? { exercise: r.exercise, machine: r.machine ?? '', gear: r.gear ?? '', points: [], best: r };
    const last = t.points.at(-1);
    if (last?.day === day) last.e1rm = Math.max(last.e1rm, score(r));
    else t.points.push({ day, e1rm: score(r) });
    if (score(r) > score(t.best)) t.best = r;
    by.set(k, t);
  }
  return [...by.values()].sort((a, b) => b.points.at(-1)!.day.localeCompare(a.points.at(-1)!.day) || b.points.length - a.points.length);
}

/** Hard sets logged per exercise since a day (inclusive) and before another. */
export async function setsBetween(db: SQLiteDatabase, from: string, to: string) {
  return db.getAllAsync<{ exercise: string; sets: number }>(
    `SELECT s.exercise, COUNT(*) AS sets FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE w.started_at >= ? AND w.started_at < ? AND s.kind != 'warmup' GROUP BY s.exercise`,
    from,
    to,
  );
}
