import type { PropsWithChildren } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, spacing } from '@/theme/tokens';

type ScreenProps = PropsWithChildren<{ contentRightInset?: number }>;

export function Screen({ children, contentRightInset = 0 }: ScreenProps) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} style={styles.scroll}>
        <View style={[styles.inner, contentRightInset > 0 && { paddingRight: spacing.lg + contentRightInset }]}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.canvas, flex: 1 },
  scroll: { backgroundColor: colors.canvas, flex: 1 },
  content: { flexGrow: 1, paddingBottom: spacing.xxl },
  inner: { alignSelf: 'center', gap: spacing.lg, maxWidth: 680, padding: spacing.lg, width: '100%' },
});
