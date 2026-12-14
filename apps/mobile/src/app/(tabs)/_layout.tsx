import { Tabs } from 'expo-router';

import { Icon, type IconName } from '@/ui/kit';
import { C, F } from '@/ui/theme';

const tab = (title: string, icon: IconName) => ({
  title,
  tabBarIcon: ({ color }: { color: unknown }) => <Icon name={icon} size={24} color={String(color)} />,
});

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: C.bg },
        headerTintColor: C.text,
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: F.display, fontSize: 22 },
        tabBarStyle: { backgroundColor: C.surface, borderTopColor: C.lineSoft },
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.muted,
        tabBarLabelStyle: { fontFamily: F.semibold, fontSize: 12 },
        sceneStyle: { backgroundColor: C.bg },
      }}>
      <Tabs.Screen name="index" options={{ ...tab('Today', 'calendar-today'), headerTitle: 'bulk-os' }} />
      <Tabs.Screen name="train" options={tab('Train', 'weight-lifter')} />
      <Tabs.Screen name="food" options={tab('Food', 'food-apple-outline')} />
      <Tabs.Screen name="progress" options={tab('Progress', 'chart-line')} />
    </Tabs>
  );
}
