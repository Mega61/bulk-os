import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DEMOS } from '@/domain/demos';
import { COUNT, COUNT_MODES, countMode, type CountMode } from '@/domain/loads';

import type { Unit } from '@/domain/units';
import { loadCountMode, saveCountMode } from '@/store/gear';

import { Demo, ExerciseThumb } from './Demo';
import { Button, Chip, UnitSwitch } from './kit';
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
  onCount,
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
  onCount?: () => void; // the way of counting changed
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

          <CountSection key={`${name}|${machine}`} exercise={name} machine={machine} onChange={onCount} />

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

/** Which number to type for the weight. Counting it the same way every time is what matters. */
function CountSection({ exercise, machine, onChange }: { exercise: string; machine: string; onChange?: () => void }) {
  const db = useSQLiteContext();
  const [mode, setMode] = useState<CountMode>(countMode(exercise));
  useEffect(() => {
    loadCountMode(db, exercise, machine).then(setMode);
  }, [db, exercise, machine]);
  return (
    <View style={{ marginTop: S.lg }}>
      <Text style={T.bodyStrong}>What to count</Text>
      <Text style={[T.body, { color: C.muted, marginTop: 2 }]}>{COUNT[mode].help}</Text>
      <View style={styles.count}>
        {COUNT_MODES.map((m) => (
          <Chip
            key={m}
            label={COUNT[m].label}
            selected={m === mode}
            onPress={async () => {
              setMode(m);
              await saveCountMode(db, exercise, machine, m);
              onChange?.();
            }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  count: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.sm },
  demo: { width: '100%', aspectRatio: 4 / 3, marginTop: S.md },
  cue: { flexDirection: 'row', gap: S.sm, alignItems: 'flex-start' },
  cueNum: { width: 18, color: C.faint },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.lg, minHeight: 56 },
  alts: { gap: S.sm, marginTop: S.sm },
  alt: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.sm, paddingRight: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
});
