import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';

import { API_URL, request } from './api';
import { CLIENT_ID } from './db';
import { markDeleted } from './meta';
import { apiToken } from './profile';

// Photos of the gym's machines. Each belongs to an exercise and to one of its machines ('' = the usual
// one), so two hack squats keep two pictures. Kept on the phone and copied to the server.

export type MachinePhoto = { id: number; exercise: string; machine: string; uri: string; created_at: string };

let version = 0;
const listeners = new Set<() => void>();
/** Photos or the machine in use changed: thumbnails re-read theirs. */
export function notifyPhotos() {
  version++;
  listeners.forEach((l) => l());
}
export const usePhotosVersion = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => version,
  );

function photosDir() {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create();
  return dir;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function latestPhoto(db: SQLiteDatabase, exercise: string, machine: string) {
  const row = await db.getFirstAsync<{ uri: string }>(
    'SELECT uri FROM exercise_photo WHERE exercise = ? AND machine = ? ORDER BY created_at DESC LIMIT 1',
    exercise,
    machine,
  );
  return row?.uri ?? null;
}

/** Every photo of an exercise, newest first. */
export async function photosFor(db: SQLiteDatabase, exercise: string) {
  return db.getAllAsync<MachinePhoto>('SELECT id, exercise, machine, uri, created_at FROM exercise_photo WHERE exercise = ? ORDER BY created_at DESC', exercise);
}

/** Camera or gallery. Returns a copy kept in the app's files, or null if cancelled / not allowed. */
export async function capturePhoto(exercise: string, from: 'camera' | 'gallery') {
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return null;
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
  const res = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets?.[0]) return null;
  const dest = new File(photosDir(), `${slug(exercise)}-${Date.now()}.jpg`);
  await new File(res.assets[0].uri).copy(dest);
  return dest.uri;
}

export async function addPhoto(db: SQLiteDatabase, exercise: string, machine: string, uri: string) {
  await db.runAsync('INSERT INTO exercise_photo (exercise, machine, uri, created_at) VALUES (?, ?, ?, ?)', exercise, machine, uri, new Date().toISOString());
  notifyPhotos();
}

/** This picture is of another machine. */
export async function movePhoto(db: SQLiteDatabase, id: number, machine: string) {
  await db.runAsync('UPDATE exercise_photo SET machine = ?, synced = 0 WHERE id = ?', machine, id);
  notifyPhotos();
}

export async function deletePhoto(db: SQLiteDatabase, id: number) {
  const row = await db.getFirstAsync<{ c: string; uri: string }>(`SELECT ${CLIENT_ID} AS c, uri FROM exercise_photo WHERE id = ?`, id);
  if (!row) return;
  await db.runAsync('DELETE FROM exercise_photo WHERE id = ?', id);
  await markDeleted(db, 'photo_deleted', [row.c]);
  discardFile(row.uri);
  notifyPhotos();
}

/** A photo taken and then not saved. */
export function discardFile(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    // Already gone.
  }
}

/** After a reinstall: fetch the photos the server has and this phone doesn't. Returns how many came back. */
export async function downloadPhotos(db: SQLiteDatabase) {
  const remote = await request<{ client_id: string; exercise: string; machine?: string; file: string; created_at: string }[]>('/v1/photos');
  const have = new Set((await db.getAllAsync<{ c: string }>(`SELECT ${CLIENT_ID} AS c FROM exercise_photo`)).map((r) => r.c));
  let n = 0;
  for (const p of remote.filter((p) => !have.has(p.client_id))) {
    const dest = new File(photosDir(), `restored-${p.file}`);
    if (dest.exists) dest.delete();
    const f = await File.downloadFileAsync(`${API_URL}/v1/photos/${encodeURIComponent(p.file)}`, dest, { headers: { Authorization: `Bearer ${apiToken()}` } });
    await db.runAsync(
      'INSERT INTO exercise_photo (client_id, exercise, machine, uri, created_at, synced) VALUES (?, ?, ?, ?, ?, 1)',
      p.client_id, p.exercise, p.machine ?? '', f.uri, p.created_at,
    );
    n++;
  }
  return n;
}
