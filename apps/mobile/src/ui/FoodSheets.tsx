import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { gramStep, SLOTS, TEMPLATES, totals, type FoodDef, type Item, type SlotKey } from '@/domain/food';
import { catalog, fold, type Meal } from '@/store/food';

import { Button, Chip, Icon } from './kit';
import { C, F, R, S, T } from './theme';

export type MealDraft = Omit<Meal, 'id'> & { id?: string };

const r0 = (n: number) => Math.round(n);

/** Bottom sheet shell shared by the food sheets (brand sheet, never a system dialog). */
export function Sheet({ visible = true, onClose, children, tall }: { visible?: boolean; onClose: () => void; children: ReactNode; tall?: boolean }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={[styles.sheet, tall && { height: '88%' }]} onPress={() => {}}>
          <View style={styles.handle} />
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function Busy({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <Sheet onClose={onClose}>
      <View style={{ alignItems: 'center', gap: S.md, paddingVertical: S.xl }}>
        <ActivityIndicator color={C.accent} size="large" />
        <Text style={T.bodyStrong}>{label}</Text>
      </View>
    </Sheet>
  );
}

/** Review a meal: slot, items with grams, live totals. Used for photo guesses, templates and edits. */
export function MealSheet({
  draft,
  error,
  pickFirst,
  slots = SLOTS,
  onSave,
  onDelete,
  onClose,
}: {
  draft: MealDraft;
  error?: string;
  pickFirst?: boolean; // empty meal: open the food search straight away
  slots?: typeof SLOTS; // today's sensible slots; the meal's own slot is always shown
  onSave: (m: MealDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [slot, setSlot] = useState<SlotKey>(draft.slot);
  const [items, setItems] = useState<Item[]>(draft.items);
  const [picking, setPicking] = useState<number | 'new' | null>(pickFirst ? 'new' : null);
  const t = totals(items);

  const setGrams = (i: number, grams: number) => setItems(items.map((it, j) => (j === i ? { ...it, grams: Math.max(0, grams) } : it)));
  const pick = (f: FoodDef) => {
    const base = { name: f.name, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g };
    if (picking === 'new') setItems([...items, { ...base, grams: f.serving_g ?? 100 }]);
    else if (picking !== null) setItems(items.map((it, j) => (j === picking ? { ...base, grams: it.grams } : it)));
    setPicking(null);
  };

  return (
    <Sheet onClose={onClose} tall>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={T.display}>
          {r0(t.kcal)} <Text style={[T.title, { color: C.muted }]}>kcal</Text>
        </Text>
        <Text style={[T.bodyStrong, { marginTop: 2 }]}>
          {r0(t.protein_g)} g protein · {r0(t.carbs_g)} g carbs · {r0(t.fat_g)} g fat
        </Text>
        {error ? <Text style={[T.body, { color: C.warn, marginTop: S.sm }]}>{error}</Text> : null}

        <View style={styles.chips}>
          {SLOTS.filter((s) => s.key === slot || slots.some((x) => x.key === s.key)).map((s) => (
            <Chip key={s.key} label={s.name} selected={s.key === slot} onPress={() => setSlot(s.key)} />
          ))}
        </View>

        <View style={{ gap: S.sm, marginTop: S.lg }}>
          {items.map((it, i) => (
            <View key={i} style={styles.itemRow}>
              <Pressable style={{ flex: 1 }} onPress={() => setPicking(i)} accessibilityHint="Change food">
                <Text style={T.bodyStrong} numberOfLines={1}>
                  {it.name}
                </Text>
                <Text style={T.caption}>
                  {r0((it.kcal * it.grams) / 100)} kcal · {r0((it.protein_g * it.grams) / 100)} g protein
                </Text>
              </Pressable>
              <Pressable onPress={() => setGrams(i, it.grams - gramStep(it.grams))} style={styles.gBtn} accessibilityLabel="Less">
                <Icon name="minus" />
              </Pressable>
              <TextInput
                style={styles.gInput}
                value={String(it.grams)}
                onChangeText={(v) => setGrams(i, Number(v.replace(/[^0-9]/g, '')) || 0)}
                keyboardType="number-pad"
                selectTextOnFocus
              />
              <Text style={T.caption}>g</Text>
              <Pressable onPress={() => setGrams(i, it.grams + gramStep(it.grams))} style={styles.gBtn} accessibilityLabel="More">
                <Icon name="plus" />
              </Pressable>
              <Pressable onPress={() => setItems(items.filter((_, j) => j !== i))} style={styles.gBtn} accessibilityLabel={`Remove ${it.name}`}>
                <Icon name="close" color={C.muted} size={20} />
              </Pressable>
            </View>
          ))}
        </View>
        <Button kind="outline" icon="plus" label="Add food" style={{ marginTop: S.md }} onPress={() => setPicking('new')} />

        <Button
          label={draft.id ? 'Save changes' : 'Log meal'}
          icon="check-bold"
          size="lg"
          disabled={!items.length}
          style={{ marginTop: S.xl }}
          onPress={() => onSave({ ...draft, slot, items: items.filter((i) => i.grams > 0) })}
        />
        {onDelete ? <Button label="Delete meal" kind="text" icon="delete-outline" style={{ marginTop: S.sm }} onPress={onDelete} /> : null}
      </ScrollView>
      {picking !== null ? <FoodPicker onPick={pick} onClose={() => setPicking(null)} /> : null}
    </Sheet>
  );
}

/** Search your foods, the household pantry and the generic table (drawn 80 at a time; type to narrow). */
export function FoodPicker({ onPick, onClose }: { onPick: (f: FoodDef) => void; onClose: () => void }) {
  const db = useSQLiteContext();
  const [all, setAll] = useState<(FoodDef & { source: string })[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    catalog(db).then(setAll);
  }, [db]);
  const words = fold(q).split(/\s+/).filter(Boolean);
  const shown = (words.length ? all.filter((f) => words.every((w) => fold(f.name).includes(w))) : all).slice(0, 80);
  return (
    <Sheet onClose={onClose} tall>
      <TextInput style={styles.search} value={q} onChangeText={setQ} placeholder="Search food" placeholderTextColor={C.faint} autoFocus />
      <ScrollView keyboardShouldPersistTaps="handled" style={{ marginTop: S.sm }}>
        {shown.map((f) => (
          <Pressable key={`${f.source}:${f.name}`} style={styles.pickRow} onPress={() => onPick(f)} android_ripple={{ color: C.lineSoft }}>
            <View style={{ flex: 1 }}>
              <Text style={T.bodyStrong} numberOfLines={1}>
                {f.name}
              </Text>
              <Text style={T.caption}>
                per 100 g: {r0(f.kcal)} kcal · {f.protein_g} g protein
              </Text>
            </View>
            {f.source === 'label' || f.source === 'pantry' ? <Icon name="barcode-scan" size={18} color={C.muted} /> : null}
            {f.source === 'batch' ? <Icon name="pot-steam-outline" size={18} color={C.muted} /> : null}
          </Pressable>
        ))}
        {q && !shown.length ? <Text style={[T.body, { color: C.muted, padding: S.md }]}>Nothing called that yet. Scan its label to add it.</Text> : null}
      </ScrollView>
    </Sheet>
  );
}

/** One-tap meals from the plan, the current slot first. */
export function QuickAddSheet({
  slot,
  onPick,
  onBlank,
  onClose,
}: {
  slot: SlotKey;
  onPick: (t: (typeof TEMPLATES)[number]) => void;
  onBlank: () => void;
  onClose: () => void;
}) {
  const ordered = [...TEMPLATES].sort((a, b) => Number(b.slot === slot) - Number(a.slot === slot));
  return (
    <Sheet onClose={onClose} tall>
      <Text style={T.title}>Quick add</Text>
      <ScrollView style={{ marginTop: S.md }}>
        <Pressable style={styles.pickRow} onPress={onBlank} android_ripple={{ color: C.lineSoft }}>
          <Icon name="barcode-scan" color={C.accent} />
          <View style={{ flex: 1 }}>
            <Text style={T.bodyStrong}>From my foods</Text>
            <Text style={T.caption}>Labels you both scanned, batches and the basics</Text>
          </View>
          <Icon name="chevron-right" color={C.muted} />
        </Pressable>
        {ordered.map((t) => {
          const tt = totals(t.items);
          return (
            <Pressable key={t.name} style={styles.pickRow} onPress={() => onPick(t)} android_ripple={{ color: C.lineSoft }}>
              <View style={{ flex: 1 }}>
                <Text style={T.bodyStrong}>{t.name}</Text>
                <Text style={T.caption}>
                  {SLOTS.find((s) => s.key === t.slot)?.name} · {r0(tt.kcal)} kcal · {r0(tt.protein_g)} g protein
                </Text>
              </View>
              <Icon name="chevron-right" color={C.muted} />
            </Pressable>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

/** After scanning a label: pick the item it really was in a meal already logged today (grams are kept). */
export function ApplyLabelSheet({
  food,
  meals,
  onApply,
  onClose,
}: {
  food: FoodDef;
  meals: Meal[];
  onApply: (meal: Meal, index: number) => void;
  onClose: () => void;
}) {
  const words = food.name.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const looksLike = (n: string) => words.some((w) => n.toLowerCase().includes(w.slice(0, 5)));
  return (
    <Sheet onClose={onClose} tall>
      <Text style={T.title}>Used it today?</Text>
      <Text style={[T.caption, { marginTop: 2 }]} numberOfLines={1}>
        Replace an item with {food.name}
      </Text>
      <ScrollView style={{ marginTop: S.md }}>
        {meals.map((m) =>
          m.items.map((it, i) => (
            <Pressable key={`${m.id}:${i}`} style={styles.pickRow} onPress={() => onApply(m, i)} android_ripple={{ color: C.lineSoft }}>
              <View style={{ flex: 1 }}>
                <Text style={T.bodyStrong} numberOfLines={1}>
                  {it.name}
                </Text>
                <Text style={T.caption}>
                  {SLOTS.find((s) => s.key === m.slot)?.name} · {it.grams} g · {r0((it.kcal * it.grams) / 100)} → {r0((food.kcal * it.grams) / 100)} kcal
                </Text>
              </View>
              {looksLike(it.name) ? <Icon name="swap-horizontal" color={C.accent} /> : <Icon name="swap-horizontal" color={C.faint} />}
            </Pressable>
          )),
        )}
      </ScrollView>
      <Button label="Not today" kind="outline" size="lg" style={{ marginTop: S.md }} onPress={onClose} />
    </Sheet>
  );
}

/** Confirm what the label photo said, per 100 g. */
export function LabelSheet({ guess, onSave, onClose }: { guess: FoodDef; onSave: (f: FoodDef) => void; onClose: () => void }) {
  const [name, setName] = useState(guess.name);
  const [vals, setVals] = useState({
    kcal: String(r0(guess.kcal)),
    protein_g: String(guess.protein_g),
    carbs_g: String(guess.carbs_g),
    fat_g: String(guess.fat_g),
    serving_g: guess.serving_g ? String(guess.serving_g) : '',
  });
  const num = (v: string) => Number(v.replace(',', '.'));
  const fields: [keyof typeof vals, string][] = [
    ['kcal', 'kcal'],
    ['protein_g', 'Protein g'],
    ['carbs_g', 'Carbs g'],
    ['fat_g', 'Fat g'],
    ['serving_g', 'Serving g'],
  ];
  const valid = name.trim() && !Number.isNaN(num(vals.kcal)) && !Number.isNaN(num(vals.protein_g));
  return (
    <Sheet onClose={onClose}>
      <Text style={T.label}>Per 100 g, from the label</Text>
      <TextInput style={[styles.search, { marginTop: S.sm }]} value={name} onChangeText={setName} placeholder="Product name" placeholderTextColor={C.faint} />
      <View style={styles.labelGrid}>
        {fields.map(([k, label]) => (
          <View key={k} style={styles.labelCell}>
            <TextInput style={styles.gInput} value={vals[k]} onChangeText={(v) => setVals({ ...vals, [k]: v })} keyboardType="decimal-pad" selectTextOnFocus />
            <Text style={T.caption}>{label}</Text>
          </View>
        ))}
      </View>
      <Button
        label="Save food"
        icon="check-bold"
        size="lg"
        disabled={!valid}
        style={{ marginTop: S.xl }}
        onPress={() =>
          onSave({
            name: name.trim(),
            kcal: num(vals.kcal),
            protein_g: num(vals.protein_g),
            carbs_g: num(vals.carbs_g) || 0,
            fat_g: num(vals.fat_g) || 0,
            serving_g: vals.serving_g ? num(vals.serving_g) : undefined,
          })
        }
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000A6', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 40, maxHeight: '92%' },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.lg },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 60, paddingLeft: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
  gBtn: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  gInput: { color: C.text, fontFamily: F.display, fontSize: 20, minWidth: 48, textAlign: 'center', padding: 0, fontVariant: ['tabular-nums'] },
  search: { color: C.text, fontSize: 17, minHeight: 52, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 60, paddingHorizontal: S.sm, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  labelGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md },
  labelCell: { width: '31%', alignItems: 'center', paddingVertical: S.sm, borderRadius: R.md, backgroundColor: C.surface2 },
});
