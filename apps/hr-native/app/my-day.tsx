import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useTaskPreview } from '@/features/TaskPreviewProvider';
import {
  blockedReasonCategories,
  previewWorkActions,
  waitingReasonCategories,
  type PreviewTask,
  type PreviewWorkAction,
  type PreviewWorkStatus,
  type WorkReasonCategory,
} from '@/features/taskPreview';
import { useLanguage } from '@/i18n/LanguageProvider';
import { colors, radius, spacing } from '@/theme/tokens';

type WorkStateAction = 'waiting' | 'blocked';
const statusKeys: Record<PreviewWorkStatus, 'readyToStart' | 'inProgress' | 'waitingOn' | 'blockedStatus' | 'completedStatus'> = {
  ready: 'readyToStart',
  inProgress: 'inProgress',
  waiting: 'waitingOn',
  blocked: 'blockedStatus',
  completed: 'completedStatus',
};

const categoryKeys: Record<WorkReasonCategory, 'reasonClient' | 'reasonSupplier' | 'reasonManagement' | 'reasonApproval' | 'reasonDesign' | 'reasonProduction' | 'reasonAnotherEmployee' | 'reasonMissingInformation' | 'reasonTechnicalProblem' | 'reasonOther'> = {
  CLIENT: 'reasonClient',
  SUPPLIER: 'reasonSupplier',
  MANAGEMENT: 'reasonManagement',
  APPROVAL: 'reasonApproval',
  DESIGN: 'reasonDesign',
  PRODUCTION: 'reasonProduction',
  ANOTHER_EMPLOYEE: 'reasonAnotherEmployee',
  MISSING_INFORMATION: 'reasonMissingInformation',
  TECHNICAL_PROBLEM: 'reasonTechnicalProblem',
  OTHER: 'reasonOther',
};

export default function MyDayScreen() {
  const router = useRouter();
  const { t, isRTL } = useLanguage();
  const { tasks: work, setTaskStatus, setTaskWorkState } = useTaskPreview();
  const [pending, setPending] = useState<{ task: PreviewTask; status: WorkStateAction } | null>(null);
  const [reason, setReason] = useState<WorkReasonCategory>('OTHER');
  const [note, setNote] = useState('');
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const todayWork = work.filter(item => item.due === 'dueToday');
  const completedCount = todayWork.filter(item => item.status === 'completed').length;
  const progress = `${todayWork.length ? Math.round(completedCount / todayWork.length * 100) : 0}%` as `${number}%`;

  function act(item: PreviewTask, action: PreviewWorkAction) {
    if (action === 'waiting' || action === 'blocked') {
      setReason(action === 'waiting' ? 'CLIENT' : 'OTHER');
      setNote('');
      setPending({ task: item, status: action });
      return;
    }
    if (action === 'start' || action === 'resume') setTaskStatus(item.id, 'inProgress');
    if (action === 'complete') setTaskStatus(item.id, 'completed');
  }

  function saveWorkState() {
    if (!pending) return;
    setTaskWorkState(pending.task.id, pending.status, reason, note);
    setPending(null);
  }

  function actionLabel(action: PreviewWorkAction) {
    if (action === 'start') return t('startTask');
    if (action === 'resume') return t('resumeTask');
    if (action === 'waiting') return t('markWaiting');
    if (action === 'blocked') return t('markBlocked');
    return t('finishTask');
  }

  return (
    <Screen>
      <View style={[styles.header, row]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => router.back()} style={styles.backButton}>
          <Text style={[styles.backGlyph, isRTL && styles.backGlyphRTL]}>{isRTL ? '\u203a' : '\u2039'}</Text>
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.kicker, { textAlign }]}>{t('focusMode')}</Text>
          <Text style={[styles.title, { textAlign }]}>{t('myDayTitle')}</Text>
          <Text style={[styles.intro, { textAlign }]}>{t('myDayIntro')}</Text>
        </View>
      </View>

      <View style={[styles.previewBanner, row]}>
        <View style={styles.previewDot} />
        <Text style={[styles.previewText, { textAlign }]}>{t('sampleDataNotice')}</Text>
      </View>

      <View style={styles.progressCard}>
        <View style={[styles.progressHeader, row]}>
          <Text style={[styles.progressTitle, { textAlign }]}>{t('myDayProgress')}</Text>
          <Text style={styles.progressCount}>{completedCount}/{todayWork.length}</Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: progress }]} />
        </View>
      </View>

      <Text style={[styles.sectionTitle, { textAlign }]}>{t('comingUp')}</Text>
      {work.map(item => {
        const actions = previewWorkActions(item.status);
        const primaryAction = actions[0];
        const secondaryActions = actions.slice(1);
        const reasonLabel = item.workReason ? t(categoryKeys[item.workReason]) : null;
        return (
          <View key={item.id} style={[styles.taskCard, row, item.status === 'completed' && styles.taskCardDone]}>
            <View style={[styles.statusMark, { backgroundColor: item.status === 'completed' ? colors.successSoft : item.status === 'waiting' ? colors.warningSoft : item.status === 'blocked' ? '#FCE8E8' : colors.brandSoft }]}>
              <Text style={[styles.statusGlyph, { color: item.status === 'completed' ? colors.success : item.status === 'waiting' ? colors.warning : item.status === 'blocked' ? colors.danger : colors.brand }]}>
                {item.status === 'completed' ? '\u2713' : item.status === 'inProgress' ? '\u25cf' : item.status === 'waiting' ? '\u2026' : item.status === 'blocked' ? '!' : '\u25cb'}
              </Text>
            </View>
            <View style={styles.taskBody}>
              <Text style={[styles.taskTitle, { textAlign }, item.status === 'completed' && styles.taskTitleDone]}>{t(item.title)}</Text>
              <View style={[styles.taskMeta, row]}>
                <Text style={styles.taskDue}>{t(item.due)}</Text>
                <View style={[styles.priorityDot, { backgroundColor: item.priority === 'priorityHigh' ? colors.warning : colors.brand }]} />
                <Text style={styles.taskPriority}>{t(item.priority)}</Text>
              </View>
              {reasonLabel && <Text style={[styles.workReason, { textAlign }]}>{reasonLabel}{item.workNote ? ` · ${item.workNote}` : ''}</Text>}
              <View style={[styles.statusRow, row]}>
                <Text style={[styles.statusLabel, { textAlign }]}>{t(statusKeys[item.status])}</Text>
                {primaryAction && <Pressable accessibilityRole="button" onPress={() => act(item, primaryAction)} style={styles.actionButton}>
                  <Text style={styles.actionText}>{actionLabel(primaryAction)}</Text>
                </Pressable>}
              </View>
              {secondaryActions.length > 0 && (
                <View style={[styles.secondaryActions, row]}>
                  {secondaryActions.map(action => <Pressable key={action} accessibilityRole="button" onPress={() => act(item, action)} style={[styles.secondaryButton, action === 'blocked' && styles.blockedButton, action === 'complete' && styles.completeButton]}>
                    <Text style={[styles.secondaryText, action === 'blocked' && styles.blockedText, action === 'complete' && styles.completeText]}>{actionLabel(action)}</Text>
                  </Pressable>)}
                </View>
              )}
            </View>
          </View>
        );
      })}

      <View style={[styles.localNote, row]}>
        <Text style={styles.noteMark}>i</Text>
        <Text style={[styles.localNoteText, { textAlign }]}>{t('localStatusNotice')}</Text>
      </View>

      <Modal animationType="slide" transparent visible={pending !== null} onRequestClose={() => setPending(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, { textAlign }]}>{pending?.status === 'waiting' ? t('markWaiting') : t('markBlocked')}</Text>
            <Text style={[styles.modalLabel, { textAlign }]}>{t('workStateReason')}</Text>
            <ScrollView contentContainerStyle={styles.reasonList}>
              {(pending?.status === 'waiting' ? waitingReasonCategories : blockedReasonCategories).map(category => (
                <Pressable key={category} accessibilityRole="button" accessibilityState={{ selected: reason === category }} onPress={() => setReason(category)} style={[styles.reasonOption, row, reason === category && styles.reasonSelected]}>
                  <Text style={[styles.reasonText, { textAlign }]}>{t(categoryKeys[category])}</Text>
                  {reason === category && <Text style={styles.selectedMark}>\u2713</Text>}
                </Pressable>
              ))}
            </ScrollView>
            <Text style={[styles.modalLabel, { textAlign }]}>{t('workStateNote')}</Text>
            <TextInput value={note} onChangeText={setNote} multiline maxLength={240} textAlign={textAlign} style={styles.noteInput} />
            <View style={[styles.modalActions, row]}>
              <Pressable accessibilityRole="button" onPress={() => setPending(null)} style={styles.cancelButton}><Text style={styles.cancelText}>{t('cancel')}</Text></Pressable>
              <Pressable accessibilityRole="button" onPress={saveWorkState} style={styles.saveButton}><Text style={styles.saveText}>{t('saveLocalWorkState')}</Text></Pressable>
            </View>
            <Text style={[styles.modalNotice, { textAlign }]}>{t('localStatusNotice')}</Text>
          </View>
        </View>
      </Modal>
    </Screen>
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
  progressCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  progressHeader: { alignItems: 'center', justifyContent: 'space-between' },
  progressTitle: { color: colors.ink, flex: 1, fontSize: 12, fontWeight: '800' },
  progressCount: { color: colors.brand, fontSize: 12, fontWeight: '800' },
  progressTrack: { backgroundColor: colors.brandSoft, borderRadius: radius.pill, height: 8, overflow: 'hidden' },
  progressFill: { backgroundColor: colors.brand, borderRadius: radius.pill, height: 8 },
  sectionTitle: { color: colors.ink, fontSize: 15, fontWeight: '800', marginTop: spacing.sm },
  taskCard: { alignItems: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.md },
  taskCardDone: { backgroundColor: '#FAFBFD' },
  statusMark: { alignItems: 'center', borderRadius: 11, height: 38, justifyContent: 'center', width: 38 },
  statusGlyph: { fontSize: 17, fontWeight: '800' },
  taskBody: { flex: 1, gap: spacing.sm },
  taskTitle: { color: colors.ink, fontSize: 11, fontWeight: '800', lineHeight: 16 },
  taskTitleDone: { color: colors.inkMuted, textDecorationLine: 'line-through' },
  taskMeta: { alignItems: 'center', gap: 6 },
  taskDue: { color: colors.inkMuted, fontSize: 9 },
  priorityDot: { borderRadius: radius.pill, height: 6, width: 6 },
  taskPriority: { color: colors.inkMuted, fontSize: 9 },
  workReason: { color: colors.inkMuted, fontSize: 9, lineHeight: 14 },
  statusRow: { alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  statusLabel: { color: colors.inkSecondary, flex: 1, fontSize: 9, fontWeight: '700' },
  actionButton: { backgroundColor: colors.brandSoft, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  actionText: { color: colors.brandDeep, fontSize: 9, fontWeight: '800' },
  secondaryActions: { flexWrap: 'wrap', gap: spacing.sm },
  secondaryButton: { backgroundColor: colors.warningSoft, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  secondaryText: { color: colors.warning, fontSize: 9, fontWeight: '700' },
  blockedButton: { backgroundColor: '#FCE8E8' },
  blockedText: { color: colors.danger },
  completeButton: { backgroundColor: colors.successSoft },
  completeText: { color: colors.success },
  localNote: { alignItems: 'flex-start', backgroundColor: colors.warningSoft, borderColor: '#F2DFBD', borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.md },
  noteMark: { color: colors.warning, fontSize: 13, fontWeight: '900' },
  localNoteText: { color: colors.inkSecondary, flex: 1, fontSize: 9, lineHeight: 14 },
  modalBackdrop: { backgroundColor: '#0008', flex: 1, justifyContent: 'flex-end' },
  modalCard: { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, gap: spacing.md, maxHeight: '88%', padding: spacing.lg },
  modalTitle: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  modalLabel: { color: colors.inkSecondary, fontSize: 12, fontWeight: '700' },
  reasonList: { gap: spacing.xs, paddingBottom: spacing.xs },
  reasonOption: { alignItems: 'center', backgroundColor: colors.canvas, borderColor: colors.border, borderRadius: radius.sm, borderWidth: 1, justifyContent: 'space-between', minHeight: 40, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  reasonSelected: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  reasonText: { color: colors.ink, flex: 1, fontSize: 11 },
  selectedMark: { color: colors.brand, fontWeight: '800' },
  noteInput: { backgroundColor: colors.canvas, borderColor: colors.border, borderRadius: radius.sm, borderWidth: 1, color: colors.ink, minHeight: 64, padding: spacing.md, textAlignVertical: 'top' },
  modalActions: { gap: spacing.sm, justifyContent: 'flex-end' },
  cancelButton: { alignItems: 'center', borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center', minHeight: 42, paddingHorizontal: spacing.lg },
  cancelText: { color: colors.inkSecondary, fontSize: 11, fontWeight: '700' },
  saveButton: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: radius.pill, justifyContent: 'center', minHeight: 42, paddingHorizontal: spacing.lg },
  saveText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  modalNotice: { color: colors.inkMuted, fontSize: 9, lineHeight: 14 },
});
