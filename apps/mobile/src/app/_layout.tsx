import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider, useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { DB_NAME, migrate } from '@/store/db';
import { initDistUnit } from '@/store/distUnit';
import { applyFixes } from '@/store/fixes';
import { currentPerson, initProfile, refreshProfile, useProfile } from '@/store/profile';
import { loadShares } from '@/store/shares';
import { Surfaces } from '@/surfaces/Surfaces';
import { C, F } from '@/ui/theme';
import { WhoAreYou } from '@/ui/WhoAreYou';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, text: C.text, border: C.lineSoft, primary: C.accent },
};

async function init(db: SQLiteDatabase) {
  await migrate(db);
  await initProfile(db);
  await initDistUnit(db);
  await loadShares(db);
  // A correction that fails must never keep the app from opening.
  await applyFixes(db, currentPerson()?.id ?? '').catch((e) => console.warn('fixes failed', e));
}

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={init}>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Root />
      </ThemeProvider>
    </SQLiteProvider>
  );
}

function Root() {
  const db = useSQLiteContext();
  const { person } = useProfile();

  // Pick up program / goal changes made on the server; the cached copy already rendered.
  useEffect(() => {
    if (person) refreshProfile(db).catch(() => {});
  }, [db, person]);

  if (!person) return <WhoAreYou />;
  return (
    <>
      <Surfaces />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.text,
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: F.display, fontSize: 20 },
          contentStyle: { backgroundColor: C.bg },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="add" options={{ title: 'Add food' }} />
        <Stack.Screen name="preview/[key]" options={{ title: 'Preview' }} />
        <Stack.Screen name="session/[key]" options={{ title: 'Session' }} />
        <Stack.Screen name="summary/[id]" options={{ title: 'Summary', headerBackVisible: false }} />
      </Stack>
    </>
  );
}
