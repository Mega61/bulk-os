import type { SQLiteDatabase } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';

import { JUAN_BLOCK1, setProgram, type ProgramData } from '@/domain/program';

import { getMeta, setMeta } from './meta';

// Who uses this phone. One build serves everyone: EXPO_PUBLIC_PEOPLE="juan:Juan:<token>,ana:Ana:<token>"
// (baked from the gitignored .env.local; the API is only reachable over Tailscale). Builds without it fall
// back to the single EXPO_PUBLIC_API_TOKEN, which the server maps to Juan.
export type Person = { id: string; name: string; token: string };

export const PEOPLE: Person[] = (() => {
  const raw: string = process.env.EXPO_PUBLIC_PEOPLE ?? '';
  const list = raw
    .split(',')
    .map((p) => p.trim().split(':'))
    .filter((p) => p.length >= 3)
    .map(([id, name, ...rest]) => ({ id, name, token: rest.join(':') }));
  return list.length ? list : [{ id: 'juan', name: 'Juan', token: process.env.EXPO_PUBLIC_API_TOKEN ?? '' }];
})();

export type Goal = 'gain' | 'lose' | 'maintain';
export type LastSets = { date: string; sets: { weight_kg: number; reps: number; rir?: number | null }[] };
type Me = { id: string; name: string; goal: Goal; steps_target: number | null; program: ProgramData | null; last: Record<string, LastSets> | null };

type State = { person: Person | null; goal: Goal; stepsTarget: number | null; last: Record<string, LastSets> };
let state: State = { person: null, goal: 'gain', stepsTarget: null, last: {} };
let version = 0;
const listeners = new Set<() => void>();

function apply(next: Partial<State>) {
  state = { ...state, ...next };
  version++;
  listeners.forEach((l) => l());
}

export const apiToken = () => state.person?.token ?? '';
export const currentPerson = () => state.person;
export const currentGoal = () => state.goal;
export const lastFromOtherApps = (exercise: string) => state.last[exercise];

/** Re-renders when the person, goal or program changes. Returns a counter usable as a React key. */
export function useProfile() {
  const v = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => version,
  );
  return { ...state, version: v };
}

// Juan's "last time" from Liftoff, built into his phone's app (gitignored); everyone else gets theirs from /v1/me.
function bundledLast(id: string): Record<string, LastSets> {
  if (id !== 'juan') return {};
  try {
    return require('../private/last.json');
  } catch {
    return {};
  }
}

let program: ProgramData = JUAN_BLOCK1;
export const currentProgram = () => program;

function applyMe(person: Person, me: Partial<Me>) {
  program = me.program ?? JUAN_BLOCK1;
  setProgram(program);
  apply({
    person,
    goal: me.goal ?? 'gain',
    stepsTarget: me.steps_target ?? null,
    last: me.last && Object.keys(me.last).length ? me.last : bundledLast(person.id),
  });
}

/**
 * Called once the database is open, before any screen renders. Returns false when nobody has picked
 * a profile on this phone yet. Phones that already logged anything before multi-user are Juan's.
 */
export async function initProfile(db: SQLiteDatabase): Promise<boolean> {
  let id = await getMeta(db, 'person');
  if (!id) {
    const used = await db.getFirstAsync('SELECT 1 FROM workout UNION SELECT 1 FROM meal LIMIT 1');
    if (used || PEOPLE.length === 1) {
      id = 'juan';
      await setMeta(db, 'person', id);
    }
  }
  const person = PEOPLE.find((p) => p.id === id);
  if (!person) return false;
  const cached = await getMeta(db, 'me');
  applyMe(person, cached ? (JSON.parse(cached) as Me) : {});
  return true;
}

/** Fetch the profile from the server and cache it. Throws when offline. */
export async function refreshProfile(db: SQLiteDatabase, person = state.person) {
  if (!person) return;
  const base = process.env.EXPO_PUBLIC_API_URL ?? '';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${base}/v1/me`, { headers: { Authorization: `Bearer ${person.token}` }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const me = (await res.json()) as Me;
    const raw = JSON.stringify(me);
    if (raw !== (await getMeta(db, 'me')) || state.person?.id !== person.id) {
      await setMeta(db, 'me', raw);
      applyMe(person, me);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** First launch: pick who uses this phone. Needs the server once to fetch the program. */
export async function choosePerson(db: SQLiteDatabase, id: string) {
  const person = PEOPLE.find((p) => p.id === id);
  if (!person) throw new Error(`unknown person ${id}`);
  await refreshProfile(db, person);
  await setMeta(db, 'person', id);
}
