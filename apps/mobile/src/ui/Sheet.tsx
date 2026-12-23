import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from './kit';
import { C, S } from './theme';

/** Lets a sheet opened from another sheet take over that sheet's window instead of opening its own. */
type Host = { open: (close: () => void) => () => void };
const SheetHost = createContext<Host | null>(null);

type Props = {
  visible?: boolean;
  onClose: () => void;
  children: ReactNode;
  tall?: boolean;
  /** Always a window of its own. For sheets rendered inside a ScrollView, where there's no room to take over. */
  modal?: boolean;
};

/**
 * Bottom sheet shell (brand sheet, never a system dialog). Stays above the keyboard.
 *
 * On Android every Modal is a separate window, and one mounted together with its parent opens *behind* it,
 * where it can't be touched. So a sheet placed directly inside another sheet covers it in the same window.
 */
export function Sheet({ modal, ...p }: Props) {
  const host = useContext(SheetHost);
  return host && !modal ? <Layer {...p} host={host} /> : <Window {...p} />;
}

function Window({ visible = true, onClose, children, tall }: Props) {
  const [layers, setLayers] = useState<(() => void)[]>([]);
  const host = useMemo<Host>(
    () => ({
      open: (close) => {
        setLayers((l) => [...l, close]);
        return () => setLayers((l) => l.filter((x) => x !== close));
      },
    }),
    [],
  );
  // Back and a tap outside close what's on top.
  const back = layers.at(-1) ?? onClose;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={back} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.window}>
        {/* Behind the sheet, not around it: a pressable parent competes with the lists for every touch. */}
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={back} accessible={false} />
        <View style={[styles.sheet, (tall || layers.length > 0) && { height: '88%' }]}>
          <View style={styles.handle} />
          <SheetHost.Provider value={host}>{children}</SheetHost.Provider>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Layer({ visible = true, onClose, children, host }: Props & { host: Host }) {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => (visible ? host.open(() => latest.current()) : undefined), [host, visible]);
  if (!visible) return null;
  return (
    <View style={styles.layer}>
      <Pressable style={styles.back} onPress={onClose} accessibilityLabel="Back" android_ripple={{ color: C.lineSoft, borderless: true }}>
        <Icon name="arrow-left" size={24} />
      </Pressable>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  window: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: '#000000A6' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 40, maxHeight: '92%' },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
  layer: {
    ...StyleSheet.absoluteFill,
    zIndex: 1,
    backgroundColor: C.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: S.xl,
    paddingTop: S.sm,
    paddingBottom: 40,
  },
  back: { width: 48, height: 48, marginLeft: -S.md, alignItems: 'center', justifyContent: 'center' },
});
