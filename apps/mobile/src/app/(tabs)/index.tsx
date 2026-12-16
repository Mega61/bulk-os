import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockWeek, estimateMinutes, sessionForToday, targetFor, weekRule } from '@/domain/plan';
import { BLOCK, SESSIONS, WEEKDAY_SESSION, type SessionKey } from '@/domain/program';
import { loadTargets, syncWorkouts, type Targets } from '@/store/api';
import { useProfile } from '@/store/profile';
import type { WorkoutRow } from '@/store/db';
import { refreshSurfaces } from '@/surfaces/notify';
import { connectHealth, healthConnected, lastHealth, syncHealth, type HealthSummary } from '@/store/health';
import { Button, Card, Icon, ProgressBar, SectionHeader } from '@/ui/kit';
import { C, R, S, T } from '@/ui/theme';

const hm = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}`;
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
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [hcOn, setHcOn] = useState<boolean | null>(null);
  const { goal, stepsTarget } = useProfile();

  const refreshHealth = useCallback(async () => {
    const on = await healthConnected();
    setHcOn(on);
    if (!on) return;
    setHealth(await lastHealth(db));
    const fresh = await syncHealth(db).catch(() => null);
    if (fresh) setHealth(fresh);
  }, [db]);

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
        syncWorkouts(db).catch(() => {});
        refreshHealth();
        refreshSurfaces(db).catch(() => {});
      })();
    }, [db, refreshHealth]),
  );

  const session = todayKey ? SESSIONS[todayKey] : null;
  const totalSets = session ? session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0) : 0;
  const dateLabel = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={T.headline}>{dateLabel}</Text>
      <Text style={[T.body, { color: C.muted, marginTop: 2 }]}>
        Week {week} of {BLOCK.weeks} · {rule.label}
      </Text>

      {open ? (
        <Card tone="active" style={{ marginTop: S.lg }} onPress={() => router.push(`/session/${open.session_key}`)}>
          <View style={styles.rowBetween}>
            <Text style={T.title}>{SESSIONS[open.session_key as SessionKey]?.name ?? open.session_key} in progress</Text>
            <Icon name="chevron-right" color={C.muted} />
          </View>
          <Text style={[T.label, { marginTop: 4 }]}>
            {open.sets} sets logged · started {open.started_at.slice(11, 16)}
          </Text>
          <View style={{ marginTop: S.md }}>
            <ProgressBar
              value={open.sets}
              total={(SESSIONS[open.session_key as SessionKey]?.slots ?? []).reduce((n, s) => n + targetFor(s, week).sets, 0)}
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
            {goal === 'lose'
              ? `Recovery day. Walk${stepsTarget ? ` ${stepsTarget.toLocaleString('en-US')} steps` : ''}, hit your protein, sleep 7–9 h, weigh in tomorrow morning.`
              : 'Recovery is when you grow. Hit your protein, sleep 7–9 h, weigh in tomorrow morning.'}
          </Text>
        </Card>
      )}

      {hcOn === false ? (
        <Card style={{ marginTop: S.lg }}>
          <Text style={T.title}>Sleep & steps</Text>
          <Text style={[T.body, { color: C.muted, marginTop: 4 }]}>Read them from Samsung Health through Health Connect.</Text>
          <Button
            label="Connect Health Connect"
            icon="heart-pulse"
            kind="tonal"
            style={{ marginTop: S.md }}
            onPress={() => connectHealth().then(refreshHealth).catch(() => setHcOn(false))}
          />
        </Card>
      ) : null}
      {hcOn && health ? (
        <View style={styles.healthRow}>
          <View style={styles.healthCell}>
            <Text style={T.caption}>Last night</Text>
            <Text style={T.title}>{health.night ? hm(health.night.asleep_min) : '–'}</Text>
            {health.night?.deep_min != null ? (
              <Text style={T.caption}>
                deep {hm(health.night.deep_min)} · REM {hm(health.night.rem_min ?? 0)}
              </Text>
            ) : null}
          </View>
          <View style={styles.healthCell}>
            <Text style={T.caption}>Steps</Text>
            <Text style={T.title}>{health.today?.steps != null ? health.today.steps.toLocaleString('en-US') : '–'}</Text>
            {stepsTarget ? <ProgressBar value={health.today?.steps ?? 0} total={stepsTarget} /> : null}
            {health.night?.hr_min ? <Text style={T.caption}>sleeping HR {Math.round(health.night.hr_min)}</Text> : null}
          </View>
        </View>
      ) : null}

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
              <Text style={[T.label, { color: k ? C.text : C.faint, marginTop: 2 }]}>{k ? (SESSIONS[k]?.name ?? k) : 'Rest'}</Text>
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
                {targets.weekly_rate_kg !== null && targets.status !== 'on track' ? ` · ${targets.status}` : ''}
              </Text>
            </View>
            <Icon name="chevron-right" color={C.muted} />
          </View>
        ) : (
          <Text style={T.body}>Targets load when the server is reachable (Tailscale on).</Text>
        )}
      </Card>

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: S.xxl },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: S.md },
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
  dayToday: { borderColor: C.text },
  healthRow: { flexDirection: 'row', gap: S.sm, marginTop: S.lg },
  healthCell: { flex: 1, padding: S.md, borderRadius: R.md, backgroundColor: C.surface, gap: 2 },
  dayMark: { width: 16, height: 4, borderRadius: 2, backgroundColor: C.surface3, marginTop: 8 },
});
