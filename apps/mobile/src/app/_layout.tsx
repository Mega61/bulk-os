import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';

import { DB_NAME, migrate } from '@/store/db';
import { Surfaces } from '@/surfaces/Surfaces';
import { C, F } from '@/ui/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, text: C.text, border: C.lineSoft, primary: C.accent },
};

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={migrate}>
      <ThemeProvider value={theme}>
        <Surfaces />
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: C.bg },
            headerTintColor: C.text,
            headerShadowVisible: false,
            headerTitleStyle: { fontFamily: F.display, fontSize: 20 },
            contentStyle: { backgroundColor: C.bg },
          }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="preview/[key]" options={{ title: 'Preview' }} />
          <Stack.Screen name="session/[key]" options={{ title: 'Session' }} />
          <Stack.Screen name="summary/[id]" options={{ title: 'Summary', headerBackVisible: false }} />
        </Stack>
      </ThemeProvider>
    </SQLiteProvider>
  );
}
