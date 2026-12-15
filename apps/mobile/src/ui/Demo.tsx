import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { DEMOS } from '@/domain/demos';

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
      <Image source={demo.frames[still ? 0 : frame]} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
    </View>
  );
}

export const hasDemo = (exercise: string) => !!DEMOS[exercise];

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: R.md, backgroundColor: C.surface2 },
});
