import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { fold, SLOTS, slotFor as guessSlot, slotName, slotsFor, slotStamp, totals, type FoodDef, type Item, type SlotKey, type TrainingDay } from '@/domain/food';
import { loadTargets, type Targets } from '@/store/api';
import { analyzePhoto, deleteMeal, localStamp, mealsOn, saveMeal, today, trainingToday, type Meal } from '@/store/food';
import { loadRecipes, openBatch, pantry, refreshPantry, saveIngredient, servingItem, type Recipe } from '@/store/recipes';
import { syncAll } from '@/store/sync';
import { refreshSurfaces, scheduleMealReminders } from '@/surfaces/notify';
import { FoodForm } from '@/ui/FoodForm';
import { ApplyLabelSheet, Busy, MealSheet, QuickAddSheet, type MealDraft } from '@/ui/FoodSheets';
import { Button, Icon, ProgressBar } from '@/ui/kit';
import { CookSheet, RecipeEditor, RecipesSheet } from '@/ui/RecipeSheets';
import { pickPhoto, snap } from '@/ui/snap';
import { C, F, R, S, T } from '@/ui/theme';
import { DayStepper } from '@/ui/WhenRow';

const sentence = (e: unknown) => (e as Error).message.replace(/\.?$/, '.');

type Flow =
  | { kind: 'busy'; label: string }
  | { kind: 'meal'; draft: MealDraft; error?: string; undated?: boolean; pickFirst?: boolean; rev?: number }
  | { kind: 'quick'; slot: SlotKey }
  | { kind: 'label'; guess: Partial<FoodDef>; error?: string }
  | { kind: 'recipes' }
  | { kind: 'recipe'; recipe: Recipe | null }
  | { kind: 'cook'; recipe: Recipe }
  | { kind: 'apply'; food: FoodDef }
  | null;

const r0 = (n: number) => Math.round(n);

export default function Food() {
  const db = useSQLiteContext();
  const { slot: slotParam } = useLocalSearchParams<{ slot?: SlotKey }>();
  const [t, setT] = useState<Targets | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [flow, setFlow] = useState<Flow>(null);
  const [training, setTraining] = useState<TrainingDay>({ trained: false });
  const [day, setDay] = useState(today());
  const isToday = day === today();
  const daySlots = slotsFor(training);
  const handledSlot = useRef<string | undefined>(undefined);
  // Closing the "reading…" sheet cancels: a late answer must not pop a sheet open again.
  const reading = useRef(0);
  const close = () => {
    reading.current++;
    setFlow(null);
  };

  const reload = useCallback(async () => {
    setMeals(await mealsOn(db, day));
    setTraining(await trainingToday(db, day));
  }, [db, day]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  // Left open overnight, "today" is yesterday: follow the calendar when the app comes back.
  useEffect(() => {
    let was = today();
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active' || today() === was) return;
      setDay((d) => (d === was ? today() : d));
      was = today();
    });
    return () => sub.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadTargets(db).then((r) => setT(r.targets));
      // Shared pantry and recipes, for the food search and photo matching.
      refreshPantry(db).catch(() => {});
      loadRecipes(db).catch(() => {});
      // From a meal reminder: jump straight to quick add for that meal.
      if (slotParam && handledSlot.current !== slotParam && SLOTS.some((s) => s.key === slotParam)) {
        handledSlot.current = slotParam;
        setDay(today());
        setFlow({ kind: 'quick', slot: slotParam });
      }
    }, [db, slotParam]),
  );

  const sum = totals(meals.flatMap((m) => m.items));
  const logged = new Set(meals.map((m) => m.slot));
  const now = new Date();
  const next = isToday
    ? daySlots.find((s) => s.remind && s.key !== 'snack' && !logged.has(s.key) && s.hour * 60 + s.minute >= now.getHours() * 60 + now.getMinutes() - 60)
    : undefined;

  /** Slot and time for something logged now: this moment today, or the first meal still missing on a past day. */
  const start = (): { slot: SlotKey; eaten_at: string } => {
    if (isToday) return { slot: guessSlot(new Date(), training), eaten_at: localStamp() };
    const slot = (['breakfast', 'lunch', 'dinner'] as const).find((k) => !logged.has(k)) ?? 'snack';
    return { slot, eaten_at: slotStamp(day, slot) };
  };
  const draft = (d: Partial<MealDraft>): MealDraft => ({ ...start(), note: null, source: 'manual', photo_uri: null, items: [], ...d });
  const at = (slot: SlotKey) => (isToday ? { slot } : { slot, eaten_at: slotStamp(day, slot) });

  const sync = () => {
    syncAll(db).catch(() => {});
  };
  const afterChange = async () => {
    await reload();
    sync();
    await scheduleMealReminders(db);
    await refreshSurfaces(db);
  };

  const save = async (m: MealDraft) => {
    setFlow(null);
    await saveMeal(db, m);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // Show the day it went to, so a meal logged for yesterday doesn't seem to vanish.
    setDay(m.eaten_at.slice(0, 10));
    await afterChange();
  };

  /** Read a plate photo into a draft. Your own foods win over the model's generic numbers; its grams stay. */
  const readPlate = async (base: MealDraft, hint = '', undated = false) => {
    const mine = ++reading.current;
    setFlow({ kind: 'busy', label: 'Reading your plate…' });
    try {
      const own = await pantry(db);
      const guess = await analyzePhoto(base.photo_uri!, 'meal', hint, own.map((p) => p.name));
      if (mine !== reading.current) return;
      const items: Item[] = guess.items.map(({ match, ...i }) => {
        const hit = own.find((p) => fold(p.name) === fold(match || i.name));
        const grams = Math.round(i.grams);
        return hit ? { name: hit.name, grams, ...hit.per100 } : { ...i, grams };
      });
      setFlow({ kind: 'meal', draft: { ...base, items }, undated, rev: mine, error: items.length ? undefined : 'No food found in this photo.' });
    } catch (e) {
      if (mine !== reading.current) return;
      setFlow({ kind: 'meal', draft: base, undated, rev: mine, error: `${sentence(e)} Try again, or add the foods by hand.` });
    }
  };

  // A gallery photo goes to when it was taken. Without a date (WhatsApp, screenshots) the sheet asks.
  const photoMeal = async (from: 'camera' | 'gallery') => {
    if (from === 'camera') {
      const uri = await snap('meals');
      if (uri) await readPlate(draft({ source: 'photo', photo_uri: uri }));
      return;
    }
    const shot = await pickPhoto('meals');
    if (!shot) return;
    const taken = shot.takenAt;
    const when = taken ? { eaten_at: localStamp(taken), slot: guessSlot(taken, await trainingToday(db, localStamp(taken).slice(0, 10))) } : {};
    await readPlate(draft({ source: 'photo', photo_uri: shot.uri, ...when }), '', !taken);
  };

  const plate = (f: FoodDef, note: string) =>
    draft({
      note,
      source: 'recipe',
      items: [{ name: f.name, grams: f.serving_g ?? 300, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g }],
    });

  // Servings recipe → one serving; batch → a plate from the batch in the fridge, or weigh a new batch.
  const useRecipe = async (r: Recipe) => {
    if (!r.batch) {
      setFlow({ kind: 'meal', draft: draft({ note: r.name, source: 'recipe', items: [servingItem(r)] }) });
      return;
    }
    const open = await openBatch(db, r);
    setFlow(open ? { kind: 'meal', draft: plate(open, r.name) } : { kind: 'cook', recipe: r });
  };

  const scanLabel = async () => {
    const uri = await snap('labels');
    if (!uri) return;
    const mine = ++reading.current;
    setFlow({ kind: 'busy', label: 'Reading the label…' });
    try {
      const guess = await analyzePhoto(uri, 'label');
      if (mine === reading.current) setFlow({ kind: 'label', guess });
    } catch (e) {
      if (mine === reading.current) setFlow({ kind: 'label', guess: {}, error: `${sentence(e)} Scan it again or type it in.` });
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={{ marginBottom: S.md, marginHorizontal: -S.md }}>
          <DayStepper day={day} onChange={setDay} big />
        </View>
        <View style={styles.barHead}>
          <Text style={T.display}>{r0(sum.protein_g)}</Text>
          <Text style={[T.title, { color: C.muted }]}> / {t?.protein_g ?? '–'} g protein</Text>
        </View>
        <ProgressBar value={sum.protein_g} total={t?.protein_g ?? 120} />
        <View style={[styles.barHead, { marginTop: S.md }]}>
          <Text style={[T.title]}>{r0(sum.kcal).toLocaleString('en-US')}</Text>
          <Text style={[T.body, { color: C.muted }]}> / {t?.kcal.toLocaleString('en-US') ?? '–'} kcal</Text>
        </View>
        <ProgressBar value={sum.kcal} total={t?.kcal ?? 2000} />
        {next ? (
          <Text style={[T.label, { marginTop: S.md }]}>
            Next: {next.name} at {String(next.hour).padStart(2, '0')}:{String(next.minute).padStart(2, '0')}
            {t ? ` · ~${t.protein_per_meal_g} g protein` : ''}
          </Text>
        ) : null}

        <View style={[styles.actions, { marginTop: S.xl }]}>
          <Button label="Snap meal" icon="camera" size="lg" style={{ flex: 1 }} onPress={() => photoMeal('camera')} />
          <Button label="Gallery" icon="image-outline" size="lg" kind="tonal" onPress={() => photoMeal('gallery')} />
        </View>
        <View style={styles.actions}>
          <Button label="Quick add" kind="tonal" icon="lightning-bolt" style={{ flex: 1 }} onPress={() => setFlow({ kind: 'quick', slot: start().slot })} />
          <Button label="Scan label" kind="outline" icon="barcode-scan" style={{ flex: 1 }} onPress={scanLabel} />
        </View>
        <Button label="Recipes" kind="outline" icon="chef-hat" style={{ marginTop: S.sm }} onPress={() => setFlow({ kind: 'recipes' })} />

        <View style={{ gap: S.sm, marginTop: S.xl }}>
          {meals.map((m) => {
            const mt = totals(m.items);
            return (
              <Pressable key={m.id} style={styles.mealRow} onPress={() => setFlow({ kind: 'meal', draft: m })} android_ripple={{ color: C.lineSoft }}>
                <View style={{ flex: 1 }}>
                  <Text style={T.bodyStrong}>
                    {slotName(m.slot)} <Text style={T.caption}>{m.eaten_at.slice(11, 16)}</Text>
                  </Text>
                  <Text style={T.caption} numberOfLines={1}>
                    {m.items.map((i) => i.name).join(' · ')}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.num}>{r0(mt.protein_g)} g</Text>
                  <Text style={T.caption}>{r0(mt.kcal)} kcal</Text>
                </View>
              </Pressable>
            );
          })}
          {!meals.length ? (
            <View style={styles.empty}>
              <Icon name="food-outline" color={C.muted} />
              <Text style={[T.body, { color: C.muted, flex: 1 }]}>{isToday ? 'Nothing logged today. Snap your next plate or quick-add a meal.' : 'Nothing logged this day. Quick add can repeat a recent meal.'}</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {flow?.kind === 'busy' ? <Busy label={flow.label} onClose={close} /> : null}
      {flow?.kind === 'meal' ? (
        <MealSheet
          key={`${flow.draft.id ?? flow.draft.eaten_at}:${flow.rev ?? 0}`}
          draft={flow.draft}
          error={flow.error}
          undated={flow.undated}
          onReread={(d, hint) => readPlate(d, hint)}
          pickFirst={flow.pickFirst}
          slots={daySlots}
          onSave={save}
          onClose={() => setFlow(null)}
          onDelete={
            flow.draft.id
              ? async () => {
                  setFlow(null);
                  await deleteMeal(db, flow.draft.id!);
                  await afterChange();
                }
              : undefined
          }
        />
      ) : null}
      {flow?.kind === 'quick' ? (
        <QuickAddSheet
          slot={flow.slot}
          onClose={() => setFlow(null)}
          onBlank={() =>
            setFlow({ kind: 'meal', pickFirst: true, draft: draft(at(flow.slot)) })
          }
          onPick={(tpl) =>
            setFlow({ kind: 'meal', draft: draft({ ...at(flow.slot), note: tpl.name, source: 'template', items: tpl.items }) })
          }
        />
      ) : null}
      {flow?.kind === 'apply' ? (
        <ApplyLabelSheet
          food={flow.food}
          day={day}
          meals={meals}
          onClose={() => setFlow(null)}
          onApply={async (meal, index) => {
            const f = flow.food;
            const items = meal.items.map((it, j) =>
              j === index ? { name: f.name, grams: it.grams, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g } : it,
            );
            setFlow(null);
            await saveMeal(db, { ...meal, items });
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await afterChange();
          }}
        />
      ) : null}
      {flow?.kind === 'recipes' ? (
        <RecipesSheet
          onClose={() => setFlow(null)}
          onUse={useRecipe}
          onEdit={(recipe) => setFlow({ kind: 'recipe', recipe })}
          onCook={(recipe) => setFlow({ kind: 'cook', recipe })}
        />
      ) : null}
      {flow?.kind === 'recipe' ? (
        <RecipeEditor recipe={flow.recipe} onSaved={() => setFlow({ kind: 'recipes' })} onClose={() => setFlow({ kind: 'recipes' })} />
      ) : null}
      {flow?.kind === 'cook' ? (
        <CookSheet
          recipe={flow.recipe}
          onClose={() => setFlow(null)}
          onCooked={(f) => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            sync();
            setFlow({ kind: 'meal', draft: plate(f, flow.recipe.name) });
          }}
        />
      ) : null}
      {flow?.kind === 'label' ? (
        <FoodForm
          food={flow.guess}
          title="Per 100 g, from the label"
          error={flow.error}
          onClose={() => setFlow(null)}
          onSave={async (f) => {
            // Scanned after eating: offer to swap it into a meal already logged. Closes right away; saving is local.
            setFlow(meals.length ? { kind: 'apply', food: f } : null);
            await saveIngredient(db, f); // your foods + the shared pantry, so the other phone sees it
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            sync();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: S.xxl },
  barHead: { flexDirection: 'row', alignItems: 'baseline', marginBottom: S.sm },
  actions: { flexDirection: 'row', gap: S.sm, marginTop: S.sm },
  mealRow: { flexDirection: 'row', alignItems: 'center', gap: S.md, minHeight: 64, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.surface },
  num: { fontFamily: F.display, fontSize: 18, color: C.text, fontVariant: ['tabular-nums'] },
  empty: { flexDirection: 'row', gap: S.md, alignItems: 'center', padding: S.md, borderRadius: R.md, borderWidth: 1, borderColor: C.lineSoft },
});
