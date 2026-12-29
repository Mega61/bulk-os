import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { GEAR, gearList, toggleGear } from '@/domain/gear';
import type { SetKind } from '@/domain/plan';
import { showKg, stepFor, toKg, type Unit } from '@/domain/units';
import type { SetRow } from '@/store/db';
import { machinesFor } from '@/store/machines';

import { Button, Chip, RirPicker, Stepper } from './kit';
import { Sheet } from './Sheet';
import { S, T } from './theme';

export type SetEdit = { weight_kg: number; reps: number; rir: number | null; unit: Unit; weight_in: number; machine?: string; kind?: SetKind; gear?: string };

/** Fix a logged set: weight, unit, reps, RIR, or delete it. Mount with key={set.id}. */
export function SetEditSheet({
  set,
  onSave,
  onDelete,
  onClose,
}: {
  set: SetRow;
  onSave: (e: SetEdit) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [unit, setUnit] = useState<Unit>(set.unit ?? 'kg');
  const [weight, setWeight] = useState(String(set.unit === 'lb' && set.weight_in != null ? set.weight_in : showKg(set.weight_kg, set.unit ?? 'kg')));
  const [reps, setReps] = useState(String(set.reps));
  const [rir, setRir] = useState<number | null>(set.rir);
  const [kind, setKind] = useState<SetKind>(set.kind ?? 'work');
  const [gear, setGear] = useState(set.gear ?? '');
  const db = useSQLiteContext();
  const [machine, setMachine] = useState(set.machine ?? '');
  const [machines, setMachines] = useState<string[]>([]);
  useEffect(() => {
    machinesFor(db, set.exercise).then(setMachines);
  }, [db, set.exercise]);

  const w = parseFloat(weight.replace(',', '.'));
  const r = parseInt(reps, 10);
  const valid = !Number.isNaN(w) && !Number.isNaN(r) && r > 0;
  const step = stepFor(Number.isNaN(w) ? 0 : w, unit);

  return (
    <Sheet onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled">
          <Text style={T.title} numberOfLines={1}>
            {set.exercise}
          </Text>
          <Text style={[T.label, { marginTop: 2 }]}>Set {set.set_index + 1}</Text>
          <View style={styles.entry}>
            <Stepper
              label={unit}
              // Switching the unit keeps the number: you typed what the plates say.
              onLabelPress={() => setUnit(unit === 'kg' ? 'lb' : 'kg')}
              value={weight}
              onChange={setWeight}
              onStep={(d) => setWeight(String(Math.max(0, Math.round(((Number.isNaN(w) ? 0 : w) + d * step) * 10) / 10)))}
              keyboard="decimal-pad"
            />
            <Stepper label="reps" value={reps} onChange={setReps} onStep={(d) => setReps(String(Math.max(1, (Number.isNaN(r) ? 1 : r) + d)))} keyboard="number-pad" />
          </View>
          <View style={{ marginTop: S.md }}>
            <RirPicker value={rir} onChange={setRir} compact />
          </View>
          <View style={styles.machines}>
            <Chip label="Warm-up" selected={kind === 'warmup'} onPress={() => setKind(kind === 'warmup' ? 'work' : 'warmup')} />
            {GEAR.map((g) => (
              <Chip key={g.key} label={g.label} selected={gearList(gear).includes(g.key)} onPress={() => setGear(toggleGear(gear, g.key))} />
            ))}
          </View>
          {machines.length ? (
            <View style={styles.machines}>
              {['', ...machines].map((m) => (
                <Chip key={m || 'usual'} label={m || 'Usual'} selected={m === machine} onPress={() => setMachine(m)} />
              ))}
            </View>
          ) : null}
          <Button
            label="Save"
            icon="check-bold"
            size="lg"
            disabled={!valid}
            style={{ marginTop: S.xl }}
            onPress={() => onSave({ weight_kg: Math.round(toKg(w, unit) * 100) / 100, reps: r, rir, unit, weight_in: w, machine, kind, gear })}
          />
          <Button label="Delete set" kind="outline" size="lg" icon="delete-outline" style={{ marginTop: S.sm }} onPress={onDelete} />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  machines: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
  entry: { flexDirection: 'row', gap: S.md, marginTop: S.lg },
});
