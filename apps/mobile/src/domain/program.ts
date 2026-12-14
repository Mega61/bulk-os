// Block 1: PPL (Mon–Wed) + Upper/Lower (Fri–Sat), arm priority.
// Exercise names match the Liftoff export so "last time" lookups work.
// TODO(#1): move to packages/shared once the workspace is set up.

export type Kind = 'compound' | 'isolation';

export type Slot = {
  exercise: string;
  sets: number;
  reps: [number, number];
  kind: Kind;
  priority?: boolean; // ▲: add sets here first from week 3
  note?: string;
  supersetWith?: number; // index of the slot it alternates with
};

export type SessionKey = 'push' | 'pull' | 'legs' | 'upper' | 'lower';

export type Session = { key: SessionKey; name: string; slots: Slot[] };

export const SESSIONS: Record<SessionKey, Session> = {
  push: {
    key: 'push',
    name: 'Push',
    slots: [
      { exercise: 'Cable Overhead Tricep Extension', sets: 3, reps: [10, 12], kind: 'isolation', priority: true, note: 'Arms first' },
      { exercise: 'Chest Press', sets: 3, reps: [8, 10], kind: 'compound' },
      { exercise: 'Seated Dumbbell Shoulder Press', sets: 2, reps: [8, 10], kind: 'compound', note: 'Shoulder: stay at RIR 3 through week 3' },
      { exercise: 'High to Low Cable Fly', sets: 2, reps: [10, 12], kind: 'isolation' },
      { exercise: 'Standing Machine Lateral Raise', sets: 4, reps: [12, 15], kind: 'isolation', priority: true },
      { exercise: 'Tricep Rope Pushdown', sets: 2, reps: [10, 12], kind: 'isolation', priority: true },
    ],
  },
  pull: {
    key: 'pull',
    name: 'Pull',
    slots: [
      { exercise: 'Bayesian Curl', sets: 3, reps: [10, 12], kind: 'isolation', priority: true, note: 'Arms first' },
      { exercise: 'Pull Ups', sets: 3, reps: [6, 10], kind: 'compound', note: 'Add weight once you hit 10+' },
      { exercise: 'Seated Cable Row', sets: 3, reps: [8, 10], kind: 'compound' },
      { exercise: 'Machine High Row', sets: 2, reps: [10, 12], kind: 'compound' },
      { exercise: 'Cable rear delt fly', sets: 3, reps: [12, 15], kind: 'isolation' },
      { exercise: 'Face Pull', sets: 2, reps: [12, 15], kind: 'isolation', note: 'Shoulder health' },
      { exercise: 'Hammer Curl', sets: 2, reps: [10, 12], kind: 'isolation', priority: true },
    ],
  },
  legs: {
    key: 'legs',
    name: 'Legs',
    slots: [
      { exercise: 'Hack Squat', sets: 3, reps: [6, 8], kind: 'compound', priority: true },
      { exercise: 'Lying Leg Curl', sets: 3, reps: [10, 12], kind: 'isolation', priority: true },
      { exercise: 'Machine bulgarian', sets: 2, reps: [8, 10], kind: 'compound', priority: true, note: 'Per leg' },
      { exercise: 'Leg Extension', sets: 2, reps: [12, 15], kind: 'isolation', priority: true },
      { exercise: 'Hip Adduction', sets: 2, reps: [12, 15], kind: 'isolation' },
      { exercise: 'Seated Calf Raise', sets: 3, reps: [12, 15], kind: 'isolation', note: 'Pause in the stretch' },
      { exercise: "Captain's Chair Knee Raise", sets: 2, reps: [10, 15], kind: 'isolation' },
    ],
  },
  upper: {
    key: 'upper',
    name: 'Upper',
    slots: [
      { exercise: 'Machine Bicep Curl', sets: 3, reps: [8, 12], kind: 'isolation', priority: true, note: 'Arms first, superset', supersetWith: 1 },
      { exercise: 'Seated Dumbbell Tricep Extension', sets: 3, reps: [8, 12], kind: 'isolation', priority: true, note: 'Superset', supersetWith: 0 },
      { exercise: 'Incline Dumbbell Bench Press', sets: 3, reps: [6, 8], kind: 'compound' },
      { exercise: 'Neutral Grip Lat Pulldown', sets: 3, reps: [8, 10], kind: 'compound' },
      { exercise: 'Machine Row', sets: 3, reps: [8, 10], kind: 'compound' },
      { exercise: 'Machine Chest Fly', sets: 2, reps: [10, 12], kind: 'isolation', note: 'Control the stretch' },
      { exercise: 'Cable Lateral Raise', sets: 3, reps: [10, 15], kind: 'isolation', priority: true },
    ],
  },
  lower: {
    key: 'lower',
    name: 'Lower',
    slots: [
      { exercise: 'Sled Leg Press', sets: 3, reps: [8, 12], kind: 'compound', priority: true },
      { exercise: 'Romanian Deadlift', sets: 3, reps: [8, 10], kind: 'compound', priority: true },
      { exercise: 'Seated Leg Curl', sets: 3, reps: [10, 12], kind: 'isolation', priority: true },
      { exercise: 'Machine Hip Thrust', sets: 2, reps: [8, 12], kind: 'compound' },
      { exercise: 'Leg Extension', sets: 2, reps: [10, 12], kind: 'isolation', priority: true },
      { exercise: 'Sled Press Calf Raise', sets: 3, reps: [10, 15], kind: 'isolation' },
      { exercise: 'Cable Crunch', sets: 2, reps: [10, 15], kind: 'isolation' },
    ],
  },
};

// 0 = Sunday … 6 = Saturday
export const WEEKDAY_SESSION: (SessionKey | null)[] = [null, 'push', 'pull', 'legs', null, 'upper', 'lower'];

export const BLOCK = {
  name: 'Block 1',
  start: '2026-12-14', // Monday
  weeks: 6,
};

type WeekRule = {
  label: string;
  compoundRir: string;
  isolationRir: string;
  lastSetFailure: boolean; // isolations
  deload: boolean;
  note?: string;
};

export const WEEKS: WeekRule[] = [
  { label: 'Intro week', compoundRir: '3', isolationRir: '2–3', lastSetFailure: false, deload: false, note: 'Find your working loads. Leave reps in the tank.' },
  { label: 'Build', compoundRir: '2', isolationRir: '1–2', lastSetFailure: false, deload: false },
  { label: 'Build', compoundRir: '2', isolationRir: '1', lastSetFailure: false, deload: false, note: '+1 set on ▲ exercises if recovered' },
  { label: 'Push', compoundRir: '1–2', isolationRir: '1', lastSetFailure: true, deload: false },
  { label: 'Peak', compoundRir: '1', isolationRir: '1', lastSetFailure: true, deload: false, note: 'Go for PRs' },
  { label: 'Deload', compoundRir: '3–4', isolationRir: '3', lastSetFailure: false, deload: true, note: 'Half the sets, same loads' },
];
