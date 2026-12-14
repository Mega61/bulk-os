import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { blockWeek, plannedSet, restFor, targetFor, weekRule, workingSets } from '@/domain/plan';
import { SESSIONS, type SessionKey, type Slot } from '@/domain/program';
import { setMeta, syncWorkouts } from '@/store/api';
import { newId, type SetRow, type WorkoutRow } from '@/store/db';
import { lastPerformance } from '@/store/history';
import { latestPhoto, takeExercisePhoto } from '@/store/photos';
import { nextSet, plannedLabel } from '@/surfaces/next';
import { cancelRestEnd, refreshSurfaces, scheduleRestEnd } from '@/surfaces/notify';
import { C, F, R, S, T } from '@/ui/theme';

type Last = Awaited<ReturnType<typeof lastPerformance>>;

export default function SessionScreen() {
  useKeepAwake();
  const db = useSQLiteContext();
  const { key, logPlanned } = useLocalSearchParams<{ key: SessionKey; logPlanned?: string }>();
  const session = SESSIONS[key];
  const week = blockWeek();
  const rule = weekRule(week);

  const [workoutId, setWorkoutId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sets, setSets] = useState<SetRow[]>([]);
  const [names, setNames] = useState<string[]>(() => session.slots.map((s) => s.exercise));
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const slotY = useRef<number[]>([]);
  const handledLog = useRef<string | null>(null);

  const doneFor = (i: number, list = sets) => list.filter((s) => s.slot_index === i).length;
  const activeSlot = session.slots.findIndex((s, i) => doneFor(i) < targetFor(s, week).sets);

  // Resume an unfinished workout of this session, if any.
  useEffect(() => {
    (async () => {
      const open = await db.getFirstAsync<WorkoutRow>(
        'SELECT * FROM workout WHERE session_key = ? AND finished_at IS NULL ORDER BY started_at DESC',
        key,
      );
      if (open) {
        setWorkoutId(open.id);
        const rows = await db.getAllAsync<SetRow>(
          'SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index',
          open.id,
        );
        setSets(rows);
        setNames((prev) => prev.map((n, i) => rows.find((r) => r.slot_index === i)?.exercise ?? n));
      }
      setLoaded(true);
    })();
  }, [db, key]);

  const ensureWorkout = async () => {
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
  };

  const scrollToSlot = (i: number) => {
    const y = slotY.current[i];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
  };

  const saveSet = async (slotIndex: number, weight: number, reps: number, rir: number | null) => {
    const id = await ensureWorkout();
    const setIndex = doneFor(slotIndex);
    const row: Omit<SetRow, 'id'> = {
      workout_id: id,
      slot_index: slotIndex,
      exercise: names[slotIndex],
      set_index: setIndex,
      weight_kg: weight,
      reps,
      rir,
      created_at: localStamp(),
    };
    const res = await db.runAsync(
      `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      row.workout_id,
      row.slot_index,
      row.exercise,
      row.set_index,
      row.weight_kg,
      row.reps,
      row.rir,
      row.created_at,
    );
    const nextSets = [...sets, { id: res.lastInsertRowId, ...row }];
    setSets(nextSets);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const secs = restFor(session.slots[slotIndex]);
    const until = Date.now() + secs * 1000;
    setRest({ until, total: secs });
    await setMeta(db, 'rest_until', String(until));

    // Auto-advance once this exercise hits its target sets.
    const slotDone = setIndex + 1 >= targetFor(session.slots[slotIndex], week).sets;
    if (slotDone) {
      const nextIdx = session.slots.findIndex((s, i) => doneFor(i, nextSets) < targetFor(s, week).sets);
      if (nextIdx >= 0) setTimeout(() => scrollToSlot(nextIdx), 250);
    }

    const w = await db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE id = ?', id);
    const n = w ? await nextSet(db, w) : null;
    await scheduleRestEnd(
      secs,
      n ? `${n.exercise} · set ${n.setNumber}/${n.setsTarget} · ${plannedLabel(n.planned)}` : 'All sets done: finish the session',
    );
    await refreshSurfaces(db);
  };

  // "✓ Log as planned" from the workout notification.
  useEffect(() => {
    if (!logPlanned || !loaded || handledLog.current === logPlanned) return;
    handledLog.current = logPlanned;
    (async () => {
      const w = await db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE session_key = ? AND finished_at IS NULL', key);
      const n = w ? await nextSet(db, w) : null;
      if (!n) return;
      if (n.planned.weight === null) return scrollToSlot(n.slotIndex);
      await saveSet(n.slotIndex, n.planned.weight, n.planned.reps, n.planned.rir);
      scrollToSlot(n.slotIndex);
    })();
    // saveSet reads current state; this only reacts to a new notification action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logPlanned, loaded]);

  const deleteSet = (row: SetRow) =>
    Alert.alert('Delete set?', `${row.weight_kg} kg × ${row.reps}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await db.runAsync('DELETE FROM workout_set WHERE id = ?', row.id);
          setSets((prev) => prev.filter((s) => s.id !== row.id));
          await refreshSurfaces(db);
        },
      },
    ]);

  const rename = async (i: number, n: string) => {
    setNames((prev) => prev.map((p, j) => (j === i ? n : p)));
    if (workoutId) await setMeta(db, `swap:${workoutId}:${i}`, n);
  };

  const finish = async () => {
    if (!workoutId) return router.back();
    await db.runAsync('UPDATE workout SET finished_at = ? WHERE id = ?', localStamp(), workoutId);
    await setMeta(db, 'rest_until', '0');
    await cancelRestEnd();
    await refreshSurfaces(db);
    let synced = 'saved on the phone; it will sync later';
    try {
      await syncWorkouts(db);
      synced = 'synced to the server';
    } catch {}
    Alert.alert('Session saved', `${sets.length} sets logged, ${synced}. Good work.`, [{ text: 'OK', onPress: () => router.back() }]);
  };

  const totalTarget = session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: `${session.name} · wk ${week}` }} />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={T.small}>
          {rule.label} · compounds RIR {rule.compoundRir} · isolations RIR {rule.isolationRir} · {sets.length}/{totalTarget} sets
        </Text>
        {session.slots.map((slot, i) => (
          <View key={i} onLayout={(e) => (slotY.current[i] = e.nativeEvent.layout.y)}>
            <SlotCard
              index={i}
              slot={slot}
              name={names[i]}
              week={week}
              active={i === activeSlot}
              workoutId={workoutId}
              logged={sets.filter((s) => s.slot_index === i)}
              onRename={(n) => rename(i, n)}
              onSave={saveSet}
              onDelete={deleteSet}
            />
          </View>
        ))}
        <Pressable style={styles.finish} onPress={finish}>
          <Text style={styles.finishText}>Finish session</Text>
        </Pressable>
      </ScrollView>
      {rest ? (
        <RestBar
          rest={rest}
          onDone={async () => {
            setRest(null);
            await setMeta(db, 'rest_until', '0');
            await cancelRestEnd();
            await refreshSurfaces(db);
          }}
        />
      ) : null}
    </View>
  );
}

function SlotCard({
  index,
  slot,
  name,
  week,
  active,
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
  active: boolean;
  workoutId: string | null;
  logged: SetRow[];
  onRename: (n: string) => void;
  onSave: (slotIndex: number, weight: number, reps: number, rir: number | null) => Promise<void>;
  onDelete: (row: SetRow) => void;
}) {
  const db = useSQLiteContext();
  const t = targetFor(slot, week);
  const [last, setLast] = useState<Last>(undefined);
  const [swapping, setSwapping] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [photo, setPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    latestPhoto(db, name).then(setPhoto);
    lastPerformance(db, name, workoutId ?? undefined).then(setLast);
  }, [db, name, workoutId]);

  // Inputs show the planned set; edits apply until the plan changes (a set is logged, history loads, swap).
  const plan = plannedSet(slot, week, logged, last?.sets);
  const sig = `${logged.length}|${last?.date ?? ''}|${name}`;
  const [edit, setEdit] = useState<{ sig: string; weight?: string; reps?: string; rir?: number | null }>({ sig: '' });
  const cur = edit.sig === sig ? edit : { sig };
  const weight = cur.weight ?? (plan.weight !== null ? String(plan.weight) : '');
  const reps = cur.reps ?? String(plan.reps);
  const rir = cur.rir !== undefined ? cur.rir : plan.rir;
  const setWeight = (v: string) => setEdit({ ...cur, sig, weight: v });
  const setReps = (v: string) => setEdit({ ...cur, sig, reps: v });
  const setRir = (v: number | null) => setEdit({ ...cur, sig, rir: v });

  const done = logged.length;
  const complete = done >= t.sets;
  const w = parseFloat(weight.replace(',', '.'));
  const r = parseInt(reps, 10);
  const valid = !Number.isNaN(w) && !Number.isNaN(r) && r > 0;
  const step = !Number.isNaN(w) && w < 30 ? 1 : 2.5;

  const submit = async () => {
    if (!valid || saving) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setSaving(true);
    try {
      await onSave(index, w, r, rir);
    } finally {
      setSaving(false);
    }
  };

  const swapTo = (n: string) => {
    onRename(n);
    setSwapping(false);
  };

  const lastWorking = last ? workingSets(last.sets) : [];

  return (
    <View style={[styles.card, active && styles.cardActive, complete && styles.cardDone]}>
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
        <Text style={[T.num, { color: complete ? C.done : active ? C.accent : C.muted }]}>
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
      {!complete && done === 0 && plan.weight !== null ? (
        <Text style={[T.small, { color: C.faint, marginTop: 2 }]}>Today: {plannedLabel(plan)} (from your best recent set)</Text>
      ) : null}

      {logged.map((s) => (
        <Pressable key={s.id} onLongPress={() => onDelete(s)} style={styles.loggedRow}>
          <Text style={[T.body, { color: C.done, width: 28 }]}>✓</Text>
          <Text style={[T.body, { flex: 1 }]}>
            {s.weight_kg} kg × {s.reps}
          </Text>
          <Text style={T.small}>{s.rir === null ? '' : `RIR ${s.rir}`}</Text>
        </Pressable>
      ))}

      <View style={styles.entry}>
        <Stepper
          label="kg"
          value={weight}
          onChange={setWeight}
          onStep={(d) => setWeight(String(Math.max(0, Math.round(((Number.isNaN(w) ? 0 : w) + d * step) * 10) / 10)))}
          keyboard="decimal-pad"
        />
        <Stepper
          label="reps"
          value={reps}
          onChange={setReps}
          onStep={(d) => setReps(String(Math.max(1, (Number.isNaN(r) ? slot.reps[0] : r) + d)))}
          keyboard="number-pad"
        />
      </View>
      <View style={styles.rirRow}>
        <Text style={[T.small, { width: 34 }]}>RIR</Text>
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setRir(rir === n ? null : n)} style={[styles.rirChip, rir === n && styles.rirOn]}>
            <Text style={[T.body, { fontFamily: F.bold }, rir === n && { color: C.accentInk }]}>{n === 5 ? '5+' : n}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable style={[styles.save, complete && styles.saveExtra, !valid && { opacity: 0.5 }]} onPress={submit}>
        <Text style={[styles.saveText, complete && { color: C.text }]}>
          {complete ? '+ Extra set' : valid ? `✓  ${w} kg × ${r}${rir !== null ? ` · RIR ${rir}` : ''}` : 'Set the weight'}
        </Text>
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
          <Pressable onPress={() => setSwapping(true)} disabled={done > 0} hitSlop={8}>
            <Text style={[T.small, { color: done > 0 ? C.faint : C.muted }]}>
              {done > 0 ? 'Long-press a set to delete it' : 'Swap exercise'}
            </Text>
          </Pressable>
          <Pressable onPress={async () => setPhoto((await takeExercisePhoto(db, name)) ?? photo)} hitSlop={8}>
            <Text style={[T.small, { color: C.accent }]}>{photo ? 'Retake photo' : '+ Machine photo'}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Stepper({
  label,
  value,
  onChange,
  onStep,
  keyboard,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onStep: (d: 1 | -1) => void;
  keyboard: 'decimal-pad' | 'number-pad';
}) {
  return (
    <View style={styles.stepper}>
      <Pressable style={styles.stepBtn} onPress={() => onStep(-1)} hitSlop={6}>
        <Text style={styles.stepTxt}>−</Text>
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <TextInput
          style={styles.stepInput}
          value={value}
          onChangeText={onChange}
          keyboardType={keyboard}
          selectTextOnFocus
          placeholder="–"
          placeholderTextColor={C.faint}
        />
        <Text style={T.small}>{label}</Text>
      </View>
      <Pressable style={styles.stepBtn} onPress={() => onStep(1)} hitSlop={6}>
        <Text style={styles.stepTxt}>+</Text>
      </Pressable>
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
  page: { padding: S.lg, paddingBottom: 160 },
  card: { marginTop: S.lg, backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, borderWidth: 1, borderColor: C.line },
  cardActive: { borderColor: C.accent, borderWidth: 2 },
  cardDone: { borderColor: C.done, opacity: 0.85 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: S.md },
  photo: { width: '100%', height: 190, borderRadius: R.md, marginTop: S.md, backgroundColor: C.surface2 },
  loggedRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  entry: { flexDirection: 'row', gap: S.md, marginTop: S.md },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface2, borderRadius: R.md, borderWidth: 1, borderColor: C.line, paddingVertical: 6 },
  stepBtn: { width: 46, height: 52, alignItems: 'center', justifyContent: 'center' },
  stepTxt: { color: C.text, fontSize: 28, fontFamily: F.semibold },
  stepInput: { color: C.text, fontSize: 26, fontFamily: F.display, textAlign: 'center', minWidth: 60, padding: 0 },
  input: {
    backgroundColor: C.surface2,
    borderRadius: R.md,
    color: C.text,
    fontSize: 24,
    fontFamily: F.bold,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: C.line,
  },
  rirRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: S.md },
  rirChip: { flex: 1, paddingVertical: 12, borderRadius: R.sm, backgroundColor: C.surface2, alignItems: 'center', borderWidth: 1, borderColor: C.line },
  rirOn: { backgroundColor: C.accent, borderColor: C.accent },
  save: { marginTop: S.md, backgroundColor: C.accent, borderRadius: R.md, paddingVertical: 18, alignItems: 'center' },
  saveExtra: { backgroundColor: C.surface2, paddingVertical: 12 },
  saveText: { color: C.accentInk, fontSize: 18, fontFamily: F.display },
  altRow: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  altChip: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: R.sm, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.line },
  footRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: S.md },
  smallBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: R.sm, borderWidth: 1, borderColor: C.line },
  finish: { marginTop: S.xl, borderRadius: R.md, paddingVertical: 18, alignItems: 'center', borderWidth: 1, borderColor: C.done },
  finishText: { color: C.done, fontSize: 17, fontFamily: F.display },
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
