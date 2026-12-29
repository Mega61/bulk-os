import type { SessionCardio } from './cardio';

// The training block the phone runs. Each person's block comes from the server (GET /v1/me → program)
// and is cached in SQLite; Juan's Block 1 below is the built-in fallback until his is uploaded.
// Exercise names match the Liftoff export so "last time" lookups work.
// TODO(#1): move to packages/shared once the workspace is set up.

export type Kind = 'compound' | 'isolation';

export type Slot = {
  exercise: string;
  sets: number; // hard sets; warm-ups come on top
  warmups?: number; // easy sets before them (0–2)
  reps: [number, number];
  kind: Kind;
  priority?: boolean; // ▲: a third hard set is offered here first, from week 3
  note?: string;
  supersetWith?: number; // index of the slot it alternates with
  alts?: string[]; // equivalent swaps (same movement pattern)
  rirHold?: { rir: string; untilWeek: number }; // e.g. a recovering shoulder stays at RIR 3 for a while
};

export type SessionKey = string;

export type Session = { key: SessionKey; name: string; slots: Slot[]; cardio?: SessionCardio };

const WARMUP: SessionCardio = { before: { kind: 'stairmaster', minutes: 10, note: 'Warm-up' } };

// Block 1: PPL (Mon–Wed) + Upper/Lower (Fri–Sat), arm priority.
const JUAN_SESSIONS: Record<SessionKey, Session> = {
  push: {
    key: 'push',
    name: 'Push',
    cardio: WARMUP,
    slots: [
      { exercise: 'Cable Overhead Tricep Extension', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', priority: true, note: 'Arms first', alts: ['Seated Dumbbell Tricep Extension', 'Lying Tricep Extension'] },
      { exercise: 'Dumbbell Bench Press', sets: 2, warmups: 1, reps: [8, 10], kind: 'compound', note: 'Flat. Control the bottom (shoulder)', alts: ['Chest Press', 'Bench Press', 'Cable Chest Press'] },
      { exercise: 'Seated Dumbbell Shoulder Press', sets: 2, warmups: 1, reps: [8, 10], kind: 'compound', note: 'Shoulder: always leave 2–3 reps', alts: ['Machine Shoulder Press', 'Arnold Press'], rirHold: { rir: '2–3', untilWeek: 5 } },
      { exercise: 'High to Low Cable Fly', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', alts: ['Machine Chest Fly', 'Dumbbell Fly'] },
      { exercise: 'Standing Machine Lateral Raise', sets: 3, warmups: 1, reps: [12, 15], kind: 'isolation', priority: true, alts: ['Cable Lateral Raise', 'Dumbbell Lateral Raise'] },
      { exercise: 'Tricep Rope Pushdown', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', priority: true, alts: ['Tricep Pushdown', 'Single Arm Tricep Pushdown'] },
    ],
  },
  pull: {
    key: 'pull',
    name: 'Pull',
    cardio: WARMUP,
    slots: [
      { exercise: 'Bayesian Curl', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', priority: true, note: 'Arms first', alts: ['Cable Bicep Curl', 'Preacher Curl'] },
      { exercise: 'Pull Ups', sets: 2, reps: [6, 10], kind: 'compound', note: 'Add weight once you hit 10+', alts: ['Lat Pulldown', 'Chin Ups'] },
      { exercise: 'Seated Cable Row', sets: 2, warmups: 1, reps: [8, 10], kind: 'compound', alts: ['Machine Row', 'Chest Supported Dumbbell Row'] },
      { exercise: 'Machine High Row', sets: 2, warmups: 1, reps: [10, 12], kind: 'compound', alts: ['One Arm Lat Pulldown', 'T Bar Row'] },
      { exercise: 'Cable rear delt fly', sets: 2, warmups: 1, reps: [12, 15], kind: 'isolation', alts: ['Machine Reverse Fly', 'Cable Reverse Fly'] },
      { exercise: 'Face Pull', sets: 2, warmups: 1, reps: [12, 15], kind: 'isolation', note: 'Shoulder health' },
      { exercise: 'Hammer Curl', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', priority: true, alts: ['Cable Hammer Curl'] },
    ],
  },
  legs: {
    key: 'legs',
    name: 'Legs',
    cardio: WARMUP,
    slots: [
      { exercise: 'Hack Squat', sets: 2, warmups: 2, reps: [6, 8], kind: 'compound', priority: true, alts: ['Pendulum Squat', 'Smith Machine Squat', 'Sled Leg Press'] },
      { exercise: 'Lying Leg Curl', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', priority: true, alts: ['Seated Leg Curl', 'Standing Leg Curl'] },
      { exercise: 'Machine bulgarian', sets: 2, warmups: 1, reps: [8, 10], kind: 'compound', priority: true, note: 'Per leg', alts: ['Smith Machine Bulgarian Split Squat', 'Dumbbell Bulgarian Split Squat'] },
      { exercise: 'Leg Extension', sets: 2, warmups: 1, reps: [12, 15], kind: 'isolation', priority: true },
      { exercise: 'Hip Adduction', sets: 2, warmups: 1, reps: [12, 15], kind: 'isolation' },
      { exercise: 'Seated Calf Raise', sets: 2, warmups: 1, reps: [12, 15], kind: 'isolation', note: 'Pause in the stretch', alts: ['Machine Calf Raise'] },
      { exercise: "Captain's Chair Knee Raise", sets: 2, reps: [10, 15], kind: 'isolation' },
    ],
  },
  upper: {
    key: 'upper',
    name: 'Upper',
    cardio: WARMUP,
    slots: [
      { exercise: 'Machine Bicep Curl', sets: 2, warmups: 1, reps: [8, 12], kind: 'isolation', priority: true, note: 'Arms first, superset', supersetWith: 1, alts: ['Preacher Curl', 'Cable Bicep Curl'] },
      { exercise: 'Seated Dumbbell Tricep Extension', sets: 2, warmups: 1, reps: [8, 12], kind: 'isolation', priority: true, note: 'Superset', supersetWith: 0, alts: ['Cable Overhead Tricep Extension'] },
      { exercise: 'Incline Dumbbell Bench Press', sets: 2, warmups: 1, reps: [6, 8], kind: 'compound', alts: ['Incline Machine Bench Press', 'Incline Bench Press'] },
      { exercise: 'Neutral Grip Lat Pulldown', sets: 2, warmups: 1, reps: [8, 10], kind: 'compound', alts: ['Lat Pulldown', 'Pull Ups'] },
      { exercise: 'Machine Row', sets: 2, warmups: 1, reps: [8, 10], kind: 'compound', alts: ['Seated Cable Row', 'Chest Supported Dumbbell Row'] },
      { exercise: 'Machine Chest Fly', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', note: 'Control the stretch', alts: ['Incline machine fly', 'High to Low Cable Fly'] },
      { exercise: 'Cable Lateral Raise', sets: 3, warmups: 1, reps: [10, 15], kind: 'isolation', priority: true, alts: ['Standing Machine Lateral Raise', 'Dumbbell Lateral Raise'] },
    ],
  },
  lower: {
    key: 'lower',
    name: 'Lower',
    cardio: WARMUP,
    slots: [
      { exercise: 'Sled Leg Press', sets: 2, warmups: 2, reps: [8, 12], kind: 'compound', priority: true, alts: ['Hack Squat', 'Pendulum Squat'] },
      { exercise: 'Romanian Deadlift', sets: 2, warmups: 2, reps: [8, 10], kind: 'compound', priority: true, alts: ['Machine RDL', 'Dumbbell Romanian Deadlift', 'Stiff Leg Deadlift'] },
      { exercise: 'Seated Leg Curl', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', priority: true, alts: ['Lying Leg Curl'] },
      { exercise: 'Machine Hip Thrust', sets: 2, warmups: 1, reps: [8, 12], kind: 'compound', alts: ['Glute Kickback'] },
      { exercise: 'Leg Extension', sets: 2, warmups: 1, reps: [10, 12], kind: 'isolation', priority: true },
      { exercise: 'Sled Press Calf Raise', sets: 2, warmups: 1, reps: [10, 15], kind: 'isolation', alts: ['Machine Calf Raise', 'Seated Calf Raise'] },
      { exercise: 'Cable Crunch', sets: 2, warmups: 1, reps: [10, 15], kind: 'isolation' },
    ],
  },
};

export type WeekRule = {
  label: string;
  compoundRir: string;
  isolationRir: string;
  lastSetFailure: boolean; // isolations
  deload: boolean;
  note?: string;
};

const JUAN_WEEKS: WeekRule[] = [
  { label: 'Intro week', compoundRir: '3', isolationRir: '2–3', lastSetFailure: false, deload: false, note: 'Find your working loads. Leave reps in the tank.' },
  { label: 'Build', compoundRir: '2', isolationRir: '1–2', lastSetFailure: false, deload: false },
  { label: 'Build', compoundRir: '1', isolationRir: '1', lastSetFailure: true, deload: false },
  { label: 'Push', compoundRir: '1', isolationRir: '1', lastSetFailure: true, deload: false },
  { label: 'Peak', compoundRir: '1', isolationRir: '1', lastSetFailure: true, deload: false, note: 'Go for PRs' },
  { label: 'Deload', compoundRir: '3–4', isolationRir: '3', lastSetFailure: false, deload: true, note: 'Half the sets, same loads' },
];

// Primary muscles per exercise (direct work only), for the preview's volume line.
const BASE_PRIMARY: Record<string, string[]> = {
  'Cable Overhead Tricep Extension': ['triceps'],
  'Seated Dumbbell Tricep Extension': ['triceps'],
  'Lying Tricep Extension': ['triceps'],
  'Tricep Rope Pushdown': ['triceps'],
  'Tricep Pushdown': ['triceps'],
  'Single Arm Tricep Pushdown': ['triceps'],
  'Dumbbell Bench Press': ['chest'],
  'Chest Press': ['chest'],
  'Bench Press': ['chest'],
  'Cable Chest Press': ['chest'],
  'Incline Dumbbell Bench Press': ['chest'],
  'Incline Machine Bench Press': ['chest'],
  'Incline Bench Press': ['chest'],
  'High to Low Cable Fly': ['chest'],
  'Machine Chest Fly': ['chest'],
  'Incline machine fly': ['chest'],
  'Dumbbell Fly': ['chest'],
  'Seated Dumbbell Shoulder Press': ['front delts'],
  'Machine Shoulder Press': ['front delts'],
  'Arnold Press': ['front delts'],
  'Standing Machine Lateral Raise': ['side delts'],
  'Cable Lateral Raise': ['side delts'],
  'Dumbbell Lateral Raise': ['side delts'],
  'Bayesian Curl': ['biceps'],
  'Cable Bicep Curl': ['biceps'],
  'Preacher Curl': ['biceps'],
  'Machine Bicep Curl': ['biceps'],
  'Hammer Curl': ['biceps'],
  'Cable Hammer Curl': ['biceps'],
  'Pull Ups': ['back'],
  'Chin Ups': ['back'],
  'Lat Pulldown': ['back'],
  'Neutral Grip Lat Pulldown': ['back'],
  'One Arm Lat Pulldown': ['back'],
  'Seated Cable Row': ['back'],
  'Machine Row': ['back'],
  'Machine High Row': ['back'],
  'T Bar Row': ['back'],
  'Chest Supported Dumbbell Row': ['back'],
  'Cable rear delt fly': ['rear delts'],
  'Machine Reverse Fly': ['rear delts'],
  'Cable Reverse Fly': ['rear delts'],
  'Face Pull': ['rear delts'],
  'Hack Squat': ['quads'],
  'Pendulum Squat': ['quads'],
  'Smith Machine Squat': ['quads'],
  'Sled Leg Press': ['quads'],
  'Leg Extension': ['quads'],
  'Machine bulgarian': ['quads', 'glutes'],
  'Smith Machine Bulgarian Split Squat': ['quads', 'glutes'],
  'Dumbbell Bulgarian Split Squat': ['quads', 'glutes'],
  'Lying Leg Curl': ['hamstrings'],
  'Seated Leg Curl': ['hamstrings'],
  'Standing Leg Curl': ['hamstrings'],
  'Romanian Deadlift': ['hamstrings', 'glutes'],
  'Machine RDL': ['hamstrings', 'glutes'],
  'Dumbbell Romanian Deadlift': ['hamstrings', 'glutes'],
  'Stiff Leg Deadlift': ['hamstrings', 'glutes'],
  'Machine Hip Thrust': ['glutes'],
  'Glute Kickback': ['glutes'],
  'Hip Adduction': ['adductors'],
  'Seated Calf Raise': ['calves'],
  'Machine Calf Raise': ['calves'],
  'Sled Press Calf Raise': ['calves'],
  "Captain's Chair Knee Raise": ['abs'],
  'Cable Crunch': ['abs'],
};

/** A training block as the server stores it (PUT /v1/me/program). */
export type ProgramData = {
  name: string;
  start: string; // YYYY-MM-DD, a Monday
  summary?: string; // one line for the Train tab
  weeks: WeekRule[];
  weekdays: (SessionKey | null)[]; // 0 = Sunday … 6 = Saturday
  sessions: Record<SessionKey, { name: string; slots: Slot[]; cardio?: SessionCardio }>;
  primary?: Record<string, string[]>;
};

export const JUAN_BLOCK1: ProgramData = {
  name: 'Block 1',
  start: '2026-12-14',
  summary: 'PPL + Upper/Lower · arms priority',
  weeks: JUAN_WEEKS,
  weekdays: [null, 'push', 'pull', 'legs', null, 'upper', 'lower'],
  sessions: JUAN_SESSIONS,
};

// The active block. `let` exports are live bindings: setProgram swaps them for every importer.
export let SESSIONS: Record<SessionKey, Session> = JUAN_SESSIONS;
export let WEEKDAY_SESSION: (SessionKey | null)[] = JUAN_BLOCK1.weekdays;
export let BLOCK = { name: JUAN_BLOCK1.name, start: JUAN_BLOCK1.start, weeks: JUAN_WEEKS.length, summary: JUAN_BLOCK1.summary ?? '' };
export let WEEKS: WeekRule[] = JUAN_WEEKS;
export let PRIMARY: Record<string, string[]> = BASE_PRIMARY;

export function setProgram(p: ProgramData) {
  SESSIONS = Object.fromEntries(Object.entries(p.sessions).map(([key, s]) => [key, { key, ...s }]));
  WEEKDAY_SESSION = p.weekdays;
  BLOCK = { name: p.name, start: p.start, weeks: p.weeks.length, summary: p.summary ?? '' };
  WEEKS = p.weeks;
  PRIMARY = { ...BASE_PRIMARY, ...p.primary };
}

/** The same block again, starting on `monday`: "Block 1" → "Block 2". */
export function nextBlock(p: ProgramData, monday: string): ProgramData {
  const n = p.name.match(/^(.*?)(\d+)\s*$/);
  return { ...p, name: n ? `${n[1]}${Number(n[2]) + 1}` : `${p.name} 2`, start: monday };
}

/** A readable name for a session of an older program ("upper_b" → "Upper b"). */
export function sessionName(key: string) {
  const s = SESSIONS[key]?.name;
  if (s) return s;
  const t = key.replace(/[_-]+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : 'Session';
}
