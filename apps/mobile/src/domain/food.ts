// Food logging: everything per 100 g so grams stay editable. Generic values are typical
// cooked/as-served figures; a scanned label always wins over them.

export type Per100 = { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
export type FoodDef = Per100 & { name: string; serving_g?: number };
export type Item = Per100 & { name: string; grams: number };

export type SlotKey = 'breakfast' | 'snack' | 'lunch' | 'preworkout' | 'postworkout' | 'dinner';

/** The day from nutrition1.md, with the time each reminder fires (24 h). Snack and after-training have no reminder. */
export const SLOTS: { key: SlotKey; name: string; hour: number; minute: number; remind: boolean }[] = [
  { key: 'breakfast', name: 'Breakfast', hour: 7, minute: 30, remind: true },
  { key: 'snack', name: 'Snack', hour: 10, minute: 30, remind: true },
  { key: 'lunch', name: 'Lunch', hour: 13, minute: 0, remind: true },
  { key: 'preworkout', name: 'Before training', hour: 17, minute: 30, remind: true },
  { key: 'postworkout', name: 'After training', hour: 19, minute: 0, remind: false },
  { key: 'dinner', name: 'Dinner', hour: 20, minute: 30, remind: true },
];
export const slotName = (k: string) => SLOTS.find((s) => s.key === k)?.name ?? k;

/** Training today, as far as meals care: not trained yet, or finished at a given time. */
export type TrainingDay = { trained: false } | { trained: true; finishedAt: Date };

/** Slots that make sense today: no "before training" once you've trained, "after training" only after. */
export function slotsFor(day: TrainingDay = { trained: false }) {
  return SLOTS.filter((s) => (day.trained ? s.key !== 'preworkout' : s.key !== 'postworkout'));
}

/** Best guess for a new log: right after a workout → after training; near a main meal → that meal; otherwise a snack. */
export function slotFor(d = new Date(), day: TrainingDay = { trained: false }): SlotKey {
  if (day.trained && d.getTime() - day.finishedAt.getTime() < 2 * 3_600_000 && d >= day.finishedAt) return 'postworkout';
  const m = d.getHours() * 60 + d.getMinutes();
  const mains = SLOTS.filter((s) => s.key === 'breakfast' || s.key === 'lunch' || s.key === 'dinner' || (s.key === 'preworkout' && !day.trained));
  let best = mains[0];
  for (const s of mains) if (Math.abs(s.hour * 60 + s.minute - m) < Math.abs(best.hour * 60 + best.minute - m)) best = s;
  return Math.abs(best.hour * 60 + best.minute - m) <= 75 ? best.key : 'snack';
}

export const GENERIC: FoodDef[] = [
  { name: 'Egg', kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5, serving_g: 50 },
  { name: 'Pericos (eggs, tomato, onion)', kcal: 150, protein_g: 10, carbs_g: 3, fat_g: 11 },
  { name: 'Arepa (white corn)', kcal: 220, protein_g: 4.5, carbs_g: 44, fat_g: 2.5, serving_g: 90 },
  { name: 'Queso campesino', kcal: 260, protein_g: 18, carbs_g: 3, fat_g: 20, serving_g: 40 },
  { name: 'Fruit', kcal: 55, protein_g: 0.7, carbs_g: 14, fat_g: 0.2 },
  { name: 'Banana', kcal: 89, protein_g: 1.1, carbs_g: 22.8, fat_g: 0.3, serving_g: 120 },
  { name: 'Whole milk', kcal: 61, protein_g: 3.2, carbs_g: 4.8, fat_g: 3.3, serving_g: 250 },
  { name: 'Greek yogurt', kcal: 73, protein_g: 9.9, carbs_g: 3.9, fat_g: 2, serving_g: 170 },
  { name: 'Whey protein', kcal: 380, protein_g: 75, carbs_g: 8, fat_g: 5, serving_g: 30 },
  { name: 'Chia seeds', kcal: 486, protein_g: 16.5, carbs_g: 42, fat_g: 30.7, serving_g: 20 },
  { name: 'White rice (cooked)', kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3 },
  { name: 'Potato (boiled)', kcal: 87, protein_g: 1.9, carbs_g: 20, fat_g: 0.1 },
  { name: 'Ripe plantain (maduro)', kcal: 116, protein_g: 0.8, carbs_g: 31, fat_g: 0.2 },
  { name: 'Chicken breast (cooked)', kcal: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6 },
  { name: 'Beef (cooked)', kcal: 250, protein_g: 26, carbs_g: 0, fat_g: 15 },
  { name: 'Red beans (cooked)', kcal: 127, protein_g: 8.7, carbs_g: 22.8, fat_g: 0.5 },
  { name: 'Lentils (cooked)', kcal: 116, protein_g: 9, carbs_g: 20, fat_g: 0.4 },
  { name: 'Tuna (canned, water)', kcal: 116, protein_g: 25.5, carbs_g: 0, fat_g: 0.8, serving_g: 120 },
  { name: 'Wheat tortilla', kcal: 310, protein_g: 8, carbs_g: 52, fat_g: 8, serving_g: 45 },
  { name: 'Vegetables', kcal: 40, protein_g: 2, carbs_g: 7, fat_g: 0.3 },
  { name: 'Cooking oil', kcal: 884, protein_g: 0, carbs_g: 0, fat_g: 100, serving_g: 10 },
];

const g = (name: string, grams: number): Item => {
  const f = GENERIC.find((x) => x.name === name)!;
  return { name: f.name, grams, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g };
};

/** One-tap meals from the plan; grams are editable before saving. */
export const TEMPLATES: { name: string; slot: SlotKey; items: Item[] }[] = [
  { name: 'Eggs, arepa, cheese, fruit', slot: 'breakfast', items: [g('Egg', 150), g('Arepa (white corn)', 90), g('Queso campesino', 40), g('Fruit', 150)] },
  { name: 'Chia pudding + yogurt', slot: 'snack', items: [g('Chia seeds', 20), g('Whole milk', 250), g('Greek yogurt', 170)] },
  { name: 'Whey shake', slot: 'snack', items: [g('Whey protein', 30), g('Whole milk', 300)] },
  { name: 'Chicken, rice, beans, veg', slot: 'lunch', items: [g('Chicken breast (cooked)', 150), g('White rice (cooked)', 250), g('Red beans (cooked)', 120), g('Vegetables', 80)] },
  { name: 'Beef, potato, plantain', slot: 'lunch', items: [g('Beef (cooked)', 130), g('Potato (boiled)', 200), g('Ripe plantain (maduro)', 120), g('Vegetables', 80)] },
  { name: 'Banana + milk', slot: 'preworkout', items: [g('Banana', 120), g('Whole milk', 250)] },
  { name: 'Pericos + arepa', slot: 'dinner', items: [g('Pericos (eggs, tomato, onion)', 180), g('Arepa (white corn)', 90)] },
  { name: 'Chicken or tuna wrap', slot: 'dinner', items: [g('Wheat tortilla', 90), g('Tuna (canned, water)', 120), g('Vegetables', 60), g('Queso campesino', 30)] },
  { name: 'Rice, tuna, egg bowl', slot: 'dinner', items: [g('White rice (cooked)', 200), g('Tuna (canned, water)', 120), g('Egg', 100)] },
];

export function totals(items: Item[]) {
  const t = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  for (const i of items) {
    const k = i.grams / 100;
    t.kcal += i.kcal * k;
    t.protein_g += i.protein_g * k;
    t.carbs_g += i.carbs_g * k;
    t.fat_g += i.fat_g * k;
  }
  return t;
}

/** Grams step for the +/− buttons. */
export const gramStep = (g: number) => (g < 50 ? 5 : g < 200 ? 10 : 25);
