// Cardio as the gym's machines describe it. Fields per machine; values are what the console shows.
// Log the outcome (steps, km), not the level: the level changes during a session, the total doesn't.
export type CardioKind = 'stairmaster' | 'treadmill' | 'bike' | 'elliptical' | 'other';
export type CardioField = 'minutes' | 'speed' | 'incline' | 'level' | 'distance_km' | 'steps';

export const CARDIO: Record<CardioKind, { name: string; icon: string; fields: CardioField[] }> = {
  stairmaster: { name: 'Stairmaster', icon: 'stairs', fields: ['minutes', 'steps'] },
  treadmill: { name: 'Treadmill', icon: 'run', fields: ['minutes', 'distance_km', 'speed', 'incline'] },
  bike: { name: 'Bike', icon: 'bike', fields: ['minutes', 'distance_km'] },
  elliptical: { name: 'Elliptical', icon: 'run-fast', fields: ['minutes', 'distance_km'] },
  other: { name: 'Other', icon: 'heart-pulse', fields: ['minutes'] },
};

export const FIELD: Record<CardioField, { label: string; unit: string; step: number; def: number; keyboard: 'decimal-pad' | 'number-pad' }> = {
  minutes: { label: 'Time', unit: 'min', step: 5, def: 15, keyboard: 'number-pad' },
  speed: { label: 'Speed', unit: 'km/h', step: 0.5, def: 6, keyboard: 'decimal-pad' },
  incline: { label: 'Incline', unit: '%', step: 1, def: 8, keyboard: 'decimal-pad' },
  level: { label: 'Level', unit: 'lvl', step: 1, def: 8, keyboard: 'number-pad' },
  distance_km: { label: 'Distance', unit: 'km', step: 0.1, def: 1, keyboard: 'decimal-pad' },
  steps: { label: 'Steps', unit: 'steps', step: 50, def: 500, keyboard: 'number-pad' },
};

// Kept in km and km/h everywhere; the console of some machines counts in miles, so typing and showing can too.
export type DistUnit = 'km' | 'mi';
const KM_PER_MI = 1.609344;
export const inMiles = (f: CardioField, u: DistUnit) => u === 'mi' && (f === 'distance_km' || f === 'speed');
export const fieldUnit = (f: CardioField, u: DistUnit) => (inMiles(f, u) ? (f === 'speed' ? 'mph' : 'mi') : FIELD[f].unit);
export const fieldDefault = (f: CardioField, u: DistUnit) => (inMiles(f, u) ? (f === 'speed' ? 3.5 : 0.5) : FIELD[f].def);
/** Stored value → what the machine shows. */
export const showField = (f: CardioField, v: number, u: DistUnit) => (inMiles(f, u) ? Math.round((v / KM_PER_MI) * 100) / 100 : v);
/** What was typed → stored value. */
export const storeField = (f: CardioField, v: number, u: DistUnit) => (inMiles(f, u) ? Math.round(v * KM_PER_MI * 1000) / 1000 : v);

// Before or after the lifting, stored in cardio.notes so it syncs without a server migration.
export type CardioWhen = 'before' | 'after';
export const whenNote = (w: CardioWhen) => `${w} lifting`;
export const whenOf = (notes: string | null | undefined): CardioWhen | null =>
  notes === 'before lifting' ? 'before' : notes === 'after lifting' ? 'after' : null;

/** Cardio the program asks for before or after the lifting. Machine fields are optional targets. */
export type CardioPlan = { kind: CardioKind; minutes: number; speed?: number; incline?: number; level?: number; note?: string };
export type SessionCardio = Partial<Record<CardioWhen, CardioPlan>>;

export const planLabel = (p: CardioPlan, u: DistUnit = 'km') =>
  cardioLabel({ kind: p.kind, minutes: p.minutes, speed: p.speed ?? null, incline: p.incline ?? null, level: p.level ?? null, distance_km: null }, u);

export function cardioLabel(c: { kind: string; minutes: number; speed: number | null; incline: number | null; level: number | null; distance_km: number | null; steps?: number | null }, u: DistUnit = 'km') {
  const k = CARDIO[c.kind as CardioKind] ?? CARDIO.other;
  const parts = [`${c.minutes} min`];
  if (c.speed !== null) parts.push(`${showField('speed', c.speed, u)} ${fieldUnit('speed', u)}`);
  if (c.incline !== null) parts.push(`${c.incline}% incline`);
  if (c.level !== null) parts.push(`level ${c.level}`);
  if (c.distance_km !== null) parts.push(`${showField('distance_km', c.distance_km, u)} ${fieldUnit('distance_km', u)}`);
  if (c.steps != null) parts.push(`${c.steps.toLocaleString('en-US')} steps`);
  return `${k.name} · ${parts.join(' · ')}`;
}
