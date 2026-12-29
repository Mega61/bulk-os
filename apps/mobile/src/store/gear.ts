import type { SQLiteDatabase } from 'expo-sqlite';

import { countMode, COUNT_MODES, type CountMode } from '@/domain/loads';

import { getMeta, setMeta } from './meta';

/** What's worn for an exercise: stays on until it's tapped off. */
export const currentGear = async (db: SQLiteDatabase, exercise: string) => (await getMeta(db, `gear:${exercise}`)) ?? '';
export const setCurrentGear = (db: SQLiteDatabase, exercise: string, gear: string) => setMeta(db, `gear:${exercise}`, gear);

/** How the weight is counted on this machine: the person's choice, else the usual for the exercise. */
export async function loadCountMode(db: SQLiteDatabase, exercise: string, machine: string): Promise<CountMode> {
  const v = (await getMeta(db, `count:${exercise}:${machine}`)) as CountMode | null;
  return v && COUNT_MODES.includes(v) ? v : countMode(exercise);
}
export const saveCountMode = (db: SQLiteDatabase, exercise: string, machine: string, mode: CountMode) => setMeta(db, `count:${exercise}:${machine}`, mode);

/** Warm-ups left out of one exercise in one workout. */
export const warmupSkipped = async (db: SQLiteDatabase, workoutId: string, slot: number) => (await getMeta(db, `skipwarm:${workoutId}:${slot}`)) === '1';
export const skipWarmup = (db: SQLiteDatabase, workoutId: string, slot: number, skip: boolean) => setMeta(db, `skipwarm:${workoutId}:${slot}`, skip ? '1' : '0');
