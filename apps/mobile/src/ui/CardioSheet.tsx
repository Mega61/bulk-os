import * as Haptics from 'expo-haptics';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CARDIO, FIELD, fieldDefault, fieldUnit, showField, storeField, whenNote, whenOf, type CardioField, type CardioKind, type CardioPlan, type CardioWhen, type DistUnit } from '@/domain/cardio';
import type { CardioRow } from '@/store/db';
import { saveDistUnit, useDistUnit } from '@/store/distUnit';
import { getMeta, markDeleted, setMeta } from '@/store/meta';
import { rememberCardio } from '@/store/cardioPlan';

import { Button, Chip, Stepper, type IconName } from './kit';
import { C, S, T } from './theme';

type Values = Partial<Record<CardioField, string>>;
/** Stored values (km) as the fields show them. */
const shown = (v: Partial<Record<CardioField, number | string | null>>, u: DistUnit): Values =>
  Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x != null && Number.isFinite(Number(x)))
      .map(([f, x]) => [f, String(showField(f as CardioField, Number(x), u))]),
  );

function localStamp() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

/** Bottom sheet to log one cardio block. workoutId null = standalone cardio. */
export function CardioSheet({
  visible,
  workoutId,
  defaultWhen,
  editing,
  plan,
  sessionKey,
  onClose,
  onSaved,
}: {
  /** The program's block for this slot: prefills machine and minutes; switching machines is remembered per session. */
  plan?: CardioPlan;
  sessionKey?: string;
  /** Fix an already logged block instead of adding one. */
  editing?: CardioRow | null;
  visible: boolean;
  workoutId: string | null;
  /** Inside a workout: preselect before/after lifting. */
  defaultWhen?: CardioWhen;
  onClose: () => void;
  onSaved: () => void;
}) {
  const db = useSQLiteContext();
  const [kind, setKind] = useState<CardioKind>('stairmaster');
  const unit = useDistUnit();
  const [vals, setVals] = useState<Values>({}); // as typed, in the chosen unit
  const [when, setWhen] = useState<CardioWhen | undefined>(defaultWhen);

  // Last used kind and its values, so a repeat session is one tap.
  useEffect(() => {
    if (!visible) return;
    (async () => {
      if (editing) {
        const k = (editing.kind in CARDIO ? editing.kind : 'other') as CardioKind;
        setWhen(whenOf(editing.notes) ?? (editing.workout_id ? 'before' : undefined));
        setKind(k);
        setVals(shown(Object.fromEntries(CARDIO[k].fields.map((f) => [f, editing[f]])), unit));
        return;
      }
      if (plan) {
        setWhen(defaultWhen);
        setKind(plan.kind);
        setVals(shown({ minutes: plan.minutes, speed: plan.speed, incline: plan.incline, level: plan.level }, unit));
        return;
      }
      const k = ((await getMeta(db, 'cardio:kind')) as CardioKind) || 'stairmaster';
      setWhen(defaultWhen);
      setKind(k);
      const raw = await getMeta(db, `cardio:last:${k}`);
      setVals(raw ? shown(JSON.parse(raw), unit) : {});
    })();
    // Switching units converts what's typed (setUnit); it must not load the fields again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, visible, defaultWhen, editing, plan]);

  const pick = async (k: CardioKind) => {
    setKind(k);
    const raw = await getMeta(db, `cardio:last:${k}`);
    const last: Values = raw ? shown(JSON.parse(raw), unit) : {};
    // A planned block keeps its minutes whatever machine is free.
    setVals(plan ? { ...last, minutes: vals.minutes ?? String(plan.minutes) } : last);
  };

  const value = (f: CardioField) => vals[f] ?? String(fieldDefault(f, unit));
  const num = (f: CardioField) => {
    const n = parseFloat(value(f).replace(',', '.'));
    return Number.isNaN(n) ? null : n;
  };
  /** The typed value in km. Untouched fields of an old entry keep their exact number. */
  const stored = (f: CardioField) => {
    const n = num(f);
    if (n === null) return null;
    const was = editing?.[f];
    return was != null && showField(f, was, unit) === n ? was : storeField(f, n, unit);
  };
  const setUnit = (u: DistUnit) => {
    if (u === unit) return;
    const next = { ...vals };
    for (const f of ['distance_km', 'speed'] as const) {
      const n = num(f);
      if (vals[f] !== undefined && n !== null) next[f] = String(Math.round(showField(f, stored(f)!, u) * 100) / 100);
    }
    setVals(next);
    saveDistUnit(db, u);
  };
  const fields = CARDIO[kind].fields;
  const minutes = num('minutes');

  const save = async () => {
    if (!minutes || minutes <= 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    const get = (f: CardioField) => (fields.includes(f) ? stored(f) : null);
    if (editing) {
      await db.runAsync(
        'UPDATE cardio SET kind = ?, minutes = ?, speed = ?, incline = ?, level = ?, distance_km = ?, steps = ?, notes = ? WHERE id = ?',
        kind,
        minutes,
        get('speed'),
        get('incline'),
        // An old entry's level stays unless the machine changed.
        kind === editing.kind ? editing.level : null,
        get('distance_km'),
        get('steps'),
        when ? whenNote(when) : editing.notes,
        editing.id,
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaved();
      onClose();
      return;
    }
    await db.runAsync(
      `INSERT INTO cardio (workout_id, kind, minutes, speed, incline, level, distance_km, steps, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      workoutId,
      kind,
      minutes,
      get('speed'),
      get('incline'),
      get('level'),
      get('distance_km'),
      get('steps'),
      when ? whenNote(when) : null,
      localStamp(),
    );
    if (plan && sessionKey && when) {
      const p: CardioPlan = { kind, minutes };
      for (const f of ['speed', 'incline', 'level'] as const) {
        const n = get(f);
        if (n !== null) p[f] = n;
      }
      await rememberCardio(db, sessionKey, when, p);
    }
    await setMeta(db, 'cardio:kind', kind);
    await setMeta(db, `cardio:last:${kind}`, JSON.stringify(Object.fromEntries(fields.map((f) => [f, stored(f)]))));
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
            <Text style={T.title}>{editing ? 'Edit cardio' : 'Log cardio'}</Text>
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
            {fields.includes('distance_km') ? (
              <View style={styles.kinds}>
                <Chip label="km" selected={unit === 'km'} onPress={() => setUnit('km')} />
                <Chip label="miles" selected={unit === 'mi'} onPress={() => setUnit('mi')} />
              </View>
            ) : null}
            <View style={{ gap: S.md, marginTop: S.lg }}>
              {fields.map((f) => (
                <View key={f} style={{ gap: 4 }}>
                  <Text style={T.label}>{FIELD[f].label}</Text>
                  <Stepper
                    label={fieldUnit(f, unit)}
                    value={value(f)}
                    keyboard={FIELD[f].keyboard}
                    onChange={(v) => setVals({ ...vals, [f]: v })}
                    onStep={(d) => {
                      const n = num(f) ?? fieldDefault(f, unit);
                      const next = Math.max(0, Math.round((n + d * FIELD[f].step) * 10) / 10);
                      setVals({ ...vals, [f]: String(next) });
                    }}
                  />
                </View>
              ))}
            </View>
            <Button label={editing ? 'Save changes' : `Save ${CARDIO[kind].name.toLowerCase()}`} icon="check-bold" size="lg" style={{ marginTop: S.xl }} onPress={save} />
            {editing ? (
              <Button
                label="Delete cardio"
                kind="outline"
                size="lg"
                icon="delete-outline"
                style={{ marginTop: S.sm }}
                onPress={async () => {
                  await db.runAsync('DELETE FROM cardio WHERE id = ?', editing.id);
                  // The server keys cardio by id + created_at; tell it on the next sync.
                  await markDeleted(db, 'cardio_deleted', [editing.client_id ?? `${editing.id}:${editing.created_at}`]);
                  onSaved();
                  onClose();
                }}
              />
            ) : (
              <Button label="Cancel" kind="outline" size="lg" style={{ marginTop: S.sm }} onPress={onClose} />
            )}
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
