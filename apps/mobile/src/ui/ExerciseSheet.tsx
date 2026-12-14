import { Image } from 'expo-image';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Unit } from '@/domain/units';

import { Button, Chip, UnitSwitch } from './kit';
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
          <Text style={T.title} numberOfLines={2}>
            {name}
          </Text>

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
                <Chip key={a} label={a} onPress={() => onSwap(a)} />
              ))}
            </View>
          )}

          <Button label="Done" kind="outline" size="lg" style={{ marginTop: S.xl }} onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000A6', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 48 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.lg, minHeight: 56 },
  thumb: { width: 96, height: 64, borderRadius: R.md },
  alts: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.sm },
});
