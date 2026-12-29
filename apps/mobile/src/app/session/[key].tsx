import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, bonusSet, hardSets, instruction, planNext, restFor, targetFor, type SetKind } from '@/domain/plan';
import { CARDIO, cardioLabel, planLabel, whenOf, type CardioKind, type CardioPlan, type CardioWhen } from '@/domain/cardio';
import { GEAR, gearList, gearName, toggleGear } from '@/domain/gear';
import { COUNT, loadIn, oddJump } from '@/domain/loads';
import { PRIMARY, SESSIONS, sessionName, type SessionKey, type Slot } from '@/domain/program';
import { showKg, stepFor, toKg, type Unit } from '@/domain/units';
import { useDistUnit } from '@/store/distUnit';
import { getMeta, setMeta } from '@/store/meta';
import { plannedCardio } from '@/store/cardioPlan';
import { type CardioRow, type SetRow, type WorkoutRow } from '@/store/db';
import { setCurrentGear, skipWarmup, warmupSkipped } from '@/store/gear';
import { exerciseContext, type ExerciseContext } from '@/store/history';
import { currentMachine, setCurrentMachine } from '@/store/machines';
import { deleteWorkout, finishWorkout, minutesBetween, removeSet, startWorkout, updateSet } from '@/store/sets';
import { trainingToday } from '@/store/food';
import { syncAll } from '@/store/sync';
import { clearPlan, defaultPlan, loadPlan, savePlan } from '@/store/sessionPlan';
import { loadUnits, saveUnit } from '@/store/units';
import { nextSet, plannedLabel, setLabel } from '@/surfaces/next';
import { cancelRestEnd, refreshSurfaces, scheduleRestEnd } from '@/surfaces/notify';
import { ExerciseThumb } from '@/ui/Demo';
import { ExerciseSheet } from '@/ui/ExerciseSheet';
import { Button, Chip, Icon, ProgressBar, RirPicker, Stepper, Tally, useConfirm } from '@/ui/kit';
import { CardioSheet } from '@/ui/CardioSheet';
import { SetEditSheet, type SetEdit } from '@/ui/SetEditSheet';
import { C, F, R, S, T } from '@/ui/theme';

/** " · 23 min", counting from Start. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => localStamp());
  useEffect(() => {
    const t = setInterval(() => setNow(localStamp()), 15_000);
    return () => clearInterval(t);
  }, []);
  return <> · {Date.parse(now) - Date.parse(since) < 60_000 ? 0 : minutesBetween(since, now)} min</>;
}

const hardOnly = (l: SetRow[]) => l.filter((s) => s.kind !== 'warmup');

export default function SessionScreen() {
  const { key } = useLocalSearchParams<{ key: SessionKey }>();
  return SESSIONS[key] ? <Session key={key} /> : <OldSession sessionKey={key} />;
}

/** Left open when the program changed: its exercises are gone, so it can only be closed or discarded. */
function OldSession({ sessionKey }: { sessionKey: string }) {
  const db = useSQLiteContext();
  const open = () => db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE session_key = ? AND finished_at IS NULL ORDER BY started_at DESC', sessionKey);
  const leave = async (keep: boolean) => {
    const w = await open();
    if (w && keep) await finishWorkout(db, w.id);
    else if (w) await deleteWorkout(db, w.id);
    await refreshSurfaces(db);
    syncAll(db).catch(() => {});
    router.replace(w && keep ? `/summary/${w.id}` : '/');
  };
  return (
    <View style={{ padding: S.lg, gap: S.sm }}>
      <Stack.Screen options={{ title: sessionName(sessionKey) }} />
      <Text style={T.title}>Not in your current program</Text>
      <Text style={[T.body, { color: C.muted }]}>Keep what you logged, or discard it.</Text>
      <Button label="Finish it" size="lg" style={{ marginTop: S.lg }} onPress={() => leave(true)} />
      <Button label="Discard" size="lg" kind="outline" onPress={() => leave(false)} />
    </View>
  );
}

function Session() {
  const dist = useDistUnit();
  useKeepAwake();
  const db = useSQLiteContext();
  const { key, logPlanned, start } = useLocalSearchParams<{ key: SessionKey; logPlanned?: string; start?: string }>();
  const session = SESSIONS[key];
  const week = blockWeek();

  const [workoutId, setWorkoutId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sets, setSets] = useState<SetRow[]>([]);
  const [order, setOrder] = useState<number[]>(() => defaultPlan(key).order);
  const [names, setNames] = useState<string[]>(() => session.slots.map((s) => s.exercise));
  const [noWarmup, setNoWarmup] = useState<Record<number, boolean>>({});
  const [focus, setFocus] = useState<number | null>(null);
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const slotY = useRef<Record<number, number>>({});
  const handledLog = useRef<string | null>(null);
  const { sheet, confirm } = useConfirm();
  const [units, setUnits] = useState<Record<string, Unit>>({});
  const [cardio, setCardio] = useState<CardioRow[]>([]);
  const [cardioOpen, setCardioOpen] = useState(false);
  const [editing, setEditing] = useState<SetRow | null>(null);
  const [restOn, setRestOn] = useState(true);
  const [cardioEdit, setCardioEdit] = useState<CardioRow | null>(null);
  const [reordering, setReordering] = useState(false);
  const [cardioPlan, setCardioPlan] = useState<Partial<Record<CardioWhen, CardioPlan>>>({});
  const [planWhen, setPlanWhen] = useState<CardioWhen | null>(null);
  const unitOf = (ex: string): Unit => units[ex] ?? 'kg';

  const doneFor = (i: number, list = sets) => hardOnly(list).filter((s) => s.slot_index === i).length;
  const isComplete = (i: number, list = sets) => doneFor(i, list) >= targetFor(session.slots[i], week).sets;
  const autoActive = order.find((i) => !isComplete(i)) ?? null;
  const active = focus ?? autoActive;
  const totalTarget = session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0);

  // Resume an unfinished workout of this session, or start from the preview's plan.
  useEffect(() => {
    (async () => {
      const plan = await loadPlan(db, key);
      setUnits(await loadUnits(db));
      setOrder(plan.order);
      let open = await db.getFirstAsync<WorkoutRow>(
        'SELECT * FROM workout WHERE session_key = ? AND finished_at IS NULL ORDER BY started_at DESC',
        key,
      );
      // "Start" on the widget. An old link opened again after finishing must not start a second one.
      if (!open && start && !(await trainingToday(db)).trained) {
        open = await startWorkout(db, key, week);
        refreshSurfaces(db).catch(() => {});
      }
      let rows: SetRow[] = [];
      if (open) {
        setWorkoutId(open.id);
        setStartedAt(open.started_at);
        rows = await db.getAllAsync<SetRow>('SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index', open.id);
        setSets(rows);
        const skips = await Promise.all(session.slots.map((_, i) => warmupSkipped(db, open.id, i)));
        setNoWarmup(Object.fromEntries(skips.map((v, i) => [i, v])));
        setCardio(await db.getAllAsync<CardioRow>('SELECT * FROM cardio WHERE workout_id = ? ORDER BY id', open.id));
      }
      const swapped = open ? await Promise.all(session.slots.map((_, i) => getMeta(db, `swap:${open.id}:${i}`))) : [];
      setNames(session.slots.map((s, i) => rows.find((r) => r.slot_index === i)?.exercise ?? swapped[i] ?? plan.names[i] ?? s.exercise));
      setCardioPlan({
        before: await plannedCardio(db, key, 'before', session.cardio?.before),
        after: await plannedCardio(db, key, 'after', session.cardio?.after),
      });
      setRestOn((await getMeta(db, 'rest_on')) !== '0');
      const until = Number((await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = 'rest_until'"))?.value ?? 0);
      if (open && until > Date.now()) setRest({ until, total: Math.round((until - Date.now()) / 1000) });
      setLoaded(true);
    })();
  }, [db, key, session.slots, session.cardio, start, week]);

  const ensureWorkout = async () => {
    if (workoutId) return workoutId;
    const { id, started_at } = await startWorkout(db, key, week);
    setStartedAt(started_at);
    setWorkoutId(id);
    return id;
  };

  const scrollToSlot = (i: number) => {
    const y = slotY.current[i];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
  };

  const saveSet = async (slotIndex: number, weight: number, reps: number, rir: number | null, unit: Unit = 'kg', weightIn: number | null = null, kind: SetKind = 'work', gear = '') => {
    const id = await ensureWorkout();
    const setIndex = Math.max(-1, ...sets.filter((s) => s.slot_index === slotIndex).map((s) => s.set_index)) + 1;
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
      machine: await currentMachine(db, names[slotIndex]),
      kind,
      gear,
    };
    const res = await db.runAsync(
      `INSERT INTO workout_set (workout_id, slot_index, exercise, set_index, weight_kg, reps, rir, created_at, unit, weight_in, machine, kind, gear)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      row.machine ?? '',
      kind,
      gear,
    );
    const nextSets = [...sets, { id: res.lastInsertRowId, ...row }];
    setSets(nextSets);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const secs = restFor(session.slots[slotIndex], kind === 'warmup');
    if (restOn) {
      const until = Date.now() + secs * 1000;
      setRest({ until, total: secs });
      await setMeta(db, 'rest_until', String(until));
    }

    if (isComplete(slotIndex, nextSets)) {
      setFocus(null);
      const nextIdx = order.find((i) => !isComplete(i, nextSets));
      if (nextIdx !== undefined) setTimeout(() => scrollToSlot(nextIdx), 300);
    }

    if (restOn) {
      const w = await db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE id = ?', id);
      const n = w ? await nextSet(db, w) : null;
      await scheduleRestEnd(
        secs,
        n ? `${n.exercise} · ${setLabel(n.planned)} · ${plannedLabel(n.planned)}` : 'All sets done: finish the session',
      );
    }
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
      const { weight, unit, reps, rir, kind } = n.planned;
      await saveSet(n.slotIndex, Math.round(toKg(weight, unit) * 100) / 100, reps, rir, unit, weight, kind, kind === 'warmup' ? '' : n.gear);
      scrollToSlot(n.slotIndex);
    })();
    // saveSet reads current state; this only reacts to a new notification action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logPlanned, loaded]);

  const reloadSets = async (id: string) =>
    setSets(await db.getAllAsync<SetRow>('SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index', id));

  const deleteSet = (row: SetRow) =>
    confirm({
      title: 'Delete this set?',
      body: `${row.exercise} · ${row.weight_kg} kg × ${row.reps}`,
      confirm: 'Delete set',
      destructive: true,
      onConfirm: async () => {
        await removeSet(db, row.id);
        await reloadSets(row.workout_id);
        await refreshSurfaces(db);
      },
    });

  const saveEdit = async (row: SetRow, e: SetEdit) => {
    setEditing(null);
    await updateSet(db, row.id, e);
    setSets((prev) => prev.map((s) => (s.id === row.id ? { ...s, ...e } : s)));
    await refreshSurfaces(db);
  };
  const deleteEdited = async (row: SetRow) => {
    setEditing(null);
    await removeSet(db, row.id);
    await reloadSets(row.workout_id);
    await refreshSurfaces(db);
  };

  const toggleRest = async () => {
    const next = !restOn;
    setRestOn(next);
    await setMeta(db, 'rest_on', next ? '1' : '0');
    if (!next) await skipRest();
  };


  const persistPlan = (nextOrder: number[], nextNames: string[]) => {
    const swaps: Record<number, string> = {};
    nextNames.forEach((n, i) => {
      if (n !== session.slots[i].exercise) swaps[i] = n;
    });
    return savePlan(db, key, { order: nextOrder, names: swaps });
  };

  const rename = async (i: number, n: string) => {
    const next = names.map((p, j) => (j === i ? n : p));
    setNames(next);
    await persistPlan(order, next);
    if (workoutId) await setMeta(db, `swap:${workoutId}:${i}`, n);
  };

  // Reorder: move a slot up or down; the active exercise follows the new order.
  const move = (pos: number, d: -1 | 1) => {
    const j = pos + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[pos], next[j]] = [next[j], next[pos]];
    setOrder(next);
    setFocus(null);
    Haptics.selectionAsync();
    persistPlan(next, names);
  };

  const changeUnit = async (exercise: string, u: Unit) => {
    setUnits((prev) => ({ ...prev, [exercise]: u }));
    await saveUnit(db, exercise, u);
    await refreshSurfaces(db);
  };

  const setSkip = async (i: number, skip: boolean) => {
    setNoWarmup((p) => ({ ...p, [i]: skip }));
    await skipWarmup(db, await ensureWorkout(), i, skip);
    await refreshSurfaces(db);
  };

  const openCardio = async () => {
    await ensureWorkout();
    setCardioOpen(true);
  };
  const loadCardioPlan = async () =>
    setCardioPlan({
      before: await plannedCardio(db, key, 'before', session.cardio?.before),
      after: await plannedCardio(db, key, 'after', session.cardio?.after),
    });
  const openPlanned = async (w: CardioWhen) => {
    await ensureWorkout();
    setPlanWhen(w);
  };
  const reloadCardio = async () => {
    loadCardioPlan();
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
    await finishWorkout(db, workoutId);
    await setMeta(db, 'rest_until', '0');
    await cancelRestEnd();
    await clearPlan(db, key);
    await refreshSurfaces(db);
    syncAll(db).catch(() => {});
    router.replace(`/summary/${workoutId}`);
  };

  const discard = async () => {
    if (workoutId) await deleteWorkout(db, workoutId);
    await refreshSurfaces(db);
    syncAll(db).catch(() => {});
    router.replace('/');
  };

  const confirmFinish = () => {
    if (!sets.length && !cardio.length)
      return confirm({ title: 'Nothing logged yet', body: 'Leave without saving this workout?', confirm: 'Discard workout', cancel: 'Keep training', destructive: true, onConfirm: discard });
    const left = totalTarget - hardOnly(sets).length;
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
  // The planned blocks are matched to the first cardio logged before/after; anything else is extra.
  const doneBefore = cardioPlan.before ? cardio.find((c) => whenOf(c.notes) === 'before') : undefined;
  const doneAfter = cardioPlan.after ? cardio.find((c) => whenOf(c.notes) === 'after') : undefined;
  const extraCardio = cardio.filter((c) => c !== doneBefore && c !== doneAfter);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: `${session.name} · week ${week}` }} />
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={T.label}>
            <Text style={{ color: C.text, fontFamily: F.display, fontSize: 18 }}>{hardOnly(sets).length}</Text> / {totalTarget} sets
            {startedAt ? <Elapsed since={startedAt} /> : null}
          </Text>
          <View style={styles.headerRight}>
            {rest ? <RestPill rest={rest} onSkip={skipRest} /> : <Text style={T.label}>{allDone ? 'All sets done' : restOn ? 'Ready' : 'Timer off'}</Text>}
            <Pressable
              onPress={() => setReordering(!reordering)}
              style={[styles.timerBtn, reordering && { backgroundColor: C.text, borderRadius: R.pill }]}
              accessibilityLabel={reordering ? 'Done reordering' : 'Reorder exercises'}>
              <Icon name={reordering ? 'check' : 'swap-vertical'} color={reordering ? C.accentInk : C.text} />
            </Pressable>
            <Pressable onPress={toggleRest} style={styles.timerBtn} accessibilityLabel={restOn ? 'Turn rest timer off' : 'Turn rest timer on'}>
              <Icon name={restOn ? 'timer-outline' : 'timer-off-outline'} color={restOn ? C.text : C.muted} />
            </Pressable>
          </View>
        </View>
        <ProgressBar value={hardOnly(sets).length} total={totalTarget} />
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {cardioPlan.before && !reordering ? (
          <CardioBlock
            when="before"
            plan={cardioPlan.before}
            done={doneBefore}
            now={!doneBefore && sets.length === 0}
            onLog={() => openPlanned('before')}
            onEdit={() => doneBefore && setCardioEdit(doneBefore)}
          />
        ) : null}
        {reordering
          ? order.map((i, pos) => (
              <View key={i} style={styles.reRow}>
                <ExerciseThumb exercise={names[i]} size={48} />
                <View style={{ flex: 1 }}>
                  <Text style={T.bodyStrong} numberOfLines={2}>
                    {names[i]}
                  </Text>
                  <Text style={T.caption}>
                    {doneFor(i)}/{targetFor(session.slots[i], week).sets} sets
                  </Text>
                </View>
                <Pressable onPress={() => move(pos, -1)} style={styles.arrow} accessibilityLabel={`Move ${names[i]} up`} disabled={pos === 0}>
                  <Icon name="chevron-up" color={pos === 0 ? C.faint : C.text} size={28} />
                </Pressable>
                <Pressable onPress={() => move(pos, 1)} style={styles.arrow} accessibilityLabel={`Move ${names[i]} down`} disabled={pos === order.length - 1}>
                  <Icon name="chevron-down" color={pos === order.length - 1 ? C.faint : C.text} size={28} />
                </Pressable>
              </View>
            ))
          : null}
        {!reordering && order.map((i) => {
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
                  onEdit={setEditing}
                  noWarmup={!!noWarmup[i]}
                  onSkipWarmup={(skip) => setSkip(i, skip)}
                />
              ) : isComplete(i) ? (
                <DoneRow workoutId={workoutId} slot={slot} name={names[i]} week={week} logged={logged} unit={unitOf(names[i])} onPress={() => setFocus(i)} onDelete={deleteSet} />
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

        {cardioPlan.after && !reordering ? (
          <CardioBlock
            when="after"
            plan={cardioPlan.after}
            done={doneAfter}
            now={!doneAfter && allDone}
            onLog={() => openPlanned('after')}
            onEdit={() => doneAfter && setCardioEdit(doneAfter)}
          />
        ) : null}

        <View style={styles.cardioHead}>
          <Text style={T.title}>{cardioPlan.before || cardioPlan.after ? 'Extra cardio' : 'Cardio'}</Text>
          <Button kind="tonal" icon="plus" label="Add cardio" onPress={openCardio} />
        </View>
        {extraCardio.map((c) => (
          <Pressable key={c.id} style={styles.cardioRow} onPress={() => setCardioEdit(c)} accessibilityHint="Edit">
            <Icon name={(CARDIO[c.kind as CardioKind] ?? CARDIO.other).icon as never} size={20} color={C.muted} />
            <Text style={[T.body, { flex: 1 }]}>{cardioLabel(c, dist)}</Text>
            <Text style={T.label}>{whenOf(c.notes) === 'before' ? 'Before' : whenOf(c.notes) === 'after' ? 'After' : ''}</Text>
          </Pressable>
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
      <CardioSheet
        visible={cardioOpen}
        workoutId={workoutId}
        defaultWhen={sets.length ? 'after' : 'before'}
        onClose={() => setCardioOpen(false)}
        onSaved={reloadCardio}
      />
      <CardioSheet
        visible={!!planWhen}
        workoutId={workoutId}
        defaultWhen={planWhen ?? undefined}
        plan={planWhen ? cardioPlan[planWhen] : undefined}
        sessionKey={key}
        onClose={() => setPlanWhen(null)}
        onSaved={reloadCardio}
      />
      <CardioSheet visible={!!cardioEdit} workoutId={workoutId} editing={cardioEdit} onClose={() => setCardioEdit(null)} onSaved={reloadCardio} />
      {editing ? (
        <SetEditSheet key={editing.id} set={editing} onSave={(e) => saveEdit(editing, e)} onDelete={() => deleteEdited(editing)} onClose={() => setEditing(null)} />
      ) : null}
    </View>
  );
}

/** The program's cardio before or after the lifting: what to do, then what was done. */
function CardioBlock({
  when,
  plan,
  done,
  now,
  onLog,
  onEdit,
}: {
  when: CardioWhen;
  plan: CardioPlan;
  done?: CardioRow;
  now: boolean;
  onLog: () => void;
  onEdit: () => void;
}) {
  const dist = useDistUnit();
  const icon = (CARDIO[(done?.kind ?? plan.kind) as CardioKind] ?? CARDIO.other).icon as never;
  return (
    <Pressable
      onPress={done ? onEdit : onLog}
      style={[styles.cardioPlan, now && { borderColor: C.accent }, when === 'after' && { marginTop: S.md }]}
      accessibilityHint={done ? 'Edit' : 'Log it'}>
      <Icon name={icon} size={26} color={done ? C.done : now ? C.accent : C.muted} />
      <View style={{ flex: 1 }}>
        <Text style={T.label}>
          {when === 'before' ? 'Before lifting' : 'After lifting'}
          {plan.note ? ` · ${plan.note}` : ''}
        </Text>
        <Text style={T.bodyStrong}>{done ? cardioLabel(done, dist) : planLabel(plan, dist)}</Text>
      </View>
      {done ? <Icon name="check-circle" size={26} color={C.done} /> : <Button label="Log" kind={now ? 'filled' : 'tonal'} onPress={onLog} />}
    </Pressable>
  );
}

function DoneRow({
  workoutId,
  slot,
  name,
  week,
  logged,
  unit,
  onPress,
  onDelete,
}: {
  workoutId: string | null;
  slot: Slot;
  name: string;
  week: number;
  logged: SetRow[];
  unit: Unit;
  onPress: () => void;
  onDelete: (row: SetRow) => void;
}) {
  const t = targetFor(slot, week);
  const db = useSQLiteContext();
  const hard = hardOnly(logged);
  const best = hard.reduce((b, s) => (s.weight_kg * s.reps > b.weight_kg * b.reps ? s : b), hard[0]);
  const [ctx, setCtx] = useState<ExerciseContext | null>(null);
  useEffect(() => {
    exerciseContext(db, name, workoutId ?? undefined).then(setCtx);
  }, [db, name, workoutId]);
  const bonus = !!ctx && bonusSet(slot, week, PRIMARY[name] ?? [], logged, ctx.sessions[0]);
  return (
    <Pressable onPress={onPress} onLongPress={() => onDelete(logged[logged.length - 1])} style={styles.doneRow} android_ripple={{ color: C.lineSoft }}>
      <Tally done={hard.length} total={t.sets} size="sm" />
      <Text style={[T.body, { flex: 1, color: C.muted }]} numberOfLines={1}>
        {name}
      </Text>
      <Text style={[T.label, { color: C.text }]}>
        {fmtSet(best, unit)}
        {best.rir !== null ? ` · ${best.rir}` : ''}
      </Text>
      {bonus ? <Button label="+1 set" kind="tonal" onPress={onPress} /> : null}
    </Pressable>
  );
}

function UpcomingRow({ slot, name, week, logged, unit, onPress }: { slot: Slot; name: string; week: number; logged: SetRow[]; unit: Unit; onPress: () => void }) {
  const db = useSQLiteContext();
  const t = targetFor(slot, week);
  const [ctx, setCtx] = useState<ExerciseContext | null>(null);
  useEffect(() => {
    exerciseContext(db, name).then(setCtx);
  }, [db, name]);
  const plan = ctx ? planNext({ slot, week, unit, mode: ctx.mode, sessions: ctx.sessions, logged, machine: ctx.machine, kind: 'work' }) : null;
  return (
    <Pressable onPress={onPress} style={styles.upRow} android_ripple={{ color: C.lineSoft }}>
      <ExerciseThumb exercise={name} size={44} />
      <View style={{ flex: 1 }}>
        <Text style={T.bodyStrong} numberOfLines={1}>
          {name}
        </Text>
        <Text style={T.caption}>
          {t.sets}×{t.reps}
          {logged.length ? ` · ${logged.length} done` : ''}
        </Text>
      </View>
      <Text style={[T.label, { color: C.text }]}>{plan && plan.weight !== null ? `${plan.weight} ${unit}` : ''}</Text>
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
  onEdit,
  noWarmup,
  onSkipWarmup,
}: {
  noWarmup: boolean;
  onSkipWarmup: (skip: boolean) => void;
  unit: Unit;
  onUnit: (u: Unit) => void;
  index: number;
  slot: Slot;
  name: string;
  week: number;
  workoutId: string | null;
  logged: SetRow[];
  onRename: (n: string) => void;
  onSave: (slotIndex: number, weight: number, reps: number, rir: number | null, unit: Unit, weightIn: number, kind: SetKind, gear: string) => Promise<void>;
  onEdit: (row: SetRow) => void;
}) {
  const db = useSQLiteContext();
  const t = targetFor(slot, week);
  const [ctx, setCtx] = useState<ExerciseContext | null>(null);
  const [menu, setMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const { sheet, confirm } = useConfirm();

  // Machine, gear, way of counting and history: what the plan depends on.
  const load = useCallback(() => exerciseContext(db, name, workoutId ?? undefined).then(setCtx), [db, name, workoutId]);
  useEffect(() => {
    load();
  }, [load]);
  const machine = ctx?.machine ?? '';
  const gear = ctx?.gear ?? '';

  // Inputs show the planned set; edits apply until the plan changes (a set is logged, history loads, swap).
  // Not keyed on the unit: switching kg/lb keeps a typed number (it's what the plates say).
  const sig = `${logged.length}|${!!ctx}|${name}|${machine}|${gear}|${noWarmup}`;
  const [edit, setEdit] = useState<{ sig: string; kind?: SetKind; weight?: string; reps?: string; rir?: number | null }>({ sig: '' });
  const cur = edit.sig === sig ? edit : { sig };
  const plan = planNext({
    slot,
    week,
    unit,
    mode: ctx?.mode ?? 'pin',
    sessions: ctx?.sessions ?? [],
    logged,
    machine,
    skipWarmup: noWarmup,
    kind: cur.kind,
  });
  const warmup = plan.kind === 'warmup';
  const weight = cur.weight ?? (plan.weight !== null ? String(plan.weight) : '');
  const reps = cur.reps ?? String(plan.reps);
  const rir = warmup ? null : cur.rir !== undefined ? cur.rir : plan.rir;
  const setWeight = (v: string) => setEdit({ ...cur, sig, weight: v });
  const setReps = (v: string) => setEdit({ ...cur, sig, reps: v });
  const setRir = (v: number | null) => setEdit({ ...cur, sig, rir: v });
  const toggleWarmup = () => {
    if (cur.kind) setEdit({ sig });
    else if (warmup) onSkipWarmup(true);
    else if (noWarmup && !hardOnly(logged).length) onSkipWarmup(false);
    else setEdit({ sig, kind: 'warmup' });
  };
  const wear = async (key: string) => {
    await setCurrentGear(db, name, toggleGear(gear, key));
    await load();
    await refreshSurfaces(db);
  };

  const done = hardOnly(logged).length;
  const w = parseFloat(weight.replace(',', '.'));
  const r = parseInt(reps, 10);
  const valid = !!ctx && !Number.isNaN(w) && !Number.isNaN(r) && r > 0;
  const step = stepFor(Number.isNaN(w) ? 0 : w, unit);
  const last = hardSets(ctx?.sessions[0] ?? []);
  const failureSet = !warmup && t.lastSetFailure && done === t.sets - 1;
  const [moveIcon, moveColor] = warmup ? (['fire', C.muted] as const) : done ? (['repeat', C.muted] as const) : MOVE[plan.move];

  const save = async () => {
    setSaving(true);
    try {
      await onSave(index, Math.round(toKg(w, unit) * 100) / 100, r, rir, unit, w, plan.kind, warmup ? '' : gear);
    } finally {
      setSaving(false);
    }
  };
  const submit = () => {
    if (!valid || saving) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    // 65 kg right after 65 lb is a slip: catch it before the next plan is built on it.
    const lastKg = last.length ? Math.max(...last.map((s) => s.weight_kg)) : null;
    const odd = warmup ? null : oddJump(toKg(w, unit), lastKg);
    // Asked once per exercise: a repeat of a set already logged today is no surprise.
    if (!odd || hardOnly(logged).some((s) => Math.abs(s.weight_kg - toKg(w, unit)) < 0.1)) return save();
    confirm({
      title: `${w} ${unit} is much ${odd} than last time`,
      body: `Last time: ${fmtSet(last[0] as SetRow, last[0].unit ?? unit)}. Is it kg or lb?`,
      confirm: `Yes, ${w} ${unit}`,
      cancel: 'Change it',
      onConfirm: save,
    });
  };

  return (
    <View style={styles.active}>
      <View style={styles.rail} />
      <View style={styles.activeHead}>
        <Pressable onPress={() => setMenu(true)} accessibilityLabel={`How to: ${name}`}>
          <ExerciseThumb exercise={name} size={72} />
        </Pressable>
        <Pressable style={{ flex: 1 }} onPress={() => setMenu(true)} accessibilityHint="Shows how to do it">
          <Text style={T.headline} numberOfLines={2}>
            {name}
          </Text>
          {machine ? <Text style={[T.label, { color: C.text }]}>{machine}</Text> : null}
          <Text style={[T.bodyStrong, { color: C.muted, marginTop: 2 }]}>
            {warmup
              ? `${setLabel(plan)} · easy`
              : done >= t.sets
                ? `All ${t.sets} sets done · tap one to fix it`
                : `${setLabel(plan)} · ${t.reps} reps · RIR ${failureSet ? '0' : t.rir}`}
          </Text>
        </Pressable>
        <Pressable onPress={() => setMenu(true)} style={styles.moreBtn} accessibilityLabel={`Options for ${name}`}>
          <Icon name="dots-vertical" color={C.muted} />
        </Pressable>
      </View>

      {ctx ? (
        <View style={styles.move}>
          <Icon name={moveIcon} size={24} color={moveColor} />
          <Text style={[T.title, { flex: 1 }]}>{done >= t.sets && !warmup ? 'Extra set, only if you feel fresh' : instruction(plan, ctx.newGear ? gearName(gear) : '')}</Text>
        </View>
      ) : null}

      {logged.length ? (
        <View style={styles.loggedWrap}>
          {logged.map((s) => (
            <Pressable key={s.id} onPress={() => onEdit(s)} style={styles.loggedChip} accessibilityHint="Tap to edit">
              <Icon name={s.kind === 'warmup' ? 'fire' : 'check'} size={16} color={s.kind === 'warmup' ? C.muted : C.done} />
              <Text style={[T.bodyStrong, s.kind === 'warmup' && { color: C.muted }]}>{fmtSet(s, unit)}</Text>
              {s.rir !== null ? <Text style={T.caption}>@{s.rir}</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : last.length ? (
        <Text style={[T.label, { marginTop: 2 }]}>
          Last time {loadIn(last[0], unit)} {unit} × {last.map((s) => s.reps).join(', ')}
        </Text>
      ) : null}

      <View style={styles.entry}>
        <Stepper
          label={unit}
          onLabelPress={() => onUnit(unit === 'kg' ? 'lb' : 'kg')}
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
      {ctx ? <Text style={[T.caption, { marginTop: S.xs }]}>Weight = {COUNT[ctx.mode].hint}</Text> : null}
      {warmup ? null : (
        <View style={{ marginTop: S.md }}>
          <RirPicker value={rir} onChange={setRir} compact />
        </View>
      )}
      <View style={styles.tags}>
        <Chip label="Warm-up" icon="fire" selected={warmup} onPress={toggleWarmup} />
        {warmup ? null : GEAR.map((g) => <Chip key={g.key} label={g.label} selected={gearList(gear).includes(g.key)} onPress={() => wear(g.key)} />)}
      </View>
      {failureSet ? <Text style={[T.label, { color: C.warn, marginTop: S.xs }]}>Last set: take it to failure</Text> : null}
      <Button
        size="lg"
        style={{ marginTop: S.md }}
        disabled={!valid || saving}
        icon="check-bold"
        label={valid ? `Log ${warmup ? 'warm-up ' : ''}${w} ${unit} × ${r}` : 'Set the weight'}
        onPress={submit}
      />

      <ExerciseSheet
        visible={menu}
        name={name}
        unit={unit}
        alternatives={[slot.exercise, ...(slot.alts ?? [])].filter((a) => a !== name)}
        swapLocked={done > 0}
        machine={machine}
        onMachine={async (m) => {
          await setCurrentMachine(db, name, m);
          await load();
        }}
        onCount={load}
        onUnit={onUnit}
        onSwap={(n) => {
          onRename(n);
          setMenu(false);
        }}
        onClose={() => setMenu(false)}
      />
      {sheet}
    </View>
  );
}

const MOVE = {
  find: ['magnify', C.muted],
  same: ['equal', C.muted],
  up: ['arrow-up-bold', C.done],
  down: ['arrow-down-bold', C.warn],
  deload: ['arrow-down-bold', C.muted],
} as const;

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
    <Pressable onPress={onSkip} style={[styles.restPill, left === 0 && { backgroundColor: C.text }]} accessibilityLabel="Skip rest" hitSlop={8}>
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
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: S.xs },
  timerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: -S.sm },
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
  active: { backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, paddingTop: 0, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  rail: { height: 4, backgroundColor: C.accent, marginHorizontal: -S.lg, marginBottom: S.lg },
  activeHead: { flexDirection: 'row', alignItems: 'flex-start', gap: S.md },
  reRow: { flexDirection: 'row', alignItems: 'center', gap: S.md, minHeight: 72, paddingLeft: S.sm, marginBottom: S.sm, borderRadius: R.md, backgroundColor: C.surface },
  arrow: { width: 52, height: 64, alignItems: 'center', justifyContent: 'center' },
  moreBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: -S.md, marginTop: -S.xs },
  loggedWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
  loggedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: S.sm, borderRadius: R.sm, backgroundColor: C.surface2 },
  entry: { flexDirection: 'row', gap: S.md, marginTop: S.sm },
  move: { flexDirection: 'row', alignItems: 'center', gap: S.sm, marginTop: S.md },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
  cardioPlan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.md,
    minHeight: 72,
    paddingHorizontal: S.md,
    marginBottom: S.md,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.lineSoft,
    backgroundColor: C.surface,
  },
  cardioHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.xl },
  cardioRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 44, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface },
  restPill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: S.md, borderRadius: R.pill, backgroundColor: C.surface3 },
  restText: { fontFamily: F.display, fontSize: 20, color: C.text, fontVariant: ['tabular-nums'] },
});
