import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CARDIO, planLabel, type CardioPlan, type CardioWhen } from '@/domain/cardio';
import { blockWeek, estimateMinutes, plannedSet, setsPerMuscle, targetFor, workingSets } from '@/domain/plan';
import { PRIMARY, SESSIONS, type SessionKey } from '@/domain/program';
import { showKg, type Unit } from '@/domain/units';
import { plannedCardio } from '@/store/cardioPlan';
import { lastPerformance } from '@/store/history';
import { currentMachine, setCurrentMachine } from '@/store/machines';
import { latestPhoto, takeExercisePhoto } from '@/store/photos';
import { defaultPlan, loadPlan, savePlan, type SessionPlan } from '@/store/sessionPlan';
import { loadUnits, saveUnit } from '@/store/units';
import { ExerciseThumb } from '@/ui/Demo';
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
  const [machines, setMachines] = useState<Record<number, string>>({});
  const [cardio, setCardio] = useState<Partial<Record<CardioWhen, CardioPlan>>>({});

  useEffect(() => {
    loadPlan(db, key).then(setPlan);
    loadUnits(db).then(setUnits);
    (async () =>
      setCardio({
        before: await plannedCardio(db, key, 'before', session.cardio?.before),
        after: await plannedCardio(db, key, 'after', session.cardio?.after),
      }))();
  }, [db, key, session.cardio]);

  const nameOf = (i: number) => plan.names[i] ?? session.slots[i].exercise;
  const unitOf = (ex: string): Unit => units[ex] ?? 'kg';
  const names = session.slots.map((_, i) => nameOf(i)).join('|');

  useEffect(() => {
    (async () => {
      const l: Record<number, Last> = {};
      const p: Record<number, string | null> = {};
      const m: Record<number, string> = {};
      for (let i = 0; i < session.slots.length; i++) {
        const n = names.split('|')[i];
        m[i] = await currentMachine(db, n);
        l[i] = await lastPerformance(db, n, undefined, m[i]);
        p[i] = await latestPhoto(db, n);
      }
      setLast(l);
      setPhotos(p);
      setMachines(m);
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
  const pickMachine = async (i: number, m: string) => {
    await setCurrentMachine(db, nameOf(i), m);
    setMachines({ ...machines, [i]: m });
    setLast({ ...last, [i]: await lastPerformance(db, nameOf(i), undefined, m) });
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
          {totalSets} sets · ~{estimateMinutes(session, week)} min
        </Text>
        <Text style={[T.label, { marginTop: 4 }]}>{muscles.map(([m, n]) => `${m} ${n}`).join(' · ')}</Text>

        <View style={styles.toolbar}>
          {changed ? <Chip label="Reset" icon="restore" onPress={() => update(defaultPlan(key))} /> : <View />}
          <Chip label={editing ? 'Done' : 'Reorder'} icon={editing ? 'check' : 'swap-vertical'} selected={editing} onPress={() => setEditing(!editing)} />
        </View>

        <View style={{ gap: S.sm }}>
          {cardio.before ? <CardioRow when="before" plan={cardio.before} /> : null}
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
                  <ExerciseThumb key={`${nameOf(i)}:${photos[i] ?? ''}`} exercise={nameOf(i)} size={56} />
                </Pressable>
                <Pressable style={{ flex: 1 }} onPress={() => setMenu(i)}>
                  <Text style={T.bodyStrong} numberOfLines={2}>
                    {nameOf(i)}
                  </Text>
                  <Text style={T.caption} numberOfLines={1}>
                    {machines[i] ? `${machines[i]} · ` : ''}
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
          {cardio.after ? <CardioRow when="after" plan={cardio.after} /> : null}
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
          machine={machines[menu] ?? ''}
          onMachine={(m) => pickMachine(menu, m)}
          onUnit={(u) => setUnit(nameOf(menu), u)}
          onPhoto={() => snap(menu)}
          onSwap={(n) => swap(menu, n)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </View>
  );
}

function CardioRow({ when, plan }: { when: CardioWhen; plan: CardioPlan }) {
  return (
    <View style={styles.row}>
      <View style={styles.cardioIcon}>
        <Icon name={(CARDIO[plan.kind] ?? CARDIO.other).icon as never} size={28} color={C.muted} />
      </View>
      <View style={{ flex: 1, paddingVertical: S.sm }}>
        <Text style={T.bodyStrong}>{planLabel(plan)}</Text>
        <Text style={T.caption}>
          {when === 'before' ? 'Before lifting' : 'After lifting'}
          {plan.note ? ` · ${plan.note}` : ''}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardioIcon: { width: 56, height: 56, borderRadius: R.sm, backgroundColor: C.surface3, alignItems: 'center', justifyContent: 'center' },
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
