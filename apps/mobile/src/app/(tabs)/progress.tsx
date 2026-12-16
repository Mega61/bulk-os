import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { loadWeights, OPENSCALE_WEBHOOK, syncWorkouts, type WeightPoint } from '@/store/api';
import { apiToken } from '@/store/profile';
import { fmtDay } from '@/ui/format';
import { Button, Card, SectionHeader } from '@/ui/kit';
import { C, S, T } from '@/ui/theme';

export default function Progress() {
  const db = useSQLiteContext();
  const [w, setW] = useState<{ series: WeightPoint[]; weekly_rate_kg: number | null } | null | undefined>(undefined);
  const [msg, setMsg] = useState('');

  useFocusEffect(
    useCallback(() => {
      loadWeights(120).then(setW);
    }, []),
  );

  const last = w?.series.at(-1);
  const recent = (w?.series ?? []).slice(-10).reverse();

  const exportAll = async () => {
    const workouts = await db.getAllAsync('SELECT * FROM workout ORDER BY started_at');
    const sets = await db.getAllAsync('SELECT * FROM workout_set ORDER BY workout_id, slot_index, set_index');
    const cardio = await db.getAllAsync('SELECT * FROM cardio ORDER BY created_at');
    const file = new File(Paths.cache, `bulkos-export-${new Date().toISOString().slice(0, 10)}.json`);
    await file.write(JSON.stringify({ exported_at: new Date().toISOString(), workouts, sets, cardio }, null, 1));
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={T.headline}>Bodyweight</Text>
      {w === undefined ? (
        <Text style={[T.body, { color: C.muted }]}>Loading…</Text>
      ) : !w || !last ? (
        <Text style={[T.body, { color: C.muted, marginTop: S.sm }]}>
          No weigh-ins in the last 120 days. Step on the scale with openScale open; it syncs here.
        </Text>
      ) : (
        <>
          <Text style={[T.display, { marginTop: S.md }]}>{last.trend} kg</Text>
          <Text style={[T.body, { color: C.muted }]}>
            trend · last weigh-in {last.weight} kg on {fmtDay(last.day)}
            {w.weekly_rate_kg !== null ? ` · ${w.weekly_rate_kg > 0 ? '+' : ''}${w.weekly_rate_kg} kg/week` : ' · rate needs a week of weigh-ins'}
          </Text>
          <View style={{ marginTop: S.md }}>
            {recent.map((p) => (
              <View key={p.day} style={styles.wRow}>
                <Text style={[T.body, { flex: 1, color: C.muted }]}>{fmtDay(p.day)}</Text>
                <Text style={T.bodyStrong}>{p.weight} kg</Text>
                <Text style={[T.caption, { width: 92, textAlign: 'right' }]}>trend {p.trend}</Text>
              </View>
            ))}
          </View>
        </>
      )}

      <Card tone="quiet" style={{ marginTop: S.xl }}>
        <Text style={T.title}>Strength charts</Text>
        <Text style={[T.body, { color: C.muted, marginTop: 4 }]}>
          e1RM trends per lift and weekly sets per muscle appear after a few sessions logged here. Each session&apos;s summary already
          compares against last time.
        </Text>
      </Card>

      <SectionHeader title="Data & connections" />
      <Text style={[T.caption, { marginBottom: S.sm }]}>{msg || 'Sync runs on open and after each session.'}</Text>
      <View style={{ gap: S.sm }}>
        <Button
          kind="tonal"
          icon="sync"
          label="Sync now"
          onPress={async () => {
            try {
              const r = await syncWorkouts(db);
              setMsg(`Synced ${r.workouts} workouts · ${r.sets} sets · ${r.cardio ?? 0} cardio · photos ${r.photos} · ${r.meals ?? 'no'} meals`);
            } catch (e) {
              setMsg(`Offline: ${(e as Error).message}`);
            }
          }}
        />
        <Button
          kind="outline"
          icon="scale-bathroom"
          label="Copy openScale webhook URL"
          onPress={async () => {
            await Clipboard.setStringAsync(OPENSCALE_WEBHOOK);
            setMsg('Copied: paste in openScale sync → Webhook → URL');
          }}
        />
        <Button
          kind="outline"
          icon="key-outline"
          label="Copy openScale auth header"
          onPress={async () => {
            await Clipboard.setStringAsync(`Bearer ${apiToken()}`);
            setMsg('Copied: paste in openScale sync → Webhook → Authorization');
          }}
        />
        <Button kind="outline" icon="export-variant" label="Export log (JSON)" onPress={exportAll} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: S.lg, paddingBottom: S.xxl },
  wRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderBottomWidth: 1, borderBottomColor: C.lineSoft, gap: S.md },
});
