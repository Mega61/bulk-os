import type { SessionCardio } from './cardio';
import { jumpFor, loadIn, type CountMode } from './loads';
import { BLOCK, SESSIONS, WEEKDAY_SESSION, WEEKS, type SessionKey, type Slot } from './program';
import type { Unit } from './units';

export type SetKind = 'work' | 'warmup';

const DAY = 86_400_000;

function localDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 1-based week of the block, clamped to [1, weeks]. */
export function blockWeek(now = new Date()) {
  const start = localDate(BLOCK.start);
  const today = localDate(todayIso(now));
  const w = Math.floor(Math.round((today.getTime() - start.getTime()) / DAY) / 7) + 1;
  return Math.min(Math.max(w, 1), BLOCK.weeks);
}

/** The last week of the block is behind us: time to start the next one. */
export function blockOver(now = new Date()) {
  const [y, m, d] = BLOCK.start.split('-').map(Number);
  return localDate(todayIso(now)) >= new Date(y, m - 1, d + BLOCK.weeks * 7);
}

export function weekRule(week: number) {
  return WEEKS[week - 1];
}

export function sessionForToday(now = new Date()): SessionKey | null {
  return WEEKDAY_SESSION[now.getDay()];
}

// ---------- the real week: sessions get moved, skipped (holidays) or done early ----------

/** Week order, Monday first (0 = Sunday in JS dates). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export type DoneWorkout = { session_key: string; started_at: string };
export type WeekSlot = { day: number; key: SessionKey; doneOn: number | null }; // a scheduled session and the day it was actually done
export type Suggestion = { key: SessionKey; kind: 'scheduled' | 'catchup' | 'ahead'; plannedDay: number } | null;

const dayOf = (stamp: string) => {
  const [y, m, d] = stamp.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
};
const pos = (day: number) => WEEK_ORDER.indexOf(day);

/**
 * Match this week's finished workouts (Monday → today) to the scheduled sessions, whatever day they
 * happened, and pick what to do today: today's session if it's still open, else the earliest missed one
 * (catch up), else the next one (train ahead, e.g. before a holiday). Null when the week is done.
 */
export function weekStatus(done: DoneWorkout[], now = new Date()) {
  const slots: WeekSlot[] = WEEK_ORDER.filter((d) => WEEKDAY_SESSION[d]).map((d) => ({ day: d, key: WEEKDAY_SESSION[d] as SessionKey, doneOn: null }));
  const extra: { key: SessionKey; day: number }[] = [];
  for (const w of [...done].sort((a, b) => a.started_at.localeCompare(b.started_at))) {
    const slot = slots.find((s) => s.key === w.session_key && s.doneOn === null);
    if (slot) slot.doneOn = dayOf(w.started_at);
    else extra.push({ key: w.session_key, day: dayOf(w.started_at) });
  }
  const today = now.getDay();
  const trainedToday = done.some((w) => w.started_at.slice(0, 10) === todayIso(now));
  const open = slots.filter((s) => s.doneOn === null);
  let suggestion: Suggestion = null;
  const mine = open.find((s) => s.day === today);
  const missed = open.find((s) => pos(s.day) < pos(today));
  const next = open.find((s) => pos(s.day) > pos(today));
  if (mine) suggestion = { key: mine.key, kind: 'scheduled', plannedDay: mine.day };
  else if (missed) suggestion = { key: missed.key, kind: 'catchup', plannedDay: missed.day };
  else if (next) suggestion = { key: next.key, kind: 'ahead', plannedDay: next.day };
  return { slots, extra, trainedToday, suggestion };
}

export type Target = { sets: number; reps: string; rir: string; lastSetFailure: boolean };

export function targetFor(slot: Slot, week: number): Target {
  const rule = weekRule(week);
  const sets = rule.deload ? Math.max(1, Math.ceil(slot.sets / 2)) : slot.sets;
  let rir = slot.kind === 'compound' ? rule.compoundRir : rule.isolationRir;
  if (slot.rirHold && week <= slot.rirHold.untilWeek) rir = slot.rirHold.rir;
  return {
    sets,
    reps: `${slot.reps[0]}–${slot.reps[1]}`,
    rir,
    lastSetFailure: rule.lastSetFailure && slot.kind === 'isolation',
  };
}

/** Rest suggestion in seconds. */
export function restFor(slot: Slot, warmup = false) {
  if (warmup) return 60;
  return slot.kind === 'compound' ? 150 : 90;
}

/** Liftoff history often has an unmarked lighter ramp-up set first; keep sets within 90% of the top load. */
export function workingSets<T extends { weight_kg: number }>(sets: T[]) {
  const max = Math.max(...sets.map((s) => s.weight_kg));
  return max > 0 ? sets.filter((s) => s.weight_kg >= max * 0.9) : sets;
}

export { SESSIONS };

// ---------- what to do next (shared by the card, the preview, the notification and the widget) ----------

/** A set as history knows it. Sets from other apps have no kind. */
export type PastSet = { weight_kg: number; reps: number; rir?: number | null; unit?: Unit; weight_in?: number | null; kind?: SetKind; machine?: string; gear?: string };

/** Sets that count: not warm-ups, and (for history that never marked them) not the lighter ramp-up ones. */
export function hardSets<T extends PastSet>(sets: T[]) {
  const hard = sets.filter((s) => s.kind !== 'warmup');
  return hard.length ? workingSets(hard) : [];
}

/** First number of a RIR label like "2–3" → 2; the last isolation set goes to failure when the week says so. */
export function targetRirNum(t: Target, isLastSet: boolean) {
  if (t.lastSetFailure && isLastSet) return 0;
  return parseInt(t.rir, 10) || 0;
}

/** Epley e1RM, using reps + RIR as the reps-to-failure. */
export function e1rm(weight: number, reps: number, rir = 0) {
  return weight * (1 + (reps + rir) / 30);
}

export type Move = 'find' | 'up' | 'same' | 'down' | 'deload';
export type Verdict = { move: Move; weight: number | null; reps: number[] }; // weight in the exercise's unit; reps to aim for, per hard set

const mean = (l: { reps: number }[]) => l.reduce((n, s) => n + s.reps, 0) / l.length;

/**
 * Double progression, from the last sessions on the same machine (newest first):
 * - every hard set at the top of the range → the smallest jump the equipment allows;
 * - two sessions short of the range and not improving → 10% lighter;
 * - otherwise the same weight and one more rep than last time;
 * - deload week: same weight, few easy reps.
 */
export function verdict(slot: Slot, week: number, sessions: PastSet[][], unit: Unit, mode: CountMode): Verdict {
  const [low, high] = slot.reps;
  const jump = jumpFor(mode, unit);
  const usable = sessions.map((l) => hardSets(l).filter((s) => s.weight_kg > 0 || mode === 'added')).filter((l) => l.length);
  const last = usable[0];
  if (!last) return { move: 'find', weight: null, reps: [low] };
  const top = Math.max(...last.map((s) => s.weight_kg));
  const at = last.filter((s) => s.weight_kg === top);
  const weight = loadIn(at[0], unit);
  if (weekRule(week).deload) return { move: 'deload', weight, reps: [low] };
  if (last.every((s) => s.reps >= high)) {
    // A 10 lb pin can be a huge jump on a small lift: then earn it with a few more reps first.
    const best = Math.max(...at.map((s) => e1rm(weight, s.reps, s.rir ?? 0)));
    const expected = weight > 0 ? 30 * (best / (weight + jump) - 1) : low;
    if (expected >= low - 2 || Math.min(...last.map((s) => s.reps)) >= high + 4) return { move: 'up', weight: weight + jump, reps: [low] };
    return { move: 'same', weight, reps: at.map((s) => s.reps + 1) };
  }
  const short = (l: PastSet[]) => Math.max(...l.map((s) => s.reps)) < low;
  const before = usable[1];
  if (before && weight > 0 && short(last) && short(before) && mean(last) <= mean(before) && Math.max(...before.map((s) => s.weight_kg)) >= top * 0.99) {
    const lighter = Math.min(weight - jump, Math.floor((weight * 0.9) / jump) * jump);
    if (lighter > 0) return { move: 'down', weight: lighter, reps: [low] };
  }
  return { move: 'same', weight, reps: at.map((s) => Math.min(high, s.reps + 1)) };
}

/** Easy sets before the hard ones, building up to the working weight. */
export function warmupsFor(slot: Slot, weight: number | null, unit: Unit, mode: CountMode) {
  const steps = (slot.warmups ?? 0) >= 2 ? [{ of: 0.5, reps: 8 }, { of: 0.75, reps: 4 }] : slot.warmups ? [{ of: 0.55, reps: 8 }] : [];
  const jump = jumpFor(mode, unit);
  return steps.map((s) => ({ weight: weight === null ? null : Math.max(0, Math.round((weight * s.of) / jump) * jump), reps: s.reps }));
}

export type Planned = {
  kind: SetKind;
  move: Move;
  weight: number | null; // in `unit`
  unit: Unit;
  reps: number;
  rir: number | null; // null on warm-ups
  number: number; // 1-based, among sets of its kind
  of: number;
};

/** The next set of an exercise: the warm-ups still to do, then the hard sets. */
export function planNext(o: {
  slot: Slot;
  week: number;
  unit: Unit;
  mode: CountMode;
  sessions: PastSet[][]; // before today, newest first
  logged: PastSet[]; // today, this exercise, in order
  machine?: string;
  skipWarmup?: boolean;
  kind?: SetKind; // the person said which one it is
}): Planned {
  const t = targetFor(o.slot, o.week);
  const v = verdict(o.slot, o.week, o.sessions, o.unit, o.mode);
  const hard = o.logged.filter((s) => s.kind !== 'warmup');
  const warm = o.logged.length - hard.length;
  // Another machine mid-exercise has its own load: only repeat a set done on this one.
  const prev = hard.filter((s) => (s.machine ?? '') === (o.machine ?? '')).at(-1);
  const weight = prev ? loadIn(prev, o.unit) : v.weight;
  const ramp = warmupsFor(o.slot, weight, o.unit, o.mode);
  const kind = o.kind ?? (!hard.length && !o.skipWarmup && warm < ramp.length ? 'warmup' : 'work');
  if (kind === 'warmup') {
    const step = ramp[Math.min(warm, ramp.length - 1)] ?? warmupsFor({ ...o.slot, warmups: 1 }, weight, o.unit, o.mode)[0];
    return { kind, move: v.move, ...step, unit: o.unit, rir: null, number: warm + 1, of: Math.max(ramp.length, warm + 1) };
  }
  const k = hard.length;
  const planned = v.reps[Math.min(k, v.reps.length - 1)];
  // Chose another weight today: the plan's reps don't fit it, so repeat what was just done.
  const reps = prev && v.weight !== null && loadIn(prev, o.unit) !== v.weight ? prev.reps : prev ? Math.min(planned, Math.max(prev.reps, 1)) : planned;
  return { kind, move: v.move, weight, unit: o.unit, reps, rir: targetRirNum(t, k >= t.sets - 1), number: k + 1, of: Math.max(t.sets, k + 1) };
}

/** The one line that says what to do. */
export function instruction(p: Planned, gear = ''): string {
  const load = p.weight === null ? '' : p.weight === 0 ? 'bodyweight' : `${p.weight} ${p.unit}`;
  if (p.kind === 'warmup') return p.weight === null ? 'Warm up light and easy' : `Warm up with ${load === 'bodyweight' ? 'no weight' : load}`;
  if (p.weight === null) return `Find a weight for ${p.reps} good reps`;
  const wearing = gear ? `, first time with ${gear}` : '';
  if (p.number > 1) return `Repeat ${load}, aim for ${p.reps}`;
  if (p.move === 'up') return `Go up to ${load}${wearing}`;
  if (p.move === 'down') return `Back off to ${load}`;
  if (p.move === 'deload') return `Deload: ${load}, keep it easy`;
  return `Stay at ${load}, aim for ${p.reps}${wearing}`;
}

/** A third hard set is only worth it on arms, once the plan allows more sets, and when reps are holding or rising. */
export function bonusSet(slot: Slot, week: number, muscles: string[], today: PastSet[], last: PastSet[] | undefined) {
  const t = targetFor(slot, week);
  const hard = hardSets(today);
  if (weekRule(week).deload || week < 3 || !slot.priority || t.sets !== 2 || !muscles.some((m) => m === 'biceps' || m === 'triceps')) return false;
  if (today.filter((s) => s.kind !== 'warmup').length !== t.sets || !last || !hardSets(last).length) return false;
  const best = (l: PastSet[]) => Math.max(...l.map((s) => e1rm(s.weight_kg, s.reps)));
  return best(hard) >= best(hardSets(last)) * 0.995;
}

// ---------- session-level estimates (preview) ----------

/** Rough minutes: 45 s per working set + its rest, 1 min per exercise change, plus the planned cardio (or a 5 min warm-up). */
export function estimateMinutes({ slots, cardio }: { slots: Slot[]; cardio?: SessionCardio }, week: number) {
  const planned = (cardio?.before?.minutes ?? 0) + (cardio?.after?.minutes ?? 0);
  let s = planned ? planned * 60 + 120 : 300;
  for (const slot of slots) {
    const t = targetFor(slot, week);
    s += t.sets * (45 + restFor(slot)) + (slot.warmups ?? 0) * (30 + restFor(slot, true)) + 60;
  }
  return Math.round(s / 60 / 5) * 5;
}

/** Direct sets per muscle for a list of (exercise, sets). */
export function setsPerMuscle(items: { exercise: string; sets: number }[], primary: Record<string, string[]>) {
  const out = new Map<string, number>();
  for (const it of items) for (const m of primary[it.exercise] ?? []) out.set(m, (out.get(m) ?? 0) + it.sets);
  return [...out.entries()].sort((a, b) => b[1] - a[1]);
}
