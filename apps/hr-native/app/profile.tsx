import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { EnvironmentNotice } from '@/components/EnvironmentNotice';
import { Screen } from '@/components/Screen';
import { previewProfile, resolveProfilePreviewStatus } from '@/features/profilePreview';
import { useLanguage } from '@/i18n/LanguageProvider';
import { colors, radius, spacing } from '@/theme/tokens';

export default function ProfileScreen() {
  const router = useRouter();
  const { t, isRTL, language, toggleLanguage } = useLanguage();
  const status = resolveProfilePreviewStatus(true, 'offline');
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };

  return (
    <Screen contentRightInset={60}>
      <View style={[styles.header, row]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => router.back()} style={styles.backButton}>
          <Text style={[styles.backGlyph, isRTL && styles.backGlyphRTL]}>{isRTL ? '\u203a' : '\u2039'}</Text>
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.kicker, { textAlign }]}>{t('profile')}</Text>
          <Text style={[styles.title, { textAlign }]}>{t('profileTitle')}</Text>
          <Text style={[styles.intro, { textAlign }]}>{t('profileIntro')}</Text>
        </View>
      </View>

      {status === 'forbidden' && (
        <View style={styles.stateCard}>
          <Text style={[styles.stateTitle, { textAlign }]}>{t('profileForbiddenTitle')}</Text>
          <Text style={[styles.stateCopy, { textAlign }]}>{t('profileForbiddenBody')}</Text>
        </View>
      )}

      {status !== 'forbidden' && (
        <>
          <View style={[styles.previewBanner, row]}>
            <View style={styles.previewDot} />
            <Text style={[styles.previewText, { textAlign }]}>{t('profilePreviewNotice')}</Text>
          </View>

          <View style={styles.profileCard}>
            <View style={[styles.identity, row]}>
              <View style={styles.avatar}><Text style={styles.avatarText}>{previewProfile.initials}</Text></View>
              <View style={styles.identityCopy}>
                <Text style={[styles.name, { textAlign }]}>{previewProfile.displayName}</Text>
                <Text style={[styles.role, { textAlign }]}>{previewProfile.role}</Text>
                <Text style={[styles.department, { textAlign }]}>{previewProfile.department}</Text>
              </View>
            </View>
            <View style={styles.previewStatus}><Text style={styles.previewStatusText}>{t('profilePreviewStatus')}</Text></View>
          </View>

          <Text style={[styles.sectionTitle, { textAlign }]}>{t('profileDetails')}</Text>
          <View style={styles.detailsCard}>
            <ProfileRow label={t('employeeIdLabel')} value={previewProfile.employeeId} textAlign={textAlign} row={row} />
            <ProfileRow label={t('workEmailLabel')} value={previewProfile.email} textAlign={textAlign} row={row} />
            <ProfileRow label={t('departmentLabel')} value={previewProfile.department} textAlign={textAlign} row={row} />
          </View>

          <Text style={[styles.sectionTitle, { textAlign }]}>{t('profilePreferences')}</Text>
          <View style={styles.detailsCard}>
            <View style={[styles.preferenceRow, row]}>
              <View style={styles.preferenceCopy}>
                <Text style={[styles.preferenceLabel, { textAlign }]}>{t('language')}</Text>
                <Text style={[styles.preferenceValue, { textAlign }]}>{language === 'en' ? t('languageEnglish') : t('languageArabic')}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('language')} onPress={toggleLanguage} style={styles.preferenceButton}>
                <Text style={styles.preferenceButtonText}>{language === 'en' ? 'عربي' : 'EN'}</Text>
              </Pressable>
            </View>
          </View>

          <EnvironmentNotice />

          <View style={[styles.localNote, row]}>
            <Text style={styles.noteMark}>i</Text>
            <Text style={[styles.localNoteText, { textAlign }]}>{t('profileLocalNotice')}</Text>
          </View>
        </>
      )}
    </Screen>
  );
}

function ProfileRow({ label, value, textAlign, row }: { label: string; value: string; textAlign: 'left' | 'right'; row: { flexDirection: 'row' | 'row-reverse' } }) {
  return (
    <View style={[styles.detailRow, row]}>
      <Text style={[styles.detailLabel, { textAlign }]}>{label}</Text>
      <Text style={[styles.detailValue, { textAlign }]}>{value}</Text>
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
  title: { color: colors.ink, fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  intro: { color: colors.inkSecondary, fontSize: 11, lineHeight: 17 },
  previewBanner: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  previewDot: { backgroundColor: colors.brand, borderRadius: radius.pill, height: 7, width: 7 },
  previewText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
  profileCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  identity: { alignItems: 'center', gap: spacing.md },
  avatar: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: 28, height: 56, justifyContent: 'center', width: 56 },
  avatarText: { color: colors.white, fontSize: 18, fontWeight: '800' },
  identityCopy: { flex: 1, gap: 3 },
  name: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  role: { color: colors.inkSecondary, fontSize: 10, lineHeight: 15 },
  department: { color: colors.inkMuted, fontSize: 9 },
  previewStatus: { alignSelf: 'flex-start', backgroundColor: colors.successSoft, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  previewStatusText: { color: colors.success, fontSize: 9, fontWeight: '800' },
  sectionTitle: { color: colors.ink, fontSize: 15, fontWeight: '800', marginTop: spacing.sm },
  detailsCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  detailRow: { alignItems: 'flex-start', gap: spacing.md, justifyContent: 'space-between' },
  detailLabel: { color: colors.inkMuted, flex: 1, fontSize: 10 },
  detailValue: { color: colors.ink, flex: 1.5, fontSize: 11, fontWeight: '700' },
  preferenceRow: { alignItems: 'center', gap: spacing.md, justifyContent: 'space-between' },
  preferenceCopy: { flex: 1, gap: 3 },
  preferenceLabel: { color: colors.ink, fontSize: 11, fontWeight: '800' },
  preferenceValue: { color: colors.inkMuted, fontSize: 9 },
  preferenceButton: { backgroundColor: colors.brandSoft, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  preferenceButtonText: { color: colors.brandDeep, fontSize: 10, fontWeight: '800' },
  stateCard: { backgroundColor: colors.dangerSoft, borderColor: '#F2C9D0', borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.lg },
  stateTitle: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  stateCopy: { color: colors.inkSecondary, fontSize: 10, lineHeight: 15 },
  localNote: { alignItems: 'flex-start', backgroundColor: colors.warningSoft, borderColor: '#F2DFBD', borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.md },
  noteMark: { color: colors.warning, fontSize: 13, fontWeight: '900' },
  localNoteText: { color: colors.inkSecondary, flex: 1, fontSize: 9, lineHeight: 14 },
});
