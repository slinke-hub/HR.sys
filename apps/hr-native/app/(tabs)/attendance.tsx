import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useLanguage } from '@/i18n/LanguageProvider';
import { useAttendancePreview } from '@/features/AttendancePreviewProvider';
import { colors, radius, spacing } from '@/theme/tokens';

type AttendanceLabel = 'notClockedIn' | 'clockedIn' | 'clockedOut';

export default function AttendanceScreen() {
  const { t, isRTL, language } = useLanguage();
  const { attendance, viewState, canChange, togglePunch, resetAttendance, retry } = useAttendancePreview();
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const statusKey: AttendanceLabel = attendance.status === 'clocked-in'
    ? 'clockedIn' : attendance.status === 'clocked-out' ? 'clockedOut' : 'notClockedIn';
  const active = attendance.status === 'clocked-in';
  const statusColor = active ? colors.success : attendance.status === 'clocked-out' ? colors.inkMuted : colors.warning;
  const statusSurface = active ? colors.successSoft : attendance.status === 'clocked-out' ? colors.canvas : colors.warningSoft;
  const today = new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', {
    weekday: 'long', month: 'long', day: 'numeric', timeZone: 'Asia/Riyadh',
  }).format(new Date());

  return (
    <Screen>
      <View style={styles.heading}>
        <Text style={[styles.kicker, { textAlign }]}>{t('attendance')}</Text>
        <Text style={[styles.title, { textAlign }]}>{t('attendanceHeading')}</Text>
        <Text style={[styles.copy, { textAlign }]}>{t('attendanceIntro')}</Text>
      </View>

      <View style={[styles.notice, row]}>
        <Text style={styles.noticeMark}>i</Text>
        <Text style={[styles.noticeText, { textAlign }]}>{t('attendancePreviewNotice')}</Text>
      </View>

      {viewState.status === 'loading' && (
        <View style={styles.stateCard} accessibilityRole="progressbar">
          <ActivityIndicator color={colors.brand} />
          <Text style={[styles.stateTitle, { textAlign }]}>{t('attendanceLoading')}</Text>
        </View>
      )}

      {viewState.status === 'forbidden' && (
        <View style={styles.stateCard} accessibilityRole="alert">
          <Text style={[styles.stateTitle, { textAlign }]}>{t('attendanceForbiddenTitle')}</Text>
          <Text style={[styles.stateCopy, { textAlign }]}>{t('attendanceForbiddenBody')}</Text>
        </View>
      )}

      {viewState.status === 'error' && (
        <View style={styles.stateCard} accessibilityRole="alert">
          <Text style={[styles.stateTitle, { textAlign }]}>{t('attendanceErrorTitle')}</Text>
          <Text style={[styles.stateCopy, { textAlign }]}>{t('attendanceErrorBody')}</Text>
          <Pressable accessibilityRole="button" onPress={retry} style={styles.retryButton}>
            <Text style={styles.retryText}>{t('attendanceRetry')}</Text>
          </Pressable>
        </View>
      )}

      {(viewState.status === 'empty' || viewState.status === 'ready') && viewState.offline && (
        <View style={[styles.offlineNotice, row]} accessibilityRole="alert">
          <Text style={styles.noticeMark}>!</Text>
          <Text style={[styles.noticeText, { textAlign }]}>{t('attendanceOfflineNotice')}</Text>
        </View>
      )}

      {viewState.status === 'empty' && (
        <View style={styles.stateCard}>
          <Text style={[styles.date, { textAlign }]}>{today}</Text>
          <Text style={[styles.stateTitle, { textAlign }]}>{t('attendanceEmptyTitle')}</Text>
          <Text style={[styles.stateCopy, { textAlign }]}>{t('attendanceEmptyBody')}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={!canChange}
            onPress={togglePunch}
            style={[styles.actionButton, styles.actionIn, !canChange && styles.actionDisabled]}
          >
            <Text style={styles.actionText}>{t('previewClockIn')}</Text>
          </Pressable>
        </View>
      )}

      {viewState.status === 'ready' && (
      <View style={styles.statusCard}>
        <View style={[styles.statusTop, row]}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.date, { textAlign }]}>{today}</Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: statusSurface }]}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]}>{t(statusKey)}</Text>
          </View>
        </View>

        <View style={[styles.times, row]}>
          <View style={styles.timeCell}>
            <Text style={[styles.timeCaption, { textAlign }]}>{t('clockInTime')}</Text>
            <Text style={[styles.timeValue, { textAlign }]}>{attendance.clockInTime ?? '—'}</Text>
          </View>
          <View style={styles.timeDivider} />
          <View style={styles.timeCell}>
            <Text style={[styles.timeCaption, { textAlign }]}>{t('clockOutTime')}</Text>
            <Text style={[styles.timeValue, { textAlign }]}>{attendance.clockOutTime ?? '—'}</Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!canChange}
          onPress={togglePunch}
          style={[styles.actionButton, active ? styles.actionOut : styles.actionIn, !canChange && styles.actionDisabled]}
        >
          <Text style={styles.actionText}>{t(active ? 'previewClockOut' : 'previewClockIn')}</Text>
        </Pressable>
        {attendance.status !== 'not-clocked-in' && (
          <Pressable accessibilityRole="button" onPress={resetAttendance} style={styles.resetButton}>
            <Text style={styles.resetText}>{t('resetAttendancePreview')}</Text>
          </Pressable>
        )}
      </View>
      )}

      <View style={[styles.localNote, row]}>
        <Text style={styles.localNoteMark}>✓</Text>
        <Text style={[styles.localNoteText, { textAlign }]}>{t('attendanceLocalOnly')}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: spacing.sm, paddingVertical: spacing.sm },
  kicker: { color: colors.brand, fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: colors.ink, fontSize: 25, fontWeight: '800', letterSpacing: -0.5 },
  copy: { color: colors.inkSecondary, fontSize: 12, lineHeight: 19 },
  notice: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  noticeMark: { backgroundColor: colors.surface, borderRadius: radius.pill, color: colors.brandDeep, fontSize: 12, fontWeight: '800', height: 20, lineHeight: 20, textAlign: 'center', width: 20 },
  noticeText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
  offlineNotice: { alignItems: 'center', backgroundColor: colors.warningSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  stateCard: { alignItems: 'stretch', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  stateTitle: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  stateCopy: { color: colors.inkSecondary, fontSize: 11, lineHeight: 17 },
  retryButton: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: radius.md, minHeight: 44, justifyContent: 'center', marginTop: spacing.sm },
  retryText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  statusCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, borderWidth: 1, gap: spacing.lg, padding: spacing.lg },
  statusTop: { alignItems: 'center', gap: spacing.sm },
  date: { color: colors.inkMuted, fontSize: 10 },
  statusBadge: { alignItems: 'center', borderRadius: radius.pill, flexDirection: 'row', gap: 6, paddingHorizontal: spacing.md, paddingVertical: 8 },
  statusDot: { borderRadius: radius.pill, height: 7, width: 7 },
  statusText: { fontSize: 9, fontWeight: '800' },
  times: { alignItems: 'stretch', backgroundColor: colors.canvas, borderRadius: radius.md, padding: spacing.md },
  timeCell: { flex: 1, gap: spacing.xs },
  timeCaption: { color: colors.inkMuted, fontSize: 9, fontWeight: '600' },
  timeValue: { color: colors.ink, fontSize: 20, fontWeight: '800' },
  timeDivider: { backgroundColor: colors.border, marginHorizontal: spacing.md, width: 1 },
  actionButton: { alignItems: 'center', borderRadius: radius.md, minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg },
  actionIn: { backgroundColor: colors.brand },
  actionOut: { backgroundColor: colors.warning },
  actionDisabled: { opacity: 0.5 },
  actionText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  resetButton: { alignSelf: 'center', padding: spacing.sm },
  resetText: { color: colors.inkMuted, fontSize: 10, fontWeight: '700' },
  localNote: { alignItems: 'center', backgroundColor: colors.successSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  localNoteMark: { color: colors.success, fontSize: 13, fontWeight: '900' },
  localNoteText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
});
