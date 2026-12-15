import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, estimateMinutes, plannedSet, setsPerMuscle, targetFor, workingSets } from '@/domain/plan';
import { PRIMARY, SESSIONS, type SessionKey } from '@/domain/program';
import { showKg, type Unit } from '@/domain/units';
import { lastPerformance } from '@/store/history';
import { latestPhoto, takeExercisePhoto } from '@/store/photos';
import { defaultPlan, loadPlan, savePlan, type SessionPlan } from '@/store/sessionPlan';
import { loadUnits, saveUnit } from '@/store/units';
import { Demo, hasDemo } from '@/ui/Demo';
import { ExerciseSheet } from '@/ui/ExerciseSheet';
import { Button, Chip, Icon } from '@/ui/kit';
import { C, F, R, S, T } from '@/ui/theme';

type Last = Awaited<ReturnType<typeof lastPerformance>>;

export default function Preview() {
  const db = useSQLiteContext();
  const { key } = useLocalSearchParams<{ key: SessionKey }>();
  const session = SESSIONS[key];
  const week = blockWeek();
  const [plan, setPlan] = useState<SessionPlan>(() => defaultPlan(key));
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<number | null>(null);
  const [last, setLast] = useState<Record<number, Last>>({});
  const [photos, setPhotos] = useState<Record<number, string | null>>({});
  const [units, setUnits] = useState<Record<string, Unit>>({});

  useEffect(() => {
    loadPlan(db, key).then(setPlan);
    loadUnits(db).then(setUnits);
  }, [db, key]);

  const nameOf = (i: number) => plan.names[i] ?? session.slots[i].exercise;
  const unitOf = (ex: string): Unit => units[ex] ?? 'kg';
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
    setMenu(null);
  };
  const setUnit = async (ex: string, u: Unit) => {
    setUnits({ ...units, [ex]: u });
    await saveUnit(db, ex, u);
  };
  const snap = async (i: number) => {
    const uri = await takeExercisePhoto(db, nameOf(i));
    if (uri) setPhotos({ ...photos, [i]: uri });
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
        <Text style={T.headline}>
          {totalSets} sets · ~{estimateMinutes(session.slots, week)} min
        </Text>
        <Text style={[T.label, { marginTop: 4 }]}>{muscles.map(([m, n]) => `${m} ${n}`).join(' · ')}</Text>

        <View style={styles.toolbar}>
          {changed ? <Chip label="Reset" icon="restore" onPress={() => update(defaultPlan(key))} /> : <View />}
          <Chip label={editing ? 'Done' : 'Reorder'} icon={editing ? 'check' : 'swap-vertical'} selected={editing} onPress={() => setEditing(!editing)} />
        </View>

        <View style={{ gap: S.sm }}>
          {plan.order.map((i, pos) => {
            const slot = session.slots[i];
            const t = targetFor(slot, week);
            const l = last[i];
            const u = unitOf(nameOf(i));
            const planned = plannedSet(slot, week, [], l?.sets);
            const lw = l ? workingSets(l.sets) : [];
            const best = lw.length ? lw.reduce((b, s) => (s.weight_kg * s.reps > b.weight_kg * b.reps ? s : b), lw[0]) : null;
            return (
              <View key={i} style={styles.row}>
                <Pressable onPress={() => setMenu(i)} accessibilityLabel={`How to: ${nameOf(i)}`}>
                  {photos[i] ? (
                    <Image source={{ uri: photos[i]! }} style={styles.thumb} contentFit="cover" />
                  ) : hasDemo(nameOf(i)) ? (
                    <Demo exercise={nameOf(i)} still style={styles.thumb} />
                  ) : null}
                </Pressable>
                <Pressable style={{ flex: 1 }} onPress={() => setMenu(i)}>
                  <Text style={T.bodyStrong} numberOfLines={2}>
                    {nameOf(i)}
                  </Text>
                  <Text style={T.caption} numberOfLines={1}>
                    {t.sets}×{t.reps}
                    {best ? ` · last ${showKg(best.weight_kg, u)}×${best.reps}` : ''}
                  </Text>
                </Pressable>
                <Text style={styles.load}>{planned.weight !== null ? `${showKg(planned.weight, u)} ${u}` : '–'}</Text>
                {editing ? (
                  <View>
                    <Pressable onPress={() => move(pos, -1)} style={styles.iconBtnSm} accessibilityLabel="Move up">
                      <Icon name="chevron-up" color={pos === 0 ? C.faint : C.text} />
                    </Pressable>
                    <Pressable onPress={() => move(pos, 1)} style={styles.iconBtnSm} accessibilityLabel="Move down">
                      <Icon name="chevron-down" color={pos === plan.order.length - 1 ? C.faint : C.text} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable onPress={() => setMenu(i)} style={styles.iconBtn} accessibilityLabel={`Options for ${nameOf(i)}`}>
                    <Icon name="dots-vertical" color={C.muted} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.dock}>
        <Button label={`Start ${session.name}`} icon="play" size="lg" onPress={() => router.replace(`/session/${key}`)} />
      </View>

      {menu !== null ? (
        <ExerciseSheet
          visible
          name={nameOf(menu)}
          unit={unitOf(nameOf(menu))}
          photo={photos[menu] ?? null}
          alternatives={[session.slots[menu].exercise, ...(session.slots[menu].alts ?? [])].filter((a) => a !== nameOf(menu))}
          onUnit={(u) => setUnit(nameOf(menu), u)}
          onPhoto={() => snap(menu)}
          onSwap={(n) => swap(menu, n)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: 120 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: S.lg, marginBottom: S.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.md,
    minHeight: 68,
    paddingLeft: S.md,
    borderRadius: R.md,
    backgroundColor: C.surface,
  },
  thumb: { width: 56, height: 56, borderRadius: R.sm },
  load: { fontFamily: F.display, fontSize: 18, color: C.text, fontVariant: ['tabular-nums'] },
  iconBtn: { width: 48, height: 56, alignItems: 'center', justifyContent: 'center' },
  iconBtnSm: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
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
