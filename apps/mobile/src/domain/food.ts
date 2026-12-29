// Food logging: everything per 100 g so grams stay editable. Generic values are typical
// cooked/as-served figures; a scanned label always wins over them.

import { FOOD_TABLE } from './foodTable';

export type Per100 = { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
export type FoodDef = Per100 & { name: string; serving_g?: number; alt?: string }; // alt: other names it's searched by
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

/** The basics, with their Spanish names in `alt` so either language finds them. */
export const GENERIC: FoodDef[] = [
  { name: 'Egg', alt: 'huevo', kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5, serving_g: 50 },
  { name: 'Scrambled eggs', alt: 'huevos revueltos', kcal: 165, protein_g: 11.5, carbs_g: 1.5, fat_g: 12.5, serving_g: 100 },
  { name: 'Fried egg', alt: 'huevo frito', kcal: 196, protein_g: 13.6, carbs_g: 0.8, fat_g: 15, serving_g: 50 },
  { name: 'Pericos (eggs, tomato, onion)', alt: 'huevos pericos', kcal: 150, protein_g: 10, carbs_g: 3, fat_g: 11, serving_g: 150 },
  { name: 'Egg white', alt: 'clara de huevo', kcal: 52, protein_g: 10.9, carbs_g: 0.7, fat_g: 0.2, serving_g: 33 },
  { name: 'Arepa (white corn)', alt: 'arepa blanca maiz', kcal: 220, protein_g: 4.5, carbs_g: 44, fat_g: 2.5, serving_g: 90 },
  { name: 'Cheese arepa', alt: 'arepa de queso', kcal: 265, protein_g: 8, carbs_g: 38, fat_g: 9, serving_g: 100 },
  { name: 'Bread', alt: 'pan blanco tajado', kcal: 265, protein_g: 9, carbs_g: 49, fat_g: 3.2, serving_g: 30 },
  { name: 'Whole wheat bread', alt: 'pan integral', kcal: 247, protein_g: 13, carbs_g: 41, fat_g: 3.4, serving_g: 30 },
  { name: 'Pandebono', alt: 'pan de bono', kcal: 320, protein_g: 8, carbs_g: 42, fat_g: 13, serving_g: 60 },
  { name: 'Buñuelo', alt: 'bunuelo', kcal: 350, protein_g: 9, carbs_g: 38, fat_g: 18, serving_g: 60 },
  { name: 'Empanada', kcal: 290, protein_g: 8, carbs_g: 28, fat_g: 16, serving_g: 90 },
  { name: 'Queso campesino', alt: 'queso fresco cuajada quesillo', kcal: 260, protein_g: 18, carbs_g: 3, fat_g: 20, serving_g: 40 },
  { name: 'Mozzarella', alt: 'queso mozarella tajado doble crema', kcal: 300, protein_g: 22, carbs_g: 2.5, fat_g: 22, serving_g: 25 },
  { name: 'Parmesan', alt: 'queso parmesano', kcal: 410, protein_g: 36, carbs_g: 4, fat_g: 28, serving_g: 10 },
  { name: 'Cream cheese', alt: 'queso crema', kcal: 300, protein_g: 6, carbs_g: 5, fat_g: 29, serving_g: 20 },
  { name: 'Fruit', alt: 'fruta', kcal: 55, protein_g: 0.7, carbs_g: 14, fat_g: 0.2, serving_g: 150 },
  { name: 'Banana', alt: 'banano', kcal: 89, protein_g: 1.1, carbs_g: 22.8, fat_g: 0.3, serving_g: 120 },
  { name: 'Apple', alt: 'manzana', kcal: 52, protein_g: 0.3, carbs_g: 13.8, fat_g: 0.2, serving_g: 180 },
  { name: 'Orange', alt: 'naranja', kcal: 47, protein_g: 0.9, carbs_g: 11.8, fat_g: 0.1, serving_g: 150 },
  { name: 'Mango', kcal: 60, protein_g: 0.8, carbs_g: 15, fat_g: 0.4, serving_g: 150 },
  { name: 'Papaya', kcal: 43, protein_g: 0.5, carbs_g: 10.8, fat_g: 0.3, serving_g: 150 },
  { name: 'Pineapple', alt: 'pina', kcal: 50, protein_g: 0.5, carbs_g: 13, fat_g: 0.1, serving_g: 150 },
  { name: 'Watermelon', alt: 'sandia patilla', kcal: 30, protein_g: 0.6, carbs_g: 7.6, fat_g: 0.2, serving_g: 200 },
  { name: 'Strawberries', alt: 'fresas', kcal: 32, protein_g: 0.7, carbs_g: 7.7, fat_g: 0.3, serving_g: 100 },
  { name: 'Blueberries', alt: 'arandanos', kcal: 57, protein_g: 0.7, carbs_g: 14.5, fat_g: 0.3, serving_g: 50 },
  { name: 'Grapes', alt: 'uvas verdes rojas moradas green red uva', kcal: 69, protein_g: 0.7, carbs_g: 18, fat_g: 0.2, serving_g: 100 },
  { name: 'Avocado', alt: 'aguacate', kcal: 160, protein_g: 2, carbs_g: 8.5, fat_g: 14.7, serving_g: 70 },
  { name: 'Whole milk', alt: 'leche entera', kcal: 61, protein_g: 3.2, carbs_g: 4.8, fat_g: 3.3, serving_g: 250 },
  { name: 'Lactose-free milk', alt: 'leche deslactosada', kcal: 52, protein_g: 3.2, carbs_g: 4.8, fat_g: 2, serving_g: 250 },
  { name: 'Cream', alt: 'crema de leche', kcal: 205, protein_g: 2.5, carbs_g: 4, fat_g: 20, serving_g: 20 },
  { name: 'Greek yogurt', alt: 'yogur yogurt griego', kcal: 73, protein_g: 9.9, carbs_g: 3.9, fat_g: 2, serving_g: 170 },
  { name: 'Yogurt', alt: 'yogur', kcal: 75, protein_g: 3.5, carbs_g: 12, fat_g: 1.5, serving_g: 170 },
  { name: 'Whey protein', alt: 'proteina en polvo scoop', kcal: 380, protein_g: 75, carbs_g: 8, fat_g: 5, serving_g: 30 },
  { name: 'Chia seeds', alt: 'semillas de chia', kcal: 486, protein_g: 16.5, carbs_g: 42, fat_g: 30.7, serving_g: 20 },
  { name: 'Oats (dry)', alt: 'avena en hojuelas', kcal: 379, protein_g: 13.2, carbs_g: 67.7, fat_g: 6.5, serving_g: 40 },
  { name: 'Granola', kcal: 450, protein_g: 10, carbs_g: 64, fat_g: 17, serving_g: 40 },
  { name: 'Peanut butter', alt: 'mantequilla de mani', kcal: 588, protein_g: 25, carbs_g: 20, fat_g: 50, serving_g: 20 },
  { name: 'Peanuts', alt: 'mani', kcal: 585, protein_g: 24, carbs_g: 21, fat_g: 50, serving_g: 30 },
  { name: 'Mixed nuts', alt: 'mix de mani nueces frutos secos', kcal: 590, protein_g: 17, carbs_g: 25, fat_g: 50, serving_g: 30 },
  { name: 'White rice (cooked)', alt: 'arroz blanco', kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3, serving_g: 150 },
  { name: 'Brown rice (cooked)', alt: 'arroz integral', kcal: 112, protein_g: 2.3, carbs_g: 23.5, fat_g: 0.8, serving_g: 150 },
  { name: 'Rice with chicken', alt: 'arroz con pollo', kcal: 165, protein_g: 9, carbs_g: 21, fat_g: 4.5, serving_g: 300 },
  { name: 'Pasta (cooked)', alt: 'pasta cocida espagueti', kcal: 158, protein_g: 5.8, carbs_g: 31, fat_g: 0.9, serving_g: 180 },
  { name: 'Potato (boiled)', alt: 'papa cocida', kcal: 87, protein_g: 1.9, carbs_g: 20, fat_g: 0.1, serving_g: 150 },
  { name: 'Papa criolla', alt: 'papa amarilla', kcal: 90, protein_g: 2.1, carbs_g: 20, fat_g: 0.2, serving_g: 120 },
  { name: 'French fries', alt: 'papas fritas a la francesa', kcal: 312, protein_g: 3.4, carbs_g: 41, fat_g: 15, serving_g: 100 },
  { name: 'Roast potatoes', alt: 'papa asada al horno', kcal: 130, protein_g: 2.5, carbs_g: 22, fat_g: 4, serving_g: 150 },
  { name: 'Cassava (boiled)', alt: 'yuca cocida', kcal: 125, protein_g: 1, carbs_g: 30, fat_g: 0.3, serving_g: 120 },
  { name: 'Sweet corn', alt: 'maiz tierno mazorca', kcal: 96, protein_g: 3.4, carbs_g: 21, fat_g: 1.5, serving_g: 100 },
  { name: 'Ripe plantain (maduro)', alt: 'platano maduro', kcal: 116, protein_g: 0.8, carbs_g: 31, fat_g: 0.2, serving_g: 100 },
  { name: 'Fried ripe plantain', alt: 'tajada de maduro frita', kcal: 220, protein_g: 1.3, carbs_g: 37, fat_g: 8, serving_g: 60 },
  { name: 'Patacón', alt: 'patacon platano verde frito', kcal: 265, protein_g: 1.5, carbs_g: 38, fat_g: 12, serving_g: 70 },
  { name: 'Chicken breast (cooked)', alt: 'pechuga de pollo a la plancha asada desmechada', kcal: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6, serving_g: 150 },
  { name: 'Chicken thigh (cooked)', alt: 'muslo contramuslo de pollo', kcal: 209, protein_g: 26, carbs_g: 0, fat_g: 10.9, serving_g: 120 },
  { name: 'Beef (cooked)', alt: 'carne de res', kcal: 250, protein_g: 26, carbs_g: 0, fat_g: 15, serving_g: 130 },
  { name: 'Ground beef (cooked)', alt: 'carne molida', kcal: 240, protein_g: 25, carbs_g: 0, fat_g: 15, serving_g: 130 },
  { name: 'Pork (cooked)', alt: 'carne de cerdo lomo', kcal: 230, protein_g: 27, carbs_g: 0, fat_g: 13, serving_g: 130 },
  { name: 'Chicharrón', alt: 'chicharron de cerdo', kcal: 545, protein_g: 30, carbs_g: 0, fat_g: 47, serving_g: 60 },
  { name: 'Bacon', alt: 'tocineta', kcal: 500, protein_g: 34, carbs_g: 1.5, fat_g: 39, serving_g: 20 },
  { name: 'Ham', alt: 'jamon', kcal: 120, protein_g: 17, carbs_g: 3, fat_g: 4.5, serving_g: 30 },
  { name: 'Chorizo', kcal: 320, protein_g: 15, carbs_g: 3, fat_g: 27, serving_g: 70 },
  { name: 'Sausage', alt: 'salchicha', kcal: 290, protein_g: 12, carbs_g: 4, fat_g: 25, serving_g: 50 },
  { name: 'Salmon (cooked)', alt: 'salmon', kcal: 206, protein_g: 22, carbs_g: 0, fat_g: 12.4, serving_g: 130 },
  { name: 'White fish (cooked)', alt: 'pescado tilapia basa', kcal: 128, protein_g: 26, carbs_g: 0, fat_g: 2.7, serving_g: 150 },
  { name: 'Shrimp (cooked)', alt: 'camarones', kcal: 99, protein_g: 24, carbs_g: 0.2, fat_g: 0.3, serving_g: 100 },
  { name: 'Tuna (canned, water)', alt: 'atun en agua', kcal: 116, protein_g: 25.5, carbs_g: 0, fat_g: 0.8, serving_g: 120 },
  { name: 'Red beans (cooked)', alt: 'frijoles rojos frijol', kcal: 127, protein_g: 8.7, carbs_g: 22.8, fat_g: 0.5, serving_g: 150 },
  { name: 'Lentils (cooked)', alt: 'lentejas', kcal: 116, protein_g: 9, carbs_g: 20, fat_g: 0.4, serving_g: 150 },
  { name: 'Chickpeas (cooked)', alt: 'garbanzos', kcal: 164, protein_g: 8.9, carbs_g: 27.4, fat_g: 2.6, serving_g: 150 },
  { name: 'Wheat tortilla', alt: 'tortilla de harina wrap', kcal: 310, protein_g: 8, carbs_g: 52, fat_g: 8, serving_g: 45 },
  { name: 'Vegetables', alt: 'verduras', kcal: 40, protein_g: 2, carbs_g: 7, fat_g: 0.3, serving_g: 100 },
  { name: 'Salad (no dressing)', alt: 'ensalada', kcal: 20, protein_g: 1.2, carbs_g: 4, fat_g: 0.2, serving_g: 100 },
  { name: 'Tomato', alt: 'tomate', kcal: 18, protein_g: 0.9, carbs_g: 3.9, fat_g: 0.2, serving_g: 100 },
  { name: 'Onion', alt: 'cebolla', kcal: 40, protein_g: 1.1, carbs_g: 9.3, fat_g: 0.1, serving_g: 50 },
  { name: 'Mushrooms', alt: 'champinones', kcal: 28, protein_g: 3.1, carbs_g: 4, fat_g: 0.4, serving_g: 80 },
  { name: 'Broccoli', alt: 'brocoli', kcal: 35, protein_g: 2.4, carbs_g: 7, fat_g: 0.4, serving_g: 100 },
  { name: 'Cooking oil', alt: 'aceite', kcal: 884, protein_g: 0, carbs_g: 0, fat_g: 100, serving_g: 10 },
  { name: 'Butter', alt: 'mantequilla', kcal: 717, protein_g: 0.9, carbs_g: 0.1, fat_g: 81, serving_g: 10 },
  { name: 'Mayonnaise', alt: 'mayonesa', kcal: 600, protein_g: 1, carbs_g: 4, fat_g: 65, serving_g: 15 },
  { name: 'Ketchup', alt: 'salsa de tomate', kcal: 105, protein_g: 1.2, carbs_g: 26, fat_g: 0.1, serving_g: 15 },
  { name: 'BBQ sauce', alt: 'salsa bbq', kcal: 170, protein_g: 0.8, carbs_g: 41, fat_g: 0.6, serving_g: 20 },
  { name: 'Sugar', alt: 'azucar', kcal: 387, protein_g: 0, carbs_g: 100, fat_g: 0, serving_g: 5 },
  { name: 'Honey', alt: 'miel', kcal: 304, protein_g: 0.3, carbs_g: 82, fat_g: 0, serving_g: 10 },
  { name: 'Panela', kcal: 380, protein_g: 0.5, carbs_g: 95, fat_g: 0.1, serving_g: 20 },
  { name: 'Guava paste', alt: 'bocadillo', kcal: 280, protein_g: 0.5, carbs_g: 70, fat_g: 0.1, serving_g: 30 },
  { name: 'Dark chocolate', alt: 'chocolate', kcal: 560, protein_g: 7, carbs_g: 46, fat_g: 38, serving_g: 20 },
  { name: 'Ice cream', alt: 'helado', kcal: 207, protein_g: 3.5, carbs_g: 24, fat_g: 11, serving_g: 80 },
  { name: 'Orange juice', alt: 'jugo de naranja', kcal: 45, protein_g: 0.7, carbs_g: 10.4, fat_g: 0.2, serving_g: 250 },
  { name: 'Fruit juice with milk', alt: 'jugo en leche', kcal: 70, protein_g: 2.2, carbs_g: 11, fat_g: 1.8, serving_g: 300 },
  { name: 'Soda', alt: 'gaseosa coca cola', kcal: 42, protein_g: 0, carbs_g: 10.6, fat_g: 0, serving_g: 350 },
  { name: 'Beer', alt: 'cerveza', kcal: 43, protein_g: 0.5, carbs_g: 3.6, fat_g: 0, serving_g: 330 },
  { name: 'Black coffee', alt: 'cafe tinto', kcal: 2, protein_g: 0.1, carbs_g: 0, fat_g: 0, serving_g: 200 },
  { name: 'Coffee with milk', alt: 'cafe con leche', kcal: 35, protein_g: 2, carbs_g: 3, fat_g: 1.8, serving_g: 250 },
  { name: 'Hot chocolate with milk', alt: 'chocolate caliente', kcal: 85, protein_g: 3.2, carbs_g: 12, fat_g: 2.8, serving_g: 250 },
  { name: 'Pizza', kcal: 266, protein_g: 11, carbs_g: 33, fat_g: 10, serving_g: 120 },
  { name: 'Hamburger', alt: 'hamburguesa', kcal: 255, protein_g: 13, carbs_g: 22, fat_g: 13, serving_g: 240 },
  { name: 'Ajiaco', alt: 'sopa', kcal: 85, protein_g: 6, carbs_g: 10, fat_g: 2.2, serving_g: 450 },
  { name: 'Sancocho', alt: 'sopa', kcal: 75, protein_g: 5.5, carbs_g: 9, fat_g: 1.8, serving_g: 450 },
];

/** The basics plus the bigger table: every food that needs no label and no connection. */
export const STANDARD: FoodDef[] = [...GENERIC, ...FOOD_TABLE];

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

// ---------- the plate being put together on the Add food screen ----------

/** A food's portion as a meal item: the grams you had last time, else its serving, else 100 g. */
export const portion = (f: FoodDef): Item => ({ name: f.name, grams: Math.round(f.serving_g ?? 100), kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g });

/** The plate entry of a food, whatever its accents or capitals. */
export const onPlate = (plate: Item[], name: string) => plate.find((i) => fold(i.name) === fold(name));

/** One line per food. The same food twice in a meal adds up, keeping its calories right. */
export function plateOf(items: Item[]): Item[] {
  const out: Item[] = [];
  for (const it of items) {
    const at = out.findIndex((x) => fold(x.name) === fold(it.name));
    if (at < 0) {
      out.push({ ...it });
      continue;
    }
    const a = out[at];
    const grams = a.grams + it.grams;
    const mix = (k: keyof Per100) => (grams > 0 ? (a[k] * a.grams + it[k] * it.grams) / grams : a[k]);
    out[at] = { name: a.name, grams, kcal: mix('kcal'), protein_g: mix('protein_g'), carbs_g: mix('carbs_g'), fat_g: mix('fat_g') };
  }
  return out;
}

/** Tap a food or a whole meal: adds what's missing; tapped again when it's all there, takes it off. */
export function toggleOnPlate(plate: Item[], items: Item[]): Item[] {
  const meal = plateOf(items);
  if (meal.every((i) => onPlate(plate, i.name))) return plate.filter((p) => !onPlate(meal, p.name));
  return [...plate, ...meal.filter((i) => !onPlate(plate, i.name))];
}

/** Grams step for the +/− buttons. */
export const gramStep = (g: number) => (g < 50 ? 5 : g < 200 ? 10 : 25);

// ---------- finding a food ----------

/** Accent- and case-insensitive key ("Chía" = "chia"). */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/**
 * Rice, pasta, beans as bought: right for a recipe's raw weights, but nearly 3x too much for a cooked plate.
 */
export const isDry = (f: { name: string; kcal: number }) =>
  f.kcal >= 300 && /\b(arroz|pasta|espagueti|spaghetti|fettuc|fetuc|penne|macarron|lenteja|frijol|garbanzo|quinoa)/.test(fold(f.name));

/** Everything the food search offers. `nodata`: in the pantry without nutrition; picking it asks for the numbers. */
export type CatalogFood = FoodDef & { source: string; id?: number; uses?: number; nodata?: boolean };

// "huevos" finds "Huevo (Grande)", "limones" finds "Limón".
const stem = (w: string) => (w.length > 5 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

/**
 * Every word must match the name or its other names, which count the same. Best first: whole name, then names starting with the
 * search, then what you eat most. Foods without nutrition go last, and only show when searched for.
 */
export function searchFoods(all: CatalogFood[], q: string, limit = 80) {
  const words = fold(q).split(/\s+/).filter(Boolean).map(stem);
  if (!words.length) return all.filter((f) => !f.nodata).slice(0, limit);
  const whole = words.join(' ');
  const starts = new RegExp(`^${whole.replace(/[^a-z0-9 ]/g, '.')}(e?s)?([^a-z]|$)`);
  const scored: { f: CatalogFood; score: number; i: number }[] = [];
  all.forEach((f, i) => {
    const name = fold(f.name);
    const alt = fold(f.alt ?? '');
    const text = `${name} ${alt}`;
    if (!words.every((w) => text.includes(w))) return;
    let score = Math.min(f.uses ?? 0, 20);
    if (stem(name) === whole || stem(alt) === whole) score += 60;
    else if (starts.test(name) || starts.test(alt)) score += 35; // "papa" is potato before papaya
    else if (name.startsWith(whole) || alt.startsWith(whole)) score += 30;
    else if (words.every((w) => new RegExp(`(^|[^a-z])${w.replace(/[^a-z0-9]/g, '.')}`).test(text))) score += 15;
    if (f.nodata) score -= 100;
    else if (isDry(f)) score -= 50; // the cooked one is what's on the plate
    scored.push({ f, score, i });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.f);
}

const FILLER = new Set(['de', 'del', 'la', 'el', 'con', 'en', 'y', 'the', 'of', 'with', 'from', 'and', 'in', 'made', 'a', 'al']);
/** When nothing matches every word: the foods that match most of them, so "fresh green grapes" still finds grapes. */
export function closestFoods(all: CatalogFood[], q: string, limit = 8): CatalogFood[] {
  const words = fold(q).split(/\s+/).filter((w) => w.length > 2 && !FILLER.has(w)).map(stem);
  const hits = all
    .filter((f) => !f.nodata)
    .map((f, i) => {
      const text = ` ${fold(`${f.name} ${f.alt ?? ''}`).replace(/[^a-z0-9]+/g, ' ')}`;
      const at = words.map((w) => text.includes(` ${w}`));
      return { f, i, n: at.filter(Boolean).length, first: at.indexOf(true) };
    });
  const most = Math.max(0, ...hits.map((h) => h.n));
  if (!most) return [];
  return hits
    .filter((h) => h.n === most)
    // The first word typed is usually the food itself: "empanada de carne" is an empanada.
    .sort((a, b) => a.first - b.first || Number(isDry(a.f)) - Number(isDry(b.f)) || (b.f.uses ?? 0) - (a.f.uses ?? 0) || a.f.name.length - b.f.name.length || a.i - b.i)
    .slice(0, limit)
    .map((h) => h.f);
}

/** Numbers that can be real for 100 g of food. */
export const plausible = (f: Per100) =>
  [f.kcal, f.protein_g, f.carbs_g, f.fat_g].every((n) => Number.isFinite(n) && n >= 0) && f.kcal <= 905 && f.protein_g + f.carbs_g + f.fat_g <= 101;

/** The same foods, whatever the grams: how a repeated meal is recognised. */
export const mealKey = (items: { name: string }[]) => [...new Set(items.map((i) => fold(i.name)))].sort().join('|');

/** A refreshed list without moving what's already on screen: a row must not slide away under the finger. */
export function keepOrder(shown: CatalogFood[] | null, fresh: CatalogFood[]): CatalogFood[] {
  if (!shown) return fresh;
  const left = new Map(fresh.map((f) => [fold(f.name), f]));
  const out: CatalogFood[] = [];
  for (const f of shown) {
    const now = left.get(fold(f.name));
    if (now) out.push(now);
    left.delete(fold(f.name));
  }
  return [...out, ...left.values()];
}

/** When a meal of this slot usually happens on `day` (YYYY-MM-DD), for logging a past day. */
export function slotStamp(day: string, key: SlotKey) {
  const s = SLOTS.find((x) => x.key === key)!;
  return `${day}T${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}:00`;
}

/** Move a YYYY-MM-DD day by n days. */
export function addDays(day: string, n: number) {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** "7:5", "19.30" or "1930" → "19:30"; null when it isn't a time. */
export function parseTime(v: string) {
  const m = v.trim().match(/^(\d{1,2})[:.h ]?(\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  return h > 23 || min > 59 ? null : `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}
