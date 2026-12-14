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
  const w = Math.floor((today.getTime() - start.getTime()) / DAY / 7) + 1;
  return Math.min(Math.max(w, 1), BLOCK.weeks);
}

export function weekRule(week: number) {
  return WEEKS[week - 1];
}

export function sessionForToday(now = new Date()): SessionKey | null {
  return WEEKDAY_SESSION[now.getDay()];
}

export type Target = { sets: number; reps: string; rir: string; lastSetFailure: boolean };

export function targetFor(slot: Slot, week: number): Target {
  const rule = weekRule(week);
  const sets = rule.deload ? Math.max(1, Math.ceil(slot.sets / 2)) : slot.sets;
  let rir = slot.kind === 'compound' ? rule.compoundRir : rule.isolationRir;
  // Shoulder press stays at RIR 3 through week 3.
  if (slot.exercise === 'Seated Dumbbell Shoulder Press' && week <= 3) rir = '3';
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
  if (allTop && w > 0) return `Last time all sets hit ${top}: try ~${roundLoad(w * 1.025)} kg`;
  return w > 0 ? `Stay at ${w} kg and add reps` : 'Add reps';
}

/** Liftoff history often has an unmarked lighter ramp-up set first; keep sets within 90% of the top load. */
export function workingSets<T extends { weight_kg: number }>(sets: T[]) {
  const max = Math.max(...sets.map((s) => s.weight_kg));
  return max > 0 ? sets.filter((s) => s.weight_kg >= max * 0.9) : sets;
}

function roundLoad(kg: number) {
  return Math.round(kg * 2) / 2;
}

export { SESSIONS };
