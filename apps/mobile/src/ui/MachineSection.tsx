import { Image } from 'expo-image';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { workingSets } from '@/domain/plan';
import { showKg, type Unit } from '@/domain/units';
import { lastPerformance } from '@/store/history';
import { addMachine, machinesFor, renameMachine } from '@/store/machines';
import { addPhoto, capturePhoto, deletePhoto, discardFile, movePhoto, photosFor, usePhotosVersion, type MachinePhoto } from '@/store/photos';

import { Button, Icon, useConfirm } from './kit';
import { Sheet } from './Sheet';
import { C, F, R, S, T } from './theme';

const label = (m: string) => m || 'Usual';

type Row = { name: string; photos: MachinePhoto[]; last: string };

async function loadRows(db: ReturnType<typeof useSQLiteContext>, exercise: string, unit: Unit): Promise<Row[]> {
  const photos = await photosFor(db, exercise);
  const rows: Row[] = [];
  for (const name of ['', ...(await machinesFor(db, exercise))]) {
    const sets = (await lastPerformance(db, exercise, undefined, name))?.sets ?? [];
    const best = sets.length ? workingSets(sets).reduce((b, s) => (s.weight_kg * s.reps > b.weight_kg * b.reps ? s : b)) : null;
    rows.push({ name, photos: photos.filter((p) => p.machine === name), last: best ? `${showKg(best.weight_kg, unit)} ${unit} × ${best.reps}` : '' });
  }
  return rows;
}

/** The gym's machines for one exercise: each with its picture and last load. Tap the one you're on. */
export function MachineSection({ exercise, value, unit, onChange }: { exercise: string; value: string; unit: Unit; onChange: (m: string) => void }) {
  const db = useSQLiteContext();
  const version = usePhotosVersion();
  const [rows, setRows] = useState<Row[]>([]);
  const [shot, setShot] = useState<{ uri: string; from: 'camera' | 'gallery' } | null>(null); // taken, not placed yet
  const [open, setOpen] = useState<{ name: string; at: number } | null>(null); // looking at a machine's photos
  const [adding, setAdding] = useState(false);
  const { sheet, confirm } = useConfirm();

  const load = useCallback(() => loadRows(db, exercise, unit).then(setRows), [db, exercise, unit]);
  useEffect(() => {
    load();
  }, [load, version]);

  const take = async (from: 'camera' | 'gallery') => {
    const uri = await capturePhoto(exercise, from);
    if (uri) setShot({ uri, from });
  };
  const place = async (machine: string) => {
    if (!shot) return;
    const { uri, from } = shot;
    setShot(null);
    await addPhoto(db, exercise, machine, uri);
    // Standing in front of it with the camera: that's the one in use.
    if (from === 'camera' && machine !== value) onChange(machine);
  };

  const viewing = open ? rows.find((r) => r.name === open.name) : undefined;
  const photo = viewing?.photos[Math.min(open?.at ?? 0, viewing.photos.length - 1)];

  return (
    <View style={{ marginTop: S.lg }}>
      <Text style={T.bodyStrong}>Machine</Text>
      <View style={{ gap: S.sm, marginTop: S.sm }}>
        {rows.map((r) => {
          const on = r.name === value;
          return (
            <Pressable
              key={r.name || 'usual'}
              style={[styles.row, on && { borderColor: C.text }]}
              onPress={() => onChange(r.name)}
              android_ripple={{ color: C.lineSoft }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={label(r.name)}>
              <Pressable onPress={() => setOpen({ name: r.name, at: 0 })} accessibilityLabel={`Photos of ${label(r.name)}`}>
                {r.photos[0] ? (
                  <Image source={{ uri: r.photos[0].uri }} style={styles.thumb} contentFit="cover" />
                ) : (
                  <View style={[styles.thumb, styles.none]}>
                    <Icon name="image-off-outline" color={C.faint} />
                  </View>
                )}
                {r.photos.length > 1 ? <Text style={styles.count}>{r.photos.length}</Text> : null}
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={T.bodyStrong} numberOfLines={2}>
                  {label(r.name)}
                </Text>
                {r.last ? <Text style={T.caption}>Last {r.last}</Text> : null}
              </View>
              <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} color={on ? C.text : C.faint} />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.actions}>
        <Button label="Photo" icon="camera-outline" kind="tonal" style={{ flex: 1 }} onPress={() => take('camera')} />
        <Button label="Gallery" icon="image-outline" kind="outline" style={{ flex: 1 }} onPress={() => take('gallery')} />
        <Button label="New" icon="plus" kind="outline" style={{ flex: 1 }} onPress={() => setAdding(true)} />
      </View>

      {shot ? (
        <Sheet
          modal
          onClose={() => {
            discardFile(shot.uri);
            setShot(null);
          }}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={T.title}>Which machine is this?</Text>
            <Image source={{ uri: shot.uri }} style={styles.big} contentFit="cover" />
            <MachineChoice exercise={exercise} rows={rows} value={value} onPick={place} />
          </ScrollView>
        </Sheet>
      ) : null}

      {adding ? (
        <Sheet modal onClose={() => setAdding(false)}>
          <Text style={T.title}>New machine</Text>
          <NameInput
            onSave={async (n) => {
              setAdding(false);
              const name = await addMachine(db, exercise, n);
              await load();
              if (name) onChange(name);
            }}
          />
        </Sheet>
      ) : null}

      {open && viewing ? (
        <Sheet modal onClose={() => setOpen(null)}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={T.title}>{label(viewing.name)}</Text>
            {photo ? (
              <>
                <Image source={{ uri: photo.uri }} style={styles.big} contentFit="cover" />
                {viewing.photos.length > 1 ? (
                  <ScrollView horizontal style={{ marginTop: S.sm }} contentContainerStyle={{ gap: S.sm }}>
                    {viewing.photos.map((p, i) => (
                      <Pressable key={p.id} onPress={() => setOpen({ ...open, at: i })} accessibilityLabel={`Photo ${i + 1}`}>
                        <Image source={{ uri: p.uri }} style={[styles.thumb, p.id === photo.id && { borderWidth: 2, borderColor: C.text }]} contentFit="cover" />
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
                <Text style={[T.bodyStrong, { marginTop: S.lg }]}>This photo is of another machine</Text>
                <MachineChoice
                  exercise={exercise}
                  rows={rows.filter((r) => r.name !== viewing.name)}
                  onPick={async (m) => {
                    await movePhoto(db, photo.id, m);
                    setOpen({ name: m, at: 0 });
                  }}
                />
                <Button
                  label="Delete photo"
                  kind="text"
                  icon="delete-outline"
                  style={{ marginTop: S.sm }}
                  onPress={() =>
                    confirm({ title: 'Delete this photo?', confirm: 'Delete photo', destructive: true, onConfirm: () => deletePhoto(db, photo.id) })
                  }
                />
              </>
            ) : (
              <Text style={[T.body, { color: C.muted, marginTop: S.sm }]}>No photo of this one yet.</Text>
            )}
            {viewing.name ? (
              <>
                <Text style={[T.bodyStrong, { marginTop: S.lg }]}>Rename</Text>
                <NameInput
                  initial={viewing.name}
                  onSave={async (n) => {
                    const to = await renameMachine(db, exercise, viewing.name, n);
                    await load();
                    setOpen({ name: to, at: 0 });
                    if (value === viewing.name) onChange(to);
                  }}
                />
              </>
            ) : null}
          </ScrollView>
          {sheet}
        </Sheet>
      ) : null}
    </View>
  );
}

/** Pick one of the machines, or name a new one. */
function MachineChoice({ exercise, rows, value, onPick }: { exercise: string; rows: Row[]; value?: string; onPick: (m: string) => void }) {
  const db = useSQLiteContext();
  const [adding, setAdding] = useState(false);
  return (
    <View style={{ gap: S.sm, marginTop: S.md }}>
      {rows.map((r) => (
        <Pressable key={r.name || 'usual'} style={styles.row} onPress={() => onPick(r.name)} android_ripple={{ color: C.lineSoft }}>
          {r.photos[0] ? <Image source={{ uri: r.photos[0].uri }} style={styles.thumbSm} contentFit="cover" /> : <View style={[styles.thumbSm, styles.none]} />}
          <Text style={[T.bodyStrong, { flex: 1 }]} numberOfLines={2}>
            {label(r.name)}
          </Text>
          {r.name === value ? <Text style={T.label}>In use</Text> : null}
          <Icon name="chevron-right" color={C.muted} />
        </Pressable>
      ))}
      {adding ? (
        <NameInput onSave={async (n) => onPick(await addMachine(db, exercise, n))} />
      ) : (
        <Button label="New machine" icon="plus" kind="outline" onPress={() => setAdding(true)} />
      )}
    </View>
  );
}

function NameInput({ initial = '', onSave }: { initial?: string; onSave: (n: string) => void }) {
  const [v, setV] = useState(initial);
  const ok = !!v.trim() && v.trim() !== initial;
  return (
    <View style={styles.name}>
      <TextInput
        style={styles.input}
        value={v}
        onChangeText={setV}
        autoFocus={!initial}
        maxLength={60}
        placeholder="e.g. Blue hack squat"
        placeholderTextColor={C.faint}
        onSubmitEditing={() => ok && onSave(v)}
      />
      <Button label="Save" disabled={!ok} onPress={() => onSave(v)} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: S.md, minHeight: 72, padding: S.sm, paddingRight: S.md, borderRadius: R.md, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.surface2 },
  thumb: { width: 72, height: 56, borderRadius: R.sm },
  thumbSm: { width: 56, height: 44, borderRadius: R.sm },
  none: { backgroundColor: C.surface3, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', right: 4, bottom: 4, paddingHorizontal: 6, borderRadius: 6, overflow: 'hidden', backgroundColor: '#000000B3', color: C.text, fontFamily: F.semibold, fontSize: 12 },
  actions: { flexDirection: 'row', gap: S.sm, marginTop: S.sm },
  big: { width: '100%', aspectRatio: 4 / 3, borderRadius: R.md, marginTop: S.md },
  name: { flexDirection: 'row', gap: S.sm, alignItems: 'center', marginTop: S.sm },
  input: { flex: 1, minHeight: 52, borderRadius: R.md, backgroundColor: C.surface2, color: C.text, paddingHorizontal: S.md, fontFamily: F.regular, fontSize: 16 },
});
