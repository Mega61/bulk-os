import type { SQLiteDatabase } from 'expo-sqlite';

import type { Item, Per100 } from '@/domain/food';
import { toKg, type Unit } from '@/domain/units';

import { inTx } from './db';
import { getMeta, setMeta } from './meta';

// One-off corrections of sets a person logged wrong, foods with wrong numbers, and their first usual meals, from a gitignored file (it's their data, not the app's).
export type SetFix = { workout_id: string; exercise: string; unit?: Unit; weight_in?: number; to: { unit?: Unit; machine?: string } };
/** A food logged with wrong numbers: only entries with exactly that name and those calories change. */
export type FoodFix = { name: string; kcal: number; to: Per100 };
export type Fixes = { id: string; person: string; sets: SetFix[]; meta?: Record<string, string>; foods?: FoodFix[]; usuals?: { id: string; name: string; items: Item[] }[] };

function bundled(): Fixes | null {
  try {
    return require('../private/fixes.json');
  } catch {
    return null;
  }
}

/** Applies each file once. A set that was already fixed by hand no longer matches, so it stays as it is. */
export async function applyFixes(db: SQLiteDatabase, person: string, fixes = bundled()) {
  if (!fixes || fixes.person !== person || (await getMeta(db, `fixes:${fixes.id}`))) return;
  const rows = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM workout');
  if (!rows?.n) return; // fresh install: wait for the history to come back
  await inTx(db, async () => {
    for (const f of fixes.sets) {
      const hit = await db.getAllAsync<{ id: number; weight_in: number | null }>(
        'SELECT id, weight_in FROM workout_set WHERE workout_id = ? AND exercise = ? AND (? IS NULL OR unit = ?) AND (? IS NULL OR weight_in = ?)',
        f.workout_id, f.exercise, f.unit ?? null, f.unit ?? null, f.weight_in ?? null, f.weight_in ?? null,
      );
      for (const s of hit) {
        // The number typed was right; only its unit was wrong.
        if (f.to.unit && s.weight_in != null)
          await db.runAsync('UPDATE workout_set SET unit = ?, weight_kg = ? WHERE id = ?', f.to.unit, Math.round(toKg(s.weight_in, f.to.unit) * 100) / 100, s.id);
        if (f.to.machine !== undefined) await db.runAsync('UPDATE workout_set SET machine = ? WHERE id = ?', f.to.machine, s.id);
      }
    }
    for (const f of fixes.foods ?? [])
      for (const table of ['meal_item', 'food'])
        await db.runAsync(
          `UPDATE ${table} SET kcal = ?, protein_g = ?, carbs_g = ?, fat_g = ? WHERE name = ? AND kcal = ?`,
          f.to.kcal, f.to.protein_g, f.to.carbs_g, f.to.fat_g, f.name, f.kcal,
        );
    for (const u of fixes.usuals ?? [])
      await db.runAsync('INSERT OR IGNORE INTO usual (id, name, items, created_at) VALUES (?, ?, ?, ?)', u.id, u.name, JSON.stringify(u.items), new Date().toISOString());
    for (const [k, v] of Object.entries(fixes.meta ?? {})) await setMeta(db, k, v);
    await setMeta(db, `fixes:${fixes.id}`, '1');
  });
}
