import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useDocumentPreview } from '@/features/DocumentPreviewProvider';
import { filterPreviewDocuments, resolveDocumentsPreviewState, type DocumentFilter, type PreviewDocument } from '@/features/documentsPreview';
import { useLanguage } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/messages';
import { colors, radius, spacing } from '@/theme/tokens';

const filters: { value: DocumentFilter; label: TranslationKey }[] = [
  { value: 'all', label: 'documentsFilterAll' },
  { value: 'unread', label: 'unreadLabel' },
  { value: 'read', label: 'readLabel' },
];

const categoryLabels: Record<PreviewDocument['category'], TranslationKey> = {
  policy: 'documentsCategoryPolicy',
  handbook: 'documentsCategoryHandbook',
  safety: 'documentsCategorySafety',
};

export default function DocumentsScreen() {
  const router = useRouter();
  const { documents } = useDocumentPreview();
  const { t, isRTL, language } = useLanguage();
  const [filter, setFilter] = useState<DocumentFilter>('all');
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const filtered = filterPreviewDocuments(documents, filter);
  const state = resolveDocumentsPreviewState({ accessAllowed: true, loading: false, error: null, offline: true, documents: filtered });
  const formatDate = (date: string) => new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));

  return (
    <Screen>
      <View style={[styles.header, row]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => router.back()} style={styles.backButton}>
          <Text style={[styles.backGlyph, isRTL && styles.backGlyphRTL]}>{isRTL ? '\u203a' : '\u2039'}</Text>
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.kicker, { textAlign }]}>{t('documents')}</Text>
          <Text style={[styles.title, { textAlign }]}>{t('documentsTitle')}</Text>
          <Text style={[styles.intro, { textAlign }]}>{t('documentsIntro')}</Text>
        </View>
      </View>

      <Notice text={t('documentsPreviewNotice')} textAlign={textAlign} row={row} />
      <Notice text={t('documentsNotDownloaded')} textAlign={textAlign} row={row} tone="offline" />

      <View style={[styles.filters, row]}>
        {filters.map(item => (
          <Pressable
            key={item.value}
            accessibilityRole="button"
            accessibilityLabel={t(item.label)}
            accessibilityState={{ selected: filter === item.value }}
            onPress={() => setFilter(item.value)}
            style={[styles.filterButton, filter === item.value && styles.filterButtonSelected]}
          >
            <Text style={[styles.filterText, filter === item.value && styles.filterTextSelected]}>{t(item.label)}</Text>
          </Pressable>
        ))}
      </View>

      {state === 'loading' && <StateCard title={t('documentsLoading')} body="" textAlign={textAlign} loading />}
      {state === 'empty' && <StateCard title={t('documentsEmptyTitle')} body={t('documentsEmptyBody')} textAlign={textAlign} />}
      {state === 'error' && <StateCard title={t('documentsErrorTitle')} body={t('documentsErrorBody')} textAlign={textAlign} />}
      {state === 'forbidden' && <StateCard title={t('documentsForbiddenTitle')} body={t('documentsForbiddenBody')} textAlign={textAlign} />}
      {state === 'offline' && <Notice text={t('documentsOfflineNotice')} textAlign={textAlign} row={row} tone="offline" />}

      {(state === 'offline' || state === 'ready') && filtered.map(document => {
        const category = t(categoryLabels[document.category]);
        const readLabel = t(document.isRead ? 'readLabel' : 'unreadLabel');
        const availability = t(document.availability === 'available' ? 'documentsAvailabilityAvailable' : 'documentsAvailabilityUnavailable');
        const date = formatDate(document.publishedAt);
        return (
          <Pressable
            key={document.id}
            accessibilityRole="button"
            accessibilityLabel={`${t(document.titleKey)}, ${category}, ${date}, ${readLabel}, ${availability}`}
            accessibilityHint={t('documentOpenHint')}
            accessibilityState={{ selected: document.isRead }}
            onPress={() => router.push({ pathname: '/documents/[id]', params: { id: document.id } })}
            style={[styles.documentCard, row]}
          >
            <View style={styles.cardContent}>
              <Text style={[styles.documentTitle, { textAlign }]}>{t(document.titleKey)}</Text>
              <View style={[styles.metaRow, row]}>
                <Text style={[styles.metaText, { textAlign }]}>{category}</Text>
                <Text style={styles.metaDot}>\u00b7</Text>
                <Text style={[styles.metaText, { textAlign }]}>{date}</Text>
              </View>
              <View style={[styles.metaRow, row]}>
                <Text style={[styles.stateChip, document.isRead ? styles.readChip : styles.unreadChip]}>{readLabel}</Text>
                <Text style={[styles.stateChip, document.availability === 'available' ? styles.availableChip : styles.unavailableChip]}>{availability}</Text>
              </View>
            </View>
            <Text style={[styles.arrow, isRTL && styles.backGlyphRTL]}>{isRTL ? '\u2039' : '\u203a'}</Text>
          </Pressable>
        );
      })}
    </Screen>
  );
}

function Notice({ text, textAlign, row, tone = 'preview' }: { text: string; textAlign: 'left' | 'right'; row: { flexDirection: 'row' | 'row-reverse' }; tone?: 'preview' | 'offline' }) {
  return (
    <View style={[styles.notice, tone === 'offline' && styles.offlineNotice, row]}>
      <Text style={[styles.noticeMark, tone === 'offline' && styles.offlineMark]}>i</Text>
      <Text style={[styles.noticeText, { textAlign }]}>{text}</Text>
    </View>
  );
}

function StateCard({ title, body, textAlign, loading = false }: { title: string; body: string; textAlign: 'left' | 'right'; loading?: boolean }) {
  return (
    <View style={styles.stateCard}>
      {loading && <ActivityIndicator color={colors.brand} />}
      <Text style={[styles.stateTitle, { textAlign }]}>{title}</Text>
      {body !== '' && <Text style={[styles.stateBody, { textAlign }]}>{body}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.md },
  backButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, height: 36, justifyContent: 'center', width: 36 },
  backGlyph: { color: colors.brand, fontSize: 26, lineHeight: 30, marginTop: -2 },
  backGlyphRTL: { transform: [{ scaleX: -1 }] },
  headerCopy: { flex: 1, gap: spacing.xs },
  kicker: { color: colors.brand, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { color: colors.ink, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  intro: { color: colors.inkSecondary, fontSize: 11, lineHeight: 17 },
  notice: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  offlineNotice: { backgroundColor: colors.warningSoft, borderColor: '#F2DFBD', borderWidth: 1 },
  noticeMark: { color: colors.brandDeep, fontSize: 12, fontWeight: '900' },
  offlineMark: { color: colors.warning },
  noticeText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
  filters: { gap: spacing.sm },
  filterButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, flex: 1, justifyContent: 'center', minHeight: 38, paddingHorizontal: spacing.md },
  filterButtonSelected: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  filterText: { color: colors.inkSecondary, fontSize: 10, fontWeight: '700' },
  filterTextSelected: { color: colors.brandDeep },
  documentCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  cardContent: { flex: 1, gap: spacing.sm },
  documentTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  metaRow: { alignItems: 'center', gap: spacing.sm },
  metaText: { color: colors.inkMuted, fontSize: 10 },
  metaDot: { color: colors.inkMuted, fontSize: 12 },
  stateChip: { borderRadius: radius.pill, fontSize: 9, fontWeight: '700', overflow: 'hidden', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  readChip: { backgroundColor: colors.successSoft, color: colors.success },
  unreadChip: { backgroundColor: colors.brandSoft, color: colors.brandDeep },
  availableChip: { backgroundColor: '#F1F4F8', color: colors.inkSecondary },
  unavailableChip: { backgroundColor: colors.warningSoft, color: colors.warning },
  arrow: { color: colors.brand, fontSize: 22 },
  stateCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.lg },
  stateTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  stateBody: { color: colors.inkSecondary, fontSize: 11, lineHeight: 17 },
});
