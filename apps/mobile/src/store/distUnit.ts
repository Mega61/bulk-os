import type { SQLiteDatabase } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';

import type { DistUnit } from '@/domain/cardio';

import { getMeta, setMeta } from './meta';

// km or miles for cardio, one choice per phone.
let unit: DistUnit = 'km';
const listeners = new Set<() => void>();
const apply = (u: DistUnit) => {
  unit = u;
  listeners.forEach((l) => l());
};

export async function initDistUnit(db: SQLiteDatabase) {
  apply((await getMeta(db, 'dist_unit')) === 'mi' ? 'mi' : 'km');
}
export async function saveDistUnit(db: SQLiteDatabase, u: DistUnit) {
  apply(u);
  await setMeta(db, 'dist_unit', u);
}
export const useDistUnit = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => unit,
  );
