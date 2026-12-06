import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useTaskPreview } from '@/features/TaskPreviewProvider';
import { useLanguage } from '@/i18n/LanguageProvider';
import { filterPreviewTasks, parseTaskFilter, type PreviewTask, type PreviewWorkStatus, type TaskFilter } from '@/features/taskPreview';
import { colors, radius, spacing } from '@/theme/tokens';

const statusKeys: Record<PreviewWorkStatus, 'readyToStart' | 'inProgress' | 'waitingOn' | 'blockedStatus' | 'completedStatus'> = {
  ready: 'readyToStart',
  inProgress: 'inProgress',
  waiting: 'waitingOn',
  blocked: 'blockedStatus',
  completed: 'completedStatus',
};

export default function TasksScreen() {
  const { t, isRTL } = useLanguage();
  const { tasks, toggleTask } = useTaskPreview();
  const { filter: requestedFilter } = useLocalSearchParams<{ filter?: string | string[] }>();
  const [filter, setFilter] = useState<TaskFilter>(() => parseTaskFilter(requestedFilter));
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const visibleTasks = useMemo(() => filterPreviewTasks(tasks, filter), [filter, tasks]);
  const selectedTask = tasks.find(task => task.id === selectedTaskId) ?? null;
  const selectedTaskDone = selectedTask?.status === 'completed';
  const filters: { key: TaskFilter; label: string }[] = [
    { key: 'all', label: t('filterAll') },
    { key: 'open', label: t('filterOpen') },
    { key: 'done', label: t('filterDone') },
  ];

  useEffect(() => {
    if (requestedFilter !== undefined) setFilter(parseTaskFilter(requestedFilter));
  }, [requestedFilter]);

  return (
    <Screen>
      <View style={styles.heading}>
        <Text style={[styles.kicker, { textAlign }]}>{t('tasks')}</Text>
        <Text style={[styles.title, { textAlign }]}>{t('tasksPreviewHeading')}</Text>
        <Text style={[styles.copy, { textAlign }]}>{t('tasksPreviewCopy')}</Text>
      </View>

      <View style={[styles.sampleBanner, row]}>
        <View style={styles.sampleDot} />
        <Text style={styles.sampleLabel}>{t('samplePreview')}</Text>
        <Text style={[styles.count, { textAlign }]}>{tasks.filter(task => task.status !== 'completed').length} {t('filterOpen')}</Text>
      </View>

      <View style={[styles.filters, row]}>
        {filters.map(item => {
          const selected = filter === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setFilter(item.key)}
              style={[styles.filter, selected && styles.filterSelected]}
            >
              <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{item.label}</Text>
              <Text style={[styles.filterCount, selected && styles.filterCountSelected]}>
                {item.key === 'all' ? tasks.length : item.key === 'done' ? tasks.filter(task => task.status === 'completed').length : tasks.filter(task => task.status !== 'completed').length}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {visibleTasks.length > 0 ? visibleTasks.map(task => {
        const done = task.status === 'completed';
        return (
        <View
          key={task.id}
          style={[styles.taskCard, row, done && styles.taskCardDone]}
        >
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={`${t(done ? 'markOpen' : 'markComplete')}: ${t(task.title)}`}
            accessibilityState={{ checked: done }}
            onPress={() => toggleTask(task.id)}
            style={[styles.check, done && styles.checkDone]}
          >
            <Text style={[styles.checkmark, done && styles.checkmarkDone]}>{done ? '\u2713' : ''}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('openTaskDetails')}: ${t(task.title)}`} onPress={() => setSelectedTaskId(task.id)} style={styles.taskBody}>
            <Text style={[styles.taskTitle, { textAlign }, done && styles.taskTitleDone]}>{t(task.title)}</Text>
            <View style={[styles.taskMeta, row]}>
              <Text style={styles.dueText}>{t(task.due)}</Text>
              <View style={[styles.priority, task.priority === 'priorityHigh' && styles.priorityHigh]}>
                <Text style={[styles.priorityText, task.priority === 'priorityHigh' && styles.priorityTextHigh]}>{t(task.priority)}</Text>
              </View>
            </View>
          </Pressable>
          <Text style={[styles.action, { textAlign }]}>\u203a</Text>
        </View>
      );}) : (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyIcon}>\u2713</Text>
          <Text style={[styles.emptyText, { textAlign }]}>{t('noTasks')}</Text>
        </View>
      )}

      <Modal visible={selectedTask !== null} transparent animationType="fade" onRequestClose={() => setSelectedTaskId(null)}>
        {selectedTask && (
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={[styles.modalHeader, row]}>
                <Text style={[styles.modalKicker, { textAlign }]}>{t('taskDetails')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('closeDetails')} onPress={() => setSelectedTaskId(null)} style={styles.closeButton}>
                  <Text style={styles.closeGlyph}>\u00d7</Text>
                </Pressable>
              </View>
              <Text style={[styles.modalTitle, { textAlign }]}>{t(selectedTask.title)}</Text>
              <Text style={[styles.modalDescription, { textAlign }]}>{t(selectedTask.description)}</Text>

              <View style={[styles.detailLine, row]}>
                <Text style={[styles.detailLabel, { textAlign }]}>{t('taskStatus')}</Text>
        <Text style={[styles.detailValue, selectedTaskDone && styles.detailComplete]}>{t(statusKeys[selectedTask.status])}</Text>
              </View>
              <View style={[styles.detailLine, row]}>
                <Text style={[styles.detailLabel, { textAlign }]}>{t('taskDueLabel')}</Text>
                <Text style={styles.detailValue}>{t(selectedTask.due)}</Text>
              </View>
              <View style={[styles.detailLine, row]}>
                <Text style={[styles.detailLabel, { textAlign }]}>{t('taskPriorityLabel')}</Text>
                <Text style={styles.detailValue}>{t(selectedTask.priority)}</Text>
              </View>

              <View style={styles.modalDivider} />
              <Text style={[styles.localNotice, { textAlign }]}>{t('taskDetailsLocalNotice')}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => toggleTask(selectedTask.id)}
                style={[styles.modalAction, selectedTaskDone ? styles.reopenAction : styles.completeAction]}
              >
                <Text style={[styles.modalActionText, selectedTaskDone && styles.reopenActionText]}>{t(selectedTaskDone ? 'taskActionReopen' : 'taskActionComplete')}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: spacing.sm, paddingVertical: spacing.sm },
  kicker: { color: colors.brand, fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: colors.ink, fontSize: 25, fontWeight: '800', letterSpacing: -0.5 },
  copy: { color: colors.inkSecondary, fontSize: 12, lineHeight: 19 },
  sampleBanner: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  sampleDot: { backgroundColor: colors.brand, borderRadius: radius.pill, height: 7, width: 7 },
  sampleLabel: { color: colors.brandDeep, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  count: { color: colors.inkSecondary, flex: 1, fontSize: 10, fontWeight: '700' },
  filters: { gap: spacing.sm },
  filter: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'center', minHeight: 38, paddingHorizontal: spacing.sm },
  filterSelected: { backgroundColor: colors.brand, borderColor: colors.brand },
  filterText: { color: colors.inkSecondary, fontSize: 10, fontWeight: '700' },
  filterTextSelected: { color: colors.white },
  filterCount: { color: colors.inkMuted, fontSize: 9, fontWeight: '700' },
  filterCountSelected: { color: '#DDE5FF' },
  taskCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, minHeight: 82, padding: spacing.md },
  taskCardDone: { backgroundColor: '#FAFBFD' },
  check: { alignItems: 'center', borderColor: '#C7D0DD', borderRadius: radius.pill, borderWidth: 1.5, height: 24, justifyContent: 'center', width: 24 },
  checkDone: { backgroundColor: colors.success, borderColor: colors.success },
  checkmark: { color: colors.white, fontSize: 13, fontWeight: '800' },
  checkmarkDone: { color: colors.white },
  taskBody: { flex: 1, gap: spacing.sm },
  taskTitle: { color: colors.ink, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  taskTitleDone: { color: colors.inkMuted, textDecorationLine: 'line-through' },
  taskMeta: { alignItems: 'center', gap: spacing.sm },
  dueText: { color: colors.inkMuted, fontSize: 9, fontWeight: '600' },
  priority: { backgroundColor: colors.brandSoft, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 3 },
  priorityHigh: { backgroundColor: colors.warningSoft },
  priorityText: { color: colors.brandDeep, fontSize: 8, fontWeight: '700' },
  priorityTextHigh: { color: colors.warning },
  action: { color: colors.brand, fontSize: 20, fontWeight: '700' },
  emptyCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.xl },
  emptyIcon: { color: colors.success, fontSize: 24, fontWeight: '800' },
  emptyText: { color: colors.inkSecondary, fontSize: 12 },
  modalBackdrop: { alignItems: 'center', backgroundColor: '#11182788', flex: 1, justifyContent: 'center', padding: spacing.lg },
  modalCard: { backgroundColor: colors.surface, borderRadius: radius.lg, gap: spacing.md, maxWidth: 480, padding: spacing.xl, width: '100%' },
  modalHeader: { alignItems: 'center', justifyContent: 'space-between' },
  modalKicker: { color: colors.brand, flex: 1, fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  closeButton: { alignItems: 'center', backgroundColor: colors.canvas, borderRadius: radius.pill, height: 34, justifyContent: 'center', width: 34 },
  closeGlyph: { color: colors.inkSecondary, fontSize: 24, lineHeight: 27 },
  modalTitle: { color: colors.ink, fontSize: 21, fontWeight: '800', lineHeight: 28 },
  modalDescription: { color: colors.inkSecondary, fontSize: 12, lineHeight: 19 },
  detailLine: { alignItems: 'center', borderBottomColor: colors.border, borderBottomWidth: 1, justifyContent: 'space-between', paddingVertical: spacing.sm },
  detailLabel: { color: colors.inkMuted, fontSize: 10 },
  detailValue: { color: colors.ink, fontSize: 10, fontWeight: '700' },
  detailComplete: { color: colors.success },
  modalDivider: { backgroundColor: colors.border, height: 1 },
  localNotice: { color: colors.inkMuted, fontSize: 10, lineHeight: 15 },
  modalAction: { alignItems: 'center', borderRadius: radius.md, justifyContent: 'center', minHeight: 46, paddingHorizontal: spacing.lg },
  completeAction: { backgroundColor: colors.brand },
  reopenAction: { backgroundColor: colors.canvas },
  modalActionText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  reopenActionText: { color: colors.inkSecondary },
});
