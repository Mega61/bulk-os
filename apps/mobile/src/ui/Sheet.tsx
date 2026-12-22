import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';

import { C, S } from './theme';

/** Bottom sheet shell (brand sheet, never a system dialog). Stays above the keyboard. */
export function Sheet({ visible = true, onClose, children, tall }: { visible?: boolean; onClose: () => void; children: ReactNode; tall?: boolean }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={styles.scrim} onPress={onClose} accessible={false}>
          <Pressable style={[styles.sheet, tall && { height: '88%' }]} onPress={() => {}} accessible={false}>
            <View style={styles.handle} />
            {children}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000A6', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: S.xl, paddingTop: S.md, paddingBottom: 40, maxHeight: '92%' },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: S.lg },
});
