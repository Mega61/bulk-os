import type { SQLiteDatabase } from 'expo-sqlite';

import { blockWeek, estimateMinutes, planNext, targetFor, weekRule, weekStatus, type Planned } from '@/domain/plan';
import { SESSIONS, sessionName, type SessionKey } from '@/domain/program';
import { getMeta } from '@/store/api';
import type { SetRow, WorkoutRow } from '@/store/db';
import { dayTotals, today } from '@/store/food';
import { warmupSkipped } from '@/store/gear';
import { exerciseContext, thisWeek } from '@/store/history';
import { loadPlan } from '@/store/sessionPlan';
import { loadUnits } from '@/store/units';

export type NextSet = {
  workoutId: string;
  sessionKey: SessionKey;
  slotIndex: number;
  exercise: string;
  planned: Planned;
  gear: string;
  totalDone: number;
  totalTarget: number;
};

/** The open (unfinished) workout, if any. */
export async function activeWorkout(db: SQLiteDatabase) {
  return db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE finished_at IS NULL ORDER BY started_at DESC');
}

/** Next set to do in the active workout, or null when every slot hit its target. */
export async function nextSet(db: SQLiteDatabase, w: WorkoutRow): Promise<NextSet | null> {
  const key = w.session_key as SessionKey;
  const session = SESSIONS[key];
  if (!session) return null; // a workout from an older block
  const week = w.block_week;
  const rows = await db.getAllAsync<SetRow>('SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index', w.id);
  const totalTarget = session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0);
  // The order and swaps chosen in the preview or mid-session, not the program's.
  const plan = await loadPlan(db, key);
  for (const i of plan.order) {
    const slot = session.slots[i];
    const logged = rows.filter((r) => r.slot_index === i);
    const t = targetFor(slot, week);
    if (logged.filter((r) => r.kind !== 'warmup').length >= t.sets) continue;
    const exercise = logged[0]?.exercise ?? (await getMeta(db, `swap:${w.id}:${i}`)) ?? plan.names[i] ?? slot.exercise;
    const ctx = await exerciseContext(db, exercise, w.id);
    const unit = (await loadUnits(db))[exercise] ?? 'kg';
    return {
      workoutId: w.id,
      sessionKey: key,
      slotIndex: i,
      exercise,
      planned: planNext({ slot, week, unit, mode: ctx.mode, sessions: ctx.sessions, logged, machine: ctx.machine, skipWarmup: await warmupSkipped(db, w.id, i) }),
      gear: ctx.gear,
      totalDone: rows.filter((r) => r.kind !== 'warmup').length,
      totalTarget,
    };
  }
  return null;
}

/** What the widget and the workout notification show. Flat strings: the widget runtime can't compute. */
export type Snapshot = {
  mode: 'active' | 'done' | 'today' | 'finished' | 'rest';
  active: boolean;
  kicker: string; // small caps line: "PUSH · 7/12 SETS"
  title: string; // the exercise, or "Push today"
  line1: string; // the load: "24 kg × 8 · RIR 2"
  line2: string; // "Set 2 of 3 · rest till 18:42"
  progress: number; // 0..1: sets done while training, else protein eaten; -1 hides the bar
  url: string; // tapping the widget
  action: string; // big button label, '' for none
  actionUrl: string;
};

const LEAD = { find: '', same: '', up: 'Go up · ', down: 'Back off · ', deload: 'Deload · ' } as const;

/** "Go up · 70 lb × 8 · RIR 1" or "Warm-up · 35 lb × 8" */
export function plannedLabel(p: Planned) {
  const load = `${p.weight !== null ? `${p.weight} ${p.unit} × ` : ''}${p.reps}`;
  return p.kind === 'warmup' ? `Warm-up · ${load}` : `${p.number === 1 ? LEAD[p.move] : ''}${load} · RIR ${p.rir}`;
}

/** "Set 1 of 2" or "Warm-up 1 of 2" */
export const setLabel = (p: Planned) => `${p.kind === 'warmup' ? 'Warm-up' : 'Set'} ${p.number} of ${p.of}`;

/** What the widget and the workout notification should show right now. */
export async function snapshot(db: SQLiteDatabase, now = new Date()): Promise<Snapshot> {
  const w = await activeWorkout(db);
  if (w) {
    const n = await nextSet(db, w);
    const name = sessionName(w.session_key);
    const url = `bulkos://session/${w.session_key}`;
    if (!n) {
      return { mode: 'done', active: true, kicker: `${name.toUpperCase()} · ALL SETS DONE`, title: 'Nice work', line1: 'Finish to see your summary', line2: '', progress: 1, url, action: 'Finish', actionUrl: url };
    }
    const restUntil = Number((await getMeta(db, 'rest_until')) ?? 0);
    const resting = restUntil > now.getTime();
    return {
      mode: 'active',
      active: true,
      kicker: `${name.toUpperCase()} · ${n.totalDone}/${n.totalTarget} SETS`,
      title: n.exercise,
      line1: plannedLabel(n.planned),
      line2: `${setLabel(n.planned)}${resting ? ` · rest till ${new Date(restUntil).toTimeString().slice(0, 5)}` : ''}`,
      progress: n.totalTarget ? n.totalDone / n.totalTarget : 0,
      url,
      // A new stamp each refresh so a second tap logs the next set, not the same one again.
      action: n.planned.weight !== null ? '✓  Log set' : 'Enter weight',
      actionUrl: n.planned.weight !== null ? `${url}?logPlanned=${now.getTime()}` : url,
    };
  }
  const ws = weekStatus(await thisWeek(db, now), now);
  // Today's session, or a missed one to catch up; "train ahead" stays an in-app option.
  const sug = ws.suggestion && ws.suggestion.kind !== 'ahead' ? ws.suggestion : null;
  const key = ws.trainedToday ? null : sug?.key ?? null;
  const week = blockWeek(now);
  const rule = weekRule(week);
  const targets = await getMeta(db, 'targets');
  const t = targets ? (JSON.parse(targets) as { protein_g: number; trend_weight_kg: number | null }) : null;
  const eaten = await dayTotals(db);
  const food = t ? `Protein ${Math.round(eaten.protein_g)}/${t.protein_g} g · ${Math.round(eaten.kcal)} kcal` : '';
  const protein = t?.protein_g ? Math.min(1, eaten.protein_g / t.protein_g) : -1;
  const kicker = `WEEK ${week} · ${rule.label.toUpperCase()}`;
  const logFood = { action: '+  Log food', actionUrl: 'bulkos://food' };
  // Already trained today (whichever session): show what you did, and point at food instead of "Start".
  const done = ws.trainedToday
    ? await db.getFirstAsync<{ session_key: string; started_at: string; finished_at: string; sets: number }>(
        `SELECT w.session_key, w.started_at, w.finished_at, (SELECT COUNT(*) FROM workout_set x WHERE x.workout_id = w.id AND x.kind != 'warmup') AS sets
         FROM workout w WHERE w.finished_at IS NOT NULL AND substr(w.started_at, 1, 10) = ?
         ORDER BY w.finished_at DESC`,
        today(),
      )
    : null;
  if (done) {
    const min = Math.max(1, Math.round((new Date(done.finished_at).getTime() - new Date(done.started_at).getTime()) / 60_000));
    return {
      mode: 'finished',
      active: false,
      kicker,
      title: `${sessionName(done.session_key)} done ✓`,
      line1: `${done.sets} sets · ${min} min`,
      line2: food,
      progress: protein,
      url: 'bulkos://',
      ...logFood,
    };
  }
  if (!key) return { mode: 'rest', active: false, kicker, title: 'Rest day', line1: 'Eat, sleep, grow', line2: food, progress: protein, url: 'bulkos://', ...logFood };
  const s = SESSIONS[key];
  return {
    mode: 'today',
    active: false,
    kicker,
    title: sug?.kind === 'catchup' ? `Catch up: ${s.name}` : `${s.name} today`,
    line1: `${s.slots.length} exercises · ~${estimateMinutes(s, week)} min · RIR ${rule.compoundRir}`,
    line2: food,
    progress: protein,
    url: `bulkos://preview/${key}`,
    action: `▶  Start ${s.name.toLowerCase()}`,
    actionUrl: `bulkos://session/${key}?start=1`,
  };
}
