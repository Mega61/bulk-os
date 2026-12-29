import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { gearName } from '@/domain/gear';
import { e1rm, hardSets, targetFor } from '@/domain/plan';
import { cardioLabel, whenOf } from '@/domain/cardio';
import { BLOCK, SESSIONS, sessionName } from '@/domain/program';
import { showKg } from '@/domain/units';
import type { CardioRow, SetRow, WorkoutRow } from '@/store/db';
import { useDistUnit } from '@/store/distUnit';
import { recentSessions } from '@/store/history';
import { deleteWorkout, minutesBetween, removeSet, setWorkoutTimes, updateSet } from '@/store/sets';
import { syncAll } from '@/store/sync';
import { CardioSheet } from '@/ui/CardioSheet';
import { CARDIO, type CardioKind } from '@/domain/cardio';
import { fmtDayLong } from '@/ui/format';
import { Button, Card, Icon, Tally, useConfirm } from '@/ui/kit';
import { SetEditSheet } from '@/ui/SetEditSheet';
import { C, R, S, T } from '@/ui/theme';
import { TimeField } from '@/ui/WhenRow';

type Line = { slot: number; exercise: string; sets: SetRow[]; target: number; best: number; prev: number | null };

const hard = (l: SetRow[]) => l.filter((s) => s.kind !== 'warmup');

export default function Summary() {
  const dist = useDistUnit();
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [w, setW] = useState<WorkoutRow | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [cardio, setCardio] = useState<CardioRow[]>([]);
  const [editing, setEditing] = useState<SetRow | null>(null);
  const [cardioEdit, setCardioEdit] = useState<CardioRow | null>(null);
  const { sheet, confirm } = useConfirm();
  const [rev, setRev] = useState(0);
  const [badTime, setBadTime] = useState(false);
  const reload = () => setRev((r) => r + 1);

  useEffect(() => {
    (async () => {
      const wk = await db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE id = ?', id);
      if (!wk) return;
      setW(wk);
      const session = SESSIONS[wk.session_key];
      const rows = await db.getAllAsync<SetRow>('SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index', id);
      const out: Line[] = [];
      // Slots of the program plus any it no longer has: sessions outlive the block they were done in.
      const count = Math.max(session?.slots.length ?? 0, ...rows.map((r) => r.slot_index + 1));
      for (let i = 0; i < count; i++) {
        const sets = rows.filter((r) => r.slot_index === i);
        const slot = session?.slots[i];
        const exercise = sets[0]?.exercise ?? slot?.exercise;
        if (!exercise) continue;
        const best = Math.max(0, ...hardSets(sets).map((s) => e1rm(s.weight_kg, s.reps, s.rir ?? 0)));
        // Against the time before this one, on the same machine and with the same gear.
        const work = sets.find((s) => s.kind !== 'warmup');
        const [last] = await recentSessions(db, exercise, { exclude: id, machine: work?.machine ?? '', gear: work?.gear ?? '', before: wk.started_at, limit: 1 });
        const prevSets = last ? hardSets(last.sets) : [];
        const prev = prevSets.length ? Math.max(...prevSets.map((s) => e1rm(s.weight_kg, s.reps, s.rir ?? 0))) : null;
        out.push({ slot: i, exercise, sets, target: slot && wk.block_week <= BLOCK.weeks ? targetFor(slot, wk.block_week).sets : hard(sets).length, best, prev });
      }
      setLines(out);
      setCardio(await db.getAllAsync<CardioRow>('SELECT * FROM cardio WHERE workout_id = ? ORDER BY id', id));
    })();
  }, [db, id, rev]);

  if (!w) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const done = lines.reduce((n, l) => n + hard(l.sets).length, 0);
  const planned = lines.reduce((n, l) => n + l.target, 0);
  const volume = lines.reduce((v, l) => v + hard(l.sets).reduce((a, s) => a + s.weight_kg * s.reps, 0), 0);
  const minutes = w.finished_at ? minutesBetween(w.started_at, w.finished_at) : null;
  const firstSet = lines.flatMap((l) => l.sets.map((s) => s.created_at)).sort()[0];
  const lead = firstSet && firstSet > w.started_at ? minutesBetween(w.started_at, firstSet) : 0;
  const setTimes = async (start: string, end: string) => {
    const ok = await setWorkoutTimes(db, w, start, end);
    setBadTime(!ok);
    if (ok) {
      reload();
      syncAll(db).catch(() => {});
    }
    return ok;
  };
  const ups = lines.filter((l) => l.sets.length && l.prev !== null && l.best > l.prev * 1.005).length;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: `${sessionName(w.session_key)} · week ${w.block_week}` }} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={T.display}>{done >= planned ? 'Session done' : `${done} of ${planned} sets`}</Text>
        <Text style={[T.body, { color: C.muted, marginTop: 4 }]}>
          {fmtDayLong(w.started_at)}
          {minutes ? ` · ${minutes} min` : ''} · {Math.round(volume).toLocaleString('en-US')} kg moved
        </Text>
        {w.finished_at ? (
          <>
            <View style={styles.times}>
              <TimeField label="Started" value={w.started_at.slice(11, 16)} onChange={(t) => setTimes(t, w.finished_at!.slice(11, 16))} />
              <TimeField label="Finished" value={w.finished_at.slice(11, 16)} onChange={(t) => setTimes(w.started_at.slice(11, 16), t)} />
            </View>
            {badTime ? (
              <Text style={[T.caption, { color: C.warn, marginTop: S.xs }]}>That would make it longer than 6 hours. Not changed.</Text>
            ) : lead > 1 ? (
              <Text style={[T.caption, { marginTop: S.xs }]}>First set after {lead} min</Text>
            ) : null}
          </>
        ) : null}
        {ups > 0 ? (
          <View style={styles.banner}>
            <Icon name="trending-up" color={C.done} />
            <Text style={T.bodyStrong}>
              Stronger on {ups} exercise{ups > 1 ? 's' : ''} than last time
            </Text>
          </View>
        ) : null}

        <View style={{ marginTop: S.lg, gap: S.sm }}>
          {lines.filter((l) => l.sets.length).map((l) => {
            const delta = l.prev && l.best ? Math.round(((l.best - l.prev) / l.prev) * 100) : null;
            return (
              <Card key={l.slot} style={{ padding: S.md }}>
                <View style={styles.rowBetween}>
                  <Text style={[T.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                    {l.exercise}
                  </Text>
                  <Tally done={hard(l.sets).length} total={l.target} size="sm" />
                </View>
                {l.sets.length ? (
                  <View style={[styles.rowBetween, { marginTop: 6 }]}>
                    <View style={styles.setWrap}>
                      {l.sets.map((s) => (
                        <Pressable key={s.id} onPress={() => setEditing(s)} style={styles.setChip} accessibilityHint="Tap to edit">
                          <Text style={[T.label, { color: s.kind === 'warmup' ? C.muted : C.text }]}>
                            {`${s.kind === 'warmup' ? 'warm-up ' : ''}${s.unit === 'lb' && s.weight_in != null ? `${s.weight_in}lb` : showKg(s.weight_kg, 'kg')}×${s.reps}${s.rir !== null && s.kind !== 'warmup' ? `@${s.rir}` : ''}${s.gear ? ` ${gearName(s.gear)}` : ''}`}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    {delta !== null ? (
                      <Text style={[T.label, { color: delta > 0 ? C.done : delta < 0 ? C.warn : C.muted }]}>
                        e1RM {delta > 0 ? '+' : ''}
                        {delta}%
                      </Text>
                    ) : null}
                  </View>
                ) : (
                  <Text style={[T.caption, { marginTop: 6 }]}>Skipped</Text>
                )}
              </Card>
            );
          })}
        </View>
        {cardio.map((c) => (
          <Card
            key={c.id}
            style={{ padding: S.md, marginTop: S.sm }}
            onPress={() => setCardioEdit(c)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
              <Icon name={(CARDIO[c.kind as CardioKind] ?? CARDIO.other).icon as never} size={20} color={C.muted} />
              <Text style={[T.bodyStrong, { flex: 1 }]}>{cardioLabel(c, dist)}</Text>
              <Text style={T.label}>{whenOf(c.notes) === 'before' ? 'Before' : whenOf(c.notes) === 'after' ? 'After' : 'Before / after?'}</Text>
            </View>
          </Card>
        ))}
        {lines.some((l) => !l.sets.length) ? (
          <Text style={[T.body, { color: C.muted, marginTop: S.md }]}>
            Skipped: {lines.filter((l) => !l.sets.length).map((l) => l.exercise).join(' · ')}
          </Text>
        ) : null}
        <Text style={[T.caption, { marginTop: S.md }]}>
          e1RM compares today&apos;s best set with your last session on that exercise (reps + RIR, Epley).
        </Text>
        <Button label="Done" size="lg" style={{ marginTop: S.xl }} onPress={() => router.replace('/')} />
        <Button
          label="Delete session"
          kind="text"
          icon="delete-outline"
          style={{ marginTop: S.sm }}
          onPress={() =>
            confirm({
              title: 'Delete this session?',
              body: 'Its sets and cardio are removed here and on the server.',
              confirm: 'Delete session',
              destructive: true,
              onConfirm: async () => {
                await deleteWorkout(db, id);
                syncAll(db).catch(() => {});
                router.replace('/');
              },
            })
          }
        />
      </ScrollView>
      {sheet}
      <CardioSheet
        visible={!!cardioEdit}
        workoutId={id}
        editing={cardioEdit}
        onClose={() => setCardioEdit(null)}
        onSaved={() => {
          reload();
          syncAll(db).catch(() => {});
        }}
      />
      {editing ? (
        <SetEditSheet
          key={editing.id}
          set={editing}
          onClose={() => setEditing(null)}
          onSave={async (e) => {
            setEditing(null);
            await updateSet(db, editing.id, e);
            reload();
            syncAll(db).catch(() => {});
          }}
          onDelete={async () => {
            setEditing(null);
            await removeSet(db, editing.id);
            reload();
            syncAll(db).catch(() => {});
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: S.xxl },
  times: { flexDirection: 'row', gap: S.sm, marginTop: S.md },
  setWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flex: 1 },
  setChip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: S.sm, borderRadius: R.sm, backgroundColor: C.surface2 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.md },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.sm,
    marginTop: S.lg,
    backgroundColor: C.surface2,
    borderRadius: 12,
    paddingHorizontal: S.md,
    minHeight: 48,
  },
});
