import type { SQLiteDatabase } from 'expo-sqlite';

import type { SetEdit } from '@/ui/SetEditSheet';

import { addDays } from '@/domain/food';
import { SESSIONS, type SessionKey } from '@/domain/program';

import { newId, type WorkoutRow } from './db';
import { localStamp } from './food';
import { markDeleted, setMeta } from './meta';
import { loadPlan } from './sessionPlan';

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

const HOUR = 3_600_000;
const lastLogged = async (db: SQLiteDatabase, id: string) =>
  (
    await db.getFirstAsync<{ at: string | null }>(
      `SELECT MAX(created_at) AS at FROM (SELECT created_at FROM workout_set WHERE workout_id = ? UNION ALL SELECT created_at FROM cardio WHERE workout_id = ?)`,
      id,
      id,
    )
  )?.at ?? null;

/**
 * Pressing Start: the clock runs from now, before anything is logged. A session already under way is
 * resumed. Others left open are tidied up: closed at their last set, or dropped if nothing was logged.
 */
export async function startWorkout(db: SQLiteDatabase, key: SessionKey, week: number, now = new Date()): Promise<WorkoutRow> {
  const open = await db.getAllAsync<WorkoutRow>('SELECT * FROM workout WHERE finished_at IS NULL ORDER BY started_at DESC');
  let mine: WorkoutRow | null = null;
  for (const w of open) {
    const last = await lastLogged(db, w.id);
    const idle = now.getTime() - new Date(last ?? w.started_at).getTime();
    if (w.session_key === key && !mine && idle < 3 * HOUR) mine = w;
    else if (!last) await deleteWorkout(db, w.id);
    else if (idle >= 3 * HOUR) await finishWorkout(db, w.id, now);
  }
  if (mine) return mine;
  const row: WorkoutRow = { id: newId(), session_key: key, block_week: week, started_at: localStamp(now), finished_at: null, notes: null };
  await db.runAsync('INSERT INTO workout (id, session_key, block_week, started_at) VALUES (?, ?, ?, ?)', row.id, key, week, row.started_at);
  // Exercises swapped in the preview stay swapped for this session.
  const plan = await loadPlan(db, key);
  for (const i of SESSIONS[key].slots.keys()) if (plan.names[i]) await setMeta(db, `swap:${row.id}:${i}`, plan.names[i]);
  return row;
}

/**
 * Close a session. Finished an hour or more after the last thing logged? The button was forgotten: it ended
 * with that last log, so its duration stays real.
 */
export async function finishWorkout(db: SQLiteDatabase, id: string, now = new Date()) {
  const last = await lastLogged(db, id);
  const stale = last && now.getTime() - new Date(last).getTime() > HOUR;
  await db.runAsync('UPDATE workout SET finished_at = ? WHERE id = ?', stale ? last : localStamp(now), id);
}

export const minutesBetween = (a: string, b: string) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 60_000));

/** Correct when a session started and ended ("HH:MM"). Past midnight counts as the next day. False when it can't be right. */
export async function setWorkoutTimes(db: SQLiteDatabase, w: WorkoutRow, start: string, end: string) {
  const day = w.started_at.slice(0, 10);
  const from = `${day}T${start}:00`;
  const to = `${end < start ? addDays(day, 1) : day}T${end}:00`;
  if (start === end || minutesBetween(from, to) > 6 * 60) return false;
  await db.runAsync('UPDATE workout SET started_at = ?, finished_at = ? WHERE id = ?', from, to, w.id);
  return true;
}
