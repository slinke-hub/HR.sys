import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useDocumentPreview } from '@/features/DocumentPreviewProvider';
import { getPreviewDocument, resolveDocumentsPreviewState, type PreviewDocument } from '@/features/documentsPreview';
import { useLanguage } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/messages';
import { colors, radius, spacing } from '@/theme/tokens';

const categoryLabels: Record<PreviewDocument['category'], TranslationKey> = {
  policy: 'documentsCategoryPolicy',
  handbook: 'documentsCategoryHandbook',
  safety: 'documentsCategorySafety',
};

export default function DocumentDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const documentId = Array.isArray(id) ? id[0] : id;
  const { documents, setReadState } = useDocumentPreview();
  const { t, isRTL, language } = useLanguage();
  const document = getPreviewDocument(documents, documentId);
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const state = resolveDocumentsPreviewState({
    accessAllowed: true,
    loading: false,
    error: document ? null : new Error('Sample document not found'),
    offline: true,
    documents: document ? [document] : [],
  });

  useEffect(() => {
    if (document && document.availability === 'available' && !document.isRead) setReadState(document.id, true);
  }, [document, setReadState]);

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
          <Text style={[styles.kicker, { textAlign }]}>{t('documentDetail')}</Text>
          {document && <Text style={[styles.title, { textAlign }]}>{t(document.titleKey)}</Text>}
        </View>
      </View>

      <View style={[styles.notice, row]}>
        <Text style={styles.noticeMark}>i</Text>
        <Text style={[styles.noticeText, { textAlign }]}>{t('documentsPreviewNotice')}</Text>
      </View>
      <View style={[styles.offlineNotice, row]}>
        <Text style={[styles.noticeMark, styles.offlineMark]}>i</Text>
        <Text style={[styles.noticeText, { textAlign }]}>{t('documentsNotDownloaded')}</Text>
      </View>

      {state === 'loading' && <StateCard title={t('documentsLoading')} body="" textAlign={textAlign} />}
      {state === 'empty' && <StateCard title={t('documentsEmptyTitle')} body={t('documentsEmptyBody')} textAlign={textAlign} />}
      {state === 'error' && <StateCard title={t('documentsErrorTitle')} body={t('documentsErrorBody')} textAlign={textAlign} />}
      {state === 'forbidden' && <StateCard title={t('documentsForbiddenTitle')} body={t('documentsForbiddenBody')} textAlign={textAlign} />}

      {document && (state === 'offline' || state === 'ready') && (
        <>
          <View style={[styles.metaCard, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
            <Text style={[styles.category, { textAlign }]}>{t(categoryLabels[document.category])}</Text>
            <Text style={[styles.date, { textAlign }]}>{formatDate(document.publishedAt)}</Text>
            <Text style={[styles.availability, document.availability === 'available' ? styles.available : styles.unavailable]}>
              {t(document.availability === 'available' ? 'documentsAvailabilityAvailable' : 'documentsAvailabilityUnavailable')}
            </Text>
          </View>

          {document.availability === 'available' ? (
            <>
              <View style={styles.bodyCard}>
                <Text style={[styles.bodyText, { textAlign }]}>{t('documentsSampleSummary')}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(document.isRead ? 'documentMarkUnread' : 'documentMarkRead')}
                accessibilityState={{ selected: document.isRead }}
                onPress={() => setReadState(document.id, !document.isRead)}
                style={[styles.readButton, row]}
              >
                <Text style={styles.readButtonText}>{t(document.isRead ? 'documentMarkUnread' : 'documentMarkRead')}</Text>
              </Pressable>
            </>
          ) : (
            <StateCard title={t('documentsAvailabilityUnavailable')} body={t('documentUnavailableBody')} textAlign={textAlign} />
          )}
        </>
      )}
    </Screen>
  );
}

function StateCard({ title, body, textAlign }: { title: string; body: string; textAlign: 'left' | 'right' }) {
  return (
    <View style={styles.stateCard}>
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
  title: { color: colors.ink, fontSize: 20, fontWeight: '800' },
  notice: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  offlineNotice: { alignItems: 'center', backgroundColor: colors.warningSoft, borderColor: '#F2DFBD', borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', gap: spacing.sm, padding: spacing.md },
  noticeMark: { color: colors.brandDeep, fontSize: 12, fontWeight: '900' },
  offlineMark: { color: colors.warning },
  noticeText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
  metaCard: { alignItems: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.lg },
  category: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  date: { color: colors.inkMuted, fontSize: 10 },
  availability: { borderRadius: radius.pill, fontSize: 9, fontWeight: '700', overflow: 'hidden', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  available: { backgroundColor: colors.successSoft, color: colors.success },
  unavailable: { backgroundColor: colors.warningSoft, color: colors.warning },
  bodyCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, padding: spacing.lg },
  bodyText: { color: colors.inkSecondary, fontSize: 12, lineHeight: 19 },
  readButton: { alignItems: 'center', alignSelf: 'flex-start', backgroundColor: colors.brandSoft, borderRadius: radius.pill, minHeight: 42, justifyContent: 'center', paddingHorizontal: spacing.lg },
  readButtonText: { color: colors.brandDeep, fontSize: 11, fontWeight: '800' },
  stateCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.lg },
  stateTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  stateBody: { color: colors.inkSecondary, fontSize: 11, lineHeight: 17 },
});
