import { roundIn, type Unit } from './units';

// Which number to type for an exercise, and the smallest jump its equipment allows.

export type CountMode = 'dumbbell' | 'pin' | 'plates' | 'barbell' | 'side' | 'added';

export const COUNT: Record<CountMode, { label: string; hint: string; help: string }> = {
  dumbbell: { label: 'Dumbbell', hint: 'one dumbbell', help: 'The number on one dumbbell. Two 65s = 65.' },
  pin: { label: 'Pin', hint: 'pin number', help: 'The number at the pin.' },
  plates: { label: 'Plates', hint: 'all plates, both sides', help: 'Add the plates on both sides, not the machine itself. Three 45s a side = 270.' },
  barbell: { label: 'Barbell', hint: 'bar + plates', help: 'The bar plus all the plates.' },
  side: { label: 'Per side', hint: 'one side', help: 'The weight for one arm or leg, and the reps of one side.' },
  added: { label: 'Added', hint: 'added weight, 0 if none', help: 'Only the weight you add to your body. 0 if none.' },
};
export const COUNT_MODES = Object.keys(COUNT) as CountMode[];

const RULES: [RegExp, CountMode][] = [
  [/pull ?ups?\b|chin ?ups?\b|\bdips?\b|captain|leg raise|knee raise|push ?ups?\b/i, 'added'],
  [/dumbbell|arnold|^hammer curl/i, 'dumbbell'],
  [/hack squat|pendulum|leg press|sled|smith|t bar|machine bulgarian|seated calf raise|machine hip thrust/i, 'plates'],
  [/one arm|single arm|single leg|bayesian|cable lateral raise|cable kickback/i, 'side'],
  [/cable|machine|pulldown|pushdown|leg curl|leg extension|face pull|chest press/i, 'pin'],
  [/bench press|deadlift|squat|hip thrust|good morning|barbell|pendlay|overhead press/i, 'barbell'],
];

/** The usual way to count an exercise; the person can change it per machine. */
export const countMode = (exercise: string): CountMode => RULES.find(([re]) => re.test(exercise))?.[1] ?? 'pin';

/** Smallest increase the equipment usually allows, in the unit it's loaded in. */
export function jumpFor(mode: CountMode, unit: Unit) {
  if (unit === 'lb') return mode === 'pin' ? 10 : 5;
  return mode === 'pin' ? 5 : mode === 'dumbbell' ? 2 : 2.5;
}

/** What the scale of the machine calls this weight: a converted number lands on something loadable, a typed one stays. */
export const loadIn = (s: { weight_kg: number; unit?: Unit; weight_in?: number | null }, unit: Unit) => {
  if (s.weight_in != null && (s.unit ?? 'kg') === unit) return s.weight_in;
  return roundIn(unit === 'kg' ? s.weight_kg : s.weight_kg * 2.20462, unit);
};

/** Same number, other unit: "65 kg" right after "65 lb" is a slip, not a record. Null when the weight makes sense. */
export function oddJump(kg: number, lastKg: number | null) {
  if (!lastKg || lastKg <= 0 || kg <= 0) return null;
  const x = kg / lastKg;
  return x >= 1.6 ? 'heavier' : x <= 0.5 ? 'lighter' : null;
}
