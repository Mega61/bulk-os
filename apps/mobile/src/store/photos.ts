import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import type { SQLiteDatabase } from 'expo-sqlite';

// Photos of the machines at Juan's gym, one or more per exercise. Stored on the phone;
// server upload comes later.

function photosDir() {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create();
  return dir;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export async function latestPhoto(db: SQLiteDatabase, exercise: string) {
  const row = await db.getFirstAsync<{ uri: string }>(
    'SELECT uri FROM exercise_photo WHERE exercise = ? ORDER BY created_at DESC LIMIT 1',
    exercise,
  );
  return row?.uri ?? null;
}

/** Opens the camera; returns the saved photo uri, or null if cancelled / not allowed. */
export async function takeExercisePhoto(db: SQLiteDatabase, exercise: string) {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
  if (res.canceled || !res.assets?.[0]) return null;
  const dest = new File(photosDir(), `${slug(exercise)}-${Date.now()}.jpg`);
  await new File(res.assets[0].uri).copy(dest);
  await db.runAsync(
    'INSERT INTO exercise_photo (exercise, uri, created_at) VALUES (?, ?, ?)',
    exercise,
    dest.uri,
    new Date().toISOString(),
  );
  return dest.uri;
}
