import type { SQLiteDatabase } from 'expo-sqlite';

import type { Unit } from '@/domain/units';

export async function loadUnits(db: SQLiteDatabase): Promise<Record<string, Unit>> {
  // Not chosen on this phone (a reinstall): the unit of the last set logged, so lb plates don't turn into kg.
  const used = await db.getAllAsync<{ exercise: string; unit: Unit }>(
    'SELECT exercise, unit FROM workout_set WHERE id IN (SELECT MAX(id) FROM workout_set WHERE weight_kg > 0 GROUP BY exercise)',
  );
  const rows = await db.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key LIKE 'unit:%'");
  return { ...Object.fromEntries(used.map((u) => [u.exercise, u.unit])), ...Object.fromEntries(rows.map((r) => [r.key.slice(5), r.value as Unit])) };
}

export async function saveUnit(db: SQLiteDatabase, exercise: string, u: Unit) {
  await db.runAsync(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    `unit:${exercise}`,
    u,
  );
}
