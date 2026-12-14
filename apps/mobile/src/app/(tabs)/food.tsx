import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { loadTargets, type Targets } from '@/store/api';
import { Card, Icon, SectionHeader } from '@/ui/kit';
import { C, S, T } from '@/ui/theme';

const MEALS = [
  ['Breakfast', '3 eggs + arepa + cheese + fruit'],
  ['Mid-morning', 'Chia pudding with milk + Greek yogurt or whey'],
  ['Lunch', 'Palm-and-a-half of meat · 2 fists rice/potato/plantain · beans · veg'],
  ['Around training', 'Banana + a glass of milk'],
  ['Dinner', 'One default: pericos + arepa · chicken/tuna wrap · lunch leftovers · rice-tuna-egg bowl · the smoothie'],
];

export default function Food() {
  const db = useSQLiteContext();
  const [t, setT] = useState<{ targets: Targets | null; offline: boolean } | null>(null);
  useFocusEffect(
    useCallback(() => {
      loadTargets(db).then(setT);
    }, [db]),
  );
  const tg = t?.targets;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={T.headline}>Today&apos;s targets</Text>
      {tg ? (
        <>
          <Text style={[T.display, { marginTop: S.md }]}>{tg.kcal.toLocaleString('en-US')} kcal</Text>
          <View style={styles.macros}>
            {[
              ['Protein', `${tg.protein_g} g`],
              ['Carbs', `${tg.carbs_g} g`],
              ['Fat', `${tg.fat_g} g`],
            ].map(([k, v]) => (
              <View key={k} style={styles.macro}>
                <Text style={T.title}>{v}</Text>
                <Text style={T.caption}>{k}</Text>
              </View>
            ))}
          </View>
          <Text style={[T.body, { color: C.muted, marginTop: S.md }]}>
            {tg.protein_per_meal_g} g protein per meal × 4. Lean bulk band +0.15–0.3 kg/week; status: {tg.status}
            {t?.offline ? ' (offline copy)' : ''}.
          </Text>
        </>
      ) : (
        <Text style={[T.body, { color: C.muted, marginTop: S.sm }]}>Connect Tailscale to load targets from the server.</Text>
      )}

      <SectionHeader title="Your day, by default" />
      <View style={{ gap: S.sm }}>
        {MEALS.map(([k, v]) => (
          <View key={k} style={styles.mealRow}>
            <Text style={[T.bodyStrong, { width: 112 }]}>{k}</Text>
            <Text style={[T.body, { flex: 1, color: C.muted }]}>{v}</Text>
          </View>
        ))}
      </View>

      <Card style={{ marginTop: S.xl }} tone="quiet">
        <View style={{ flexDirection: 'row', gap: S.md, alignItems: 'flex-start' }}>
          <Icon name="camera-outline" color={C.accent} />
          <View style={{ flex: 1 }}>
            <Text style={T.title}>Food logging is next</Text>
            <Text style={[T.body, { color: C.muted, marginTop: 4 }]}>
              Snap grocery labels to build your product table, then photograph meals: items and grams first, calories computed from
              your labels and the ICBF table. Nothing is logged yet, so nothing here is estimated.
            </Text>
          </View>
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: S.xxl },
  macros: { flexDirection: 'row', gap: S.xl, marginTop: S.md },
  macro: { gap: 2 },
  mealRow: { flexDirection: 'row', gap: S.md, paddingVertical: S.sm, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
});
