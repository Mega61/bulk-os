import { File, Paths } from 'expo-file-system';
import { router, useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, sessionForToday, targetFor, weekRule } from '@/domain/plan';
import { BLOCK, SESSIONS, type SessionKey } from '@/domain/program';
import type { WorkoutRow } from '@/store/db';
import { C, R, S, T } from '@/ui/theme';

type Recent = WorkoutRow & { sets: number };

export default function Today() {
  const db = useSQLiteContext();
  const week = blockWeek();
  const rule = weekRule(week);
  const todayKey = sessionForToday();
  const [recent, setRecent] = useState<Recent[]>([]);
  const [open, setOpen] = useState<WorkoutRow | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        setRecent(
          await db.getAllAsync<Recent>(
            `SELECT w.*, (SELECT COUNT(*) FROM workout_set s WHERE s.workout_id = w.id) AS sets
             FROM workout w ORDER BY started_at DESC LIMIT 10`,
          ),
        );
        setOpen(await db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE finished_at IS NULL ORDER BY started_at DESC'));
      })();
    }, [db]),
  );

  const exportAll = async () => {
    const workouts = await db.getAllAsync('SELECT * FROM workout ORDER BY started_at');
    const sets = await db.getAllAsync('SELECT * FROM workout_set ORDER BY workout_id, slot_index, set_index');
    const file = new File(Paths.cache, `bulkos-export-${new Date().toISOString().slice(0, 10)}.json`);
    await file.write(JSON.stringify({ exported_at: new Date().toISOString(), workouts, sets }, null, 1));
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
  };

  const start = (key: SessionKey) => router.push({ pathname: '/session/[key]', params: { key } });

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={T.small}>
        {BLOCK.name} · Week {week} of {BLOCK.weeks}
      </Text>
      <Text style={[T.h1, { marginTop: 2 }]}>{rule.label}</Text>
      <Text style={[T.body, { color: C.muted, marginTop: S.xs }]}>
        Compounds RIR {rule.compoundRir} · Isolations RIR {rule.isolationRir}
        {rule.lastSetFailure ? ' · last isolation set to failure' : ''}
      </Text>
      {rule.note ? <Text style={[T.small, { color: C.warn, marginTop: S.xs }]}>{rule.note}</Text> : null}

      {open ? (
        <Pressable style={[styles.card, styles.resume]} onPress={() => start(open.session_key as SessionKey)}>
          <Text style={[T.h2, { color: C.accentInk }]}>Resume {SESSIONS[open.session_key as SessionKey].name}</Text>
          <Text style={{ color: C.accentInk }}>Started {open.started_at.slice(11, 16)}</Text>
        </Pressable>
      ) : null}

      {todayKey ? (
        <SessionCard keyName={todayKey} week={week} highlight onStart={start} />
      ) : (
        <View style={styles.card}>
          <Text style={T.h2}>Rest day</Text>
          <Text style={T.small}>Eat your protein, sleep, weigh in tomorrow morning.</Text>
        </View>
      )}

      <Text style={[T.small, styles.section]}>Other sessions</Text>
      <View style={styles.chips}>
        {(Object.keys(SESSIONS) as SessionKey[])
          .filter((k) => k !== todayKey)
          .map((k) => (
            <Pressable key={k} style={styles.chip} onPress={() => start(k)}>
              <Text style={T.body}>{SESSIONS[k].name}</Text>
            </Pressable>
          ))}
      </View>

      <Text style={[T.small, styles.section]}>Recent</Text>
      {recent.length === 0 ? <Text style={T.small}>Nothing logged yet.</Text> : null}
      {recent.map((w) => (
        <View key={w.id} style={styles.row}>
          <Text style={T.body}>
            {SESSIONS[w.session_key as SessionKey]?.name ?? w.session_key} · wk {w.block_week}
          </Text>
          <Text style={T.small}>
            {w.started_at.slice(0, 10)} · {w.sets} sets{w.finished_at ? '' : ' · in progress'}
          </Text>
        </View>
      ))}

      <Pressable style={styles.ghost} onPress={exportAll}>
        <Text style={T.body}>Export log (JSON)</Text>
      </Pressable>
    </ScrollView>
  );
}

function SessionCard({
  keyName,
  week,
  highlight,
  onStart,
}: {
  keyName: SessionKey;
  week: number;
  highlight?: boolean;
  onStart: (k: SessionKey) => void;
}) {
  const s = SESSIONS[keyName];
  return (
    <View style={[styles.card, highlight && { borderColor: C.accent }]}>
      <Text style={T.small}>Today</Text>
      <Text style={T.h2}>{s.name}</Text>
      <View style={{ marginTop: S.sm, gap: 6 }}>
        {s.slots.map((slot, i) => {
          const t = targetFor(slot, week);
          return (
            <View key={i} style={styles.slotLine}>
              <Text style={[T.body, { flex: 1 }]} numberOfLines={1}>
                {slot.priority ? '▲ ' : ''}
                {slot.exercise}
              </Text>
              <Text style={T.small}>
                {t.sets}×{t.reps} · RIR {t.rir}
              </Text>
            </View>
          );
        })}
      </View>
      <Pressable style={styles.primary} onPress={() => onStart(keyName)}>
        <Text style={styles.primaryText}>Start {s.name}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: 48 },
  section: { marginTop: S.xl, marginBottom: S.sm, textTransform: 'uppercase', letterSpacing: 1 },
  card: { marginTop: S.lg, backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, borderWidth: 1, borderColor: C.line },
  resume: { backgroundColor: C.accent, borderColor: C.accent },
  slotLine: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
  primary: { marginTop: S.lg, backgroundColor: C.accent, borderRadius: R.md, paddingVertical: 16, alignItems: 'center' },
  primaryText: { color: C.accentInk, fontSize: 17, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  chip: { backgroundColor: C.surface, borderRadius: R.md, paddingVertical: 12, paddingHorizontal: 18, borderWidth: 1, borderColor: C.line },
  row: { paddingVertical: S.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  ghost: { marginTop: S.xl, padding: 14, borderRadius: R.md, borderWidth: 1, borderColor: C.line, alignItems: 'center' },
});
