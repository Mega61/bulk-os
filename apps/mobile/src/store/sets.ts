import type { SQLiteDatabase } from 'expo-sqlite';

import type { CardioWhen } from '@/domain/cardio';
import { whenNote } from '@/domain/cardio';
import type { SetEdit } from '@/ui/SetEditSheet';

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

export async function setCardioWhen(db: SQLiteDatabase, id: number, w: CardioWhen) {
  await db.runAsync('UPDATE cardio SET notes = ? WHERE id = ?', whenNote(w), id);
}
