import { Image } from 'expo-image';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { closestFoods, gramStep, isDry, keepOrder, searchFoods, SLOTS, slotStamp, totals, type CatalogFood, type FoodDef, type Item, type SlotKey } from '@/domain/food';
import { catalog, deleteFood, quickFood, today, type Meal } from '@/store/food';
import { refreshPantry, saveIngredient } from '@/store/recipes';

import { FoodForm } from './FoodForm';
import { Button, Chip, Icon } from './kit';
import { Sheet } from './Sheet';
import { C, F, R, S, T } from './theme';
import { dayLabel, WhenRow } from './WhenRow';

export type MealDraft = Omit<Meal, 'id'> & { id?: string };

const r0 = (n: number) => Math.round(n);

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

/** Before a photo is read: an optional note about what's in it. */
export function PhotoNoteSheet({ uri, onRead, onClose }: { uri: string; onRead: (note: string) => void; onClose: () => void }) {
  const [note, setNote] = useState('');
  return (
    <Sheet onClose={onClose}>
      <Image source={{ uri }} style={styles.preview} contentFit="cover" />
      <TextInput
        style={[styles.search, styles.note]}
        value={note}
        onChangeText={setNote}
        placeholder="Add a note, e.g. 2 tortillas with serrano"
        placeholderTextColor={C.faint}
        maxLength={300}
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        accessibilityLabel="Note about the meal"
      />
      <Button label="Read it" icon="creation" size="lg" style={{ marginTop: S.md }} onPress={() => onRead(note.trim())} />
    </Sheet>
  );
}

/** Review a meal: slot, items with grams, live totals. Used for photo guesses, templates and edits. */
export function MealSheet({
  draft,
  error,
  undated,
  slots = SLOTS,
  onSave,
  onReread,
  onUsual,
  shareWith = [],
  onShare,
  onDelete,
  onClose,
}: {
  draft: MealDraft;
  error?: string;
  undated?: boolean; // a gallery photo without a date: ask when it was
  slots?: typeof SLOTS; // today's sensible slots; the meal's own slot is always shown
  onSave: (m: MealDraft) => void;
  onReread?: (m: MealDraft, hint: string) => void; // photo meals: read the picture again with a hint
  onUsual?: (items: Item[]) => void; // keep it as a one-tap meal
  shareWith?: { id: string; name: string }[]; // who else may have eaten it
  onShare?: (m: MealDraft, to: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [slot, setSlot] = useState<SlotKey>(draft.slot);
  const [items, setItems] = useState<Item[]>(draft.items);
  const [picking, setPicking] = useState<number | 'new' | null>(null);
  const [at, setAt] = useState(draft.eaten_at);
  const [timeSet, setTimeSet] = useState(!!draft.id);
  const photo = !!draft.photo_uri && !!onReread;
  const [hint, setHint] = useState(photo ? (draft.note ?? '') : '');
  const [kept, setKept] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const t = totals(items);
  const current = { ...draft, note: photo ? hint.trim() || null : draft.note, slot, eaten_at: at, items: items.filter((i) => i.grams > 0) };

  // On a past day the usual hour of that meal is the best guess, until a time is typed.
  const pickSlot = (k: SlotKey) => {
    setSlot(k);
    if (!timeSet && at.slice(0, 10) !== today()) setAt(slotStamp(at.slice(0, 10), k));
  };
  const changeWhen = (stamp: string) => {
    if (stamp.slice(11) !== at.slice(11)) setTimeSet(true);
    const moved = stamp.slice(0, 10) !== at.slice(0, 10);
    setAt(moved && !timeSet && stamp.slice(0, 10) !== today() ? slotStamp(stamp.slice(0, 10), slot) : stamp);
  };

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

        {undated ? <Text style={[T.body, { color: C.warn, marginTop: S.md }]}>This photo has no date. When did you eat it?</Text> : null}
        <View style={{ marginTop: undated ? S.sm : S.md }}>
          <WhenRow value={at} onChange={changeWhen} highlight={undated} />
        </View>

        <View style={styles.chips}>
          {SLOTS.filter((s) => s.key === slot || at.slice(0, 10) !== today() || slots.some((x) => x.key === s.key)).map((s) => (
            <Chip key={s.key} label={s.name} selected={s.key === slot} onPress={() => pickSlot(s.key)} />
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

        {photo ? (
          <View style={styles.reread}>
            <Image source={{ uri: draft.photo_uri! }} style={styles.photo} contentFit="cover" />
            <TextInput
              style={styles.hint}
              value={hint}
              onChangeText={setHint}
              placeholder="Something off? e.g. it's beef"
              placeholderTextColor={C.faint}
              maxLength={300}
              onSubmitEditing={() => onReread!(current, hint.trim())}
            />
            <Pressable style={styles.gBtn} onPress={() => onReread!(current, hint.trim())} accessibilityLabel="Read the photo again">
              <Icon name="refresh" />
            </Pressable>
          </View>
        ) : null}

        <Button
          label={draft.id ? 'Save changes' : 'Log meal'}
          icon="check-bold"
          size="lg"
          disabled={!current.items.length}
          style={{ marginTop: S.xl }}
          onPress={() => onSave(current)}
        />
        {onUsual && current.items.length > 1 ? (
          <Button
            label={kept ? 'Saved as usual' : 'Save as usual'}
            kind="text"
            icon={kept ? 'star' : 'star-outline'}
            disabled={kept}
            style={{ marginTop: S.sm }}
            onPress={() => {
              setKept(true);
              onUsual(current.items);
            }}
          />
        ) : null}
        {onShare && current.items.length
          ? shareWith.map((p) => (
              <Button
                key={p.id}
                label={sent.includes(p.id) ? `Sent to ${p.name}` : `${p.name} ate this too`}
                kind="text"
                icon={sent.includes(p.id) ? 'check' : 'account-plus-outline'}
                disabled={sent.includes(p.id)}
                style={{ marginTop: S.sm }}
                onPress={() => {
                  setSent([...sent, p.id]);
                  onShare(current, p.id);
                }}
              />
            ))
          : null}
        {onDelete ? <Button label="Delete meal" kind="text" icon="delete-outline" style={{ marginTop: S.sm }} onPress={onDelete} /> : null}
      </ScrollView>
      {picking !== null ? <FoodPicker onPick={pick} onClose={() => setPicking(null)} /> : null}
    </Sheet>
  );
}

/** Every food there is, what you eat most first. Missing or wrong? Create or fix it right here. */
export function FoodPicker({ onPick, onClose }: { onPick: (f: FoodDef) => void; onClose: () => void }) {
  const db = useSQLiteContext();
  const [all, setAll] = useState<CatalogFood[] | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<{ food: Partial<CatalogFood>; pick: boolean; error?: string } | null>(null);
  const [estimating, setEstimating] = useState(false);
  const load = useCallback(() => catalog(db).then((fresh) => setAll((was) => keepOrder(was, fresh))), [db]);
  useEffect(() => {
    load();
    // Pick up what the other phone added; the cached list is already on screen.
    refreshPantry(db).then(load, () => {});
  }, [db, load]);
  const found = useMemo(() => searchFoods(all ?? [], q), [all, q]);
  const near = useMemo(() => (all && !found.length ? closestFoods(all, q) : []), [all, found, q]);
  const typed = q.trim();
  const estimate = async () => {
    setEstimating(true);
    try {
      onPick(await quickFood(db, typed));
    } catch (e) {
      setForm({ food: { name: typed }, pick: true, error: `${(e as Error).message.replace(/\.?$/, '.')} You can type the numbers.` });
    } finally {
      setEstimating(false);
    }
  };

  return (
    <Sheet onClose={onClose} tall>
      <TextInput style={styles.search} value={q} onChangeText={setQ} placeholder="Search food" placeholderTextColor={C.faint} autoFocus />
      <FlatList
        data={found.length ? found : near}
        ListHeaderComponent={
          all && !found.length && typed.length > 1 ? (
            <Pressable style={styles.pickRow} onPress={estimate} disabled={estimating} android_ripple={{ color: C.lineSoft }}>
              <Text style={[T.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                {estimating ? 'Estimating…' : `Estimate “${typed}”`}
              </Text>
              <View style={styles.gBtn}>{estimating ? <ActivityIndicator color={C.accent} /> : <Icon name="creation" />}</View>
            </Pressable>
          ) : undefined
        }
        keyExtractor={(f) => `${f.source}:${f.name}`}
        keyboardShouldPersistTaps="handled"
        style={{ marginTop: S.sm, flex: 1 }}
        initialNumToRender={14}
        ListFooterComponent={
          all ? (
            <Pressable style={styles.pickRow} onPress={() => setForm({ food: { name: typed }, pick: true })} android_ripple={{ color: C.lineSoft }}>
              <Icon name="plus" color={C.accent} />
              <Text style={[T.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                {typed ? `Create “${typed}”` : 'New food'}
              </Text>
            </Pressable>
          ) : (
            <ActivityIndicator color={C.accent} style={{ marginTop: S.xl }} />
          )
        }
        renderItem={({ item: f }) => (
          <Pressable style={styles.pickRow} onPress={() => (f.nodata ? setForm({ food: { name: f.name }, pick: true }) : onPick(f))} android_ripple={{ color: C.lineSoft }}>
            <View style={{ flex: 1 }}>
              <Text style={T.bodyStrong} numberOfLines={1}>
                {f.name}
              </Text>
              <Text style={[T.caption, f.nodata && { color: C.warn }]}>
                {f.nodata ? 'No nutrition yet · tap to add it' : `per 100 g${isDry(f) ? ' dry' : ''}: ${r0(f.kcal)} kcal · ${Math.round(f.protein_g * 10) / 10} g protein`}
              </Text>
            </View>
            {f.source === 'batch' ? <Icon name="pot-steam-outline" size={18} color={C.muted} /> : null}
            {f.source !== 'batch' && f.source !== 'generic' && !f.nodata ? (
              <Pressable style={styles.gBtn} onPress={() => setForm({ food: f, pick: false })} accessibilityLabel={`Edit ${f.name}`}>
                <Icon name="pencil-outline" size={18} color={C.muted} />
              </Pressable>
            ) : null}
          </Pressable>
        )}
      />
      {form ? (
        <FoodForm
          food={form.food}
          error={form.error}
          onClose={() => setForm(null)}
          onSave={async (f) => {
            setForm(null);
            await saveIngredient(db, f, 'custom', form.food.id);
            if (form.pick) onPick(f);
            else await load();
          }}
          onDelete={
            form.food.id !== undefined
              ? async () => {
                  setForm(null);
                  await deleteFood(db, form.food.id!);
                  await load();
                }
              : undefined
          }
        />
      ) : null}
    </Sheet>
  );
}

/** After scanning a label: pick the item it really was in a meal already logged today (grams are kept). */
export function ApplyLabelSheet({
  food,
  day,
  meals,
  onApply,
  onClose,
}: {
  food: FoodDef;
  day: string;
  meals: Meal[];
  onApply: (meal: Meal, index: number) => void;
  onClose: () => void;
}) {
  const words = food.name.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const looksLike = (n: string) => words.some((w) => n.toLowerCase().includes(w.slice(0, 5)));
  return (
    <Sheet onClose={onClose} tall>
      <Text style={T.title}>Already ate it?</Text>
      <Text style={[T.caption, { marginTop: 2 }]} numberOfLines={1}>
        {dayLabel(day)} · replace an item with {food.name}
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
      <Button label="No" kind="outline" size="lg" style={{ marginTop: S.md }} onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm, marginTop: S.lg },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 60, paddingLeft: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
  gBtn: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  gInput: { color: C.text, fontFamily: F.display, fontSize: 20, width: 56, textAlign: 'center', padding: 0, fontVariant: ['tabular-nums'] },
  search: { color: C.text, fontSize: 17, minHeight: 52, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 60, paddingHorizontal: S.sm, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  reread: { flexDirection: 'row', alignItems: 'center', gap: S.sm, marginTop: S.md, borderRadius: R.md, backgroundColor: C.surface2, overflow: 'hidden' },
  photo: { width: 64, height: 56 },
  preview: { width: '100%', height: 220, borderRadius: R.md, backgroundColor: C.surface2 },
  note: { marginTop: S.md, paddingVertical: S.md, maxHeight: 120 },
  hint: { flex: 1, minHeight: 56, color: C.text, fontSize: 15 },
});
