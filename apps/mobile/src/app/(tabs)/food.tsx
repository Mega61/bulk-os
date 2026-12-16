import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SLOTS, slotFor as guessSlot, slotName, slotsFor, totals, type FoodDef, type Item, type SlotKey, type TrainingDay } from '@/domain/food';
import { loadTargets, type Targets } from '@/store/api';
import { analyzePhoto, catalog, deleteMeal, localStamp, mealsOn, saveMeal, syncFood, trainingToday, type Meal } from '@/store/food';
import { loadRecipes, openBatch, pantry, refreshPantry, saveIngredient, servingItem, type Recipe } from '@/store/recipes';
import { refreshSurfaces, scheduleMealReminders } from '@/surfaces/notify';
import { ApplyLabelSheet, Busy, LabelSheet, MealSheet, QuickAddSheet, type MealDraft } from '@/ui/FoodSheets';
import { Button, Icon, ProgressBar } from '@/ui/kit';
import { CookSheet, RecipeEditor, RecipesSheet } from '@/ui/RecipeSheets';
import { pickPhoto, snap } from '@/ui/snap';
import { C, F, R, S, T } from '@/ui/theme';

type Flow =
  | { kind: 'busy'; label: string }
  | { kind: 'meal'; draft: MealDraft; error?: string; pickFirst?: boolean }
  | { kind: 'quick'; slot: SlotKey }
  | { kind: 'label'; guess: FoodDef }
  | { kind: 'recipes' }
  | { kind: 'recipe'; recipe: Recipe | null }
  | { kind: 'cook'; recipe: Recipe }
  | { kind: 'apply'; food: FoodDef }
  | null;

const r0 = (n: number) => Math.round(n);

/** Prefer your scanned labels over the model's generic per-100 g guess when the names match. */
async function preferLabels(db: ReturnType<typeof useSQLiteContext>, items: Item[]) {
  const mine = (await catalog(db)).filter((f) => f.source === 'label');
  return items.map((i) => {
    const hit = mine.find((f) => f.name.toLowerCase().includes(i.name.toLowerCase()) || i.name.toLowerCase().includes(f.name.toLowerCase()));
    return hit ? { ...i, name: hit.name, kcal: hit.kcal, protein_g: hit.protein_g, carbs_g: hit.carbs_g, fat_g: hit.fat_g } : { ...i, grams: Math.round(i.grams) };
  });
}

export default function Food() {
  const db = useSQLiteContext();
  const { slot: slotParam } = useLocalSearchParams<{ slot?: SlotKey }>();
  const [t, setT] = useState<Targets | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [flow, setFlow] = useState<Flow>(null);
  const [training, setTraining] = useState<TrainingDay>({ trained: false });
  const slotFor = () => guessSlot(new Date(), training);
  const daySlots = slotsFor(training);
  const handledSlot = useRef<string | undefined>(undefined);

  const reload = useCallback(async () => {
    setMeals(await mealsOn(db));
    setTraining(await trainingToday(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      loadTargets(db).then((r) => setT(r.targets));
      reload();
      // The shared pantry (labels either of you scanned) for food search and photo matching.
      refreshPantry(db).catch(() => {});
      // From a meal reminder: jump straight to quick add for that meal.
      if (slotParam && handledSlot.current !== slotParam && SLOTS.some((s) => s.key === slotParam)) {
        handledSlot.current = slotParam;
        setFlow({ kind: 'quick', slot: slotParam });
      }
    }, [db, reload, slotParam]),
  );

  const day = totals(meals.flatMap((m) => m.items));
  const logged = new Set(meals.map((m) => m.slot));
  const now = new Date();
  const next = daySlots.find((s) => s.remind && s.key !== 'snack' && !logged.has(s.key) && s.hour * 60 + s.minute >= now.getHours() * 60 + now.getMinutes() - 60);

  const afterChange = async () => {
    await reload();
    await scheduleMealReminders(db);
    await refreshSurfaces(db);
    syncFood(db).catch(() => {});
  };

  const save = async (m: MealDraft) => {
    setFlow(null);
    await saveMeal(db, m);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await afterChange();
  };

  // From the gallery the meal is logged when the photo was taken (EXIF), e.g. lunch snapped with the camera app.
  const photoMeal = async (from: 'camera' | 'gallery') => {
    const shot = from === 'camera' ? { uri: await snap('meals'), takenAt: null } : await pickPhoto('meals');
    const uri = shot?.uri;
    if (!uri) return;
    const at = shot.takenAt ?? new Date();
    const base: MealDraft = { eaten_at: localStamp(at), slot: guessSlot(at, training), note: null, source: 'photo', photo_uri: uri, items: [] };
    setFlow({ kind: 'busy', label: 'Reading your plate…' });
    try {
      // Refresh recipes in the background so new ones are recognisable next time; use what's cached now.
      loadRecipes(db).catch(() => {});
      const own = await pantry(db);
      const guess = await analyzePhoto(uri, 'meal', '', own.map((p) => p.name));
      // The model named one of your foods → use its label/recipe numbers, keep its grams.
      const items: Item[] = [];
      const loose: Item[] = [];
      for (const { match, ...i } of guess.items) {
        const hit = match ? own.find((p) => p.name.toLowerCase() === match.toLowerCase()) : undefined;
        if (hit) items.push({ name: hit.name, grams: Math.round(i.grams), ...hit.per100 });
        else loose.push(i);
      }
      setFlow({ kind: 'meal', draft: { ...base, items: [...items, ...(await preferLabels(db, loose))] } });
    } catch (e) {
      setFlow({ kind: 'meal', draft: base, error: `${(e as Error).message}. Add the foods by hand.` });
    }
  };

  const plate = (f: FoodDef, note: string): MealDraft => ({
    eaten_at: localStamp(),
    slot: slotFor(),
    note,
    source: 'recipe',
    photo_uri: null,
    items: [{ name: f.name, grams: f.serving_g ?? 300, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g }],
  });

  // Servings recipe → one serving; batch → a plate from the batch in the fridge, or weigh a new batch.
  const useRecipe = async (r: Recipe) => {
    if (!r.batch) {
      setFlow({ kind: 'meal', draft: { eaten_at: localStamp(), slot: slotFor(), note: r.name, source: 'recipe', photo_uri: null, items: [servingItem(r)] } });
      return;
    }
    const open = await openBatch(db, r);
    setFlow(open ? { kind: 'meal', draft: plate(open, r.name) } : { kind: 'cook', recipe: r });
  };

  const scanLabel = async () => {
    const uri = await snap('labels');
    if (!uri) return;
    setFlow({ kind: 'busy', label: 'Reading the label…' });
    try {
      setFlow({ kind: 'label', guess: await analyzePhoto(uri, 'label') });
    } catch (e) {
      setFlow({ kind: 'label', guess: { name: '', kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 } });
      console.warn('label', e);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.barHead}>
          <Text style={T.display}>{r0(day.protein_g)}</Text>
          <Text style={[T.title, { color: C.muted }]}> / {t?.protein_g ?? '–'} g protein</Text>
        </View>
        <ProgressBar value={day.protein_g} total={t?.protein_g ?? 120} />
        <View style={[styles.barHead, { marginTop: S.md }]}>
          <Text style={[T.title]}>{r0(day.kcal).toLocaleString('en-US')}</Text>
          <Text style={[T.body, { color: C.muted }]}> / {t?.kcal.toLocaleString('en-US') ?? '–'} kcal</Text>
        </View>
        <ProgressBar value={day.kcal} total={t?.kcal ?? 2000} />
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
          <Button label="Quick add" kind="tonal" icon="lightning-bolt" style={{ flex: 1 }} onPress={() => setFlow({ kind: 'quick', slot: slotFor() })} />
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
              <Text style={[T.body, { color: C.muted, flex: 1 }]}>Nothing logged today. Snap your next plate or quick-add a default meal.</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {flow?.kind === 'busy' ? <Busy label={flow.label} onClose={() => setFlow(null)} /> : null}
      {flow?.kind === 'meal' ? (
        <MealSheet
          key={flow.draft.id ?? flow.draft.eaten_at}
          draft={flow.draft}
          error={flow.error}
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
            setFlow({ kind: 'meal', pickFirst: true, draft: { eaten_at: localStamp(), slot: flow.slot, note: null, source: 'manual', photo_uri: null, items: [] } })
          }
          onPick={(tpl) =>
            setFlow({ kind: 'meal', draft: { eaten_at: localStamp(), slot: flow.slot, note: tpl.name, source: 'template', photo_uri: null, items: tpl.items } })
          }
        />
      ) : null}
      {flow?.kind === 'apply' ? (
        <ApplyLabelSheet
          food={flow.food}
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
            syncFood(db).catch(() => {});
            setFlow({ kind: 'meal', draft: plate(f, flow.recipe.name) });
          }}
        />
      ) : null}
      {flow?.kind === 'label' ? (
        <LabelSheet
          guess={flow.guess}
          onClose={() => setFlow(null)}
          onSave={async (f) => {
            await saveIngredient(db, f); // your foods + the shared pantry, so the other phone sees it
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            syncFood(db).catch(() => {});
            // Scanned after eating: offer to swap it into a meal already logged today.
            setFlow(meals.length ? { kind: 'apply', food: f } : null);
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
