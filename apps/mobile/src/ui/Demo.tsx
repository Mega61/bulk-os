import { Image, type ImageStyle } from 'expo-image';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { DEMOS } from '@/domain/demos';
import { currentMachine } from '@/store/machines';
import { latestPhoto, usePhotosVersion } from '@/store/photos';

import { Icon } from './kit';
import { C, R } from './theme';

/** Two-frame flipbook of the movement (start ↔ end). Static first frame when `still`. */
export function Demo({ exercise, still, style }: { exercise: string; still?: boolean; style?: StyleProp<ViewStyle> }) {
  const demo = DEMOS[exercise];
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (still || !demo || demo.frames.length < 2) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % demo.frames.length), 1100);
    return () => clearInterval(id);
  }, [still, demo]);
  if (!demo) return null;
  return (
    <View style={[styles.box, style]}>
      <Image source={demo.frames[still ? 0 : frame % demo.frames.length]} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
    </View>
  );
}

export const hasDemo = (exercise: string) => !!DEMOS[exercise];

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: R.md, backgroundColor: C.surface2 },
});

/** Your photo of the machine in use, else the demo's first frame. Follows machine and photo changes. */
export function ExerciseThumb({ exercise, size = 56, style }: { exercise: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const db = useSQLiteContext();
  const version = usePhotosVersion();
  const [photo, setPhoto] = useState<{ for: string; uri: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    currentMachine(db, exercise)
      .then((m) => latestPhoto(db, exercise, m))
      .then((uri) => live && setPhoto({ for: exercise, uri }));
    return () => {
      live = false;
    };
  }, [db, exercise, version]);
  const box = [styles.box, { width: size, height: size, borderRadius: R.sm }, style];
  const uri = photo?.for === exercise ? photo.uri : null;
  if (uri) return <Image source={{ uri }} style={box as StyleProp<ImageStyle>} contentFit="cover" />;
  if (DEMOS[exercise]) return <Demo key={exercise} exercise={exercise} still style={box} />;
  return (
    <View style={[box, { alignItems: 'center', justifyContent: 'center' }]}>
      <Icon name="dumbbell" color={C.faint} size={size / 2.4} />
    </View>
  );
}
