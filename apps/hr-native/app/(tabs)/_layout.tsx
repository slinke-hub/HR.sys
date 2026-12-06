import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { useLanguage } from '@/i18n/LanguageProvider';
import { colors } from '@/theme/tokens';

const tabGlyphs: Record<string, string> = { index: '\u2302', tasks: '\u2611', attendance: '\u23F1', requests: '\u25a4', notifications: '\u25C9' };

export default function TabLayout() {
  const { t } = useLanguage();
  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.inkMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', marginBottom: 3 },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, height: 64, paddingTop: 7 },
        tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 19 }}>{tabGlyphs[route.name]}</Text>,
      })}
    >
      <Tabs.Screen name="index" options={{ title: t('dashboard') }} />
      <Tabs.Screen name="tasks" options={{ title: t('tasks') }} />
      <Tabs.Screen name="attendance" options={{ title: t('attendance') }} />
      <Tabs.Screen name="requests" options={{ title: t('requests') }} />
      <Tabs.Screen name="notifications" options={{ title: t('notifications') }} />
    </Tabs>
  );
}
