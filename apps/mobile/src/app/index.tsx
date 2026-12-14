import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import { router, useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, sessionForToday, targetFor, weekRule } from '@/domain/plan';
import { BLOCK, SESSIONS, type SessionKey } from '@/domain/program';
import { API_TOKEN, getMeta, loadTargets, OPENSCALE_WEBHOOK, syncWorkouts, type Targets } from '@/store/api';
import type { WorkoutRow } from '@/store/db';
import { C, F, R, S, T } from '@/ui/theme';

type Recent = WorkoutRow & { sets: number };

export default function Today() {
  const db = useSQLiteContext();
  const week = blockWeek();
  const rule = weekRule(week);
  const todayKey = sessionForToday();
  const [recent, setRecent] = useState<Recent[]>([]);
  const [open, setOpen] = useState<WorkoutRow | null>(null);
  const [targets, setTargets] = useState<{ targets: Targets | null; offline: boolean } | null>(null);
  const [sync, setSync] = useState('');

  const runSync = useCallback(async () => {
    setSync('Syncing…');
    try {
      const r = await syncWorkouts(db);
      setSync(`Synced ${r.workouts} workouts · ${r.sets} sets`);
    } catch (e) {
      const last = await getMeta(db, 'last_sync');
      setSync(`Offline (${(e as Error).message})${last ? ` · last sync ${last.slice(0, 16).replace('T', ' ')}` : ''}`);
    }
  }, [db]);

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
        setTargets(await loadTargets(db));
        runSync();
      })();
    }, [db, runSync]),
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

      <TargetsCard data={targets} />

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

      <Text style={[T.small, styles.section]}>Connections</Text>
      <Text style={T.small}>{sync || 'Not synced yet'}</Text>
      <Pressable style={styles.ghost} onPress={runSync}>
        <Text style={T.body}>Sync now</Text>
      </Pressable>
      <Pressable
        style={styles.ghost}
        onPress={async () => {
          await Clipboard.setStringAsync(OPENSCALE_WEBHOOK);
          setSync('Copied webhook URL: paste it in openScale sync → Webhook → URL');
        }}>
        <Text style={T.body}>Copy openScale webhook URL</Text>
      </Pressable>
      <Pressable
        style={styles.ghost}
        onPress={async () => {
          await Clipboard.setStringAsync(`Bearer ${API_TOKEN}`);
          setSync('Copied auth header: paste it in openScale sync → Webhook → Authorization');
        }}>
        <Text style={T.body}>Copy openScale auth header</Text>
      </Pressable>
      <Pressable style={styles.ghost} onPress={exportAll}>
        <Text style={T.body}>Export log (JSON)</Text>
      </Pressable>
    </ScrollView>
  );
}

function TargetsCard({ data }: { data: { targets: Targets | null; offline: boolean } | null }) {
  const t = data?.targets;
  if (!t) {
    return (
      <View style={styles.card}>
        <Text style={T.small}>{data ? 'Targets unavailable: connect Tailscale and reopen' : 'Loading targets…'}</Text>
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={T.small}>{"Today's food"}{data?.offline ? ' · offline copy' : ''}</Text>
        <Text style={T.small}>{t.status}</Text>
      </View>
      <View style={styles.macros}>
        <Macro label="kcal" value={t.kcal} />
        <Macro label="protein" value={`${t.protein_g} g`} />
        <Macro label="carbs" value={`${t.carbs_g} g`} />
        <Macro label="fat" value={`${t.fat_g} g`} />
      </View>
      <Text style={[T.small, { marginTop: S.sm }]}>
        {t.protein_per_meal_g} g protein × 4 meals
        {t.trend_weight_kg ? ` · trend ${t.trend_weight_kg} kg` : ''}
        {t.weekly_rate_kg !== null ? ` · ${t.weekly_rate_kg > 0 ? '+' : ''}${t.weekly_rate_kg} kg/wk` : ''}
      </Text>
    </View>
  );
}

function Macro({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Text style={T.num}>{value}</Text>
      <Text style={T.small}>{label}</Text>
    </View>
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
  primaryText: { color: C.accentInk, fontSize: 17, fontFamily: F.display },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  chip: { backgroundColor: C.surface, borderRadius: R.md, paddingVertical: 12, paddingHorizontal: 18, borderWidth: 1, borderColor: C.line },
  row: { paddingVertical: S.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  macros: { flexDirection: 'row', justifyContent: 'space-between', marginTop: S.sm },
  ghost: { marginTop: S.md, padding: 14, borderRadius: R.md, borderWidth: 1, borderColor: C.line, alignItems: 'center' },
});
