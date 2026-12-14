import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';

import { DB_NAME, migrate } from '@/store/db';
import { Surfaces } from '@/surfaces/Surfaces';
import { C, F } from '@/ui/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, text: C.text, border: C.line, primary: C.accent },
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
            headerTitleStyle: { fontFamily: F.display, fontSize: 22 },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: C.bg },
          }}>
          <Stack.Screen name="index" options={{ title: 'bulk-os' }} />
          <Stack.Screen name="session/[key]" options={{ title: 'Session' }} />
        </Stack>
      </ThemeProvider>
    </SQLiteProvider>
  );
}
