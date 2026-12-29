import type { SQLiteDatabase } from 'expo-sqlite';

export async function getMeta(db: SQLiteDatabase, key: string) {
  return (await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key))?.value ?? null;
}
export async function setMeta(db: SQLiteDatabase, key: string, value: string) {
  await db.runAsync('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

/** Rows deleted here that the server still has. Sent with the next sync, then forgotten. */
export type DeletedKey = 'workout_deleted' | 'cardio_deleted' | 'meal_deleted' | 'food_deleted' | 'usual_deleted' | 'photo_deleted' | 'weight_deleted';

export async function deletedIds(db: SQLiteDatabase, key: DeletedKey): Promise<string[]> {
  return JSON.parse((await getMeta(db, key)) ?? '[]');
}
export async function markDeleted(db: SQLiteDatabase, key: DeletedKey, ids: string[]) {
  if (ids.length) await setMeta(db, key, JSON.stringify([...(await deletedIds(db, key)), ...ids]));
}
/** Forget only what was sent: something may have been deleted while the request was on its way. */
export async function forgetDeleted(db: SQLiteDatabase, key: DeletedKey, sent: string[]) {
  if (!sent.length) return;
  const done = new Set(sent);
  await setMeta(db, key, JSON.stringify((await deletedIds(db, key)).filter((id) => !done.has(id))));
}
