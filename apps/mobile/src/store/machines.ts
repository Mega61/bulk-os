import type { SQLiteDatabase } from 'expo-sqlite';

import { inTx } from './db';
import { getMeta, setMeta } from './meta';
import { notifyPhotos } from './photos';

// Gyms have several machines for one exercise (two hack squats, different strength curves), so loads and
// photos are kept per machine. '' is the usual machine, which also owns history from before machines existed.

export async function currentMachine(db: SQLiteDatabase, exercise: string) {
  return (await getMeta(db, `machine:${exercise}`)) ?? '';
}

export async function setCurrentMachine(db: SQLiteDatabase, exercise: string, machine: string) {
  await setMeta(db, `machine:${exercise}`, machine);
  notifyPhotos();
}

/**
 * Named machines for an exercise: the ones added here plus any found on logged sets or photos, so the
 * list survives a reinstall without its own sync.
 */
export async function machinesFor(db: SQLiteDatabase, exercise: string): Promise<string[]> {
  const added: string[] = JSON.parse((await getMeta(db, `machines:${exercise}`)) ?? '[]');
  const used = await db.getAllAsync<{ machine: string }>(
    `SELECT DISTINCT machine FROM (
       SELECT machine FROM workout_set WHERE exercise = ? UNION SELECT machine FROM exercise_photo WHERE exercise = ?
     ) WHERE machine != '' ORDER BY machine`,
    exercise,
    exercise,
  );
  return [...new Set([...added, ...used.map((u) => u.machine)])];
}

/** Returns the name actually stored: an existing machine typed in another case is the same machine. */
export async function addMachine(db: SQLiteDatabase, exercise: string, name: string) {
  const clean = name.trim().slice(0, 60);
  const list = await machinesFor(db, exercise);
  const same = list.find((m) => m.toLowerCase() === clean.toLowerCase());
  if (!clean || same) return same ?? '';
  await setMeta(db, `machines:${exercise}`, JSON.stringify([...list, clean]));
  return clean;
}

/** Rename a machine everywhere: its sets, photos and the current pick. Renaming onto another one merges them. */
export async function renameMachine(db: SQLiteDatabase, exercise: string, from: string, to: string) {
  const clean = to.trim().slice(0, 60);
  if (!from || !clean || clean === from) return from;
  const list = await machinesFor(db, exercise);
  const target = list.find((m) => m !== from && m.toLowerCase() === clean.toLowerCase()) ?? clean;
  await inTx(db, async () => {
    await db.runAsync('UPDATE workout_set SET machine = ? WHERE exercise = ? AND machine = ?', target, exercise, from);
    await db.runAsync('UPDATE exercise_photo SET machine = ?, synced = 0 WHERE exercise = ? AND machine = ?', target, exercise, from);
    await setMeta(db, `machines:${exercise}`, JSON.stringify([...new Set(list.map((m) => (m === from ? target : m)))]));
    const count = await getMeta(db, `count:${exercise}:${from}`);
    if (count && !(await getMeta(db, `count:${exercise}:${target}`))) await setMeta(db, `count:${exercise}:${target}`, count);
    if ((await currentMachine(db, exercise)) === from) await setMeta(db, `machine:${exercise}`, target);
  });
  notifyPhotos();
  return target;
}
