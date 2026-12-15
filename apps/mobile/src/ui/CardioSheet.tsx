import * as Haptics from 'expo-haptics';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CARDIO, FIELD, whenNote, type CardioField, type CardioKind, type CardioWhen } from '@/domain/cardio';
import { getMeta, setMeta } from '@/store/api';

import { Button, Chip, Stepper, type IconName } from './kit';
import { C, S, T } from './theme';

type Values = Partial<Record<CardioField, string>>;

function localStamp() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

/** Bottom sheet to log one cardio block. workoutId null = standalone cardio. */
export function CardioSheet({
  visible,
  workoutId,
  defaultWhen,
  onClose,
  onSaved,
}: {
  visible: boolean;
  workoutId: string | null;
  /** Inside a workout: preselect before/after lifting. */
  defaultWhen?: CardioWhen;
  onClose: () => void;
  onSaved: () => void;
}) {
  const db = useSQLiteContext();
  const [kind, setKind] = useState<CardioKind>('stairmaster');
  const [vals, setVals] = useState<Values>({});
  const [when, setWhen] = useState<CardioWhen | undefined>(defaultWhen);

  // Last used kind and its values, so a repeat session is one tap.
  useEffect(() => {
    if (!visible) return;
    (async () => {
      const k = ((await getMeta(db, 'cardio:kind')) as CardioKind) || 'stairmaster';
      setWhen(defaultWhen);
      setKind(k);
      const raw = await getMeta(db, `cardio:last:${k}`);
      setVals(raw ? JSON.parse(raw) : {});
    })();
  }, [db, visible, defaultWhen]);

  const pick = async (k: CardioKind) => {
    setKind(k);
    const raw = await getMeta(db, `cardio:last:${k}`);
    setVals(raw ? JSON.parse(raw) : {});
  };

  const value = (f: CardioField) => vals[f] ?? String(FIELD[f].def);
  const num = (f: CardioField) => {
    const n = parseFloat(value(f).replace(',', '.'));
    return Number.isNaN(n) ? null : n;
  };
  const fields = CARDIO[kind].fields;
  const minutes = num('minutes');

  const save = async () => {
    if (!minutes || minutes <= 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    const get = (f: CardioField) => (fields.includes(f) ? num(f) : null);
    await db.runAsync(
      `INSERT INTO cardio (workout_id, kind, minutes, speed, incline, level, distance_km, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      workoutId,
      kind,
      minutes,
      get('speed'),
      get('incline'),
      get('level'),
      get('distance_km'),
      when ? whenNote(when) : null,
      localStamp(),
    );
    await setMeta(db, 'cardio:kind', kind);
    await setMeta(db, `cardio:last:${kind}`, JSON.stringify(Object.fromEntries(fields.map((f) => [f, value(f)]))));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSaved();
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={T.title}>Log cardio</Text>
            <View style={styles.kinds}>
              {(Object.keys(CARDIO) as CardioKind[]).map((k) => (
                <Chip key={k} label={CARDIO[k].name} icon={CARDIO[k].icon as IconName} selected={k === kind} onPress={() => pick(k)} />
              ))}
            </View>
            {when ? (
              <View style={styles.kinds}>
                {(['before', 'after'] as const).map((w) => (
                  <Chip key={w} label={w === 'before' ? 'Before lifting' : 'After lifting'} selected={w === when} onPress={() => setWhen(w)} />
                ))}
              </View>
            ) : null}
            <View style={{ gap: S.md, marginTop: S.lg }}>
              {fields.map((f) => (
                <View key={f} style={{ gap: 4 }}>
                  <Text style={T.label}>{FIELD[f].label}</Text>
                  <Stepper
                    label={FIELD[f].unit}
                    value={value(f)}
                    keyboard={FIELD[f].keyboard}
                    onChange={(v) => setVals({ ...vals, [f]: v })}
                    onStep={(d) => {
                      const n = num(f) ?? FIELD[f].def;
                      const next = Math.max(0, Math.round((n + d * FIELD[f].step) * 10) / 10);
                      setVals({ ...vals, [f]: String(next) });
                    }}
                  />
                </View>
              ))}
            </View>
            <Button label={`Save ${CARDIO[kind].name.toLowerCase()}`} icon="check-bold" size="lg" style={{ marginTop: S.xl }} onPress={save} />
            <Button label="Cancel" kind="outline" size="lg" style={{ marginTop: S.sm }} onPress={onClose} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000A6', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 48, maxHeight: '90%' },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
});
