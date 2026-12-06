import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { EnvironmentNotice } from '@/components/EnvironmentNotice';
import { Screen } from '@/components/Screen';
import { useAttendancePreview } from '@/features/AttendancePreviewProvider';
import { useTaskPreview } from '@/features/TaskPreviewProvider';
import { useLanguage } from '@/i18n/LanguageProvider';
import { colors, radius, spacing } from '@/theme/tokens';

const sampleTasks = [
  { title: 'previewTaskOne', due: 'dueToday', priority: 'priorityHigh', mark: '01' },
  { title: 'previewTaskTwo', due: 'dueTomorrow', priority: 'priorityNormal', mark: '02' },
] as const;

export default function DashboardScreen() {
  const { t, isRTL, language, toggleLanguage } = useLanguage();
  const { attendance, togglePunch } = useAttendancePreview();
  const { tasks } = useTaskPreview();
  const clockedIn = attendance.status === 'clocked-in';
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const localHour = Number(new Intl.DateTimeFormat('en-US', {
    hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Riyadh',
  }).format(new Date()));
  const greeting = localHour < 12 ? t('goodMorning') : localHour < 18 ? t('goodAfternoon') : t('goodEvening');
  const dateLabel = new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', {
    weekday: 'long', month: 'long', day: 'numeric', timeZone: 'Asia/Riyadh',
  }).format(new Date());

  return (
    <Screen>
      <View style={[styles.topbar, row]}>
        <View style={[styles.brandLockup, row]}>
          <View style={styles.logoMark}><Text style={styles.logoText}>HR</Text></View>
          <View>
            <Text style={[styles.brandName, { textAlign }]}>{t('appName')}</Text>
            <Text style={[styles.brandSubtitle, { textAlign }]}>{t('subtitle')}</Text>
          </View>
        </View>
        <View style={[styles.topbarActions, row]}>
          <Link href="/profile" asChild>
            <Pressable accessibilityRole="button" accessibilityLabel={t('profile')} style={styles.profileButton}>
              <Text style={styles.profileButtonText}>AK</Text>
            </Pressable>
          </Link>
          <Pressable accessibilityRole="button" accessibilityLabel={t('language')} onPress={toggleLanguage} style={styles.languageButton}>
            <Text style={styles.languageText}>{language === 'en' ? '\u0639\u0631\u0628\u064a' : 'EN'}</Text>
          </Pressable>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(clockedIn ? 'dashboardClockOut' : 'dashboardClockIn')}
        onPress={togglePunch}
        style={[styles.clockAction, row, clockedIn && styles.clockActionActive]}
      >
        <View style={[styles.clockIcon, clockedIn && styles.clockIconActive]}>
          <Text style={[styles.clockIconText, clockedIn && styles.clockIconTextActive]}>{clockedIn ? '\u25a0' : '\u25f7'}</Text>
        </View>
        <View style={styles.clockCopy}>
          <Text style={[styles.clockTitle, clockedIn && styles.clockTitleActive, { textAlign }]}>{t(clockedIn ? 'dashboardClockOut' : 'dashboardClockIn')}</Text>
          <Text style={[styles.clockSubtitle, clockedIn && styles.clockSubtitleActive, { textAlign }]}>{t(clockedIn ? 'dashboardClockedIn' : 'dashboardClockHint')}</Text>
        </View>
        <Text style={[styles.clockArrow, isRTL && styles.arrowRTL]}>{isRTL ? '\u2039' : '\u203a'}</Text>
      </Pressable>

      <View style={[styles.previewStrip, row]}>
        <View style={styles.previewDot} />
        <Text style={styles.previewStripText}>{t('samplePreview')}</Text>
        <Text style={[styles.previewDate, { textAlign }]}>{dateLabel}</Text>
      </View>

      <View style={styles.hero}>
        <View style={[styles.heroContent, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
          <Text style={styles.eyebrow}>{greeting}</Text>
          <Text style={[styles.title, { textAlign }]}>{t('dashboardHeadline')}</Text>
          <Text style={[styles.heroCopy, { textAlign }]}>{t('dashboardIntro')}</Text>
        </View>
        <View style={[styles.heroDecoration, isRTL && styles.heroDecorationRTL]} />
        <View style={[styles.heroDecorationSmall, isRTL && styles.heroDecorationSmallRTL]} />
      </View>

      <View style={[styles.sampleNotice, row]}>
        <Text style={styles.noticeMark}>i</Text>
        <Text style={[styles.sampleNoticeText, { textAlign }]}>{t('sampleDataNotice')}</Text>
      </View>

      <View style={[styles.sectionHeader, row]}>
        <Text style={[styles.sectionTitle, { textAlign }]}>{t('overview')}</Text>
      </View>
      <View style={[styles.metrics, row]}>
        <Link href={{ pathname: '/(tabs)/tasks', params: { filter: 'open' } }} asChild>
          <Pressable accessibilityRole="button" accessibilityLabel={t('openTasks')} style={styles.metricLink}>
            <MetricCard label={t('openTasks')} value={String(tasks.filter(task => task.status !== 'completed').length)} tone="blue" />
          </Pressable>
        </Link>
        <Link href={{ pathname: '/(tabs)/tasks', params: { filter: 'done' } }} asChild>
          <Pressable accessibilityRole="button" accessibilityLabel={t('completedTasks')} style={styles.metricLink}>
            <MetricCard label={t('completedTasks')} value={String(tasks.filter(task => task.status === 'completed').length)} tone="green" />
          </Pressable>
        </Link>
        <MetricCard label={t('updatesCount')} value="2" tone="amber" />
      </View>

      <View style={[styles.sectionHeader, row]}>
        <Text style={[styles.sectionTitle, { textAlign }]}>{t('quickLinks')}</Text>
      </View>
      <View style={[styles.quickLinks, row]}>
        <Link href="/(tabs)/tasks" asChild>
          <Pressable accessibilityRole="button" style={styles.quickLink}>
            <View style={[styles.quickIcon, { backgroundColor: colors.brandSoft }]}><Text style={styles.quickIconBlue}>\u2611</Text></View>
            <Text style={styles.quickLinkText}>{t('viewTasks')}</Text>
            <Text style={[styles.quickArrow, isRTL && styles.arrowRTL]}>{isRTL ? '\u2039' : '\u203a'}</Text>
          </Pressable>
        </Link>
        <Link href="/(tabs)/notifications" asChild>
          <Pressable accessibilityRole="button" style={styles.quickLink}>
            <View style={[styles.quickIcon, { backgroundColor: colors.successSoft }]}><Text style={styles.quickIconGreen}>\u25c9</Text></View>
            <Text style={styles.quickLinkText}>{t('viewUpdates')}</Text>
            <Text style={[styles.quickArrow, isRTL && styles.arrowRTL]}>{isRTL ? '\u2039' : '\u203a'}</Text>
          </Pressable>
        </Link>
      </View>

      <Link href="/documents/index" asChild>
        <Pressable accessibilityRole="button" accessibilityLabel={t('documents')} style={StyleSheet.flatten([styles.documentsLink, row])}>
          <View style={styles.documentsIcon}><Text style={styles.quickIconBlue}>{'\u25a4'}</Text></View>
          <View style={styles.myDayCopy}>
            <Text style={[styles.myDayTitle, { textAlign }]}>{t('documents')}</Text>
            <Text style={[styles.myDaySubtitle, { textAlign }]}>{t('documentsDescription')}</Text>
          </View>
          <Text style={[styles.quickArrow, isRTL && styles.arrowRTL]}>{isRTL ? '\u2039' : '\u203a'}</Text>
        </Pressable>
      </Link>

      <Link href="/my-day" asChild>
        <Pressable accessibilityRole="button" style={StyleSheet.flatten([styles.myDayLink, row])}>
          <View style={styles.myDayIcon}><Text style={styles.quickIconBlue}>◷</Text></View>
          <View style={styles.myDayCopy}>
            <Text style={[styles.myDayTitle, { textAlign }]}>{t('myDay')}</Text>
            <Text style={[styles.myDaySubtitle, { textAlign }]}>{t('myDayDescription')}</Text>
          </View>
          <Text style={[styles.quickArrow, isRTL && styles.arrowRTL]}>{isRTL ? '\u2039' : '\u203a'}</Text>
        </Pressable>
      </Link>

      <View style={[styles.sectionHeader, row]}>
        <Text style={[styles.sectionTitle, { textAlign }]}>{t('comingUp')}</Text>
        <Link href="/(tabs)/tasks" asChild>
          <Pressable accessibilityRole="button"><Text style={styles.seeAll}>{t('seeAll')}</Text></Pressable>
        </Link>
      </View>
      {sampleTasks.map(task => (
        <View key={task.mark} style={[styles.taskRow, row]}>
          <View style={styles.taskMark}><Text style={styles.taskMarkText}>{task.mark}</Text></View>
          <View style={styles.taskCopy}>
            <Text style={[styles.taskTitle, { textAlign }]}>{t(task.title)}</Text>
            <Text style={[styles.taskDue, { textAlign }]}>{t(task.due)}</Text>
          </View>
          <View style={[styles.priorityDot, { backgroundColor: task.priority === 'priorityHigh' ? colors.warning : colors.brand }]} />
        </View>
      ))}

      <EnvironmentNotice />
    </Screen>
  );
}

function MetricCard({ label, value, tone }: { label: string; value: string; tone: 'blue' | 'green' | 'amber' }) {
  const tint = tone === 'blue' ? colors.brand : tone === 'green' ? colors.success : colors.warning;
  const soft = tone === 'blue' ? colors.brandSoft : tone === 'green' ? colors.successSoft : colors.warningSoft;
  return (
    <View style={styles.metricCard}>
      <View style={[styles.metricIcon, { backgroundColor: soft }]}><View style={[styles.metricDot, { backgroundColor: tint }]} /></View>
      <Text style={[styles.metricValue, { color: tint }]}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  topbar: { alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.sm },
  topbarActions: { alignItems: 'center', gap: spacing.sm },
  brandLockup: { alignItems: 'center', gap: spacing.md },
  logoMark: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: 13, height: 42, justifyContent: 'center', width: 42 },
  logoText: { color: colors.white, fontSize: 15, fontWeight: '800', letterSpacing: -0.5 },
  brandName: { color: colors.ink, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  brandSubtitle: { color: colors.inkMuted, fontSize: 11, marginTop: 2 },
  languageButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, height: 40, justifyContent: 'center', minWidth: 46, paddingHorizontal: spacing.md },
  languageText: { color: colors.brandDeep, fontSize: 13, fontWeight: '700' },
  profileButton: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: radius.pill, height: 40, justifyContent: 'center', width: 40 },
  profileButtonText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  clockAction: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: radius.md, gap: spacing.md, minHeight: 68, paddingHorizontal: spacing.lg },
  clockActionActive: { backgroundColor: colors.warningSoft, borderColor: '#E8D7B9', borderWidth: 1 },
  clockIcon: { alignItems: 'center', backgroundColor: '#FFFFFF2A', borderRadius: 11, height: 38, justifyContent: 'center', width: 38 },
  clockIconActive: { backgroundColor: colors.white },
  clockIconText: { color: colors.white, fontSize: 19, fontWeight: '800' },
  clockIconTextActive: { color: colors.warning, fontSize: 15 },
  clockCopy: { flex: 1, gap: 3 },
  clockTitle: { color: colors.white, fontSize: 13, fontWeight: '800' },
  clockSubtitle: { color: '#E3E9F9', fontSize: 9, lineHeight: 13 },
  clockTitleActive: { color: colors.ink },
  clockSubtitleActive: { color: colors.inkSecondary },
  clockArrow: { color: '#FFFFFFD8', fontSize: 23, marginTop: -2 },
  previewStrip: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.pill, gap: spacing.sm, marginTop: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  previewDot: { backgroundColor: colors.brand, borderRadius: radius.pill, height: 7, width: 7 },
  previewStripText: { color: colors.brandDeep, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  previewDate: { color: colors.inkSecondary, flex: 1, fontSize: 10, fontWeight: '600' },
  hero: { backgroundColor: colors.ink, borderRadius: radius.lg, justifyContent: 'center', minHeight: 190, overflow: 'hidden', padding: spacing.xl, position: 'relative' },
  heroContent: { gap: spacing.sm, zIndex: 1 },
  eyebrow: { color: '#B8C8F8', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: colors.white, fontSize: 24, fontWeight: '800', letterSpacing: -0.6, lineHeight: 30, maxWidth: 280 },
  heroCopy: { color: '#D3DAE5', fontSize: 12, lineHeight: 19, maxWidth: 280 },
  heroDecoration: { borderColor: 'rgba(125, 153, 255, 0.22)', borderRadius: 100, borderWidth: 23, height: 170, position: 'absolute', right: -82, top: 60, width: 170 },
  heroDecorationRTL: { left: -82, right: undefined },
  heroDecorationSmall: { backgroundColor: 'rgba(125, 153, 255, 0.1)', borderRadius: 100, height: 92, position: 'absolute', right: -20, top: -35, width: 92 },
  heroDecorationSmallRTL: { left: -20, right: undefined },
  sampleNotice: { alignItems: 'center', backgroundColor: '#F5F7FC', borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.md },
  noticeMark: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.pill, color: colors.brandDeep, fontSize: 12, fontWeight: '800', height: 20, lineHeight: 20, textAlign: 'center', width: 20 },
  sampleNoticeText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
  sectionHeader: { alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  sectionTitle: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  seeAll: { color: colors.brand, fontSize: 11, fontWeight: '700' },
  metrics: { gap: spacing.sm },
  metricLink: { flex: 1 },
  metricCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, flex: 1, gap: 6, minHeight: 106, padding: spacing.md },
  metricIcon: { alignItems: 'center', borderRadius: 9, height: 24, justifyContent: 'center', width: 24 },
  metricDot: { borderRadius: radius.pill, height: 7, width: 7 },
  metricValue: { fontSize: 21, fontWeight: '800', letterSpacing: -0.4 },
  metricLabel: { color: colors.inkMuted, fontSize: 9, fontWeight: '600', lineHeight: 13 },
  quickLinks: { gap: spacing.sm },
  quickLink: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, flex: 1, flexDirection: 'row', gap: spacing.sm, minHeight: 58, paddingHorizontal: spacing.md },
  quickIcon: { alignItems: 'center', borderRadius: 9, height: 30, justifyContent: 'center', width: 30 },
  quickIconBlue: { color: colors.brand, fontSize: 17, fontWeight: '700' },
  quickIconGreen: { color: colors.success, fontSize: 16, fontWeight: '700' },
  quickLinkText: { color: colors.ink, flex: 1, fontSize: 10, fontWeight: '700' },
  myDayLink: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, minHeight: 68, paddingHorizontal: spacing.md },
  documentsLink: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, minHeight: 68, paddingHorizontal: spacing.md },
  documentsIcon: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: 10, height: 34, justifyContent: 'center', width: 34 },
  myDayIcon: { alignItems: 'center', backgroundColor: colors.warningSoft, borderRadius: 10, height: 34, justifyContent: 'center', width: 34 },
  myDayCopy: { flex: 1, gap: 3 },
  myDayTitle: { color: colors.ink, fontSize: 11, fontWeight: '800' },
  myDaySubtitle: { color: colors.inkMuted, fontSize: 9, lineHeight: 13 },
  quickArrow: { color: colors.inkMuted, fontSize: 20, marginTop: -2 },
  arrowRTL: { transform: [{ scaleX: -1 }] },
  taskRow: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.md },
  taskMark: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: 10, height: 36, justifyContent: 'center', width: 36 },
  taskMarkText: { color: colors.brandDeep, fontSize: 10, fontWeight: '800' },
  taskCopy: { flex: 1, gap: 4 },
  taskTitle: { color: colors.ink, fontSize: 11, fontWeight: '700' },
  taskDue: { color: colors.inkMuted, fontSize: 10 },
  priorityDot: { borderRadius: radius.pill, height: 8, width: 8 },
});
