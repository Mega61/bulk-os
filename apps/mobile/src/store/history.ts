import type { SQLiteDatabase } from 'expo-sqlite';

import type { SetRow } from './db';

type LastSets = { date: string; sets: { weight_kg: number; reps: number; rir?: number | null }[] };

// Generated from the Liftoff export by scripts/build-last-performance.py (gitignored).
const liftoff: Record<string, LastSets> = require('../private/last.json');

/** Most recent performance for an exercise from a finished session: this app's log first, then Liftoff history. */
export async function lastPerformance(
  db: SQLiteDatabase,
  exercise: string,
  excludeWorkoutId?: string,
): Promise<LastSets | undefined> {
  const latest = await db.getFirstAsync<{ workout_id: string; started_at: string }>(
    `SELECT s.workout_id, w.started_at FROM workout_set s JOIN workout w ON w.id = s.workout_id
     WHERE s.exercise = ? AND s.workout_id != ? AND w.finished_at IS NOT NULL ORDER BY w.started_at DESC LIMIT 1`,
    exercise,
    excludeWorkoutId ?? '',
  );
  if (latest) {
    const sets = await db.getAllAsync<SetRow>(
      'SELECT * FROM workout_set WHERE workout_id = ? AND exercise = ? ORDER BY set_index',
      latest.workout_id,
      exercise,
    );
    return { date: latest.started_at.slice(0, 10), sets };
  }
  return liftoff[exercise];
}
