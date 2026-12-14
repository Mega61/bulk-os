import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, estimateMinutes, sessionForToday, targetFor, weekRule } from '@/domain/plan';
import { BLOCK, SESSIONS, WEEKDAY_SESSION, type SessionKey } from '@/domain/program';
import { loadTargets, syncWorkouts, type Targets } from '@/store/api';
import type { WorkoutRow } from '@/store/db';
import { Button, Card, Icon, ProgressBar, SectionHeader } from '@/ui/kit';
import { C, R, S, T } from '@/ui/theme';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function mondayOf(d: Date) {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

export default function Today() {
  const db = useSQLiteContext();
  const now = new Date();
  const week = blockWeek(now);
  const rule = weekRule(week);
  const todayKey = sessionForToday(now);
  const [open, setOpen] = useState<(WorkoutRow & { sets: number }) | null>(null);
  const [doneThisWeek, setDoneThisWeek] = useState<Set<string>>(new Set());
  const [targets, setTargets] = useState<Targets | null>(null);
  const [sync, setSync] = useState('');

  useFocusEffect(
    useCallback(() => {
      (async () => {
        setOpen(
          await db.getFirstAsync<WorkoutRow & { sets: number }>(
            `SELECT w.*, (SELECT COUNT(*) FROM workout_set s WHERE s.workout_id = w.id) AS sets
             FROM workout w WHERE finished_at IS NULL ORDER BY started_at DESC`,
          ),
        );
        const monday = mondayOf(new Date());
        const rows = await db.getAllAsync<{ session_key: string; started_at: string }>(
          'SELECT session_key, started_at FROM workout WHERE finished_at IS NOT NULL AND started_at >= ?',
          monday.toISOString().slice(0, 10),
        );
        setDoneThisWeek(new Set(rows.map((r) => `${new Date(r.started_at).getDay()}:${r.session_key}`)));
        setTargets((await loadTargets(db)).targets);
        try {
          await syncWorkouts(db);
          setSync('Synced');
        } catch {
          setSync('Offline · will sync later');
        }
      })();
    }, [db]),
  );

  const session = todayKey ? SESSIONS[todayKey] : null;
  const totalSets = session ? session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0) : 0;
  const dateLabel = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={T.headline}>{dateLabel}</Text>
      <Text style={[T.body, { color: C.muted, marginTop: 2 }]}>
        Week {week} of {BLOCK.weeks} · {rule.label} · compounds RIR {rule.compoundRir}, isolations {rule.isolationRir}
      </Text>
      {rule.note ? <Text style={[T.label, { color: C.warn, marginTop: S.xs }]}>{rule.note}</Text> : null}

      {open ? (
        <Card tone="active" style={{ marginTop: S.lg }} onPress={() => router.push(`/session/${open.session_key}`)}>
          <View style={styles.rowBetween}>
            <Text style={T.title}>{SESSIONS[open.session_key as SessionKey].name} in progress</Text>
            <Icon name="chevron-right" color={C.accent} />
          </View>
          <Text style={[T.label, { marginTop: 4 }]}>
            {open.sets} sets logged · started {open.started_at.slice(11, 16)}
          </Text>
          <View style={{ marginTop: S.md }}>
            <ProgressBar
              value={open.sets}
              total={SESSIONS[open.session_key as SessionKey].slots.reduce((n, s) => n + targetFor(s, week).sets, 0)}
            />
          </View>
        </Card>
      ) : null}

      {session && todayKey ? (
        <Card style={{ marginTop: S.lg }}>
          <View style={styles.rowBetween}>
            <Text style={T.display}>{session.name}</Text>
            <Text style={[T.label, { textAlign: 'right' }]}>
              {totalSets} sets{'\n'}~{estimateMinutes(session.slots, week)} min
            </Text>
          </View>
          <View style={{ marginTop: S.md, gap: 8 }}>
            {session.slots.map((slot, i) => {
              const t = targetFor(slot, week);
              return (
                <View key={i} style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    {slot.priority ? <View style={styles.prio} /> : <View style={styles.prioOff} />}
                    <Text style={T.body} numberOfLines={1}>
                      {slot.exercise}
                    </Text>
                  </View>
                  <Text style={T.label}>
                    {t.sets}×{t.reps}
                  </Text>
                </View>
              );
            })}
          </View>
          <Button
            label={open?.session_key === todayKey ? 'Resume session' : 'Preview & start'}
            icon={open?.session_key === todayKey ? 'play' : 'clipboard-text-outline'}
            size="lg"
            style={{ marginTop: S.lg }}
            onPress={() => router.push(open?.session_key === todayKey ? `/session/${todayKey}` : `/preview/${todayKey}`)}
          />
        </Card>
      ) : (
        <Card style={{ marginTop: S.lg }}>
          <Text style={T.title}>Rest day</Text>
          <Text style={[T.body, { color: C.muted, marginTop: 4 }]}>
            Recovery is when you grow. Hit your protein, sleep 7–9 h, weigh in tomorrow morning.
          </Text>
        </Card>
      )}

      <SectionHeader title="This week" />
      <View style={styles.weekRow}>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const k = WEEKDAY_SESSION[d];
          const isToday = d === now.getDay();
          const done = k ? doneThisWeek.has(`${d}:${k}`) : false;
          return (
            <Pressable
              key={d}
              disabled={!k}
              onPress={() => k && router.push(`/preview/${k}`)}
              style={[styles.day, isToday && styles.dayToday]}>
              <Text style={[T.caption, isToday && { color: C.text }]}>{DAYS[d]}</Text>
              <Text style={[T.label, { color: k ? C.text : C.faint, marginTop: 2 }]}>{k ? SESSIONS[k].name : 'Rest'}</Text>
              <View style={[styles.dayMark, done && { backgroundColor: C.done }, !k && { opacity: 0 }]} />
            </Pressable>
          );
        })}
      </View>

      <SectionHeader title="Food today" />
      <Card onPress={() => router.push('/food')}>
        {targets ? (
          <View style={styles.rowBetween}>
            <View>
              <Text style={T.title}>
                {targets.kcal.toLocaleString('en-US')} kcal · {targets.protein_g} g protein
              </Text>
              <Text style={[T.label, { marginTop: 4 }]}>
                {targets.protein_per_meal_g} g protein × 4 meals
                {targets.trend_weight_kg ? ` · trend ${targets.trend_weight_kg} kg` : ''}
              </Text>
            </View>
            <Icon name="chevron-right" color={C.muted} />
          </View>
        ) : (
          <Text style={T.body}>Targets load when the server is reachable (Tailscale on).</Text>
        )}
      </Card>

      <Text style={[T.caption, { marginTop: S.xl, textAlign: 'center' }]}>{sync}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: S.xxl },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: S.md },
  prio: { width: 4, height: 16, borderRadius: 2, backgroundColor: C.accent },
  prioOff: { width: 4, height: 16, borderRadius: 2, backgroundColor: C.surface3 },
  weekRow: { flexDirection: 'row', gap: 6 },
  day: {
    flex: 1,
    minHeight: 72,
    borderRadius: R.md,
    backgroundColor: C.surface,
    paddingVertical: S.sm,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.lineSoft,
  },
  dayToday: { borderColor: C.accent },
  dayMark: { width: 16, height: 4, borderRadius: 2, backgroundColor: C.surface3, marginTop: 8 },
});
