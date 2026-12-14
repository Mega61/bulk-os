import type { SQLiteDatabase } from 'expo-sqlite';

import type { Unit } from '@/domain/units';

export async function loadUnits(db: SQLiteDatabase): Promise<Record<string, Unit>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key LIKE 'unit:%'");
  return Object.fromEntries(rows.map((r) => [r.key.slice(5), r.value as Unit]));
}

export async function saveUnit(db: SQLiteDatabase, exercise: string, u: Unit) {
  await db.runAsync(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    `unit:${exercise}`,
    u,
  );
}
