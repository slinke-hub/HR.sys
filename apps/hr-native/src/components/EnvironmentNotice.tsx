import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { resolveRuntimeEnvironment, type RuntimeMode } from '@/config/runtimeEnvironment';
import { useLanguage } from '@/i18n/LanguageProvider';
import { colors, radius, spacing } from '@/theme/tokens';

const environmentConfig = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
  anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
};

export function EnvironmentNotice() {
  const { t, isRTL } = useLanguage();
  const [selected, setSelected] = useState<RuntimeMode | null>(null);
  const result = selected
    ? resolveRuntimeEnvironment({ ...environmentConfig, mode: selected })
    : null;
  const label = (mode: RuntimeMode) => mode === 'development'
    ? t('environmentDevelopment')
    : t('environmentStaging');

  return (
    <View style={styles.card}>
      <View style={[styles.heading, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
        <View style={[styles.indicator, { backgroundColor: result?.ready ? colors.success : colors.warning }]} />
        <View style={styles.copy}>
          <Text style={[styles.title, { textAlign: isRTL ? 'right' : 'left' }]}>
            {result?.ready ? t('environmentReady') : t('environmentTitle')}
          </Text>
          <Text style={[styles.description, { textAlign: isRTL ? 'right' : 'left' }]}>
            {result?.ready ? t('noBackendConnection') : t('environmentDescription')}
          </Text>
        </View>
      </View>
      <View style={[styles.options, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
        {(['development', 'staging'] as const).map(mode => (
          <Pressable
            key={mode}
            accessibilityRole="button"
            accessibilityState={{ selected: selected === mode }}
            onPress={() => setSelected(mode)}
            style={[styles.option, selected === mode && styles.optionSelected]}
          >
            <Text style={[styles.optionText, selected === mode && styles.optionTextSelected]}>
              {label(mode)}
            </Text>
          </Pressable>
        ))}
      </View>
      {selected && !result?.ready && (
        <Text style={[styles.missing, { textAlign: isRTL ? 'right' : 'left' }]}>
          {t('environmentDescription')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.warningSoft, borderColor: '#F2DFBD', borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  heading: { alignItems: 'flex-start', gap: spacing.md },
  indicator: { borderRadius: radius.pill, height: 9, marginTop: 5, width: 9 },
  copy: { flex: 1, gap: spacing.xs },
  title: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  description: { color: colors.inkSecondary, fontSize: 12, lineHeight: 18 },
  options: { gap: spacing.sm },
  option: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  optionSelected: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  optionText: { color: colors.inkSecondary, fontSize: 11, fontWeight: '700' },
  optionTextSelected: { color: colors.brandDeep },
  missing: { color: colors.warning, fontSize: 11, lineHeight: 16 },
});
