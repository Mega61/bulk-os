import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { addDays } from '@/domain/food';
import { gearName } from '@/domain/gear';
import { setsPerMuscle } from '@/domain/plan';
import { PRIMARY } from '@/domain/program';
import { showKg, type Unit } from '@/domain/units';
import { OPENSCALE_WEBHOOK, request } from '@/store/api';
import { applyKcal, loadReview, type Review } from '@/store/coach';
import { localStamp, today } from '@/store/food';
import { liftTrends, setsBetween, type LiftTrend } from '@/store/history';
import { apiToken } from '@/store/profile';
import { syncAll, syncState, type SyncPart, type SyncState } from '@/store/sync';
import { loadUnits } from '@/store/units';
import { addWeighIn, loadWeights, removeWaiting, removeWeighIn, type LocalWeighIn, type Weights } from '@/store/weights';
import { fmtDay } from '@/ui/format';
import { Button, Card, Icon, SectionHeader, Stepper, useConfirm } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { C, F, R, S, T } from '@/ui/theme';
import { TrendChart } from '@/ui/TrendChart';
import { WhenRow } from '@/ui/WhenRow';

type Status = {
  weight: { last: string; received: string; source: string; weight_kg: number } | null;
  workouts: { count: number } | null;
  meals: { count: number } | null;
  photos: { count: number } | null;
  health: { last: string | null; received: string | null } | null;
};
const TONE = { good: C.done, warn: C.warn, info: C.text };
type Muscle = { muscle: string; now: number; before: number };

/** "just now", "3 h ago", "2 days ago" */
function ago(iso: string | null | undefined) {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

function monday() {
  const d = new Date();
  return addDays(today(), -((d.getDay() + 6) % 7));
}

export default function Progress() {
  const db = useSQLiteContext();
  const [w, setW] = useState<{ data: Weights | null; offline: boolean; waiting: LocalWeighIn[] } | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [lifts, setLifts] = useState<LiftTrend[]>([]);
  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const [units, setUnits] = useState<Record<string, Unit>>({});
  const [state, setState] = useState<SyncState>({});
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState<{ weights?: boolean; lifts?: boolean }>({});
  const [lift, setLift] = useState<string | null>(null);
  const { sheet, confirm } = useConfirm();

  const loadServer = useCallback(async () => {
    setW(await loadWeights(db));
    setReview(await loadReview(db));
    setStatus(await request<Status>('/v1/status').catch(() => null));
    setState(await syncState(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        setUnits(await loadUnits(db));
        setLifts(await liftTrends(db));
        const start = monday();
        const count = async (a: string, b: string) => new Map(setsPerMuscle(await setsBetween(db, a, b), PRIMARY));
        const now = await count(start, addDays(start, 7));
        const before = await count(addDays(start, -7), start);
        setMuscles(
          [...new Set([...now.keys(), ...before.keys()])]
            .map((m) => ({ muscle: m, now: now.get(m) ?? 0, before: before.get(m) ?? 0 }))
            .sort((a, b) => Math.max(b.now, b.before) - Math.max(a.now, a.before)),
        );
        await loadServer();
      })();
    }, [db, loadServer]),
  );

  const sync = async () => {
    setBusy(true);
    try {
      await syncAll(db);
      await loadServer();
    } finally {
      setBusy(false);
    }
  };

  const exportAll = async () => {
    const dump: Record<string, unknown> = { exported_at: new Date().toISOString() };
    for (const t of ['workout', 'workout_set', 'cardio', 'meal', 'meal_item', 'food', 'weigh_in']) dump[t] = await db.getAllAsync(`SELECT * FROM ${t}`);
    const file = new File(Paths.cache, `bulkos-export-${today()}.json`);
    if (file.exists) file.delete();
    await file.write(JSON.stringify(dump, null, 1));
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
  };

  const data = w?.data;
  const last = data?.series.at(-1);
  const entries = data?.entries ?? [];
  const maxSets = Math.max(1, ...muscles.flatMap((m) => [m.now, m.before]));
  const rate = data?.weekly_rate_kg;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {review ? (
        <Card style={{ marginBottom: S.xl }}>
          <Text style={[T.headline, { color: TONE[review.verdict.tone] }]}>{review.verdict.title}</Text>
          <Text style={[T.body, { color: C.muted, marginTop: S.xs }]}>{review.verdict.body}</Text>
          {review.todos.map((t, i) => (
            <View key={t.title} style={styles.todo}>
              <Text style={[T.title, { width: 24, color: C.muted }]}>{i + 1}</Text>
              <View style={{ flex: 1 }}>
                <Text style={T.bodyStrong}>{t.title}</Text>
                <Text style={[T.caption, { marginTop: 2 }]}>{t.body}</Text>
                {t.kcal ? (
                  <Button
                    label={`Set ${t.kcal.toLocaleString('en-US')} kcal`}
                    style={{ marginTop: S.sm }}
                    onPress={() =>
                      confirm({
                        title: `Change your target to ${t.kcal!.toLocaleString('en-US')} kcal?`,
                        confirm: 'Change target',
                        onConfirm: () =>
                          applyKcal(t.kcal!)
                            .then(loadServer)
                            .catch((e: Error) => setMsg(e.message)),
                      })
                    }
                  />
                ) : null}
              </View>
            </View>
          ))}
          <View style={styles.facts}>
            {review.rows.map((r) => (
              <View key={r.key} style={styles.fact}>
                <View style={{ flex: 1 }}>
                  <Text style={T.bodyStrong}>{r.label}</Text>
                  <Text style={T.caption}>{r.note}</Text>
                </View>
                <Text style={[T.bodyStrong, { color: TONE[r.tone] }]}>{r.value}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
      <View style={styles.rowBetween}>
        <Text style={T.headline}>Bodyweight</Text>
        <Button label="Weigh in" icon="plus" kind="tonal" onPress={() => setAdding(true)} />
      </View>
      {w?.offline ? <Text style={[T.label, { color: C.warn, marginTop: S.sm }]}>Can&apos;t reach the server. {data ? 'Showing the last copy.' : 'Is Tailscale on?'}</Text> : null}
      {!w ? <Text style={[T.body, { color: C.muted, marginTop: S.sm }]}>Loading…</Text> : null}
      {last ? (
        <>
          <Text style={[T.display, { marginTop: S.md }]}>{last.trend} kg</Text>
          <Text style={[T.body, { color: C.muted }]}>
            Last {last.weight} kg on {fmtDay(last.day)}
            {rate !== null && rate !== undefined ? ` · ${rate > 0 ? '+' : ''}${rate} kg/week` : ' · weekly rate after 2 weeks of weigh-ins'}
          </Text>
          <View style={{ marginTop: S.md }}>
            <TrendChart points={(data?.series ?? []).slice(-90).map((p) => ({ day: p.day, value: p.trend, dot: p.weight }))} unit="kg trend" dotLabel="scale" />
          </View>
        </>
      ) : w && !w.offline ? (
        <Text style={[T.body, { color: C.muted, marginTop: S.sm }]}>No weigh-ins yet. Step on the scale with openScale open, or add one here.</Text>
      ) : null}
      {w?.waiting.map((e) => (
        <WeighRow key={e.id} when={fmtDay(e.measured_at)} kg={e.weight_kg} note="waiting to sync" onPress={() => removeWaiting(db, e.id).then(loadServer)} />
      ))}
      {entries.slice(0, showAll.weights ? 60 : 3).map((e) => (
        <WeighRow
          key={e.id}
          when={`${fmtDay(localStamp(new Date(e.measured_at)))} ${localStamp(new Date(e.measured_at)).slice(11, 16)}`}
          kg={e.weight_kg}
          note={e.source === 'openscale' ? 'scale' : e.source}
          onPress={() =>
            confirm({
              title: `Remove ${e.weight_kg} kg?`,
              body: 'It stops counting for your trend.',
              confirm: 'Remove weigh-in',
              destructive: true,
              onConfirm: async () => {
                await removeWeighIn(db, e.id);
                await sync();
              },
            })
          }
        />
      ))}
      {entries.length > 3 ? (
        <Button kind="text" label={showAll.weights ? 'Show less' : 'All weigh-ins'} onPress={() => setShowAll({ ...showAll, weights: !showAll.weights })} />
      ) : null}

      <SectionHeader title="Sets this week" />
      {muscles.length ? (
        <>
          <View style={{ gap: S.sm }}>
            {muscles.map((m) => (
              <View key={m.muscle} style={styles.muscle} accessibilityLabel={`${m.muscle}: ${m.now} sets this week, ${m.before} last week`}>
                <Text style={[T.body, { width: 88 }]} numberOfLines={1}>
                  {m.muscle}
                </Text>
                <View style={styles.track}>
                  <View style={[styles.bar, { width: `${(m.now / maxSets) * 100}%` }]} />
                  {m.before ? <View style={[styles.mark, { left: `${(m.before / maxSets) * 100}%` }]} /> : null}
                </View>
                <Text style={[T.bodyStrong, { width: 28, textAlign: 'right' }]}>{m.now}</Text>
              </View>
            ))}
          </View>
          <Text style={[T.caption, { marginTop: S.sm }]}>The line marks last week.</Text>
        </>
      ) : (
        <Text style={[T.body, { color: C.muted }]}>Train once and your sets per muscle show up here.</Text>
      )}

      <SectionHeader title="Strength" />
      {!lifts.length ? <Text style={[T.body, { color: C.muted }]}>Finish a session to start your strength history.</Text> : null}
      {lifts.slice(0, showAll.lifts ? 200 : 6).map((l) => {
        const k = `${l.exercise}|${l.machine}|${l.gear}`;
        const u = units[l.exercise] ?? 'kg';
        const first = l.points[0].e1rm;
        const now = l.points.at(-1)!.e1rm;
        const pct = Math.round((now / first - 1) * 100);
        return (
          <Pressable key={k} style={styles.lift} onPress={() => setLift(lift === k ? null : k)} android_ripple={{ color: C.lineSoft }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={T.bodyStrong} numberOfLines={1}>
                  {l.exercise}
                </Text>
                <Text style={T.caption} numberOfLines={1}>
                  {l.machine ? `${l.machine} · ` : ''}
                  {l.gear ? `${gearName(l.gear)} · ` : ''}best {showKg(l.best.weight_kg, u)} {u} × {l.best.reps}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.num}>
                  {showKg(now, u)} {u}
                </Text>
                <Text style={[T.caption, { color: pct > 0 ? C.done : pct < 0 ? C.warn : C.muted }]}>
                  {l.points.length < 2 ? 'first session' : `${pct > 0 ? '+' : ''}${pct}% in ${l.points.length} sessions`}
                </Text>
              </View>
            </View>
            {lift === k && l.points.length > 1 ? (
              <View style={{ marginTop: S.md }}>
                <TrendChart points={l.points.map((p) => ({ day: p.day, value: showKg(p.e1rm, u) }))} unit={u} height={110} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {lifts.length ? <Text style={[T.caption, { marginTop: S.sm }]}>Estimated one-rep max, from your best set and reps in reserve.</Text> : null}
      {lifts.length > 6 ? <Button kind="text" label={showAll.lifts ? 'Show less' : `All ${lifts.length} exercises`} onPress={() => setShowAll({ ...showAll, lifts: !showAll.lifts })} /> : null}

      <SectionHeader title="Sync" action={<Button kind="tonal" icon="sync" label={busy ? 'Syncing…' : 'Sync now'} disabled={busy} onPress={sync} />} />
      <SyncRow name="Workouts" part="workouts" state={state} detail={status?.workouts ? `${status.workouts.count} on the server` : ''} />
      <SyncRow name="Meals" part="food" state={state} detail={status?.meals ? `${status.meals.count} on the server` : ''} />
      <SyncRow name="Machine photos" part="photos" state={state} detail={status?.photos ? `${status.photos.count} on the server` : ''} />
      <SyncRow
        name="Weight"
        part="weight"
        state={state}
        detail={status?.weight ? `last ${status.weight.weight_kg} kg from ${status.weight.source === 'openscale' ? 'the scale' : status.weight.source}, ${ago(status.weight.last)}` : ''}
      />
      <View style={styles.sync}>
        <Icon name={status?.health?.received ? 'check-circle-outline' : 'minus-circle-outline'} size={20} color={status?.health?.received ? C.done : C.muted} />
        <Text style={[T.bodyStrong, { flex: 1 }]}>Sleep and steps</Text>
        <Text style={T.caption}>{status ? (status.health?.received ? ago(status.health.received) : 'not connected') : ''}</Text>
      </View>

      <SectionHeader title="Connections" />
      {msg ? <Text style={[T.label, { marginBottom: S.sm }]}>{msg}</Text> : null}
      <View style={{ gap: S.sm }}>
        <Button
          kind="outline"
          icon="scale-bathroom"
          label="Copy openScale webhook URL"
          onPress={async () => {
            await Clipboard.setStringAsync(OPENSCALE_WEBHOOK);
            setMsg('Copied: paste in openScale sync → Webhook → URL');
          }}
        />
        <Button
          kind="outline"
          icon="key-outline"
          label="Copy openScale auth header"
          onPress={async () => {
            await Clipboard.setStringAsync(`Bearer ${apiToken()}`);
            setMsg('Copied: paste in openScale sync → Webhook → Authorization');
          }}
        />
        <Button kind="outline" icon="export-variant" label="Export everything (JSON)" onPress={exportAll} />
      </View>
      {adding ? (
        <WeighInSheet
          start={entries[0]?.weight_kg}
          onClose={() => setAdding(false)}
          onSave={async (kg, at) => {
            setAdding(false);
            await addWeighIn(db, kg, at);
            await sync();
          }}
        />
      ) : null}
      {sheet}
    </ScrollView>
  );
}

function WeighRow({ when, kg, note, onPress }: { when: string; kg: number; note: string; onPress: () => void }) {
  return (
    <View style={styles.wRow}>
      <Text style={[T.body, { flex: 1, color: C.muted }]}>{when}</Text>
      <Text style={T.caption}>{note}</Text>
      <Text style={[T.bodyStrong, { width: 72, textAlign: 'right' }]}>{kg} kg</Text>
      <Pressable style={styles.x} onPress={onPress} accessibilityLabel={`Remove ${kg} kg`}>
        <Icon name="close" size={18} color={C.muted} />
      </Pressable>
    </View>
  );
}

function SyncRow({ name, part, state, detail }: { name: string; part: SyncPart; state: SyncState; detail: string }) {
  const s = state[part];
  const bad = !!s?.error;
  return (
    <View style={styles.sync}>
      <Icon name={bad ? 'alert-circle-outline' : s?.at ? 'check-circle-outline' : 'minus-circle-outline'} size={20} color={bad ? C.warn : s?.at ? C.done : C.muted} />
      <View style={{ flex: 1 }}>
        <Text style={T.bodyStrong}>{name}</Text>
        {bad ? <Text style={[T.caption, { color: C.warn }]}>{s!.error}</Text> : detail ? <Text style={T.caption}>{detail}</Text> : null}
      </View>
      <Text style={T.caption}>{ago(s?.at)}</Text>
    </View>
  );
}

function WeighInSheet({ start, onSave, onClose }: { start?: number; onSave: (kg: number, at: string) => void; onClose: () => void }) {
  const [v, setV] = useState(start ? String(start) : '');
  const [at, setAt] = useState(localStamp());
  const n = Number(v.replace(',', '.'));
  const ok = n >= 30 && n <= 250;
  return (
    <Sheet onClose={onClose}>
      <Text style={T.title}>Weigh in</Text>
      <View style={{ flexDirection: 'row', marginTop: S.lg }}>
        <Stepper label="kg" value={v} onChange={setV} onStep={(d) => setV(String(Math.round(((n || 60) + d * 0.1) * 10) / 10))} keyboard="decimal-pad" />
      </View>
      <View style={{ marginTop: S.md }}>
        <WhenRow value={at} onChange={setAt} />
      </View>
      <Button label="Save" icon="check-bold" size="lg" disabled={!ok} style={{ marginTop: S.xl }} onPress={() => onSave(n, at)} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  todo: { flexDirection: 'row', marginTop: S.lg },
  facts: { marginTop: S.lg, borderTopWidth: 1, borderTopColor: C.lineSoft },
  fact: { flexDirection: 'row', alignItems: 'center', gap: S.md, paddingVertical: S.sm, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  page: { padding: S.lg, paddingBottom: S.xxl },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.md },
  wRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: 1, borderBottomColor: C.lineSoft, gap: S.sm },
  x: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: -S.sm },
  muscle: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 28 },
  track: { flex: 1, height: 12 },
  bar: { height: 12, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: C.muted },
  mark: { position: 'absolute', top: -3, width: 2, height: 18, marginLeft: -2, backgroundColor: C.text },
  lift: { minHeight: 64, paddingVertical: S.sm, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: C.lineSoft, borderRadius: R.sm },
  num: { fontFamily: F.display, fontSize: 18, color: C.text, fontVariant: ['tabular-nums'] },
  sync: { flexDirection: 'row', alignItems: 'center', gap: S.md, minHeight: 56, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
});
