import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DEMOS } from '@/domain/demos';

import type { Unit } from '@/domain/units';

import { Demo, ExerciseThumb } from './Demo';
import { Button, UnitSwitch } from './kit';
import { MachineSection } from './MachineSection';
import { Sheet } from './Sheet';
import { C, R, S, T } from './theme';

/** Everything secondary about one exercise, out of the way of logging: unit, machine, photo, swap. */
export function ExerciseSheet({
  name,
  visible,
  unit,
  alternatives,
  swapLocked,
  machine,
  onMachine,
  onUnit,
  onSwap,
  onClose,
}: {
  name: string;
  visible: boolean;
  unit: Unit;
  alternatives: string[];
  swapLocked?: boolean;
  machine: string;
  onMachine: (m: string) => void;
  onUnit: (u: Unit) => void;
  onSwap: (n: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
          <ScrollView keyboardShouldPersistTaps="handled">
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

          <MachineSection key={name} exercise={name} value={machine} unit={unit} onChange={onMachine} />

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
    </Sheet>
  );
}

const styles = StyleSheet.create({
  demo: { width: '100%', aspectRatio: 4 / 3, marginTop: S.md },
  cue: { flexDirection: 'row', gap: S.sm, alignItems: 'flex-start' },
  cueNum: { width: 18, color: C.faint },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.lg, minHeight: 56 },
  alts: { gap: S.sm, marginTop: S.sm },
  alt: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.sm, paddingRight: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
});
