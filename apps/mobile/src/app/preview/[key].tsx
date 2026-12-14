import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, estimateMinutes, plannedSet, setsPerMuscle, targetFor, weekRule, workingSets } from '@/domain/plan';
import { PRIMARY, SESSIONS, type SessionKey } from '@/domain/program';
import { showKg, type Unit } from '@/domain/units';
import { lastPerformance } from '@/store/history';
import { latestPhoto, takeExercisePhoto } from '@/store/photos';
import { defaultPlan, loadPlan, savePlan, type SessionPlan } from '@/store/sessionPlan';
import { loadUnits, saveUnit } from '@/store/units';
import { plannedLabel } from '@/surfaces/next';
import { Button, Card, Chip, Icon } from '@/ui/kit';
import { C, R, S, T } from '@/ui/theme';

type Last = Awaited<ReturnType<typeof lastPerformance>>;

export default function Preview() {
  const db = useSQLiteContext();
  const { key } = useLocalSearchParams<{ key: SessionKey }>();
  const session = SESSIONS[key];
  const week = blockWeek();
  const rule = weekRule(week);
  const [plan, setPlan] = useState<SessionPlan>(() => defaultPlan(key));
  const [editing, setEditing] = useState(false);
  const [swapOpen, setSwapOpen] = useState<number | null>(null);
  const [last, setLast] = useState<Record<number, Last>>({});
  const [photos, setPhotos] = useState<Record<number, string | null>>({});
  const [units, setUnits] = useState<Record<string, Unit>>({});
  const unitOf = (ex: string): Unit => units[ex] ?? 'kg';
  const toggleUnit = async (ex: string) => {
    const u: Unit = unitOf(ex) === 'kg' ? 'lb' : 'kg';
    setUnits({ ...units, [ex]: u });
    await saveUnit(db, ex, u);
  };

  useEffect(() => {
    loadPlan(db, key).then(setPlan);
    loadUnits(db).then(setUnits);
  }, [db, key]);

  const nameOf = (i: number) => plan.names[i] ?? session.slots[i].exercise;
  const names = session.slots.map((_, i) => nameOf(i)).join('|');

  useEffect(() => {
    (async () => {
      const l: Record<number, Last> = {};
      const p: Record<number, string | null> = {};
      for (let i = 0; i < session.slots.length; i++) {
        const n = names.split('|')[i];
        l[i] = await lastPerformance(db, n);
        p[i] = await latestPhoto(db, n);
      }
      setLast(l);
      setPhotos(p);
    })();
  }, [db, names, session.slots.length]);

  const update = (next: SessionPlan) => {
    setPlan(next);
    savePlan(db, key, next);
  };
  const move = (pos: number, d: -1 | 1) => {
    const order = [...plan.order];
    const j = pos + d;
    if (j < 0 || j >= order.length) return;
    [order[pos], order[j]] = [order[j], order[pos]];
    update({ ...plan, order });
  };
  const swap = (i: number, n: string) => {
    const namesMap = { ...plan.names };
    if (n === session.slots[i].exercise) delete namesMap[i];
    else namesMap[i] = n;
    update({ ...plan, names: namesMap });
    setSwapOpen(null);
  };

  const totalSets = session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0);
  const muscles = setsPerMuscle(
    session.slots.map((s, i) => ({ exercise: nameOf(i), sets: targetFor(s, week).sets })),
    PRIMARY,
  );
  const changed = plan.order.some((v, i) => v !== i) || Object.keys(plan.names).length > 0;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: `${session.name} · week ${week}` }} />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.statsRow}>
          <View>
            <Text style={T.display}>{totalSets}</Text>
            <Text style={T.label}>working sets</Text>
          </View>
          <View>
            <Text style={T.display}>~{estimateMinutes(session.slots, week)}</Text>
            <Text style={T.label}>minutes</Text>
          </View>
          <View>
            <Text style={T.display}>{rule.compoundRir}</Text>
            <Text style={T.label}>RIR compounds</Text>
          </View>
        </View>
        <Text style={[T.body, { color: C.muted, marginTop: S.md }]}>
          {muscles.map(([m, n]) => `${m} ${n}`).join(' · ')}
        </Text>
        {rule.note ? <Text style={[T.label, { color: C.warn, marginTop: S.xs }]}>{rule.note}</Text> : null}

        <View style={styles.toolbar}>
          <Text style={T.title}>Exercises</Text>
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            {changed ? <Chip label="Reset" icon="restore" onPress={() => update(defaultPlan(key))} /> : null}
            <Chip label={editing ? 'Done' : 'Reorder'} icon={editing ? 'check' : 'swap-vertical'} selected={editing} onPress={() => setEditing(!editing)} />
          </View>
        </View>

        {plan.order.map((i, pos) => {
          const slot = session.slots[i];
          const t = targetFor(slot, week);
          const l = last[i];
          const planned = plannedSet(slot, week, [], l?.sets);
          const lw = l ? workingSets(l.sets) : [];
          return (
            <Card key={i} style={{ marginTop: S.sm, padding: S.md }}>
              <View style={{ flexDirection: 'row', gap: S.md }}>
                <Pressable
                  onPress={async () => {
                    const uri = await takeExercisePhoto(db, nameOf(i));
                    if (uri) setPhotos({ ...photos, [i]: uri });
                  }}
                  style={styles.thumb}
                  accessibilityLabel="Machine photo">
                  {photos[i] ? (
                    <Image source={{ uri: photos[i]! }} style={styles.thumbImg} contentFit="cover" />
                  ) : (
                    <Icon name="camera-plus-outline" color={C.faint} />
                  )}
                </Pressable>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {slot.priority ? <View style={styles.prio} /> : null}
                    <Text style={[T.bodyStrong, { flex: 1 }]} numberOfLines={2}>
                      {nameOf(i)}
                    </Text>
                  </View>
                  <Text style={[T.label, { marginTop: 2 }]}>
                    {t.sets} × {t.reps} · RIR {t.rir}
                    {t.lastSetFailure ? ' · last set to failure' : ''}
                  </Text>
                  <Text style={[T.bodyStrong, { marginTop: 6, color: C.accent }]}>
                    {planned.weight !== null ? plannedLabel(planned, unitOf(nameOf(i))) : 'Pick a load'}
                  </Text>
                  {lw.length ? (
                    <Text style={T.caption} numberOfLines={1}>
                      Last {lw.map((s) => `${showKg(s.weight_kg, unitOf(nameOf(i)))}×${s.reps}`).join('  ')}
                    </Text>
                  ) : null}
                </View>
                {editing ? (
                  <View style={{ justifyContent: 'center' }}>
                    <Pressable onPress={() => move(pos, -1)} style={styles.iconBtn} accessibilityLabel="Move up">
                      <Icon name="chevron-up" color={pos === 0 ? C.faint : C.text} />
                    </Pressable>
                    <Pressable onPress={() => move(pos, 1)} style={styles.iconBtn} accessibilityLabel="Move down">
                      <Icon name="chevron-down" color={pos === plan.order.length - 1 ? C.faint : C.text} />
                    </Pressable>
                  </View>
                ) : (
                  <View style={{ alignItems: 'center' }}>
                    <Pressable onPress={() => setSwapOpen(swapOpen === i ? null : i)} style={styles.iconBtn} accessibilityLabel="Swap exercise">
                      <Icon name="swap-horizontal" color={swapOpen === i ? C.accent : C.muted} />
                    </Pressable>
                    <Pressable onPress={() => toggleUnit(nameOf(i))} style={styles.unitPill} accessibilityLabel="Switch kg or lb">
                      <Text style={[T.label, { color: C.text }]}>{unitOf(nameOf(i))}</Text>
                    </Pressable>
                  </View>
                )}
              </View>
              {swapOpen === i ? (
                <View style={styles.alts}>
                  {[slot.exercise, ...(slot.alts ?? [])]
                    .filter((a) => a !== nameOf(i))
                    .map((a) => (
                      <Chip key={a} label={a} onPress={() => swap(i, a)} />
                    ))}
                </View>
              ) : null}
            </Card>
          );
        })}
        <Text style={[T.caption, { marginTop: S.md }]}>
          Loads are planned from your best recent set (e1RM → the bottom of the rep range at today&apos;s RIR). Tap a photo square
          to snap the machine.
        </Text>
      </ScrollView>
      <View style={styles.dock}>
        <Button label={`Start ${session.name}`} icon="play" size="lg" onPress={() => router.replace(`/session/${key}`)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: 120 },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: S.xl, marginBottom: S.xs },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: R.md,
    backgroundColor: C.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImg: { width: 64, height: 64 },
  prio: { width: 4, height: 16, borderRadius: 2, backgroundColor: C.accent },
  iconBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  unitPill: { width: 48, height: 40, borderRadius: 8, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  alts: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: S.lg,
    paddingBottom: S.xl,
    backgroundColor: C.bg,
    borderTopWidth: 1,
    borderTopColor: C.lineSoft,
  },
});
