import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { blockWeek, plannedSet, restFor, targetFor, workingSets } from '@/domain/plan';
import { cardioLabel } from '@/domain/cardio';
import { SESSIONS, type SessionKey, type Slot } from '@/domain/program';
import { showKg, stepFor, toKg, type Unit } from '@/domain/units';
import { setMeta, syncWorkouts } from '@/store/api';
import { newId, type CardioRow, type SetRow, type WorkoutRow } from '@/store/db';
import { lastPerformance } from '@/store/history';
import { latestPhoto, takeExercisePhoto } from '@/store/photos';
import { clearPlan, defaultPlan, loadPlan } from '@/store/sessionPlan';
import { loadUnits, saveUnit } from '@/store/units';
import { nextSet, plannedLabel } from '@/surfaces/next';
import { cancelRestEnd, refreshSurfaces, scheduleRestEnd } from '@/surfaces/notify';
import { Button, Chip, Icon, ProgressBar, RirPicker, Stepper, Tally, useConfirm } from '@/ui/kit';
import { CardioSheet } from '@/ui/CardioSheet';
import { C, F, R, S, T } from '@/ui/theme';

type Last = Awaited<ReturnType<typeof lastPerformance>>;

export default function SessionScreen() {
  useKeepAwake();
  const db = useSQLiteContext();
  const { key, logPlanned } = useLocalSearchParams<{ key: SessionKey; logPlanned?: string }>();
  const session = SESSIONS[key];
  const week = blockWeek();

  const [workoutId, setWorkoutId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sets, setSets] = useState<SetRow[]>([]);
  const [order, setOrder] = useState<number[]>(() => defaultPlan(key).order);
  const [names, setNames] = useState<string[]>(() => session.slots.map((s) => s.exercise));
  const [focus, setFocus] = useState<number | null>(null);
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const slotY = useRef<Record<number, number>>({});
  const handledLog = useRef<string | null>(null);
  const { sheet, confirm } = useConfirm();
  const [units, setUnits] = useState<Record<string, Unit>>({});
  const [cardio, setCardio] = useState<CardioRow[]>([]);
  const [cardioOpen, setCardioOpen] = useState(false);
  const unitOf = (ex: string): Unit => units[ex] ?? 'kg';

  const doneFor = (i: number, list = sets) => list.filter((s) => s.slot_index === i).length;
  const isComplete = (i: number, list = sets) => doneFor(i, list) >= targetFor(session.slots[i], week).sets;
  const autoActive = order.find((i) => !isComplete(i)) ?? null;
  const active = focus !== null && !isComplete(focus) ? focus : autoActive;
  const totalTarget = session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0);

  // Resume an unfinished workout of this session, or start from the preview's plan.
  useEffect(() => {
    (async () => {
      const plan = await loadPlan(db, key);
      setUnits(await loadUnits(db));
      setOrder(plan.order);
      const open = await db.getFirstAsync<WorkoutRow>(
        'SELECT * FROM workout WHERE session_key = ? AND finished_at IS NULL ORDER BY started_at DESC',
        key,
      );
      let rows: SetRow[] = [];
      if (open) {
        setWorkoutId(open.id);
        rows = await db.getAllAsync<SetRow>('SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index', open.id);
        setSets(rows);
        setCardio(await db.getAllAsync<CardioRow>('SELECT * FROM cardio WHERE workout_id = ? ORDER BY id', open.id));
      }
      setNames(session.slots.map((s, i) => rows.find((r) => r.slot_index === i)?.exercise ?? plan.names[i] ?? s.exercise));
      const until = Number((await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = 'rest_until'"))?.value ?? 0);
      if (open && until > Date.now()) setRest({ until, total: Math.round((until - Date.now()) / 1000) });
      setLoaded(true);
    })();
  }, [db, key, session.slots]);

  const ensureWorkout = async () => {
    if (workoutId) return workoutId;
    const id = newId();
    await db.runAsync('INSERT INTO workout (id, session_key, block_week, started_at) VALUES (?, ?, ?, ?)', id, key, week, localStamp());
    for (let i = 0; i < names.length; i++) {
      if (names[i] !== session.slots[i].exercise) await setMeta(db, `swap:${id}:${i}`, names[i]);
    }
    setWorkoutId(id);
    return id;
  };

  const scrollToSlot = (i: number) => {
    const y = slotY.current[i];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
  };

  const saveSet = async (slotIndex: number, weight: number, reps: number, rir: number | null, unit: Unit = 'kg', weightIn: number | null = null) => {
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
      unit,
      weight_in: weightIn,
    };
    const res = await db.runAsync(
      `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.workout_id,
      row.slot_index,
      row.exercise,
      row.set_index,
      row.weight_kg,
      row.reps,
      row.rir,
      row.created_at,
      unit,
      weightIn,
    );
    const nextSets = [...sets, { id: res.lastInsertRowId, ...row }];
    setSets(nextSets);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const secs = restFor(session.slots[slotIndex]);
    const until = Date.now() + secs * 1000;
    setRest({ until, total: secs });
    await setMeta(db, 'rest_until', String(until));

    if (isComplete(slotIndex, nextSets)) {
      setFocus(null);
      const nextIdx = order.find((i) => !isComplete(i, nextSets));
      if (nextIdx !== undefined) setTimeout(() => scrollToSlot(nextIdx), 300);
    }

    const w = await db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE id = ?', id);
    const n = w ? await nextSet(db, w) : null;
    await scheduleRestEnd(
      secs,
      n ? `${n.exercise} · set ${n.setNumber}/${n.setsTarget} · ${plannedLabel(n.planned, n.unit)}` : 'All sets done: finish the session',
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
      const u = n.unit;
      const shown = showKg(n.planned.weight, u);
      await saveSet(n.slotIndex, toKg(shown, u), n.planned.reps, n.planned.rir, u, shown);
      scrollToSlot(n.slotIndex);
    })();
    // saveSet reads current state; this only reacts to a new notification action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logPlanned, loaded]);

  const deleteSet = (row: SetRow) =>
    confirm({
      title: 'Delete this set?',
      body: `${row.exercise} · ${row.weight_kg} kg × ${row.reps}`,
      confirm: 'Delete set',
      destructive: true,
      onConfirm: async () => {
        await db.runAsync('DELETE FROM workout_set WHERE id = ?', row.id);
        setSets((prev) => prev.filter((s) => s.id !== row.id));
        await refreshSurfaces(db);
      },
    });

  const rename = async (i: number, n: string) => {
    setNames((prev) => prev.map((p, j) => (j === i ? n : p)));
    if (workoutId) await setMeta(db, `swap:${workoutId}:${i}`, n);
  };

  const changeUnit = async (exercise: string, u: Unit) => {
    setUnits((prev) => ({ ...prev, [exercise]: u }));
    await saveUnit(db, exercise, u);
    await refreshSurfaces(db);
  };

  const openCardio = async () => {
    await ensureWorkout();
    setCardioOpen(true);
  };
  const reloadCardio = async () => {
    const id = workoutId ?? (await db.getFirstAsync<{ id: string }>('SELECT id FROM workout WHERE session_key = ? AND finished_at IS NULL', key))?.id;
    if (id) setCardio(await db.getAllAsync<CardioRow>('SELECT * FROM cardio WHERE workout_id = ? ORDER BY id', id));
  };

  const skipRest = async () => {
    setRest(null);
    await setMeta(db, 'rest_until', '0');
    await cancelRestEnd();
    await refreshSurfaces(db);
  };

  const finish = async () => {
    if (!workoutId) return router.back();
    await db.runAsync('UPDATE workout SET finished_at = ? WHERE id = ?', localStamp(), workoutId);
    await setMeta(db, 'rest_until', '0');
    await cancelRestEnd();
    await clearPlan(db, key);
    await refreshSurfaces(db);
    syncWorkouts(db).catch(() => {});
    router.replace(`/summary/${workoutId}`);
  };

  const confirmFinish = () => {
    const left = totalTarget - sets.length;
    if (left <= 0) return finish();
    confirm({
      title: 'Finish early?',
      body: `${left} planned sets left. What you logged is saved either way.`,
      confirm: 'Finish session',
      cancel: 'Keep training',
      onConfirm: finish,
    });
  };

  const allDone = autoActive === null;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: `${session.name} · week ${week}` }} />
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={T.label}>
            <Text style={{ color: C.text, fontFamily: F.display, fontSize: 18 }}>{sets.length}</Text> / {totalTarget} sets
          </Text>
          {rest ? <RestPill rest={rest} onSkip={skipRest} /> : <Text style={T.label}>{allDone ? 'All sets done' : 'Ready'}</Text>}
        </View>
        <ProgressBar value={sets.length} total={totalTarget} />
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {order.map((i) => {
          const logged = sets.filter((s) => s.slot_index === i);
          const slot = session.slots[i];
          return (
            <View key={i} onLayout={(e) => (slotY.current[i] = e.nativeEvent.layout.y)}>
              {i === active ? (
                <ActiveCard
                  index={i}
                  slot={slot}
                  name={names[i]}
                  week={week}
                  workoutId={workoutId}
                  logged={logged}
                  unit={unitOf(names[i])}
                  onUnit={(u) => changeUnit(names[i], u)}
                  onRename={(n) => rename(i, n)}
                  onSave={saveSet}
                  onDelete={deleteSet}
                />
              ) : isComplete(i) ? (
                <DoneRow slot={slot} name={names[i]} week={week} logged={logged} unit={unitOf(names[i])} onPress={() => setFocus(i)} onDelete={deleteSet} />
              ) : (
                <UpcomingRow
                  slot={slot}
                  name={names[i]}
                  week={week}
                  logged={logged}
                  unit={unitOf(names[i])}
                  onPress={() => {
                    setFocus(i);
                    setTimeout(() => scrollToSlot(i), 200);
                  }}
                />
              )}
            </View>
          );
        })}

        <View style={styles.cardioHead}>
          <Text style={T.title}>Cardio</Text>
          <Button kind="tonal" icon="plus" label="Add cardio" onPress={openCardio} />
        </View>
        {cardio.map((c) => (
          <View key={c.id} style={styles.cardioRow}>
            <Icon name="heart-pulse" size={18} color={C.done} />
            <Text style={[T.body, { flex: 1 }]}>{cardioLabel(c)}</Text>
          </View>
        ))}

        <Button
          label={allDone ? 'Finish & see summary' : 'Finish session'}
          kind={allDone ? 'filled' : 'outline'}
          icon="flag-checkered"
          size="lg"
          style={{ marginTop: S.xl }}
          onPress={confirmFinish}
        />
      </ScrollView>
      {sheet}
      <CardioSheet visible={cardioOpen} workoutId={workoutId} onClose={() => setCardioOpen(false)} onSaved={reloadCardio} />
    </View>
  );
}

function DoneRow({
  slot,
  name,
  week,
  logged,
  unit,
  onPress,
  onDelete,
}: {
  slot: Slot;
  name: string;
  week: number;
  logged: SetRow[];
  unit: Unit;
  onPress: () => void;
  onDelete: (row: SetRow) => void;
}) {
  const t = targetFor(slot, week);
  const best = logged.reduce((b, s) => (s.weight_kg * s.reps > b.weight_kg * b.reps ? s : b), logged[0]);
  return (
    <Pressable onPress={onPress} onLongPress={() => onDelete(logged[logged.length - 1])} style={styles.doneRow} android_ripple={{ color: C.lineSoft }}>
      <Tally done={logged.length} total={t.sets} size="sm" />
      <Text style={[T.body, { flex: 1, color: C.muted }]} numberOfLines={1}>
        {name}
      </Text>
      <Text style={[T.label, { color: C.text }]}>
        {fmtSet(best, unit)}
        {best.rir !== null ? ` · ${best.rir}` : ''}
      </Text>
    </Pressable>
  );
}

function UpcomingRow({ slot, name, week, logged, unit, onPress }: { slot: Slot; name: string; week: number; logged: SetRow[]; unit: Unit; onPress: () => void }) {
  const db = useSQLiteContext();
  const t = targetFor(slot, week);
  const [last, setLast] = useState<Last>(undefined);
  useEffect(() => {
    lastPerformance(db, name).then(setLast);
  }, [db, name]);
  const plan = plannedSet(slot, week, logged, last?.sets);
  return (
    <Pressable onPress={onPress} style={styles.upRow} android_ripple={{ color: C.lineSoft }}>
      <View style={[styles.prio, !slot.priority && { backgroundColor: C.surface3 }]} />
      <View style={{ flex: 1 }}>
        <Text style={T.bodyStrong} numberOfLines={1}>
          {name}
        </Text>
        <Text style={T.caption}>
          {t.sets} × {t.reps} · RIR {t.rir}
          {logged.length ? ` · ${logged.length} done` : ''}
        </Text>
      </View>
      <Text style={[T.label, { color: C.text }]}>{plan.weight !== null ? `${showKg(plan.weight, unit)} ${unit}` : ''}</Text>
    </Pressable>
  );
}

function ActiveCard({
  index,
  slot,
  name,
  week,
  workoutId,
  logged,
  unit,
  onUnit,
  onRename,
  onSave,
  onDelete,
}: {
  unit: Unit;
  onUnit: (u: Unit) => void;
  index: number;
  slot: Slot;
  name: string;
  week: number;
  workoutId: string | null;
  logged: SetRow[];
  onRename: (n: string) => void;
  onSave: (slotIndex: number, weight: number, reps: number, rir: number | null, unit: Unit, weightIn: number) => Promise<void>;
  onDelete: (row: SetRow) => void;
}) {
  const db = useSQLiteContext();
  const t = targetFor(slot, week);
  const [last, setLast] = useState<Last>(undefined);
  const [photo, setPhoto] = useState<string | null>(null);
  const [swapping, setSwapping] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    latestPhoto(db, name).then(setPhoto);
    lastPerformance(db, name, workoutId ?? undefined).then(setLast);
  }, [db, name, workoutId]);

  // Inputs show the planned set; edits apply until the plan changes (a set is logged, history loads, swap).
  const plan = plannedSet(slot, week, logged, last?.sets);
  const sig = `${logged.length}|${last?.date ?? ''}|${name}|${unit}`;
  const [edit, setEdit] = useState<{ sig: string; weight?: string; reps?: string; rir?: number | null }>({ sig: '' });
  const cur = edit.sig === sig ? edit : { sig };
  const prevLogged = logged.at(-1);
  const planShown = prevLogged ? (prevLogged.unit === unit && prevLogged.weight_in != null ? prevLogged.weight_in : showKg(prevLogged.weight_kg, unit)) : plan.weight !== null ? showKg(plan.weight, unit) : null;
  const weight = cur.weight ?? (planShown !== null ? String(planShown) : '');
  const reps = cur.reps ?? String(plan.reps);
  const rir = cur.rir !== undefined ? cur.rir : plan.rir;
  const setWeight = (v: string) => setEdit({ ...cur, sig, weight: v });
  const setReps = (v: string) => setEdit({ ...cur, sig, reps: v });
  const setRir = (v: number | null) => setEdit({ ...cur, sig, rir: v });

  const done = logged.length;
  const w = parseFloat(weight.replace(',', '.'));
  const r = parseInt(reps, 10);
  const valid = !Number.isNaN(w) && !Number.isNaN(r) && r > 0;
  const step = stepFor(Number.isNaN(w) ? 0 : w, unit);
  const lastWorking = last ? workingSets(last.sets) : [];
  const failureSet = t.lastSetFailure && done === t.sets - 1;

  const submit = async () => {
    if (!valid || saving) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setSaving(true);
    try {
      await onSave(index, Math.round(toKg(w, unit) * 100) / 100, r, rir, unit, w);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.active}>
      <View style={styles.activeHead}>
        <View style={{ flex: 1 }}>
          <Text style={T.headline} numberOfLines={2}>
            {name}
          </Text>
          <Text style={[T.label, { marginTop: 4 }]}>
            Set <Text style={{ color: C.accent }}>{Math.min(done + 1, t.sets)}</Text> of {t.sets} · {t.reps} reps · RIR {t.rir}
            {slot.priority ? ' · priority' : ''}
          </Text>
        </View>
        <Tally done={done} total={t.sets} />
      </View>

      {photo ? <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" /> : null}
      {slot.note ? <Text style={[T.label, { color: C.warn, marginTop: S.sm }]}>{slot.note}</Text> : null}

      <View style={styles.lastRow}>
        <Text style={T.caption}>Last {last ? `(${last.date.slice(5)})` : ''}</Text>
        <Text style={[T.label, { color: C.text, flex: 1, textAlign: 'right' }]} numberOfLines={1}>
          {lastWorking.length ? lastWorking.map((s) => `${showKg(s.weight_kg, unit)}×${s.reps}`).join('  ') + (unit === 'lb' ? ' lb' : '') : 'No history yet'}
        </Text>
      </View>

      {logged.length ? (
        <View style={styles.loggedWrap}>
          {logged.map((s) => (
            <Pressable key={s.id} onLongPress={() => onDelete(s)} style={styles.loggedChip} accessibilityHint="Long-press to delete">
              <Icon name="check" size={16} color={C.done} />
              <Text style={T.bodyStrong}>{fmtSet(s, unit)}</Text>
              {s.rir !== null ? <Text style={T.caption}>@{s.rir}</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={styles.unitRow}>
        <Text style={T.label}>Weight in</Text>
        <View style={styles.unitSeg}>
          {(['kg', 'lb'] as Unit[]).map((u) => (
            <Pressable key={u} onPress={() => onUnit(u)} style={[styles.unitBtn, unit === u && styles.unitOn]} accessibilityLabel={`Weight in ${u}`}>
              <Text style={[T.bodyStrong, unit === u && { color: C.accentInk }]}>{u}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.entry}>
        <Stepper
          label={unit}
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
      <View style={{ marginTop: S.md }}>
        <RirPicker value={rir} onChange={setRir} target={failureSet ? '0 · to failure' : t.rir} />
      </View>
      <Button
        size="lg"
        style={{ marginTop: S.md }}
        disabled={!valid || saving}
        icon="check-bold"
        label={valid ? `Log ${w} ${unit} × ${r}${rir !== null ? ` · RIR ${rir}` : ''}` : 'Set the weight'}
        onPress={submit}
      />

      {swapping ? (
        <View style={{ marginTop: S.md, gap: S.sm }}>
          <View style={styles.alts}>
            {[slot.exercise, ...(slot.alts ?? [])]
              .filter((a) => a !== name)
              .map((a) => (
                <Chip
                  key={a}
                  label={a}
                  onPress={() => {
                    onRename(a);
                    setSwapping(false);
                  }}
                />
              ))}
          </View>
          <TextInput
            style={styles.nameInput}
            value={draftName}
            onChangeText={setDraftName}
            placeholder="Or type another exercise"
            placeholderTextColor={C.faint}
            onSubmitEditing={() => {
              if (draftName.trim()) onRename(draftName.trim());
              setSwapping(false);
            }}
          />
        </View>
      ) : (
        <View style={styles.footRow}>
          <Button
            kind="text"
            icon="swap-horizontal"
            label={done > 0 ? 'Swap locked' : 'Swap'}
            disabled={done > 0}
            onPress={() => setSwapping(true)}
          />
          <Button
            kind="text"
            icon="camera-outline"
            label={photo ? 'Retake photo' : 'Machine photo'}
            onPress={async () => setPhoto((await takeExercisePhoto(db, name)) ?? photo)}
          />
        </View>
      )}
    </View>
  );
}

function RestPill({ rest, onSkip }: { rest: { until: number; total: number }; onSkip: () => void }) {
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
  return (
    <Pressable onPress={onSkip} style={[styles.restPill, left === 0 && { backgroundColor: C.accent }]} accessibilityLabel="Skip rest">
      <Icon name={left === 0 ? 'play' : 'timer-outline'} size={18} color={left === 0 ? C.accentInk : C.text} />
      <Text style={[styles.restText, left === 0 && { color: C.accentInk }]}>
        {left === 0 ? 'Go' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
      </Text>
      {left > 0 ? <Text style={T.caption}>skip</Text> : null}
    </Pressable>
  );
}

function fmtSet(s: SetRow, unit: Unit) {
  if (s.unit === 'lb' && s.weight_in != null) return `${s.weight_in} lb×${s.reps}`;
  return unit === 'lb' ? `${showKg(s.weight_kg, 'lb')} lb×${s.reps}` : `${s.weight_kg}×${s.reps}`;
}

function localStamp() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 19);
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: S.lg, paddingBottom: S.md, gap: S.sm, backgroundColor: C.bg, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 },
  page: { padding: S.lg, paddingBottom: 64, gap: S.sm },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.md,
    minHeight: 52,
    paddingHorizontal: S.md,
    borderRadius: R.md,
    backgroundColor: C.surface,
  },
  upRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.md,
    minHeight: 60,
    paddingHorizontal: S.md,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.lineSoft,
  },
  prio: { width: 4, height: 28, borderRadius: 2, backgroundColor: C.accent },
  active: { backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, borderWidth: 2, borderColor: C.accent },
  activeHead: { flexDirection: 'row', alignItems: 'flex-start', gap: S.md },
  photo: { width: '100%', height: 150, borderRadius: R.md, marginTop: S.md, backgroundColor: C.surface2 },
  lastRow: { flexDirection: 'row', alignItems: 'center', gap: S.md, marginTop: S.md, paddingTop: S.md, borderTopWidth: 1, borderTopColor: C.lineSoft },
  loggedWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
  loggedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: S.sm, borderRadius: R.sm, backgroundColor: C.surface2 },
  entry: { flexDirection: 'row', gap: S.md, marginTop: S.sm },
  unitRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.md },
  unitSeg: { flexDirection: 'row', backgroundColor: C.surface2, borderRadius: R.sm, padding: 2 },
  unitBtn: { minWidth: 52, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  unitOn: { backgroundColor: C.accent },
  cardioHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.xl },
  cardioRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 44, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface },
  alts: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  nameInput: { backgroundColor: C.surface2, borderRadius: R.md, color: C.text, fontFamily: F.regular, fontSize: 16, paddingHorizontal: S.md, minHeight: 48 },
  footRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: S.sm },
  restPill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: S.md, borderRadius: R.pill, backgroundColor: C.surface3 },
  restText: { fontFamily: F.display, fontSize: 20, color: C.text, fontVariant: ['tabular-nums'] },
});
