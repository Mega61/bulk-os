import type { SQLiteDatabase } from 'expo-sqlite';

import type { SetEdit } from '@/ui/SetEditSheet';

import { getMeta, setMeta } from './api';

export async function updateSet(db: SQLiteDatabase, id: number, e: SetEdit) {
  await db.runAsync(
    'UPDATE workout_set SET weight_kg = ?, reps = ?, rir = ?, unit = ?, weight_in = ? WHERE id = ?',
    e.weight_kg,
    e.reps,
    e.rir,
    e.unit,
    e.weight_in,
    id,
  );
}

export async function removeSet(db: SQLiteDatabase, id: number) {
  await db.runAsync('DELETE FROM workout_set WHERE id = ?', id);
}

/** Remove a whole session (sets, cardio) and tell the server on the next sync. */
export async function deleteWorkout(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM workout_set WHERE workout_id = ?', id);
  await db.runAsync('DELETE FROM cardio WHERE workout_id = ?', id);
  await db.runAsync('DELETE FROM workout WHERE id = ?', id);
  const gone: string[] = JSON.parse((await getMeta(db, 'workout_deleted')) ?? '[]');
  await setMeta(db, 'workout_deleted', JSON.stringify([...gone, id]));
}
