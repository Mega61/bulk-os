import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, FlatList, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  closestFoods,
  fold,
  gramStep,
  isDry,
  keepOrder,
  mealKey,
  onPlate,
  portion,
  searchFoods,
  slotFor,
  SLOTS,
  slotName,
  slotsFor,
  slotStamp,
  TEMPLATES,
  toggleOnPlate,
  totals,
  type CatalogFood,
  type Item,
  type SlotKey,
  type TrainingDay,
} from '@/domain/food';
import { catalog, deleteFood, localStamp, recentMeals, quickFood, saveMeal, today, trainingToday, type Meal } from '@/store/food';
import { refreshPantry, saveIngredient } from '@/store/recipes';
import { sharedUsuals } from '@/store/shares';
import { syncAll } from '@/store/sync';
import { deleteUsual, loadUsuals, saveUsual, usualTitle, type Usual } from '@/store/usuals';
import { refreshSurfaces, scheduleMealReminders } from '@/surfaces/notify';
import { FoodForm } from '@/ui/FoodForm';
import { Button, Chip, Icon, useConfirm } from '@/ui/kit';
import { C, F, R, S, T } from '@/ui/theme';
import { dayLabel, WhenRow } from '@/ui/WhenRow';

const r0 = (n: number) => Math.round(n);
const sums = (items: Item[]) => {
  const t = totals(items);
  return `${r0(t.kcal)} kcal · ${r0(t.protein_g)} g protein`;
};

type Tab = 'foods' | 'meals' | 'plate';
type Row =
  | { kind: 'food'; key: string; food: CatalogFood }
  | { kind: 'meal'; key: string; title: string; sub: string; items: Item[] }
  | { kind: 'item'; key: string; item: Item }
  | { kind: 'estimate'; key: string }
  | { kind: 'head'; key: string; title: string };

/**
 * Put a meal together: tap foods or whole meals on and off the plate, fix the grams on the row, log it all
 * at once. A screen, not a sheet, so nothing has to open on top of anything.
 */
export default function AddFood() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ day?: string; slot?: SlotKey }>();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { sheet, confirm } = useConfirm();

  const [training, setTraining] = useState<TrainingDay>({ trained: false });
  const [slot, setSlot] = useState<SlotKey>(() => (SLOTS.some((s) => s.key === params.slot) ? params.slot! : slotFor()));
  // Null = now. Set once a day or a time is chosen.
  const [when, setWhen] = useState<string | null>(() => (params.day && params.day !== today() ? slotStamp(params.day, slot) : null));
  const [timeSet, setTimeSet] = useState(false);
  const [tab, setTab] = useState<Tab>('foods');
  const [q, setQ] = useState('');
  const [foods, setFoods] = useState<CatalogFood[] | null>(null);
  const [recent, setRecent] = useState<Meal[]>([]);
  const [plate, setPlate] = useState<Item[]>([]);
  const [usuals, setUsuals] = useState<Usual[]>([]);
  const [theirs, setTheirs] = useState<(Usual & { from: string })[]>([]);
  const [estimating, setEstimating] = useState(false);
  const [form, setForm] = useState<{ food: Partial<CatalogFood>; add: boolean; error?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const search = useRef<ComponentRef<typeof TextInput>>(null);

  const load = useCallback(() => catalog(db).then((fresh) => setFoods((was) => keepOrder(was, fresh))), [db]);
  const showUsuals = useCallback(
    () =>
      loadUsuals(db).then(async (mine) => {
        const shared = await sharedUsuals(db, mine);
        setUsuals(mine);
        setTheirs(shared);
      }),
    [db],
  );
  const day = (when ?? today()).slice(0, 10);

  useEffect(() => {
    load();
    recentMeals(db).then(setRecent);
    showUsuals();
    // What the other phone added; the cached list is already on screen.
    refreshPantry(db).then(load, () => {});
  }, [db, load, showUsuals]);
  useEffect(() => {
    trainingToday(db, day).then(setTraining);
  }, [db, day]);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setKeyboard(true)), Keyboard.addListener('keyboardDidHide', () => setKeyboard(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);

  // Leaving with food on the plate asks first. `saving` lets the log itself through.
  const disablePrevention = usePreventRemove(plate.length > 0 && !saving, ({ repeat }) => {
    if (tab === 'plate') {
      setTab('foods');
      return;
    }
    confirm({
      title: plate.length === 1 ? 'Leave without logging it?' : `Leave without logging ${plate.length} foods?`,
      confirm: 'Leave',
      cancel: 'Keep adding',
      destructive: true,
      onConfirm: () => {
        setPlate([]);
        repeat();
      },
    });
  });

  const rows = useMemo<Row[]>(() => {
    if (tab === 'plate') return plate.map((item) => ({ kind: 'item', key: `i:${fold(item.name)}`, item }));
    const words = fold(q).split(/\s+/).filter(Boolean);
    const hit = (s: string) => words.every((w) => fold(s).includes(w));
    if (tab === 'foods') {
      if (!foods) return [];
      const row = (food: CatalogFood): Row => ({ kind: 'food', key: `f:${fold(food.name)}`, food });
      const mine: Row[] = [...usuals.map((u) => ({ ...u, from: '' })), ...theirs]
        .filter((u) => hit(`${u.name} ${u.items.map((i) => i.name).join(' ')}`))
        .map((u) => ({ kind: 'meal', key: `u:${u.from}:${u.id}`, title: usualTitle(u), sub: `${u.from ? `${u.from}'s · ` : ''}${sums(u.items)}`, items: u.items }));
      const found = searchFoods(foods, q).map(row);
      const top: Row[] = mine.length ? [{ kind: 'head', key: 'h:usuals', title: 'Usuals' }, ...mine] : [];
      if (found.length) return top.length ? [...top, { kind: 'head', key: 'h:foods', title: 'Foods' }, ...found] : found;
      const near = closestFoods(foods, q).map(row);
      return [...top, { kind: 'estimate', key: 'estimate' }, ...(near.length ? [{ kind: 'head', key: 'h:near', title: 'Closest' } as Row, ...near] : [])];
    }
    const here = <M extends { slot: SlotKey }>(l: M[]) => [...l].sort((a, b) => Number(b.slot === slot) - Number(a.slot === slot));
    const again: Row[] = here(recent)
      .map((m) => ({ m, title: m.items.map((i) => i.name).join(', ') }))
      .filter((x) => hit(x.title))
      .map(({ m, title }) => ({ kind: 'meal', key: `m:${m.id}`, title, sub: `${dayLabel(m.eaten_at.slice(0, 10))} · ${slotName(m.slot)} · ${sums(m.items)}`, items: m.items }));
    const plan: Row[] = here(TEMPLATES)
      .filter((t) => hit(`${t.name} ${t.items.map((i) => i.name).join(' ')}`))
      .map((t) => ({ kind: 'meal', key: `t:${t.name}`, title: t.name, sub: `${slotName(t.slot)} · ${sums(t.items)}`, items: t.items }));
    return [
      ...(again.length ? [{ kind: 'head', key: 'h:again', title: 'Again' } as Row, ...again] : []),
      ...(plan.length ? [{ kind: 'head', key: 'h:plan', title: 'From the plan' } as Row, ...plan] : []),
    ];
  }, [tab, plate, foods, q, recent, slot, usuals, theirs]);

  const toggle = (items: Item[]) => {
    Haptics.selectionAsync().catch(() => {});
    const next = toggleOnPlate(plate, items);
    setPlate(next);
    if (!next.length && tab === 'plate') setTab('foods');
  };
  /** Nobody has it: estimate it, save it and put it on the plate. No connection or odd numbers: the form. */
  const estimate = async () => {
    const name = q.trim();
    if (estimating || name.length < 2) return;
    setEstimating(true);
    try {
      const f = await quickFood(db, name);
      setPlate((p) => (onPlate(p, f.name) ? p : [...p, portion(f)]));
      Haptics.selectionAsync().catch(() => {});
      await load();
    } catch (e) {
      setForm({ food: { name }, add: true, error: `${(e as Error).message.replace(/\.?$/, '.')} You can type the numbers.` });
    } finally {
      setEstimating(false);
    }
  };
  const setGrams = (name: string, grams: number) => setPlate(plate.map((i) => (fold(i.name) === fold(name) ? { ...i, grams: Math.max(0, grams) } : i)));

  // On a past day the usual hour of that meal is the best guess, until a time is typed.
  const pickSlot = (k: SlotKey) => {
    setSlot(k);
    if (when && !timeSet && day !== today()) setWhen(slotStamp(day, k));
  };
  const changeWhen = (stamp: string) => {
    const was = when ?? localStamp();
    const typed = timeSet || stamp.slice(11, 16) !== was.slice(11, 16);
    if (typed) setTimeSet(true);
    const to = stamp.slice(0, 10);
    setWhen(typed ? stamp : to === today() ? null : slotStamp(to, slot));
  };

  const ready = plate.filter((i) => i.grams > 0);
  const usual = usuals.find((u) => mealKey(u.items) === mealKey(ready));
  const sameGrams = !!usual && ready.every((i) => onPlate(usual.items, i.name)?.grams === i.grams);
  const keepUsual = async () => {
    if (usual && sameGrams) await deleteUsual(db, usual.id);
    else await saveUsual(db, ready, usual?.name);
    Haptics.selectionAsync().catch(() => {});
    await showUsuals();
    syncAll(db).catch(() => {});
  };
  const log = async () => {
    if (saving || !ready.length) return;
    setSaving(true);
    const eaten_at = when ?? localStamp();
    let id: string;
    try {
      id = await saveMeal(db, { eaten_at, slot, note: null, source: 'manual', photo_uri: null, items: ready });
    } catch (e) {
      setSaving(false);
      throw e;
    }
    // Someone else's usual with your own grams: from now on it opens with yours.
    const shared = usual ? undefined : theirs.find((u) => mealKey(u.items) === mealKey(ready));
    if (shared && ready.some((i) => onPlate(shared.items, i.name)?.grams !== i.grams)) await saveUsual(db, ready, shared.name).catch(() => {});
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    disablePrevention();
    router.dismissTo({ pathname: '/food', params: { day: eaten_at.slice(0, 10), at: id } });
    syncAll(db).catch(() => {});
    await scheduleMealReminders(db).catch(() => {});
    await refreshSurfaces(db).catch(() => {});
  };

  const show = (t: Tab) => {
    setTab(t);
    if (t === 'plate') Keyboard.dismiss();
  };
  const typed = q.trim();
  const slots = SLOTS.filter((s) => s.key === slot || day !== today() || slotsFor(training).some((x) => x.key === s.key));

  const renderRow = ({ item: row }: { item: Row }) => {
    if (row.kind === 'head') return <Text style={[T.label, styles.head]}>{row.title}</Text>;
    if (row.kind === 'estimate') {
      return (
        <Pressable style={styles.row} onPress={estimate} disabled={estimating} android_ripple={{ color: C.lineSoft }} accessibilityRole="button">
          <View style={styles.name}>
            <Text style={T.bodyStrong} numberOfLines={1}>
              {estimating ? 'Estimating…' : `Estimate “${typed}”`}
            </Text>
            <Text style={T.caption}>Adds it with typical numbers</Text>
          </View>
          <View style={styles.icon}>{estimating ? <ActivityIndicator color={C.accent} /> : <Icon name="creation" />}</View>
        </Pressable>
      );
    }
    if (row.kind === 'meal') {
      const on = row.items.every((i) => onPlate(plate, i.name));
      return (
        <Pressable style={styles.row} onPress={() => toggle(row.items)} android_ripple={{ color: C.lineSoft }} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={row.title}>
          <View style={styles.name}>
            <Text style={T.bodyStrong} numberOfLines={1}>
              {row.title}
            </Text>
            <Text style={T.caption} numberOfLines={1}>
              {row.sub}
            </Text>
          </View>
          <View style={styles.icon}>
            <Icon name={on ? 'check-circle' : 'plus'} color={on ? C.text : C.muted} />
          </View>
        </Pressable>
      );
    }
    const food = row.kind === 'food' ? row.food : foods?.find((f) => fold(f.name) === fold(row.item.name));
    const name = row.kind === 'food' ? row.food.name : row.item.name;
    const on = onPlate(plate, name);
    const nodata = row.kind === 'food' && row.food.nodata;
    const portionNow = on ?? portion(row.kind === 'food' ? row.food : { ...row.item, serving_g: row.item.grams });
    const editable = tab === 'plate' && food && food.source !== 'batch' && food.source !== 'generic';
    return (
      <View style={styles.row}>
        <Pressable
          style={styles.press}
          onPress={() => (nodata ? setForm({ food: { name }, add: true }) : toggle([portionNow]))}
          android_ripple={{ color: C.lineSoft }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!on }}
          accessibilityLabel={name}>
          <View style={styles.name}>
            <Text style={T.bodyStrong} numberOfLines={1}>
              {name}
            </Text>
            <Text style={[T.caption, nodata && { color: C.warn }]} numberOfLines={1}>
              {nodata ? 'No nutrition yet · tap to add it' : `${food?.source === 'ai' ? 'estimate · ' : ''}${on ? '' : `${portionNow.grams} g${food && isDry(food) ? ' dry' : ''} · `}${sums([portionNow])}`}
            </Text>
          </View>
          {on ? null : (
            <View style={styles.icon}>
              <Icon name="plus" color={C.muted} />
            </View>
          )}
        </Pressable>
        {on ? (
          <>
            {editable ? (
              <Pressable style={styles.icon} onPress={() => setForm({ food, add: false })} accessibilityLabel={`Edit ${name}`}>
                <Icon name="pencil-outline" size={18} color={C.muted} />
              </Pressable>
            ) : null}
            <View style={styles.grams}>
              <Pressable
                style={styles.icon}
                onPress={() => (on.grams <= gramStep(on.grams) ? toggle([on]) : setGrams(name, on.grams - gramStep(on.grams)))}
                accessibilityLabel={`Less ${name}`}>
                <Icon name={on.grams <= gramStep(on.grams) ? 'close' : 'minus'} size={20} />
              </Pressable>
              <TextInput
                style={styles.input}
                value={on.grams ? String(on.grams) : ''}
                onChangeText={(v) => setGrams(name, Number(v.replace(/[^0-9]/g, '')) || 0)}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={C.warn}
                maxLength={4}
                selectTextOnFocus
                accessibilityLabel={`Grams of ${name}`}
              />
              <Text style={T.caption}>g</Text>
              <Pressable style={styles.icon} onPress={() => setGrams(name, on.grams + gramStep(on.grams))} accessibilityLabel={`More ${name}`}>
                <Icon name="plus" size={20} />
              </Pressable>
            </View>
          </>
        ) : null}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1 }}>
      <Stack.Screen options={{ title: day === today() ? 'Add food' : `Add food · ${dayLabel(day)}` }} />
      <View style={styles.top}>
        {tab === 'plate' ? (
          <WhenRow value={when ?? localStamp()} onChange={changeWhen} />
        ) : (
          <View style={styles.search}>
            <Icon name="magnify" color={C.muted} />
            <TextInput
              ref={search}
              style={styles.searchInput}
              value={q}
              onChangeText={setQ}
              placeholder={tab === 'foods' ? 'Search food' : 'Search meals'}
              placeholderTextColor={C.faint}
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search"
            />
            {q ? (
              <Pressable
                style={styles.icon}
                onPress={() => {
                  setQ('');
                  search.current?.focus();
                }}
                accessibilityLabel="Clear search">
                <Icon name="close" color={C.muted} size={20} />
              </Pressable>
            ) : null}
          </View>
        )}
        {tab === 'plate' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }} keyboardShouldPersistTaps="handled">
            {slots.map((s) => (
              <Chip key={s.key} label={s.name} selected={s.key === slot} onPress={() => pickSlot(s.key)} />
            ))}
          </ScrollView>
        ) : (
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <Chip label="Foods" selected={tab === 'foods'} onPress={() => show('foods')} />
            <Chip label="Meals" selected={tab === 'meals'} onPress={() => show('meals')} />
          </View>
        )}
      </View>

      <FlatList
        key={tab}
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={renderRow}
        extraData={plate}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: S.lg, paddingBottom: S.xl }}
        initialNumToRender={14}
        ListFooterComponent={
          tab === 'plate' ? (
            <View style={{ gap: S.sm, marginTop: S.md }}>
              <Button label="Add more" icon="plus" kind="outline" onPress={() => show('foods')} />
              {ready.length > 1 ? (
                <Button
                  label={!usual ? 'Save as usual' : sameGrams ? 'Remove from usuals' : 'Update usual'}
                  icon={usual && sameGrams ? 'star-off-outline' : 'star-outline'}
                  kind="text"
                  onPress={keepUsual}
                />
              ) : null}
            </View>
          ) : tab === 'foods' && foods ? (
            <Pressable style={styles.row} onPress={() => setForm({ food: { name: typed }, add: true })} android_ripple={{ color: C.lineSoft }}>
              <Text style={[T.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                {typed ? `Create “${typed}”` : 'New food'}
              </Text>
              <View style={styles.icon}>
                <Icon name="playlist-plus" />
              </View>
            </Pressable>
          ) : tab === 'foods' ? (
            <ActivityIndicator color={C.accent} style={{ marginTop: S.xl }} />
          ) : !rows.length ? (
            <Text style={[T.body, { color: C.muted, marginTop: S.xl }]}>No meals match.</Text>
          ) : undefined
        }
      />

      {plate.length ? (
        <View style={[styles.dock, { paddingBottom: S.md + (keyboard ? 0 : insets.bottom) }]}>
          <Pressable style={styles.sum} onPress={() => show(tab === 'plate' ? 'foods' : 'plate')} android_ripple={{ color: C.lineSoft }} accessibilityLabel={tab === 'plate' ? 'Back to foods' : 'See the plate'}>
            <View style={{ flex: 1 }}>
              <Text style={T.title}>{r0(totals(ready).kcal)} kcal</Text>
              <Text style={T.caption} numberOfLines={1}>
                {slotName(slot)} · {plate.length} {plate.length === 1 ? 'food' : 'foods'} · {r0(totals(ready).protein_g)} g protein
              </Text>
            </View>
            <Icon name={tab === 'plate' ? 'chevron-down' : 'chevron-up'} color={C.muted} />
          </Pressable>
          <Button label="Log" icon="check-bold" size="lg" disabled={!ready.length || saving} style={{ minWidth: 128 }} onPress={log} />
        </View>
      ) : null}

      {form ? (
        <FoodForm
          food={form.food}
          error={form.error}
          onClose={() => setForm(null)}
          onSave={async (f) => {
            const { food: was, add } = form;
            setForm(null);
            // On the plate first, with the new numbers; an edited food keeps its grams.
            setPlate((p) => {
              const old = onPlate(p, was.name ?? f.name) ?? onPlate(p, f.name);
              if (old) return p.map((i) => (i === old ? { ...portion(f), grams: old.grams } : i));
              return add ? [...p, portion(f)] : p;
            });
            await saveIngredient(db, f, 'custom', was.id);
            await load();
          }}
          onDelete={
            form.food.id !== undefined
              ? async () => {
                  const { id, name } = form.food;
                  setForm(null);
                  setPlate((p) => p.filter((i) => fold(i.name) !== fold(name ?? '')));
                  setTab('foods');
                  await deleteFood(db, id!);
                  await load();
                }
              : undefined
          }
        />
      ) : null}
      {sheet}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: S.lg, paddingTop: S.sm, paddingBottom: S.sm, gap: S.sm },
  search: { flexDirection: 'row', alignItems: 'center', gap: S.sm, minHeight: 52, paddingLeft: S.md, borderRadius: R.md, backgroundColor: C.surface2 },
  searchInput: { flex: 1, minHeight: 52, color: C.text, fontSize: 17, padding: 0 },
  // Same height picked or not, so nothing moves under the finger.
  row: { flexDirection: 'row', alignItems: 'center', height: 64, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  press: { flex: 1, height: 64, flexDirection: 'row', alignItems: 'center' },
  name: { flex: 1, paddingRight: S.sm },
  head: { marginTop: S.lg, marginBottom: S.xs },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  grams: { flexDirection: 'row', alignItems: 'center', borderRadius: R.md, backgroundColor: C.surface2 },
  input: { width: 46, height: 48, padding: 0, textAlign: 'center', color: C.text, fontFamily: F.display, fontSize: 20, fontVariant: ['tabular-nums'] },
  dock: { flexDirection: 'row', alignItems: 'center', gap: S.md, paddingHorizontal: S.lg, paddingTop: S.md, borderTopWidth: 1, borderTopColor: C.lineSoft, backgroundColor: C.bg },
  sum: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 64 },
});
