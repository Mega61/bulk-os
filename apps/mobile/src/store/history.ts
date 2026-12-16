import type { SQLiteDatabase } from 'expo-sqlite';

import { todayIso, type DoneWorkout } from '@/domain/plan';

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
): Promise<LastSets | undefined> {
  const m = machine ?? (await currentMachine(db, exercise));
  const latest = await db.getFirstAsync<{ workout_id: string; started_at: string }>(
    `SELECT s.workout_id, w.started_at FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE s.exercise = ? AND s.machine = ? AND s.workout_id != ? AND w.finished_at IS NOT NULL ORDER BY w.started_at DESC LIMIT 1`,
    exercise,
    m,
    excludeWorkoutId ?? '',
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
