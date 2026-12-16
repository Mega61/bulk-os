import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

async function keep(uri: string, folder: string) {
  const dir = new Directory(Paths.document, folder);
  if (!dir.exists) dir.create();
  const dest = new File(dir, `${Date.now()}.jpg`);
  await new File(uri).copy(dest);
  return dest.uri;
}

/** Take a photo and keep a copy under documents/<folder>. Null when cancelled or not allowed. */
export async function snap(folder: string) {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5 });
  if (res.canceled || !res.assets?.[0]) return null;
  return keep(res.assets[0].uri, folder);
}

/** EXIF "2026:12:16 13:05:22" (phone local time) → Date. */
function exifDate(exif: Record<string, unknown> | null | undefined) {
  const raw = exif?.DateTimeOriginal ?? exif?.DateTime;
  const m = typeof raw === 'string' ? raw.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/) : null;
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const date = new Date(y, mo - 1, d, h, mi, s);
  return Number.isNaN(date.getTime()) || date > new Date() ? null : date;
}

/** Pick a photo from the gallery (Android photo picker, no permission). Keeps a copy and when it was taken. */
export async function pickPhoto(folder: string) {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5, exif: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  return { uri: await keep(a.uri, folder), takenAt: exifDate(a.exif) };
}
