import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { blockWeek, restFor, suggestion, targetFor, weekRule, workingSets } from '@/domain/plan';
import { SESSIONS, type SessionKey, type Slot } from '@/domain/program';
import { newId, type SetRow, type WorkoutRow } from '@/store/db';
import { syncWorkouts } from '@/store/api';
import { lastPerformance } from '@/store/history';
import { latestPhoto, takeExercisePhoto } from '@/store/photos';
import { C, R, S, T } from '@/ui/theme';

type Last = Awaited<ReturnType<typeof lastPerformance>>;

export default function SessionScreen() {
  useKeepAwake();
  const db = useSQLiteContext();
  const { key } = useLocalSearchParams<{ key: SessionKey }>();
  const session = SESSIONS[key];
  const week = blockWeek();
  const rule = weekRule(week);

  const [workoutId, setWorkoutId] = useState<string | null>(null);
  const [sets, setSets] = useState<SetRow[]>([]);
  const [names, setNames] = useState<string[]>(() => session.slots.map((s) => s.exercise));
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);

  // Resume an unfinished workout of this session, if any.
  useEffect(() => {
    (async () => {
      const open = await db.getFirstAsync<WorkoutRow>(
        'SELECT * FROM workout WHERE session_key = ? AND finished_at IS NULL ORDER BY started_at DESC',
        key,
      );
      if (!open) return;
      setWorkoutId(open.id);
      const rows = await db.getAllAsync<SetRow>(
        'SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index',
        open.id,
      );
      setSets(rows);
      setNames((prev) => prev.map((n, i) => rows.find((r) => r.slot_index === i)?.exercise ?? n));
    })();
  }, [db, key]);

  const ensureWorkout = useCallback(async () => {
    if (workoutId) return workoutId;
    const id = newId();
    await db.runAsync(
      'INSERT INTO workout (id, session_key, block_week, started_at) VALUES (?, ?, ?, ?)',
      id,
      key,
      week,
      localStamp(),
    );
    setWorkoutId(id);
    return id;
  }, [db, key, week, workoutId]);

  const saveSet = async (slotIndex: number, weight: number, reps: number, rir: number | null) => {
    const id = await ensureWorkout();
    const setIndex = sets.filter((s) => s.slot_index === slotIndex).length;
    const res = await db.runAsync(
      `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      slotIndex,
      names[slotIndex],
      setIndex,
      weight,
      reps,
      rir,
      localStamp(),
    );
    setSets((prev) => [
      ...prev,
      {
        id: res.lastInsertRowId,
        workout_id: id,
        slot_index: slotIndex,
        exercise: names[slotIndex],
        set_index: setIndex,
        weight_kg: weight,
        reps,
        rir,
        created_at: localStamp(),
      },
    ]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const secs = restFor(session.slots[slotIndex]);
    setRest({ until: Date.now() + secs * 1000, total: secs });
  };

  const deleteSet = (row: SetRow) =>
    Alert.alert('Delete set?', `${row.weight_kg} kg × ${row.reps}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await db.runAsync('DELETE FROM workout_set WHERE id = ?', row.id);
          setSets((prev) => prev.filter((s) => s.id !== row.id));
        },
      },
    ]);

  const finish = async () => {
    if (!workoutId) return router.back();
    await db.runAsync('UPDATE workout SET finished_at = ? WHERE id = ?', localStamp(), workoutId);
    let synced = 'saved on the phone; it will sync later';
    try {
      await syncWorkouts(db);
      synced = 'synced to the server';
    } catch {}
    Alert.alert('Session saved', `${sets.length} sets logged, ${synced}. Good work.`, [{ text: 'OK', onPress: () => router.back() }]);
  };

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: `${session.name} · wk ${week}` }} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={T.small}>
          {rule.label} · compounds RIR {rule.compoundRir} · isolations RIR {rule.isolationRir}
        </Text>
        {session.slots.map((slot, i) => (
          <SlotCard
            key={i}
            index={i}
            slot={slot}
            name={names[i]}
            week={week}
            workoutId={workoutId}
            logged={sets.filter((s) => s.slot_index === i)}
            onRename={(n) => setNames((prev) => prev.map((p, j) => (j === i ? n : p)))}
            onSave={saveSet}
            onDelete={deleteSet}
          />
        ))}
        <Pressable style={styles.finish} onPress={finish}>
          <Text style={styles.finishText}>Finish session</Text>
        </Pressable>
      </ScrollView>
      {rest ? <RestBar rest={rest} onDone={() => setRest(null)} /> : null}
    </View>
  );
}

function SlotCard({
  index,
  slot,
  name,
  week,
  workoutId,
  logged,
  onRename,
  onSave,
  onDelete,
}: {
  index: number;
  slot: Slot;
  name: string;
  week: number;
  workoutId: string | null;
  logged: SetRow[];
  onRename: (n: string) => void;
  onSave: (slotIndex: number, weight: number, reps: number, rir: number | null) => Promise<void>;
  onDelete: (row: SetRow) => void;
}) {
  const db = useSQLiteContext();
  const t = targetFor(slot, week);
  const [last, setLast] = useState<Last>(undefined);
  const [weight, setWeight] = useState('');
  const [reps, setReps] = useState('');
  const [rir, setRir] = useState<number | null>(null);
  const [swapping, setSwapping] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const prefilled = useRef(false);
  const [photo, setPhoto] = useState<string | null>(null);

  useEffect(() => {
    latestPhoto(db, name).then(setPhoto);
  }, [db, name]);

  const swapTo = (n: string) => {
    prefilled.current = false;
    onRename(n);
    setSwapping(false);
  };

  useEffect(() => {
    (async () => {
      const l = await lastPerformance(db, name, workoutId ?? undefined);
      setLast(l);
      if (!prefilled.current && l && l.sets.length) {
        const top = Math.max(...workingSets(l.sets).map((s) => s.weight_kg));
        if (top > 0) setWeight(String(top));
        prefilled.current = true;
      }
    })();
  }, [db, name, workoutId]);

  const done = logged.length;
  const complete = done >= t.sets;
  const isLastTargetSet = done === t.sets - 1;

  const submit = async () => {
    const w = parseFloat(weight.replace(',', '.'));
    const r = parseInt(reps, 10);
    if (Number.isNaN(w) || Number.isNaN(r) || r <= 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    await onSave(index, w, r, rir);
    setReps('');
    setRir(null);
  };

  const lastWorking = last ? workingSets(last.sets) : [];

  return (
    <View style={[styles.card, complete && { borderColor: C.done }]}>
      <View style={styles.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={T.h2} numberOfLines={2}>
            {slot.priority ? <Text style={{ color: C.accent }}>▲ </Text> : null}
            {name}
          </Text>
          <Text style={[T.body, { color: C.muted, marginTop: 2 }]}>
            {t.sets} × {t.reps} · RIR {t.rir}
            {t.lastSetFailure ? ' · last set to failure' : ''}
          </Text>
        </View>
        <Text style={[T.num, { color: complete ? C.done : C.muted }]}>
          {done}/{t.sets}
        </Text>
      </View>

      {photo ? <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" /> : null}
      {slot.note ? <Text style={[T.small, { color: C.warn, marginTop: S.xs }]}>{slot.note}</Text> : null}
      {last ? (
        <Text style={[T.small, { marginTop: S.xs }]}>
          Last ({last.date}): {lastWorking.map((s) => `${s.weight_kg}×${s.reps}`).join(', ')}
        </Text>
      ) : null}
      <Text style={[T.small, { color: C.faint, marginTop: 2 }]}>{suggestion(slot, last?.sets)}</Text>

      {logged.map((s) => (
        <Pressable key={s.id} onLongPress={() => onDelete(s)} style={styles.loggedRow}>
          <Text style={[T.body, { color: C.muted, width: 52 }]}>Set {s.set_index + 1}</Text>
          <Text style={[T.body, { flex: 1 }]}>
            {s.weight_kg} kg × {s.reps}
          </Text>
          <Text style={T.small}>{s.rir === null ? '' : `RIR ${s.rir}`}</Text>
        </Pressable>
      ))}

      <View style={styles.entry}>
        <View style={styles.field}>
          <Text style={T.small}>kg</Text>
          <TextInput
            style={styles.input}
            value={weight}
            onChangeText={setWeight}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={C.faint}
            selectTextOnFocus
          />
        </View>
        <View style={styles.field}>
          <Text style={T.small}>reps</Text>
          <TextInput
            style={styles.input}
            value={reps}
            onChangeText={setReps}
            keyboardType="number-pad"
            placeholder={`${slot.reps[0]}–${slot.reps[1]}`}
            placeholderTextColor={C.faint}
            selectTextOnFocus
          />
        </View>
      </View>
      <Text style={[T.small, { marginTop: S.sm }]}>
        RIR {isLastTargetSet && t.lastSetFailure ? '(this one to failure: 0)' : `(target ${t.rir})`}
      </Text>
      <View style={styles.rirRow}>
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setRir(rir === n ? null : n)} style={[styles.rirChip, rir === n && styles.rirOn]}>
            <Text style={[T.body, { fontWeight: '700' }, rir === n && { color: C.accentInk }]}>{n === 5 ? '5+' : n}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable style={[styles.save, complete && { backgroundColor: C.surface2 }]} onPress={submit}>
        <Text style={[styles.saveText, complete && { color: C.text }]}>{complete ? 'Log extra set' : `Log set ${done + 1}`}</Text>
      </Pressable>

      {swapping ? (
        <View style={{ marginTop: S.sm }}>
          <View style={styles.altRow}>
            {[slot.exercise, ...(slot.alts ?? [])]
              .filter((a) => a !== name)
              .map((a) => (
                <Pressable key={a} style={styles.altChip} onPress={() => swapTo(a)}>
                  <Text style={T.body}>{a}</Text>
                </Pressable>
              ))}
          </View>
          <Text style={[T.small, { marginVertical: S.xs }]}>…or type another exercise</Text>
          <TextInput
            style={[styles.input, { textAlign: 'left', fontSize: 16 }]}
            value={draftName}
            onChangeText={setDraftName}
            placeholder="Exercise name"
            placeholderTextColor={C.faint}
            autoFocus
          />
          <View style={{ flexDirection: 'row', gap: S.sm, marginTop: S.sm }}>
            <Pressable
              style={[styles.smallBtn, { borderColor: C.accent }]}
              onPress={() => (draftName.trim() ? swapTo(draftName.trim()) : setSwapping(false))}>
              <Text style={T.body}>Use this</Text>
            </Pressable>
            <Pressable style={styles.smallBtn} onPress={() => setSwapping(false)}>
              <Text style={T.body}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.footRow}>
          <Pressable onPress={() => setSwapping(true)} disabled={done > 0}>
            <Text style={[T.small, { color: done > 0 ? C.faint : C.muted }]}>
              {done > 0 ? 'Long-press a set to delete it' : 'Swap exercise'}
            </Text>
          </Pressable>
          <Pressable onPress={async () => setPhoto((await takeExercisePhoto(db, name)) ?? photo)}>
            <Text style={[T.small, { color: C.accent }]}>{photo ? 'Retake photo' : '+ Machine photo'}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function RestBar({ rest, onDone }: { rest: { until: number; total: number }; onDone: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const buzzed = useRef(false);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.ceil((rest.until - now) / 1000));
  useEffect(() => {
    if (left === 0 && !buzzed.current) {
      buzzed.current = true;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, [left]);
  const pct = 1 - left / rest.total;
  return (
    <Pressable style={styles.restBar} onPress={onDone}>
      <View style={[styles.restFill, { width: `${pct * 100}%` }]} />
      <Text style={[T.num, { color: left === 0 ? C.accent : C.text }]}>
        {left === 0 ? 'Go: next set' : `Rest ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
      </Text>
      <Text style={T.small}>tap to dismiss</Text>
    </Pressable>
  );
}

function localStamp() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 19);
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: 140 },
  card: { marginTop: S.lg, backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, borderWidth: 1, borderColor: C.line },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: S.md },
  loggedRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  entry: { flexDirection: 'row', gap: S.md, marginTop: S.md },
  field: { flex: 1, gap: 4 },
  input: {
    backgroundColor: C.surface2,
    borderRadius: R.md,
    color: C.text,
    fontSize: 24,
    fontWeight: '700',
    paddingVertical: 12,
    paddingHorizontal: 14,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: C.line,
  },
  rirRow: { flexDirection: 'row', gap: 6, marginTop: 6 },
  rirChip: { flex: 1, paddingVertical: 12, borderRadius: R.sm, backgroundColor: C.surface2, alignItems: 'center', borderWidth: 1, borderColor: C.line },
  rirOn: { backgroundColor: C.accent, borderColor: C.accent },
  save: { marginTop: S.md, backgroundColor: C.accent, borderRadius: R.md, paddingVertical: 16, alignItems: 'center' },
  saveText: { color: C.accentInk, fontSize: 17, fontWeight: '800' },
  photo: { width: '100%', height: 190, borderRadius: R.md, marginTop: S.md, backgroundColor: C.surface2 },
  altRow: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  altChip: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: R.sm, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.line },
  footRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: S.md },
  smallBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: R.sm, borderWidth: 1, borderColor: C.line },
  finish: { marginTop: S.xl, borderRadius: R.md, paddingVertical: 18, alignItems: 'center', borderWidth: 1, borderColor: C.done },
  finishText: { color: C.done, fontSize: 17, fontWeight: '800' },
  restBar: {
    position: 'absolute',
    left: S.lg,
    right: S.lg,
    bottom: S.xl,
    backgroundColor: C.surface2,
    borderRadius: R.lg,
    padding: S.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.line,
  },
  restFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#C8F25A22' },
});
