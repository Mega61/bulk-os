import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { choosePerson, PEOPLE } from '@/store/profile';

import { Button } from './kit';
import { C, S, T } from './theme';

/** First launch on a phone: whose app is this. Asked once; the program comes from the server. */
export function WhoAreYou() {
  const db = useSQLiteContext();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await choosePerson(db, id);
    } catch {
      setError('Can’t reach the server. Turn Tailscale on and try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.page}>
      <Text style={T.headline}>Who’s training?</Text>
      <View style={{ gap: S.md, marginTop: S.xl }}>
        {PEOPLE.map((p) => (
          <Button key={p.id} label={busy === p.id ? '…' : p.name} size="lg" kind="tonal" disabled={!!busy} onPress={() => pick(p.id)} />
        ))}
      </View>
      {error ? <Text style={[T.body, { color: C.danger, marginTop: S.lg }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg, padding: S.xl, justifyContent: 'center' },
});
