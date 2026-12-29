import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { addDays, parseTime } from '@/domain/food';
import { today } from '@/store/food';

import { fmtDayLong } from './format';
import { Icon } from './kit';
import { C, F, R, S, T } from './theme';

export const dayLabel = (day: string) => (day === today() ? 'Today' : day === addDays(today(), -1) ? 'Yesterday' : fmtDayLong(day));

/** ‹ Yesterday › */
export function DayStepper({ day, onChange, big }: { day: string; onChange: (day: string) => void; big?: boolean }) {
  const last = day >= today();
  return (
    <View style={styles.day}>
      <Pressable style={styles.btn} onPress={() => onChange(addDays(day, -1))} accessibilityLabel="Previous day" android_ripple={{ color: C.lineSoft, borderless: true }}>
        <Icon name="chevron-left" size={26} />
      </Pressable>
      <Pressable style={{ flex: 1, alignItems: 'center' }} onPress={() => onChange(today())} disabled={last} accessibilityHint="Back to today">
        <Text style={big ? T.title : T.bodyStrong} numberOfLines={1}>
          {dayLabel(day)}
        </Text>
      </Pressable>
      <Pressable style={styles.btn} onPress={() => onChange(addDays(day, 1))} disabled={last} accessibilityLabel="Next day" android_ripple={{ color: C.lineSoft, borderless: true }}>
        <Icon name="chevron-right" size={26} color={last ? C.faint : C.text} />
      </Pressable>
    </View>
  );
}

/** One editable time, saved when the typing ends. `onChange` returns false to refuse it. */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => Promise<boolean> }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <View style={{ flex: 1 }}>
      <Text style={T.caption}>{label}</Text>
      <TextInput
        style={[styles.time, styles.field, text !== null && !parseTime(text) && { color: C.warn }]}
        value={text ?? value}
        onChangeText={setText}
        onBlur={async () => {
          const t = text !== null ? parseTime(text) : null;
          if (t && t !== value) await onChange(t);
          setText(null);
        }}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        selectTextOnFocus
        accessibilityLabel={`${label} time`}
      />
    </View>
  );
}

/** When something happened: day and time of a "YYYY-MM-DDTHH:MM:SS" stamp, both editable. */
export function WhenRow({ value, onChange, highlight }: { value: string; onChange: (stamp: string) => void; highlight?: boolean }) {
  const day = value.slice(0, 10);
  const time = value.slice(11, 16);
  const [text, setText] = useState<string | null>(null); // what's being typed
  const bad = text !== null && !parseTime(text);
  return (
    <View style={[styles.row, highlight && { borderColor: C.warn }]}>
      <View style={{ flex: 1 }}>
        <DayStepper day={day} onChange={(d) => onChange(`${d}T${time}:00`)} />
      </View>
      <View style={styles.sep} />
      <TextInput
        style={[styles.time, bad && { color: C.warn }]}
        value={text ?? time}
        onChangeText={(v) => {
          setText(v);
          // Apply as soon as it's a full time, so tapping Save straight after typing keeps it.
          const t = v.replace(/\D/g, '').length >= 3 ? parseTime(v) : null;
          if (t) onChange(`${day}T${t}:00`);
        }}
        onEndEditing={() => {
          const t = text !== null ? parseTime(text) : null;
          if (t) onChange(`${day}T${t}:00`);
          setText(null);
        }}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        selectTextOnFocus
        accessibilityLabel="Time"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: R.md, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.surface2 },
  day: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  btn: { width: 48, height: 52, alignItems: 'center', justifyContent: 'center' },
  sep: { width: 1, height: 28, backgroundColor: C.line },
  field: { width: '100%', marginHorizontal: 0, marginTop: 4, borderRadius: R.md, backgroundColor: C.surface2 },
  time: { width: 92, minHeight: 52, textAlign: 'center', color: C.text, fontFamily: F.display, fontSize: 20, padding: 0, marginHorizontal: S.xs, fontVariant: ['tabular-nums'] },
});
