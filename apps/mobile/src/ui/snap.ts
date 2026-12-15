import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

/** Take a photo and keep a copy under documents/<folder>. Null when cancelled or not allowed. */
export async function snap(folder: string) {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5 });
  if (res.canceled || !res.assets?.[0]) return null;
  const dir = new Directory(Paths.document, folder);
  if (!dir.exists) dir.create();
  const dest = new File(dir, `${Date.now()}.jpg`);
  await new File(res.assets[0].uri).copy(dest);
  return dest.uri;
}
