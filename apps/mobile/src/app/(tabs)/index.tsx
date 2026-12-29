import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { blockOver, blockWeek, estimateMinutes, targetFor, weekRule, weekStatus, WEEK_ORDER, type DoneWorkout } from '@/domain/plan';
import { BLOCK, SESSIONS, sessionName, type SessionKey } from '@/domain/program';
import { loadTargets, OFFLINE, type Targets } from '@/store/api';
import { startNextBlock } from '@/store/coach';
import { dayTotals, localStamp } from '@/store/food';
import { syncAll, type SyncState } from '@/store/sync';
import { thisWeek } from '@/store/history';
import { useProfile } from '@/store/profile';
import type { WorkoutRow } from '@/store/db';
import { refreshSurfaces } from '@/surfaces/notify';
import { connectHealth, healthConnected, lastHealth, syncHealth, type HealthSummary } from '@/store/health';
import { fmtDayLong } from '@/ui/format';
import { Button, Card, Icon, ProgressBar, SectionHeader } from '@/ui/kit';
import { C, R, S, T } from '@/ui/theme';

const hm = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Something the server refused. Being offline is normal and not worth a warning here. */
const problemIn = (s: SyncState) => Object.values(s).find((p) => p?.error && p.error !== OFFLINE)?.error ?? null;

export default function Today() {
  const db = useSQLiteContext();
  const now = new Date();
  const week = blockWeek(now);
  const rule = weekRule(week);
  const [open, setOpen] = useState<(WorkoutRow & { sets: number }) | null>(null);
  const [done, setDone] = useState<DoneWorkout[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [hcOn, setHcOn] = useState<boolean | null>(null);
  const [eaten, setEaten] = useState({ kcal: 0, protein_g: 0 });
  const [problem, setProblem] = useState<string | null>(null);
  const [blockMsg, setBlockMsg] = useState<string | null>(null);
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
            `SELECT w.*, (SELECT COUNT(*) FROM workout_set s WHERE s.workout_id = w.id AND s.kind != 'warmup') AS sets
             FROM workout w WHERE finished_at IS NULL ORDER BY started_at DESC`,
          ),
        );
        setDone(await thisWeek(db));
        setEaten(await dayTotals(db));
        // A pull can bring in sessions or meals logged elsewhere (another app, a reinstall): recount.
        syncAll(db)
          .then(async (r) => {
            setProblem(problemIn(r.state));
            if (!r.pulled) return;
            setDone(await thisWeek(db));
            setEaten(await dayTotals(db));
          })
          .catch(() => {});
        refreshHealth();
        setTargets((await loadTargets(db)).targets);
        refreshSurfaces(db).catch(() => {});
      })();
    }, [db, refreshHealth]),
  );

  const ws = weekStatus(done, now);
  const sug = ws.suggestion;
  // Today's card: today's session, or a missed one to catch up. "Ahead" only shows as an option on a rest day.
  const todayKey = sug && sug.kind !== 'ahead' && !ws.trainedToday ? sug.key : null;
  const session = todayKey ? SESSIONS[todayKey] : null;
  const restCopy =
    goal === 'lose'
      ? `Recovery day. Walk${stepsTarget ? ` ${stepsTarget.toLocaleString('en-US')} steps` : ''}, hit your protein, sleep 7–9 h, weigh in tomorrow morning.`
      : 'Recovery is when you grow. Hit your protein, sleep 7–9 h, weigh in tomorrow morning.';
  const totalSets = session ? session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0) : 0;
  const dateLabel = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={T.headline}>{dateLabel}</Text>
      <Text style={[T.body, { color: C.muted, marginTop: 2 }]}>
        {blockOver(now) ? `${BLOCK.name} finished` : `Week ${week} of ${BLOCK.weeks} · ${rule.label}`}
      </Text>
      {problem ? (
        <Pressable style={styles.problem} onPress={() => router.push('/progress')}>
          <Icon name="alert-circle-outline" color={C.warn} />
          <Text style={[T.label, { color: C.warn, flex: 1 }]} numberOfLines={2}>
            Sync: {problem}
          </Text>
        </Pressable>
      ) : null}

      {blockOver(now) ? (
        <Card style={{ marginTop: S.lg }}>
          <Text style={T.title}>{BLOCK.name} done</Text>
          <Text style={[T.body, { color: C.muted, marginTop: 4 }]}>Run it again from week 1, with the loads you reached.</Text>
          <Button
            label="Start the next block"
            size="lg"
            style={{ marginTop: S.md }}
            onPress={() => {
              setBlockMsg(null);
              startNextBlock(db).catch((e: Error) => setBlockMsg(e.message));
            }}
          />
          {blockMsg ? <Text style={[T.label, { color: C.warn, marginTop: S.sm }]}>{blockMsg}</Text> : null}
        </Card>
      ) : null}

      {open ? (
        <Card tone="active" style={{ marginTop: S.lg }} onPress={() => router.push(`/session/${open.session_key}`)}>
          <View style={styles.rowBetween}>
            <Text style={T.title}>{sessionName(open.session_key)} in progress</Text>
            <Icon name="chevron-right" color={C.muted} />
          </View>
          <Text style={[T.label, { marginTop: 4 }]}>
            {open.sets} sets logged · started {open.started_at.slice(0, 10) === localStamp().slice(0, 10) ? open.started_at.slice(11, 16) : fmtDayLong(open.started_at)}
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
          {sug?.kind === 'catchup' ? <Text style={[T.label, { marginBottom: 4 }]}>Catch up · planned for {DAYS[sug.plannedDay]}</Text> : null}
          <View style={styles.rowBetween}>
            <Text style={T.display}>{session.name}</Text>
            <Text style={[T.label, { textAlign: 'right' }]}>
              {totalSets} sets{'\n'}~{estimateMinutes(session, week)} min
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
          <Text style={T.title}>{ws.trainedToday ? 'Trained today ✓' : sug ? 'Rest day' : 'Week done ✓'}</Text>
          <Text style={[T.body, { color: C.muted, marginTop: 4 }]}>{restCopy}</Text>
          {sug?.kind === 'ahead' && !ws.trainedToday ? (
            // Gym closed later this week (holiday, trip)? Do the next one now.
            <Button
              label={`Train ahead: ${SESSIONS[sug.key]?.name ?? sug.key}`}
              kind="tonal"
              icon="calendar-arrow-left"
              style={{ marginTop: S.md }}
              onPress={() => router.push(`/preview/${sug.key}`)}
            />
          ) : null}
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
        {WEEK_ORDER.map((d) => {
          // What actually happened that day wins; otherwise what's planned (faded once it was done another day).
          const did = [...ws.slots.filter((s) => s.doneOn === d).map((s) => s.key), ...ws.extra.filter((e) => e.day === d).map((e) => e.key)];
          const planned = ws.slots.find((s) => s.day === d);
          const moved = !did.length && planned?.doneOn != null;
          const missed = !did.length && planned && planned.doneOn === null && WEEK_ORDER.indexOf(d) < WEEK_ORDER.indexOf(now.getDay());
          const k = did[0] ?? planned?.key ?? null;
          const isToday = d === now.getDay();
          return (
            <Pressable
              key={d}
              disabled={!k}
              onPress={() => k && router.push(`/preview/${k}`)}
              style={[styles.day, isToday && styles.dayToday]}>
              <Text style={[T.caption, isToday && { color: C.text }]}>{DAYS[d]}</Text>
              <Text style={[T.label, { color: k && !moved ? C.text : C.faint, marginTop: 2 }]} numberOfLines={2}>
                {did.length ? did.map((x) => SESSIONS[x]?.name ?? x).join(' + ') : k ? (SESSIONS[k]?.name ?? k) : 'Rest'}
              </Text>
              <View
                style={[
                  styles.dayMark,
                  did.length > 0 && { backgroundColor: C.done },
                  moved && { backgroundColor: C.done, opacity: 0.35 },
                  missed && { backgroundColor: C.warn },
                  !k && { opacity: 0 },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      <SectionHeader title="Food today" />
      <Card onPress={() => router.push('/food')}>
        {targets ? (
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={T.title}>
                {Math.round(eaten.protein_g)} / {targets.protein_g} g protein
              </Text>
              <View style={{ marginVertical: S.sm }}>
                <ProgressBar value={eaten.protein_g} total={targets.protein_g} />
              </View>
              <Text style={T.label}>
                {Math.round(eaten.kcal).toLocaleString('en-US')} / {targets.kcal.toLocaleString('en-US')} kcal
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
  problem: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 48, marginTop: S.md, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface },
  dayMark: { width: 16, height: 4, borderRadius: 2, backgroundColor: C.surface3, marginTop: 8 },
});
