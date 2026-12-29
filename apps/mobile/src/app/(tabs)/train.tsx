import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, estimateMinutes, targetFor, weekRule } from '@/domain/plan';
import { BLOCK, SESSIONS, sessionName, WEEKDAY_SESSION, WEEKS, type SessionKey } from '@/domain/program';
import { CARDIO, cardioLabel, type CardioKind } from '@/domain/cardio';
import { fmtDay, fmtDayLong } from '@/ui/format';
import type { CardioRow, WorkoutRow } from '@/store/db';
import { useDistUnit } from '@/store/distUnit';
import { minutesBetween } from '@/store/sets';
import { syncAll } from '@/store/sync';
import { CardioSheet } from '@/ui/CardioSheet';
import { Button, Card, Icon, SectionHeader } from '@/ui/kit';
import { C, R, S, T } from '@/ui/theme';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function Train() {
  const dist = useDistUnit();
  const db = useSQLiteContext();
  const week = blockWeek();
  const [history, setHistory] = useState<(WorkoutRow & { sets: number })[]>([]);
  const [cardio, setCardio] = useState<CardioRow[]>([]);
  const [cardioOpen, setCardioOpen] = useState(false);
  const [editing, setEditing] = useState<CardioRow | null>(null);
  const loadCardio = useCallback(() => {
    db.getAllAsync<CardioRow>('SELECT * FROM cardio ORDER BY created_at DESC LIMIT 10').then(setCardio);
  }, [db]);

  const saved = () => {
    loadCardio();
    syncAll(db).catch(() => {});
  };

  useFocusEffect(
    useCallback(() => {
      db.getAllAsync<WorkoutRow & { sets: number }>(
        `SELECT w.*, (SELECT COUNT(*) FROM workout_set s WHERE s.workout_id = w.id AND s.kind != 'warmup') AS sets
         FROM workout w WHERE finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 30`,
      ).then(setHistory);
      loadCardio();
    }, [db, loadCardio]),
  );

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={T.headline}>{BLOCK.name}</Text>
      <Text style={[T.body, { color: C.muted, marginTop: 2 }]}>
        {BLOCK.weeks} weeks{BLOCK.summary ? ` · ${BLOCK.summary}` : ''} · started {fmtDay(BLOCK.start)}
      </Text>

      <View style={styles.weeks}>
        {WEEKS.map((w, i) => {
          const n = i + 1;
          const current = n === week;
          return (
            <View key={n} style={[styles.week, current && styles.weekNow, n < week && { opacity: 0.55 }]}>
              <Text style={[T.title, current && { color: C.accentInk }]}>{n}</Text>
              <Text style={[T.caption, current && { color: C.accentInk }]} numberOfLines={1}>
                {w.deload ? 'Deload' : `RIR ${w.compoundRir}`}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={[T.label, { marginTop: S.sm }]}>
        This week: {weekRule(week).label}. {weekRule(week).note ?? ''}
      </Text>

      <SectionHeader title="Sessions" />
      <View style={{ gap: S.sm }}>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const k = WEEKDAY_SESSION[d] as SessionKey | null;
          const s = k ? SESSIONS[k] : undefined;
          if (!k || !s) return null;
          const sets = s.slots.reduce((n, sl) => n + targetFor(sl, week).sets, 0);
          return (
            <Card key={d} onPress={() => router.push(`/preview/${k}`)} style={{ padding: S.md }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={T.title}>{s.name}</Text>
                  <Text style={[T.caption, { marginTop: 2 }]}>
                    {DAY[d]} · {s.slots.length} exercises · {sets} sets · ~{estimateMinutes(s, week)} min
                  </Text>
                </View>
                <Icon name="chevron-right" color={C.muted} />
              </View>
            </Card>
          );
        })}
      </View>

      <SectionHeader title="Cardio" action={<Button kind="tonal" icon="plus" label="Log cardio" onPress={() => setCardioOpen(true)} />} />
      {cardio.length === 0 ? (
        <Text style={[T.body, { color: C.muted }]}>Stairmaster, treadmill, bike: log time plus speed, incline or level as the console shows.</Text>
      ) : (
        cardio.map((c) => (
          <Pressable key={c.id} style={styles.histRow} onPress={() => setEditing(c)} accessibilityHint="Edit" android_ripple={{ color: C.lineSoft }}>
            <Icon name={(CARDIO[c.kind as CardioKind] ?? CARDIO.other).icon as never} size={20} color={C.muted} />
            <View style={{ flex: 1, marginLeft: S.sm }}>
              <Text style={T.bodyStrong}>{cardioLabel(c, dist)}</Text>
              <Text style={T.caption}>{fmtDayLong(c.created_at)} · {c.created_at.slice(11, 16)}</Text>
            </View>
          </Pressable>
        ))
      )}

      <SectionHeader title="History" />
      {history.length === 0 ? (
        <Text style={[T.body, { color: C.muted }]}>
          Sessions logged in bulk-os show up here. Your Liftoff history feeds the “last time” numbers.
        </Text>
      ) : (
        history.map((w) => (
          <Pressable key={w.id} style={styles.histRow} onPress={() => router.push(`/summary/${w.id}`)} android_ripple={{ color: C.lineSoft }}>
            <View style={{ flex: 1 }}>
              <Text style={T.bodyStrong}>
                {sessionName(w.session_key)} · week {w.block_week}
              </Text>
              <Text style={T.caption}>
                {fmtDayLong(w.started_at)} · {w.sets} sets · {minutesBetween(w.started_at, w.finished_at!)} min
              </Text>
            </View>
            <Icon name="chevron-right" color={C.faint} />
          </Pressable>
        ))
      )}
      <CardioSheet visible={cardioOpen} workoutId={null} onClose={() => setCardioOpen(false)} onSaved={saved} />
      <CardioSheet visible={!!editing} workoutId={editing?.workout_id ?? null} editing={editing} onClose={() => setEditing(null)} onSaved={saved} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: S.xxl },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.md },
  weeks: { flexDirection: 'row', gap: 6, marginTop: S.lg },
  week: { flex: 1, minHeight: 64, borderRadius: R.md, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.lineSoft },
  weekNow: { backgroundColor: C.text, borderColor: C.text },
  histRow: { flexDirection: 'row', alignItems: 'center', minHeight: 60, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
});
