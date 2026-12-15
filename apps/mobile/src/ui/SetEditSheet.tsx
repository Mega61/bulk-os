import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { showKg, stepFor, toKg, type Unit } from '@/domain/units';
import type { SetRow } from '@/store/db';

import { Button, RirPicker, Stepper } from './kit';
import { C, S, T } from './theme';

export type SetEdit = { weight_kg: number; reps: number; rir: number | null; unit: Unit; weight_in: number };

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

  const w = parseFloat(weight.replace(',', '.'));
  const r = parseInt(reps, 10);
  const valid = !Number.isNaN(w) && !Number.isNaN(r) && r > 0;
  const step = stepFor(Number.isNaN(w) ? 0 : w, unit);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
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
          <Button
            label="Save"
            icon="check-bold"
            size="lg"
            disabled={!valid}
            style={{ marginTop: S.xl }}
            onPress={() => onSave({ weight_kg: Math.round(toKg(w, unit) * 100) / 100, reps: r, rir, unit, weight_in: w })}
          />
          <Button label="Delete set" kind="outline" size="lg" icon="delete-outline" style={{ marginTop: S.sm }} onPress={onDelete} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000A6', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 48 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
  entry: { flexDirection: 'row', gap: S.md, marginTop: S.lg },
});
