// Mixed gym: some machines and dumbbells are in lb. Everything is stored in kg; each exercise
// remembers the unit it is loaded in, and the UI shows and steps in that unit.
export type Unit = 'kg' | 'lb';
export const LB_PER_KG = 2.20462;

export const toUnit = (kg: number, u: Unit) => (u === 'kg' ? kg : kg * LB_PER_KG);
export const toKg = (v: number, u: Unit) => (u === 'kg' ? v : v / LB_PER_KG);

/** Step for the +/− buttons: kg 1 below 30 else 2.5; lb 2.5 below 50 else 5. */
export function stepFor(v: number, u: Unit) {
  if (u === 'kg') return v < 30 ? 1 : 2.5;
  return v < 50 ? 2.5 : 5;
}

/** Round a value (already in unit u) to what can actually be loaded. */
export function roundIn(v: number, u: Unit) {
  const s = stepFor(v, u);
  return Math.round(v / s) * s;
}

/** Display a kg value in unit u, rounded to loadable steps. */
export function showKg(kg: number, u: Unit) {
  return u === 'kg' ? Math.round(kg * 4) / 4 : roundIn(toUnit(kg, u), u);
}
