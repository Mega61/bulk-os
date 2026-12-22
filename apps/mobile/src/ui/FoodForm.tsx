import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { FoodDef } from '@/domain/food';
import { analyzePhoto, estimateFood } from '@/store/food';

import { Button } from './kit';
import { Sheet } from './Sheet';
import { snap } from './snap';
import { C, F, R, S, T } from './theme';

const FIELDS = [
  ['kcal', 'kcal'],
  ['protein_g', 'Protein g'],
  ['carbs_g', 'Carbs g'],
  ['fat_g', 'Fat g'],
  ['serving_g', 'Serving g'],
] as const;
type Vals = Record<(typeof FIELDS)[number][0], string>;

const show = (n: number | undefined) => (n ? String(Math.round(n * 10) / 10) : '');
const valsOf = (f: Partial<FoodDef>): Vals => ({
  kcal: show(f.kcal),
  protein_g: show(f.protein_g),
  carbs_g: show(f.carbs_g),
  fat_g: show(f.fat_g),
  serving_g: show(f.serving_g),
});
const num = (v: string) => Number(v.replace(',', '.').trim() || 0);

/**
 * One form for every way a food gets in or gets fixed: a scanned label, typed by hand, or an estimate.
 * Everything per 100 g.
 */
export function FoodForm({
  food,
  title = 'Per 100 g',
  error: firstError,
  onSave,
  onDelete,
  onClose,
}: {
  food: Partial<FoodDef>;
  title?: string;
  error?: string;
  onSave: (f: FoodDef) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(food.name ?? '');
  const [vals, setVals] = useState<Vals>(valsOf(food));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(firstError ?? null);

  const n = { kcal: num(vals.kcal), protein_g: num(vals.protein_g), carbs_g: num(vals.carbs_g), fat_g: num(vals.fat_g), serving_g: num(vals.serving_g) };
  const numbers = Object.values(n).every((x) => Number.isFinite(x) && x >= 0);
  const touched = !!(vals.kcal || vals.protein_g || vals.carbs_g || vals.fat_g);
  const fromMacros = n.protein_g * 4 + n.carbs_g * 4 + n.fat_g * 9;
  // The usual slips: values per serving instead of per 100 g, kJ instead of kcal.
  const warning = !numbers
    ? 'One of the numbers is not valid.'
    : n.kcal > 905 || n.protein_g + n.carbs_g + n.fat_g > 101
      ? 'Too much for 100 g. Is this per serving, or in kJ?'
      : touched && Math.abs(fromMacros - n.kcal) > Math.max(40, n.kcal * 0.3)
        ? `Protein, carbs and fat add up to ${Math.round(fromMacros)} kcal. Worth a second look.`
        : null;
  const impossible = !numbers || n.kcal > 905 || n.protein_g + n.carbs_g + n.fat_g > 101;

  const fill = async (label: string, get: () => Promise<FoodDef | null>) => {
    setBusy(label);
    setError(null);
    try {
      const f = await get();
      if (!f) return;
      setVals(valsOf(f));
      // Adding numbers to a food that already has a name keeps the name.
      if (!name.trim()) setName(f.name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={T.label}>{title}</Text>
        <TextInput style={styles.name} value={name} onChangeText={setName} placeholder="Food name" placeholderTextColor={C.faint} autoFocus={!food.name} />
        <View style={styles.grid}>
          {FIELDS.map(([k, label]) => (
            <View key={k} style={styles.cell}>
              <TextInput
                style={styles.input}
                value={vals[k]}
                onChangeText={(v) => setVals({ ...vals, [k]: v.replace(/[^0-9.,]/g, '') })}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={C.faint}
                selectTextOnFocus
                accessibilityLabel={label}
              />
              <Text style={T.caption}>{label}</Text>
            </View>
          ))}
        </View>
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={C.accent} />
            <Text style={T.bodyStrong}>{busy}</Text>
          </View>
        ) : (
          <View style={styles.actions}>
            <Button
              label="Scan label"
              icon="barcode-scan"
              kind="tonal"
              style={{ flex: 1 }}
              onPress={async () => {
                const uri = await snap('labels');
                if (uri) fill('Reading the label…', () => analyzePhoto(uri, 'label'));
              }}
            />
            <Button label="Estimate" icon="creation" kind="outline" style={{ flex: 1 }} disabled={name.trim().length < 2} onPress={() => fill('Estimating…', () => estimateFood(name.trim()))} />
          </View>
        )}
        {error ? <Text style={[T.body, { color: C.danger, marginTop: S.md }]}>{error}</Text> : null}
        {!error && warning && touched ? <Text style={[T.body, { color: C.warn, marginTop: S.md }]}>{warning}</Text> : null}
        <Button
          label="Save food"
          icon="check-bold"
          size="lg"
          disabled={!name.trim() || !vals.kcal || impossible || !!busy}
          style={{ marginTop: S.lg }}
          onPress={() => onSave({ name: name.trim(), kcal: n.kcal, protein_g: n.protein_g, carbs_g: n.carbs_g, fat_g: n.fat_g, serving_g: n.serving_g || undefined })}
        />
        {onDelete ? <Button label="Delete food" kind="text" icon="delete-outline" style={{ marginTop: S.sm }} onPress={onDelete} /> : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  name: { color: C.text, fontSize: 17, minHeight: 52, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface2, marginTop: S.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
  cell: { width: '31%', alignItems: 'center', paddingVertical: S.sm, borderRadius: R.md, backgroundColor: C.surface2 },
  input: { color: C.text, fontFamily: F.display, fontSize: 20, width: '100%', minHeight: 32, textAlign: 'center', padding: 0, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: S.sm, marginTop: S.md },
  busy: { flexDirection: 'row', gap: S.md, alignItems: 'center', justifyContent: 'center', minHeight: 52, marginTop: S.md },
});
