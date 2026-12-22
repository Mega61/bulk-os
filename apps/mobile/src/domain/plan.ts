import type { SessionCardio } from './cardio';
import { BLOCK, SESSIONS, WEEKDAY_SESSION, WEEKS, type SessionKey, type Slot } from './program';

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
export function restFor(slot: Slot) {
  return slot.kind === 'compound' ? 150 : 90;
}

/**
 * Double progression: if every set of the last session reached the top of the
 * range, suggest a small load increase. Otherwise keep the load and chase reps.
 */
export function suggestion(slot: Slot, last?: { weight_kg: number; reps: number }[]) {
  if (!last || last.length === 0) return 'No history yet: pick a load you can do for the target reps.';
  const top = slot.reps[1];
  const working = workingSets(last);
  const allTop = working.every((s) => s.reps >= top);
  const w = Math.max(...working.map((s) => s.weight_kg));
  if (allTop && w > 0) return `Last time all sets hit ${top}: try ~${roundHalf(w * 1.025)} kg`;
  return w > 0 ? `Stay at ${w} kg and add reps` : 'Add reps';
}

/** Liftoff history often has an unmarked lighter ramp-up set first; keep sets within 90% of the top load. */
export function workingSets<T extends { weight_kg: number }>(sets: T[]) {
  const max = Math.max(...sets.map((s) => s.weight_kg));
  return max > 0 ? sets.filter((s) => s.weight_kg >= max * 0.9) : sets;
}

function roundHalf(kg: number) {
  return Math.round(kg * 2) / 2;
}

export { SESSIONS };

// ---------- planned next set (shared by the card, the notification and the widget) ----------

export type Planned = { weight: number | null; reps: number; rir: number };

/** First number of a RIR label like "2–3" → 2; the last isolation set goes to failure when the week says so. */
export function targetRirNum(t: Target, isLastSet: boolean) {
  if (t.lastSetFailure && isLastSet) return 0;
  return parseInt(t.rir, 10) || 0;
}

/** Epley e1RM, using reps + RIR as the reps-to-failure. */
export function e1rm(weight: number, reps: number, rir = 0) {
  return weight * (1 + (reps + rir) / 30);
}

/** Round to plates/dumbbells you can actually load: 1 kg below 30 kg, 2.5 kg above. */
export function roundLoad(kg: number) {
  return kg < 30 ? Math.round(kg) : Math.round(kg / 2.5) * 2.5;
}

/**
 * What to do for the next set of a slot.
 * Same session first (repeat the previous set), otherwise derive the load from the best recent
 * working set: e1RM → load for the bottom of the rep range at the target RIR.
 */
export function plannedSet(
  slot: Slot,
  week: number,
  loggedThisSession: { weight_kg: number; reps: number }[],
  last?: { weight_kg: number; reps: number; rir?: number | null }[],
): Planned {
  const t = targetFor(slot, week);
  const isLastSet = loggedThisSession.length >= t.sets - 1;
  const rir = targetRirNum(t, isLastSet);
  const prev = loggedThisSession.at(-1);
  if (prev) return { weight: prev.weight_kg, reps: prev.reps, rir };
  const reps = slot.reps[0];
  const working = last && last.length ? workingSets(last).filter((s) => s.weight_kg > 0) : [];
  if (working.length === 0) return { weight: null, reps, rir };
  const best = Math.max(...working.map((s) => e1rm(s.weight_kg, s.reps, s.rir ?? 0)));
  return { weight: roundLoad(best / (1 + (reps + rir) / 30)), reps, rir };
}

// ---------- session-level estimates (preview) ----------

/** Rough minutes: 45 s per working set + its rest, 1 min per exercise change, plus the planned cardio (or a 5 min warm-up). */
export function estimateMinutes({ slots, cardio }: { slots: Slot[]; cardio?: SessionCardio }, week: number) {
  const planned = (cardio?.before?.minutes ?? 0) + (cardio?.after?.minutes ?? 0);
  let s = planned ? planned * 60 + 120 : 300;
  for (const slot of slots) {
    const t = targetFor(slot, week);
    s += t.sets * (45 + restFor(slot)) + 60;
  }
  return Math.round(s / 60 / 5) * 5;
}

/** Direct sets per muscle for a list of (exercise, sets). */
export function setsPerMuscle(items: { exercise: string; sets: number }[], primary: Record<string, string[]>) {
  const out = new Map<string, number>();
  for (const it of items) for (const m of primary[it.exercise] ?? []) out.set(m, (out.get(m) ?? 0) + it.sets);
  return [...out.entries()].sort((a, b) => b[1] - a[1]);
}
