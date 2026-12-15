import { Image } from 'expo-image';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DEMOS } from '@/domain/demos';

import type { Unit } from '@/domain/units';

import { Demo, ExerciseThumb } from './Demo';
import { Button, UnitSwitch } from './kit';
import { C, R, S, T } from './theme';

/** Everything secondary about one exercise, out of the way of logging: unit, photo, swap. */
export function ExerciseSheet({
  name,
  visible,
  unit,
  photo,
  alternatives,
  swapLocked,
  onUnit,
  onPhoto,
  onSwap,
  onClose,
}: {
  name: string;
  visible: boolean;
  unit: Unit;
  photo: string | null;
  alternatives: string[];
  swapLocked?: boolean;
  onUnit: (u: Unit) => void;
  onPhoto: () => void;
  onSwap: (n: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
          <ScrollView>
          <Text style={T.title} numberOfLines={2}>
            {name}
          </Text>
          {DEMOS[name] ? (
            <>
              <Demo key={name} exercise={name} style={styles.demo} />
              <View style={{ gap: 6, marginTop: S.md }}>
                {DEMOS[name].cues.map((c, i) => (
                  <View key={i} style={styles.cue}>
                    <Text style={[T.label, styles.cueNum]}>{i + 1}</Text>
                    <Text style={[T.body, { flex: 1 }]}>{c}</Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}

          <View style={styles.row}>
            <Text style={T.bodyStrong}>Weight unit</Text>
            <UnitSwitch value={unit} onChange={onUnit} />
          </View>

          <View style={styles.row}>
            {photo ? <Image source={{ uri: photo }} style={styles.thumb} contentFit="cover" /> : <Text style={T.bodyStrong}>Machine photo</Text>}
            <Button kind="tonal" icon="camera-outline" label={photo ? 'Retake' : 'Take photo'} onPress={onPhoto} />
          </View>

          <Text style={[T.bodyStrong, { marginTop: S.lg }]}>Swap exercise</Text>
          {swapLocked ? (
            <Text style={[T.caption, { marginTop: 4 }]}>Locked once a set is logged.</Text>
          ) : (
            <View style={styles.alts}>
              {alternatives.map((a) => (
                <Pressable key={a} style={styles.alt} onPress={() => onSwap(a)} android_ripple={{ color: C.lineSoft }} accessibilityLabel={`Swap to ${a}`}>
                  <ExerciseThumb exercise={a} size={72} />
                  <Text style={[T.bodyStrong, { flex: 1 }]} numberOfLines={2}>
                    {a}
                  </Text>
                  <Text style={[T.label, { color: C.text }]}>Swap</Text>
                </Pressable>
              ))}
            </View>
          )}

          <Button label="Done" kind="outline" size="lg" style={{ marginTop: S.xl }} onPress={onClose} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000A6', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 48, maxHeight: '92%' },
  demo: { width: '100%', aspectRatio: 4 / 3, marginTop: S.md },
  cue: { flexDirection: 'row', gap: S.sm, alignItems: 'flex-start' },
  cueNum: { width: 18, color: C.faint },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.lg, minHeight: 56 },
  thumb: { width: 96, height: 64, borderRadius: R.md },
  alts: { gap: S.sm, marginTop: S.sm },
  alt: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.sm, paddingRight: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
});
