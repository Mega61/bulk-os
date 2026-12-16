import type { SQLiteDatabase } from 'expo-sqlite';

import { getMeta, setMeta } from './meta';

// Gyms have several machines for one exercise (two hack squats, different strength curves), so loads
// are tracked per machine. '' is the usual machine, which also owns history from before machines existed.

export async function currentMachine(db: SQLiteDatabase, exercise: string) {
  return (await getMeta(db, `machine:${exercise}`)) ?? '';
}

export async function setCurrentMachine(db: SQLiteDatabase, exercise: string, machine: string) {
  await setMeta(db, `machine:${exercise}`, machine);
}

export async function machinesFor(db: SQLiteDatabase, exercise: string): Promise<string[]> {
  return JSON.parse((await getMeta(db, `machines:${exercise}`)) ?? '[]');
}

export async function addMachine(db: SQLiteDatabase, exercise: string, name: string) {
  const list = await machinesFor(db, exercise);
  const clean = name.trim();
  if (clean && !list.includes(clean)) await setMeta(db, `machines:${exercise}`, JSON.stringify([...list, clean]));
  await setCurrentMachine(db, exercise, clean);
}
