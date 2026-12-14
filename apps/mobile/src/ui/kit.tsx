import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useState as useStateConfirm, type ComponentProps, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { C, F, R, S, T } from './theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Icon({ name, size = 22, color = C.text }: { name: IconName; size?: number; color?: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} />;
}

export function Card({
  children,
  onPress,
  tone = 'default',
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  tone?: 'default' | 'active' | 'quiet';
  style?: StyleProp<ViewStyle>;
}) {
  const s = [styles.card, tone === 'active' && styles.cardActive, tone === 'quiet' && styles.cardQuiet, style];
  if (!onPress) return <View style={s}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }]} android_ripple={{ color: C.lineSoft }}>
      {children}
    </Pressable>
  );
}

type ButtonKind = 'filled' | 'tonal' | 'outline' | 'text';

export function Button({
  label,
  onPress,
  kind = 'filled',
  icon,
  size = 'md',
  disabled,
  style,
}: {
  label: string;
  onPress?: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  size?: 'md' | 'lg';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const fg = kind === 'filled' ? C.accentInk : kind === 'text' ? C.muted : C.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      android_ripple={{ color: kind === 'filled' ? '#0000001A' : C.lineSoft }}
      style={({ pressed }) => [
        styles.btn,
        size === 'lg' && styles.btnLg,
        kind === 'filled' && { backgroundColor: C.accent },
        kind === 'tonal' && { backgroundColor: C.surface3 },
        kind === 'outline' && { borderWidth: 1, borderColor: C.line },
        kind === 'text' && { paddingHorizontal: S.sm, minHeight: 48 },
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.85 },
        style,
      ]}>
      {icon ? <Icon name={icon} size={size === 'lg' ? 24 : 20} color={fg} /> : null}
      <Text style={[styles.btnText, size === 'lg' && { fontSize: 20 }, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: C.text, borderColor: C.text }]}
      android_ripple={{ color: C.lineSoft }}>
      {icon ? <Icon name={icon} size={16} color={selected ? C.accentInk : C.muted} /> : null}
      <Text style={[T.label, { color: selected ? C.accentInk : C.text }]}>{label}</Text>
    </Pressable>
  );
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={T.title}>{title}</Text>
      {action}
    </View>
  );
}

export function ProgressBar({ value, total, color = C.accent }: { value: number; total: number; color?: string }) {
  const pct = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: color }]} />
    </View>
  );
}

/** The brand's tally: one stroke per set; done strokes solid, remaining outlined. */
export function Tally({ done, total, size = 'md' }: { done: number; total: number; size?: 'sm' | 'md' }) {
  const h = size === 'sm' ? 14 : 20;
  const w = size === 'sm' ? 4 : 5;
  return (
    <View style={{ flexDirection: 'row', gap: size === 'sm' ? 3 : 4, alignItems: 'center' }}>
      {Array.from({ length: Math.max(total, done) }).map((_, i) => (
        <View
          key={i}
          style={{
            width: w,
            height: h,
            borderRadius: 2,
            backgroundColor: i < done ? (i >= total ? C.accent : C.text) : 'transparent',
            borderWidth: i < done ? 0 : 1.5,
            borderColor: C.line,
          }}
        />
      ))}
    </View>
  );
}

export function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={T.title}>{value}</Text>
      <Text style={T.caption}>{label}</Text>
    </View>
  );
}

export function Stepper({
  label,
  value,
  onChange,
  onStep,
  keyboard,
  onLabelPress,
}: {
  onLabelPress?: () => void;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onStep: (d: 1 | -1) => void;
  keyboard: 'decimal-pad' | 'number-pad';
}) {
  return (
    <View style={styles.stepper}>
      <Pressable style={styles.stepBtn} onPress={() => onStep(-1)} android_ripple={{ color: C.lineSoft, borderless: true }} accessibilityLabel={`Less ${label}`}>
        <Icon name="minus" size={26} />
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <TextInput
          style={styles.stepInput}
          value={value}
          onChangeText={onChange}
          keyboardType={keyboard}
          selectTextOnFocus
          placeholder="–"
          placeholderTextColor={C.faint}
          accessibilityLabel={label}
        />
        {onLabelPress ? (
          <Pressable onPress={onLabelPress} hitSlop={{ top: 8, bottom: 12, left: 16, right: 16 }} style={styles.labelToggle} accessibilityLabel={`Unit ${label}, tap to switch`}>
            <Text style={[T.label, { color: C.text }]}>{label}</Text>
            <Icon name="swap-horizontal" size={14} color={C.muted} />
          </Pressable>
        ) : (
          <Text style={T.caption}>{label}</Text>
        )}
      </View>
      <Pressable style={styles.stepBtn} onPress={() => onStep(1)} android_ripple={{ color: C.lineSoft, borderless: true }} accessibilityLabel={`More ${label}`}>
        <Icon name="plus" size={26} />
      </Pressable>
    </View>
  );
}

export function RirPicker({ value, onChange, target, compact }: { value: number | null; onChange: (v: number | null) => void; target?: string; compact?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      {compact ? null : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={T.label}>Reps left in the tank</Text>
          {target ? <Text style={T.label}>target {target}</Text> : null}
        </View>
      )}
      <View style={styles.rirRow}>
        {compact ? (
          <View style={styles.rirLabel}>
            <Text style={T.label}>RIR</Text>
          </View>
        ) : null}
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            onPress={() => onChange(value === n ? null : n)}
            style={[styles.rirSeg, n === 0 && styles.rirFirst, n === 5 && styles.rirLast, value === n && styles.rirOn]}
            accessibilityLabel={`RIR ${n}`}>
            <Text style={[T.bodyStrong, { fontFamily: F.display, fontSize: 18 }, value === n && { color: C.accentInk }]}>
              {n === 5 ? '5+' : n}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.surface, borderRadius: R.lg, padding: S.lg, borderWidth: 1, borderColor: C.lineSoft },
  cardActive: { borderColor: C.text, borderWidth: 1, backgroundColor: C.surface },
  cardQuiet: { backgroundColor: 'transparent', borderColor: C.lineSoft },
  btn: {
    minHeight: 52,
    borderRadius: R.md,
    paddingHorizontal: S.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: S.sm,
  },
  btnLg: { minHeight: 64, borderRadius: R.lg },
  btnText: { fontFamily: F.display, fontSize: 17, letterSpacing: 0.2 },
  chip: {
    minHeight: 48,
    paddingHorizontal: S.md,
    borderRadius: R.sm,
    borderWidth: 1,
    borderColor: C.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: S.xl, marginBottom: S.sm },
  track: { height: 6, borderRadius: 3, backgroundColor: C.surface3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface2, borderRadius: R.md, minHeight: 72 },
  stepBtn: { width: 56, height: 72, alignItems: 'center', justifyContent: 'center' },
  labelToggle: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, borderRadius: 6, backgroundColor: C.surface3 },
  stepInput: { color: C.text, fontSize: 30, fontFamily: F.display, textAlign: 'center', minWidth: 64, padding: 0, fontVariant: ['tabular-nums'] },
  rirRow: { flexDirection: 'row', gap: 2 },
  rirSeg: { flex: 1, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surface2 },
  rirFirst: { borderTopLeftRadius: R.md, borderBottomLeftRadius: R.md },
  rirLast: { borderTopRightRadius: R.md, borderBottomRightRadius: R.md },
  rirOn: { backgroundColor: C.text },
  rirLabel: { width: 44, justifyContent: 'center' },
});

// ---------- Confirm sheet (replaces the light system Alert) ----------

type ConfirmOpts = { title: string; body?: string; confirm: string; cancel?: string; destructive?: boolean; onConfirm: () => void };

export function useConfirm() {
  const [opts, setOpts] = useStateConfirm<ConfirmOpts | null>(null);
  const close = () => setOpts(null);
  const sheet = (
    <Modal visible={!!opts} transparent animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={sheetStyles.scrim} onPress={close}>
        <Pressable style={sheetStyles.sheet} onPress={() => {}}>
          <View style={sheetStyles.handle} />
          <Text style={T.title}>{opts?.title}</Text>
          {opts?.body ? <Text style={[T.body, { color: C.muted, marginTop: S.sm }]}>{opts.body}</Text> : null}
          <View style={{ gap: S.sm, marginTop: S.xl }}>
            <Button
              label={opts?.confirm ?? 'OK'}
              size="lg"
              style={opts?.destructive ? { backgroundColor: C.danger } : undefined}
              onPress={() => {
                const fn = opts?.onConfirm;
                close();
                fn?.();
              }}
            />
            <Button label={opts?.cancel ?? 'Cancel'} kind="outline" size="lg" onPress={close} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
  return { sheet, confirm: (o: ConfirmOpts) => setOpts(o) };
}

const sheetStyles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000A6', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 48 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
});

/** kg | lb segmented switch: the same control in the preview and the logger. */
export function UnitSwitch({ value, onChange }: { value: 'kg' | 'lb'; onChange: (u: 'kg' | 'lb') => void }) {
  return (
    <View style={unitStyles.seg}>
      {(['kg', 'lb'] as const).map((u) => (
        <Pressable key={u} onPress={() => onChange(u)} style={[unitStyles.btn, value === u && unitStyles.on]} accessibilityLabel={`Weight in ${u}`} accessibilityState={{ selected: value === u }}>
          <Text style={[T.bodyStrong, value === u && { color: C.accentInk }]}>{u}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const unitStyles = StyleSheet.create({
  seg: { flexDirection: 'row', backgroundColor: C.surface2, borderRadius: R.sm, padding: 2 },
  btn: { minWidth: 52, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  on: { backgroundColor: C.text },
});
