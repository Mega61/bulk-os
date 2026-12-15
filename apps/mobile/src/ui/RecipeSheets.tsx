import * as Haptics from 'expo-haptics';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { FoodDef, Per100 } from '@/domain/food';
import { analyzePhoto, catalog } from '@/store/food';
import {
  cookBatch,
  deleteRecipe,
  loadPots,
  loadRecipes,
  postIngredient,
  saveIngredient,
  savePots,
  saveRecipe,
  searchIngredients,
  serving,
  type Ingredient,
  type Pot,
  type Recipe,
} from '@/store/recipes';

import { LabelSheet, Sheet } from './FoodSheets';
import { Button, Chip, Icon, useConfirm } from './kit';
import { snap } from './snap';
import { C, F, R, S, T } from './theme';

const r0 = (n: number) => Math.round(n);
const fmt = (n: number) => r0(n).toLocaleString('en-US');
const num = (v: string) => Number(v.replace(',', '.').replace(/[^0-9.]/g, '')) || 0;

/** Your recipes (stored in Tandoor). Tap to eat, pencil to edit, pot to cook a new batch. */
export function RecipesSheet({
  onUse,
  onEdit,
  onCook,
  onClose,
}: {
  onUse: (r: Recipe) => void;
  onEdit: (r: Recipe | null) => void;
  onCook: (r: Recipe) => void;
  onClose: () => void;
}) {
  const db = useSQLiteContext();
  const [list, setList] = useState<Recipe[] | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    loadRecipes(db).then((r) => {
      setList(r.recipes);
      setOffline(r.offline);
    });
  }, [db]);

  return (
    <Sheet onClose={onClose} tall>
      <View style={styles.head}>
        <Text style={[T.title, { flex: 1 }]}>Recipes</Text>
        <Button label="New" icon="plus" kind="tonal" onPress={() => onEdit(null)} />
      </View>
      {offline ? <Text style={[T.caption, { color: C.warn, marginTop: S.xs }]}>Offline · last saved list</Text> : null}
      {!list ? <ActivityIndicator color={C.accent} style={{ marginTop: S.xl }} /> : null}
      <ScrollView style={{ marginTop: S.md }}>
        {list?.map((r) => {
          const s = serving(r);
          return (
            <View key={r.id} style={styles.row}>
              <Pressable style={{ flex: 1, paddingVertical: S.sm }} onPress={() => onUse(r)} android_ripple={{ color: C.lineSoft }}>
                <Text style={T.bodyStrong} numberOfLines={1}>
                  {r.name}
                </Text>
                <Text style={T.caption} numberOfLines={1}>
                  {r.batch
                    ? `Batch · ${fmt(r.total.kcal)} kcal · ${r0(r.total.protein_g)} g protein`
                    : `Serving ${s.grams} g · ${fmt(r.total.kcal / r.servings)} kcal · ${r0(r.total.protein_g / r.servings)} g protein`}
                </Text>
                {r.missing.length ? (
                  <Text style={[T.caption, { color: C.warn }]} numberOfLines={1}>
                    No data: {r.missing.join(', ')}
                  </Text>
                ) : null}
              </Pressable>
              {r.batch ? (
                <Pressable style={styles.iconBtn} onPress={() => onCook(r)} accessibilityLabel={`Cook ${r.name}`}>
                  <Icon name="pot-steam-outline" color={C.muted} />
                </Pressable>
              ) : null}
              <Pressable style={styles.iconBtn} onPress={() => onEdit(r)} accessibilityLabel={`Edit ${r.name}`}>
                <Icon name="pencil-outline" color={C.muted} />
              </Pressable>
            </View>
          );
        })}
        {list && !list.length ? <Text style={[T.body, { color: C.muted, padding: S.md }]}>No recipes yet.</Text> : null}
      </ScrollView>
    </Sheet>
  );
}

type Row = { name: string; grams: string; per100: Per100 | null; was: string | null };

const rowsFrom = (r: Recipe | null): Row[] =>
  (r?.ingredients ?? []).map((i) => ({
    name: i.name,
    grams: i.grams != null ? String(r0(i.grams)) : '',
    per100: i.per100,
    // Old Tandoor lines in cups/spoons: show what it was so the grams can be checked.
    was: i.unit && i.unit !== 'g' ? `${i.amount} ${i.unit}${i.approx ? ' ≈' : ''}` : null,
  }));

/** Create or edit a recipe: ingredients in grams, eaten by servings or cooked as a batch. */
export function RecipeEditor({ recipe, onSaved, onClose }: { recipe: Recipe | null; onSaved: () => void; onClose: () => void }) {
  const db = useSQLiteContext();
  const { sheet, confirm } = useConfirm();
  const [name, setName] = useState(recipe?.name ?? '');
  const [batch, setBatch] = useState(recipe?.batch ?? false);
  const [servings, setServings] = useState(recipe?.servings ?? 1);
  const [rows, setRows] = useState<Row[]>(rowsFrom(recipe));
  const [picking, setPicking] = useState<number | 'new' | null>(null);
  const [label, setLabel] = useState<{ at: number | 'new'; guess: FoodDef } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const total = { kcal: 0, protein_g: 0 };
  for (const r of rows) if (r.per100) {
    total.kcal += (r.per100.kcal * num(r.grams)) / 100;
    total.protein_g += (r.per100.protein_g * num(r.grams)) / 100;
  }
  const per = batch ? 1 : servings;
  const valid = name.trim() && rows.length && rows.every((r) => num(r.grams) > 0);

  const put = (at: number | 'new', row: Omit<Row, 'grams' | 'was'>) =>
    setRows(at === 'new' ? [...rows, { ...row, grams: '', was: null }] : rows.map((r, j) => (j === at ? { ...r, ...row } : r)));

  const scan = async (at: number | 'new') => {
    setPicking(null);
    const uri = await snap('labels');
    if (!uri) return;
    setBusy('Reading the label…');
    const blank = { name: '', kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
    const guess = await analyzePhoto(uri, 'label').catch(() => blank);
    setBusy(null);
    // Scanning for an existing line keeps its name so the Tandoor ingredient gets the nutrition.
    setLabel({ at, guess: at === 'new' ? guess : { ...guess, name: rows[at].name } });
  };

  const save = async () => {
    setBusy('Saving…');
    setError(null);
    try {
      await saveRecipe(
        { name: name.trim(), servings: batch ? 1 : servings, batch, ingredients: rows.map((r) => ({ name: r.name, grams: num(r.grams) })) },
        recipe?.id,
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet onClose={onClose} tall>
      <ScrollView keyboardShouldPersistTaps="handled">
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Recipe name" placeholderTextColor={C.faint} />
        <View style={styles.chips}>
          <Chip label="Servings" icon="silverware-fork-knife" selected={!batch} onPress={() => setBatch(false)} />
          <Chip label="Batch" icon="pot-steam-outline" selected={batch} onPress={() => setBatch(true)} />
          {!batch ? (
            <View style={styles.stepper}>
              <Pressable style={styles.iconBtn} onPress={() => setServings(Math.max(1, servings - 1))} accessibilityLabel="Fewer servings">
                <Icon name="minus" />
              </Pressable>
              <Text style={styles.num}>{servings}</Text>
              <Pressable style={styles.iconBtn} onPress={() => setServings(servings + 1)} accessibilityLabel="More servings">
                <Icon name="plus" />
              </Pressable>
            </View>
          ) : null}
        </View>

        <Text style={[T.title, { marginTop: S.lg }]}>
          {fmt(total.kcal / per)} <Text style={[T.body, { color: C.muted }]}>kcal · {r0(total.protein_g / per)} g protein {batch ? 'total' : 'per serving'}</Text>
        </Text>

        <View style={{ gap: S.sm, marginTop: S.md }}>
          {rows.map((r, i) => (
            <View key={i} style={styles.item}>
              <Pressable style={{ flex: 1 }} onPress={() => setPicking(i)} accessibilityHint="Change ingredient">
                <Text style={T.bodyStrong} numberOfLines={1}>
                  {r.name}
                </Text>
                {r.per100 ? (
                  <Text style={T.caption}>
                    {r0((r.per100.kcal * num(r.grams)) / 100)} kcal · {r0((r.per100.protein_g * num(r.grams)) / 100)} g protein
                    {r.was ? ` · was ${r.was}` : ''}
                  </Text>
                ) : (
                  <Pressable onPress={() => scan(i)} hitSlop={8}>
                    <Text style={[T.caption, { color: C.warn }]}>
                      No data · scan label{r.was ? ` · was ${r.was}` : ''}
                    </Text>
                  </Pressable>
                )}
              </Pressable>
              <TextInput
                style={styles.gInput}
                value={r.grams}
                onChangeText={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, grams: v.replace(/[^0-9.,]/g, '') } : x)))}
                keyboardType="decimal-pad"
                placeholder="?"
                placeholderTextColor={C.warn}
                selectTextOnFocus
              />
              <Text style={T.caption}>g</Text>
              <Pressable style={styles.iconBtn} onPress={() => setRows(rows.filter((_, j) => j !== i))} accessibilityLabel={`Remove ${r.name}`}>
                <Icon name="close" color={C.muted} size={20} />
              </Pressable>
            </View>
          ))}
        </View>
        <Button kind="outline" icon="plus" label="Ingredient" style={{ marginTop: S.md }} onPress={() => setPicking('new')} />

        {error ? <Text style={[T.body, { color: C.danger, marginTop: S.md }]}>{error}</Text> : null}
        <Button label="Save recipe" icon="check-bold" size="lg" disabled={!valid || !!busy} style={{ marginTop: S.xl }} onPress={save} />
        {recipe ? (
          <Button
            label="Delete recipe"
            kind="text"
            icon="delete-outline"
            style={{ marginTop: S.sm }}
            onPress={() =>
              confirm({
                title: `Delete ${recipe.name}?`,
                confirm: 'Delete',
                destructive: true,
                onConfirm: async () => {
                  await deleteRecipe(recipe.id).catch((e: Error) => setError(e.message));
                  onSaved();
                },
              })
            }
          />
        ) : null}
      </ScrollView>

      {picking !== null ? (
        <IngredientPicker
          onPick={(ing) => {
            put(picking, { name: ing.name, per100: ing.per100 });
            setPicking(null);
          }}
          onScan={() => scan(picking)}
          onClose={() => setPicking(null)}
        />
      ) : null}
      {label ? (
        <LabelSheet
          guess={label.guess}
          onClose={() => setLabel(null)}
          onSave={async (f) => {
            setLabel(null);
            setBusy('Saving ingredient…');
            try {
              const ing = await saveIngredient(db, f);
              put(label.at, { name: ing.name, per100: ing.per100 });
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(null);
            }
          }}
        />
      ) : null}
      {busy ? (
        <View style={styles.busy}>
          <ActivityIndicator color={C.accent} />
          <Text style={T.bodyStrong}>{busy}</Text>
        </View>
      ) : null}
      {sheet}
    </Sheet>
  );
}

/** Search Tandoor ingredients (plus your scanned labels not in Tandoor yet), or scan a new label. */
function IngredientPicker({ onPick, onScan, onClose }: { onPick: (i: Ingredient) => void; onScan: () => void; onClose: () => void }) {
  const db = useSQLiteContext();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Ingredient[]>([]);
  const [labels, setLabels] = useState<FoodDef[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    catalog(db).then((all) => setLabels(all.filter((f) => f.source === 'label')));
  }, [db]);
  useEffect(() => {
    const id = setTimeout(() => {
      searchIngredients(q.trim())
        .then((r) => {
          setHits(r);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, 250);
    return () => clearTimeout(id);
  }, [q]);

  const ql = q.trim().toLowerCase();
  const names = new Set(hits.map((h) => h.name.toLowerCase()));
  const mine = labels.filter((l) => !names.has(l.name.toLowerCase()) && (!ql || l.name.toLowerCase().includes(ql)));
  // Ingredients with nutrition first.
  const shown = [...hits].sort((a, b) => Number(!!b.per100) - Number(!!a.per100));

  return (
    <Sheet onClose={onClose} tall>
      <TextInput style={styles.input} value={q} onChangeText={setQ} placeholder="Search ingredient" placeholderTextColor={C.faint} autoFocus />
      <Button label="Scan label" icon="barcode-scan" kind="tonal" style={{ marginTop: S.sm }} onPress={onScan} />
      {error ? <Text style={[T.caption, { color: C.danger, marginTop: S.sm }]}>{error}</Text> : null}
      <ScrollView keyboardShouldPersistTaps="handled" style={{ marginTop: S.sm }}>
        {mine.map((l) => (
          <Pressable
            key={`l:${l.name}`}
            style={styles.pick}
            onPress={async () => {
              // A label scanned before recipes existed: copy it to Tandoor on first use.
              const ing = await postIngredient(l).catch(() => null);
              onPick(ing ?? { id: 0, name: l.name, per100: l });
            }}
            android_ripple={{ color: C.lineSoft }}>
            <View style={{ flex: 1 }}>
              <Text style={T.bodyStrong} numberOfLines={1}>
                {l.name}
              </Text>
              <Text style={T.caption}>
                per 100 g: {r0(l.kcal)} kcal · {l.protein_g} g protein
              </Text>
            </View>
            <Icon name="barcode-scan" size={18} color={C.muted} />
          </Pressable>
        ))}
        {shown.map((h) => (
          <Pressable key={h.id} style={styles.pick} onPress={() => onPick(h)} android_ripple={{ color: C.lineSoft }}>
            <View style={{ flex: 1 }}>
              <Text style={T.bodyStrong} numberOfLines={1}>
                {h.name}
              </Text>
              <Text style={[T.caption, !h.per100 && { color: C.warn }]}>
                {h.per100 ? `per 100 g: ${r0(h.per100.kcal)} kcal · ${r0(h.per100.protein_g * 10) / 10} g protein` : 'No data'}
              </Text>
            </View>
          </Pressable>
        ))}
        {ql && !names.has(ql) ? (
          <Pressable style={styles.pick} onPress={() => onPick({ id: 0, name: q.trim(), per100: null })} android_ripple={{ color: C.lineSoft }}>
            <Icon name="plus" color={C.muted} />
            <Text style={[T.body, { flex: 1 }]}>Add “{q.trim()}”</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

/** Weigh what came out of the pot; the batch becomes a food logged by grams for the next days. */
export function CookSheet({ recipe, onCooked, onClose }: { recipe: Recipe; onCooked: (f: FoodDef) => void; onClose: () => void }) {
  const db = useSQLiteContext();
  const [pots, setPots] = useState<Pot[]>([]);
  const [pot, setPot] = useState<number>(-1);
  const [reading, setReading] = useState('');
  const [adding, setAdding] = useState<{ name: string; grams: string } | null>(null);

  useEffect(() => {
    loadPots(db).then((p) => {
      setPots(p);
      if (p.length) setPot(0);
    });
  }, [db]);

  const tare = pot >= 0 ? (pots[pot]?.grams ?? 0) : 0;
  const net = num(reading) - tare;
  const per100 = net > 0 ? { kcal: (recipe.total.kcal * 100) / net, protein_g: (recipe.total.protein_g * 100) / net } : null;

  const addPot = async () => {
    if (!adding || !adding.name.trim() || num(adding.grams) <= 0) return;
    const next = [...pots, { name: adding.name.trim(), grams: num(adding.grams) }];
    await savePots(db, next);
    setPots(next);
    setPot(next.length - 1);
    setAdding(null);
  };

  return (
    <Sheet onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={T.title}>{recipe.name}</Text>
        <Text style={[T.caption, { marginTop: 2 }]}>
          Whole batch: {fmt(recipe.total.kcal)} kcal · {r0(recipe.total.protein_g)} g protein
        </Text>
        {recipe.missing.length ? <Text style={[T.caption, { color: C.warn }]}>No data: {recipe.missing.join(', ')}</Text> : null}

        <View style={styles.chips}>
          <Chip label="No pot" selected={pot === -1} onPress={() => setPot(-1)} />
          {pots.map((p, i) => (
            <Chip key={p.name} label={`${p.name} ${fmt(p.grams)} g`} selected={pot === i} onPress={() => setPot(i)} />
          ))}
          <Chip label="Pot" icon="plus" onPress={() => setAdding({ name: '', grams: '' })} />
        </View>
        {adding ? (
          <View style={[styles.chips, { alignItems: 'center' }]}>
            <TextInput
              style={[styles.input, { flex: 1, marginTop: 0 }]}
              value={adding.name}
              onChangeText={(v) => setAdding({ ...adding, name: v })}
              placeholder="Pot name"
              placeholderTextColor={C.faint}
              autoFocus
            />
            <TextInput
              style={[styles.input, { width: 96, marginTop: 0 }]}
              value={adding.grams}
              onChangeText={(v) => setAdding({ ...adding, grams: v })}
              placeholder="Empty g"
              placeholderTextColor={C.faint}
              keyboardType="number-pad"
            />
            <Pressable style={styles.iconBtn} onPress={addPot} accessibilityLabel="Save pot">
              <Icon name="check" color={C.accent} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.weigh}>
          <TextInput
            style={styles.big}
            value={reading}
            onChangeText={(v) => setReading(v.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            placeholder="0"
            placeholderTextColor={C.faint}
            autoFocus={!adding}
          />
          <Text style={[T.title, { color: C.muted }]}>g</Text>
        </View>
        <Text style={[T.caption, { textAlign: 'center' }]}>
          {pot >= 0 ? `Scale with pot · food ${net > 0 ? fmt(net) : '–'} g` : 'Cooked food on the scale'}
        </Text>
        {per100 ? (
          <Text style={[T.bodyStrong, { textAlign: 'center', marginTop: S.sm }]}>
            {r0(per100.kcal)} kcal · {r0(per100.protein_g * 10) / 10} g protein per 100 g
          </Text>
        ) : null}

        <Button
          label="Save batch & log plate"
          icon="check-bold"
          size="lg"
          disabled={net <= 0}
          style={{ marginTop: S.xl }}
          onPress={async () => onCooked(await cookBatch(db, recipe, net))}
        />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: S.xs, borderBottomWidth: 1, borderBottomColor: C.lineSoft, minHeight: 64 },
  iconBtn: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  input: { color: C.text, fontSize: 17, minHeight: 52, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.md, alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: R.md, backgroundColor: C.surface2 },
  num: { fontFamily: F.display, fontSize: 20, color: C.text, minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] },
  item: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 60, paddingLeft: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
  gInput: { color: C.text, fontFamily: F.display, fontSize: 20, minWidth: 56, textAlign: 'center', padding: 0, fontVariant: ['tabular-nums'] },
  pick: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 60, paddingHorizontal: S.sm, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  weigh: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: S.sm, marginTop: S.xl },
  big: { fontFamily: F.display, fontSize: 56, color: C.text, minWidth: 140, textAlign: 'center', padding: 0, fontVariant: ['tabular-nums'] },
  busy: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: S.md,
    backgroundColor: '#181B26E6',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
});
