import { Tabs } from 'expo-router';
import { View } from 'react-native';

import { useShares } from '@/store/shares';
import { Icon, type IconName } from '@/ui/kit';
import { C, F } from '@/ui/theme';

const tab = (title: string, icon: IconName) => ({
  title,
  tabBarIcon: ({ color, focused }: { color: unknown; focused: boolean }) => (
    <View style={{ width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? C.surface3 : 'transparent' }}>
      <Icon name={icon} size={24} color={String(color)} />
    </View>
  ),
});

export default function TabsLayout() {
  const waiting = useShares().length;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: C.bg },
        headerTintColor: C.text,
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: F.display, fontSize: 22 },
        tabBarStyle: { backgroundColor: C.surface, borderTopColor: C.lineSoft },
        tabBarActiveTintColor: C.text,
        tabBarInactiveTintColor: C.muted,
        tabBarLabelStyle: { fontFamily: F.semibold, fontSize: 12 },
        sceneStyle: { backgroundColor: C.bg },
      }}>
      <Tabs.Screen name="index" options={{ ...tab('Today', 'calendar-today'), headerTitle: 'bulk-os' }} />
      <Tabs.Screen name="train" options={tab('Train', 'weight-lifter')} />
      <Tabs.Screen name="food" options={{ ...tab('Food', 'food-apple-outline'), tabBarBadge: waiting || undefined, tabBarBadgeStyle: { backgroundColor: C.accent, color: C.accentInk } }} />
      <Tabs.Screen name="progress" options={tab('Progress', 'chart-line')} />
    </Tabs>
  );
}
