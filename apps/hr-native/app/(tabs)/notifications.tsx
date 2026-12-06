import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useLanguage } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/messages';
import { colors, radius, spacing } from '@/theme/tokens';

type PreviewUpdate = { id: number; title: TranslationKey; body: TranslationKey; read: boolean; icon: string };

const initialUpdates: PreviewUpdate[] = [
  { id: 1, title: 'previewUpdateOneTitle', body: 'previewUpdateOneBody', read: false, icon: '\u25c9' },
  { id: 2, title: 'previewUpdateTwoTitle', body: 'previewUpdateTwoBody', read: false, icon: '\u25a4' },
  { id: 3, title: 'previewUpdateThreeTitle', body: 'previewUpdateThreeBody', read: true, icon: '\u2726' },
];

export default function UpdatesScreen() {
  const { t, isRTL } = useLanguage();
  const [updates, setUpdates] = useState(initialUpdates);
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const unread = updates.filter(update => !update.read).length;

  function toggleRead(id: number) {
    setUpdates(current => current.map(update => update.id === id ? { ...update, read: !update.read } : update));
  }

  return (
    <Screen>
      <View style={styles.heading}>
        <Text style={[styles.kicker, { textAlign }]}>{t('notifications')}</Text>
        <Text style={[styles.title, { textAlign }]}>{t('updatesPreviewHeading')}</Text>
        <Text style={[styles.copy, { textAlign }]}>{t('updatesPreviewCopy')}</Text>
      </View>

      <View style={[styles.summary, row]}>
        <View style={styles.summaryIcon}><Text style={styles.summaryGlyph}>\u25c9</Text></View>
        <Text style={styles.summaryLabel}>{t('unreadLabel')}</Text>
        <Text style={[styles.summaryCount, { textAlign }]}>{unread}</Text>
      </View>

      <View style={[styles.previewNote, row]}>
        <View style={styles.previewDot} />
        <Text style={[styles.previewText, { textAlign }]}>{t('sampleDataNotice')}</Text>
      </View>

      {updates.map(update => (
        <Pressable
          key={update.id}
          accessibilityRole="button"
          accessibilityLabel={`${t(update.read ? 'unreadLabel' : 'readLabel')}: ${t(update.title)}`}
          accessibilityState={{ selected: !update.read }}
          onPress={() => toggleRead(update.id)}
          style={[styles.updateCard, row, update.read && styles.updateCardRead]}
        >
          <View style={[styles.updateIcon, update.read && styles.updateIconRead]}>
            <Text style={[styles.updateGlyph, update.read && styles.updateGlyphRead]}>{update.icon}</Text>
          </View>
          <View style={styles.updateBody}>
            <View style={[styles.updateTitleRow, row]}>
              <Text style={[styles.updateTitle, { textAlign }, update.read && styles.updateTitleRead]}>{t(update.title)}</Text>
              {!update.read && <View style={styles.unreadDot} />}
            </View>
            <Text style={[styles.updateCopy, { textAlign }]}>{t(update.body)}</Text>
            <Text style={[styles.readState, { textAlign }]}>{t(update.read ? 'readLabel' : 'unreadLabel')}</Text>
          </View>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: spacing.sm, paddingVertical: spacing.sm },
  kicker: { color: colors.brand, fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: colors.ink, fontSize: 25, fontWeight: '800', letterSpacing: -0.5 },
  copy: { color: colors.inkSecondary, fontSize: 12, lineHeight: 19 },
  summary: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.md },
  summaryIcon: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: 10, height: 36, justifyContent: 'center', width: 36 },
  summaryGlyph: { color: colors.brand, fontSize: 18 },
  summaryLabel: { color: colors.inkSecondary, flex: 1, fontSize: 11, fontWeight: '700' },
  summaryCount: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: radius.pill, color: colors.white, fontSize: 11, fontWeight: '800', height: 25, lineHeight: 25, overflow: 'hidden', textAlign: 'center', width: 25 },
  previewNote: { alignItems: 'center', backgroundColor: '#F5F7FC', borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  previewDot: { backgroundColor: colors.brand, borderRadius: radius.pill, height: 7, width: 7 },
  previewText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
  updateCard: { alignItems: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  updateCardRead: { backgroundColor: '#FAFBFD' },
  updateIcon: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: 11, height: 40, justifyContent: 'center', width: 40 },
  updateIconRead: { backgroundColor: '#F0F2F5' },
  updateGlyph: { color: colors.brand, fontSize: 18 },
  updateGlyphRead: { color: colors.inkMuted },
  updateBody: { flex: 1, gap: spacing.sm },
  updateTitleRow: { alignItems: 'center', gap: spacing.sm },
  updateTitle: { color: colors.ink, flex: 1, fontSize: 12, fontWeight: '800', lineHeight: 17 },
  updateTitleRead: { color: colors.inkSecondary },
  unreadDot: { backgroundColor: colors.brand, borderRadius: radius.pill, height: 7, width: 7 },
  updateCopy: { color: colors.inkSecondary, fontSize: 10, lineHeight: 16 },
  readState: { color: colors.inkMuted, fontSize: 9, fontWeight: '700' },
});
