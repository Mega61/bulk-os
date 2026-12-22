import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fold, per100, summarize, toGrams, type TConversion, type TFood } from './tandoor.ts';

const g = { id: 3, name: 'g', base_unit: 'g' };
const cup = { id: 12, name: 'taza', base_unit: 'us_cup' };
const scoop = { id: 16, name: 'scoop', base_unit: null };
const prop = (slug: string, amount: number) => ({ property_type: { id: 0, name: slug, open_data_slug: slug }, property_amount: amount });
const chia: TFood = {
  id: 1,
  name: 'Chía',
  properties_food_amount: 100,
  properties_food_unit: g,
  properties: [prop('property-calories', 486), prop('property-proteins', 16.5), prop('property-carbohydrates', 42), prop('property-fats', 30.7)],
};

test('per100 scales properties stored per other amounts and fills missing kcal', () => {
  assert.equal(per100({ ...chia, properties_food_amount: 50 })!.kcal, 972);
  const oats = per100({ id: 2, name: 'Oats', properties_food_unit: g, properties_food_amount: 100, properties: [prop('property-proteins', 10), prop('property-carbohydrates', 60), prop('property-fats', 5)] });
  assert.equal(oats!.kcal, 325);
  assert.equal(per100({ id: 3, name: 'x', properties: [] }), null);
});

test('toGrams: mass, food conversion, generic conversion, volume fallback, unknown', () => {
  const conv: TConversion[] = [
    { base_amount: 1, base_unit: cup, converted_amount: 90, converted_unit: g, food: { id: 2 } },
    { base_amount: 1, base_unit: scoop, converted_amount: 30, converted_unit: g, food: null },
  ];
  assert.deepEqual(toGrams({ amount: 0.5, unit: { id: 4, name: 'kg', base_unit: 'kg' }, food: null }, conv), { grams: 500, approx: false });
  assert.deepEqual(toGrams({ amount: 0.5, unit: cup, food: { id: 2, name: 'Oats' } }, conv), { grams: 45, approx: false });
  assert.deepEqual(toGrams({ amount: 2, unit: scoop, food: { id: 9, name: 'Whey' } }, conv), { grams: 60, approx: false });
  assert.deepEqual(toGrams({ amount: 1, unit: cup, food: { id: 7, name: 'Milk' } }, conv), { grams: 236.6, approx: true });
  assert.deepEqual(toGrams({ amount: 2, unit: { id: 13, name: 'uds.' }, food: chia }, conv), { grams: null, approx: false });
  assert.deepEqual(toGrams({ amount: 3, unit: { id: 14, name: 'dientes' }, food: { id: 8, name: 'Ajo' } }, conv), { grams: 15, approx: true });
  assert.deepEqual(toGrams({ amount: 2, unit: { id: 13, name: 'uds.' }, food: { id: 6, name: 'Huevos' } }, conv), { grams: 100, approx: true });
});

test('summarize totals known ingredients and lists the rest', () => {
  const r = summarize(
    {
      id: 1,
      name: 'Chia pudding',
      servings: 2,
      keywords: [{ name: 'bulk-os-batch' }],
      steps: [
        {
          ingredients: [
            { food: chia, unit: g, amount: 40 },
            { food: { id: 5, name: 'Leche' }, unit: g, amount: 300 },
            { food: { ...chia, id: 8, name: 'Granola' }, unit: g, amount: 0 }, // never filled in
            { food: { id: 6, name: 'Sal' }, unit: { id: 15, name: 'Pizca' }, amount: 1 },
          ],
        },
      ],
    },
    [],
  );
  assert.equal(r.batch, true);
  assert.equal(Math.round(r.total.kcal), 194);
  assert.equal(r.raw_g, 340);
  assert.deepEqual(r.missing, ['Leche', 'Granola']);
  assert.deepEqual(r.no_grams, ['Granola']);
});

test('fold makes search accent- and case-insensitive', () => {
  assert.equal(fold('Semillas de Chía'), 'semillas de chia');
  assert.ok(fold('Arándanos').includes(fold('arandanos')));
});
