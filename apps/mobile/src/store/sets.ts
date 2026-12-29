import type { SQLiteDatabase } from 'expo-sqlite';

import type { SetEdit } from '@/ui/SetEditSheet';

import { localStamp } from './food';
import { markDeleted } from './meta';

export async function updateSet(db: SQLiteDatabase, id: number, e: SetEdit) {
  await db.runAsync(
    'UPDATE workout_set SET weight_kg = ?, reps = ?, rir = ?, unit = ?, weight_in = ?, machine = COALESCE(?, machine), kind = COALESCE(?, kind), gear = COALESCE(?, gear) WHERE id = ?',
    e.weight_kg,
    e.reps,
    e.rir,
    e.unit,
    e.weight_in,
    e.machine ?? null,
    e.kind ?? null,
    e.gear ?? null,
    id,
  );
}

/** Delete a set and close the gap, so set numbers stay 0, 1, 2… within the exercise. */
export async function removeSet(db: SQLiteDatabase, id: number) {
  const row = await db.getFirstAsync<{ workout_id: string; slot_index: number }>('SELECT workout_id, slot_index FROM workout_set WHERE id = ?', id);
  await db.runAsync('DELETE FROM workout_set WHERE id = ?', id);
  if (!row) return;
  const left = await db.getAllAsync<{ id: number }>(
    'SELECT id FROM workout_set WHERE workout_id = ? AND slot_index = ? ORDER BY set_index, id',
    row.workout_id,
    row.slot_index,
  );
  for (let i = 0; i < left.length; i++) await db.runAsync('UPDATE workout_set SET set_index = ? WHERE id = ?', i, left[i].id);
}

/** Remove a whole session (sets, cardio) and tell the server on the next sync. */
export async function deleteWorkout(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM workout_set WHERE workout_id = ?', id);
  await db.runAsync('DELETE FROM cardio WHERE workout_id = ?', id);
  await db.runAsync('DELETE FROM workout WHERE id = ?', id);
  await markDeleted(db, 'workout_deleted', [id]);
}

/**
 * Close a session. Forgotten open for hours (or days)? It ended with the last thing logged, not now, so
 * its duration stays real.
 */
export async function finishWorkout(db: SQLiteDatabase, id: string, now = new Date()) {
  const last = await db.getFirstAsync<{ at: string | null }>(
    `SELECT MAX(created_at) AS at FROM (SELECT created_at FROM workout_set WHERE workout_id = ? UNION ALL SELECT created_at FROM cardio WHERE workout_id = ?)`,
    id,
    id,
  );
  const stale = last?.at && now.getTime() - new Date(last.at).getTime() > 2 * 3_600_000;
  await db.runAsync('UPDATE workout SET finished_at = ? WHERE id = ?', stale ? last!.at : localStamp(now), id);
}
