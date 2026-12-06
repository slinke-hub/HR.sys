import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useLanguage } from '@/i18n/LanguageProvider';
import { createPreviewRequest, filterPreviewRequests, previewRequests, validateRequestSubmission, type LeaveCategory, type RequestFilter, type RequestSubmission, type RequestStatus, type ShortLeaveReason } from '@/features/requestPreview';
import { colors, radius, spacing } from '@/theme/tokens';

type LeaveChoice = LeaveCategory | 'shortLeave';
const leaveChoiceKeys: Record<LeaveChoice, 'annualLeaveType' | 'sickLeaveType' | 'unpaidLeaveType' | 'bereavementLeaveType' | 'maternityPaternityLeaveType' | 'shortLeaveRequestType'> = {
  annual: 'annualLeaveType', sick: 'sickLeaveType', unpaid: 'unpaidLeaveType', bereavement: 'bereavementLeaveType', maternityPaternity: 'maternityPaternityLeaveType', shortLeave: 'shortLeaveRequestType',
};
const reasonKeys: Record<ShortLeaveReason, 'runningLateReason' | 'meetingReason' | 'familyMatterReason' | 'outingReason'> = {
  runningLate: 'runningLateReason', meeting: 'meetingReason', familyMatter: 'familyMatterReason', outing: 'outingReason',
};
const durationKeys: Record<number, 'duration15Minutes' | 'duration1Hour' | 'duration2Hours' | 'duration3Hours' | 'duration1Day'> = {
  15: 'duration15Minutes', 60: 'duration1Hour', 120: 'duration2Hours', 180: 'duration3Hours', 1440: 'duration1Day',
};

const filters: RequestFilter[] = ['ALL', 'PENDING', 'APPROVED', 'REJECTED'];
const filterKeys: Record<RequestFilter, 'allStatuses' | 'pendingStatus' | 'approvedStatus' | 'rejectedStatus'> = {
  ALL: 'allStatuses', PENDING: 'pendingStatus', APPROVED: 'approvedStatus', REJECTED: 'rejectedStatus',
};
const statusKeys: Record<RequestStatus, 'pendingStatus' | 'approvedStatus' | 'rejectedStatus'> = {
  PENDING: 'pendingStatus', APPROVED: 'approvedStatus', REJECTED: 'rejectedStatus',
};

export default function RequestsScreen() {
  const { t, isRTL } = useLanguage();
  const [requests, setRequests] = useState(previewRequests);
  const [filter, setFilter] = useState<RequestFilter>('ALL');
  const [showForm, setShowForm] = useState(false);
  const [draftType, setDraftType] = useState<'leave' | 'loan'>('leave');
  const [leaveChoice, setLeaveChoice] = useState<LeaveChoice>('annual');
  const [days, setDays] = useState('');
  const [loanAmount, setLoanAmount] = useState('');
  const [reason, setReason] = useState<ShortLeaveReason | null>(null);
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [formError, setFormError] = useState<string | null>(null);
  const [addedNotice, setAddedNotice] = useState(false);
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const row = { flexDirection: isRTL ? 'row-reverse' as const : 'row' as const };
  const visibleRequests = useMemo(() => filterPreviewRequests(requests, filter), [filter, requests]);
  const selectedReasonKeys: ShortLeaveReason[] = ['runningLate', 'meeting', 'familyMatter', 'outing'];
  const leaveChoices: LeaveChoice[] = ['annual', 'sick', 'unpaid', 'bereavement', 'maternityPaternity', 'shortLeave'];
  const durations = [15, 60, 120, 180, 1440];

  function closeForm() {
    setShowForm(false);
    setFormError(null);
  }

  function addLocalRequest() {
    let submission: RequestSubmission;
    if (draftType === 'loan') {
      submission = { kind: 'loan', amount: Number(loanAmount) };
    } else if (leaveChoice === 'shortLeave') {
      if (!reason) {
        setFormError('missingShortLeaveReason');
        return;
      }
      submission = { kind: 'shortLeave', reason, durationMinutes };
    } else {
      submission = { kind: 'leave', category: leaveChoice, days: Number(days) };
    }

    const error = validateRequestSubmission(submission);
    if (error) {
      setFormError(error);
      return;
    }
    const request = createPreviewRequest(requests, submission);
    if (!request) return;
    setRequests(current => [request, ...current]);
    setFilter('ALL');
    setAddedNotice(true);
    setDays('');
    setLoanAmount('');
    setReason(null);
    setShowForm(false);
    setFormError(null);
  }

  function requestDetailsText(request: typeof requests[number]) {
    const detail = request.details;
    if (detail.kind === 'sample') return t(detail.key);
    if (detail.kind === 'leave') return `${t(leaveChoiceKeys[detail.category])} · ${t('daysLabel')}: ${detail.days}`;
    if (detail.kind === 'shortLeave') return `${t(reasonKeys[detail.reason])} · ${t('durationLabel')}: ${t(durationKeys[detail.durationMinutes])}`;
    return `${t('loanAmountLabel')}: SAR ${detail.amount.toFixed(2)}`;
  }

  return (
    <Screen>
      <View style={[styles.heading, row]}>
        <View style={styles.headingCopy}>
          <Text style={[styles.kicker, { textAlign }]}>{t('requests')}</Text>
          <Text style={[styles.title, { textAlign }]}>{t('requestsHeading')}</Text>
          <Text style={[styles.copy, { textAlign }]}>{t('requestsIntro')}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={() => { setShowForm(true); setAddedNotice(false); }} style={styles.newRequestButton}>
          <Text style={styles.newRequestGlyph}>＋</Text>
          <Text style={styles.newRequestText}>{t('newRequest')}</Text>
        </Pressable>
      </View>

      <View style={[styles.notice, row]}>
        <Text style={styles.noticeMark}>i</Text>
        <Text style={[styles.noticeText, { textAlign }]}>{t('requestPreviewNotice')}</Text>
      </View>
      {addedNotice && <Text accessibilityRole="alert" style={styles.addedNotice}>{t('requestAddedLocalPreview')}</Text>}

      <View style={[styles.filters, row]}>
        {filters.map(value => {
          const selected = filter === value;
          const count = value === 'ALL' ? requests.length : requests.filter(request => request.status === value).length;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setFilter(value)}
              style={[styles.filter, selected && styles.filterSelected]}
            >
              <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{t(filterKeys[value])}</Text>
              <Text style={[styles.filterCount, selected && styles.filterCountSelected]}>{count}</Text>
            </Pressable>
          );
        })}
      </View>

      {visibleRequests.length ? visibleRequests.map(request => {
        const tone = request.status === 'APPROVED' ? 'success' : request.status === 'REJECTED' ? 'danger' : 'warning';
        const badgeStyle = tone === 'success' ? styles.statusApproved : tone === 'danger' ? styles.statusRejected : styles.statusPending;
        return (
          <View key={request.id} style={styles.card}>
            <View style={[styles.cardTop, row]}>
              <View style={[styles.requestIcon, { backgroundColor: tone === 'success' ? colors.successSoft : tone === 'danger' ? colors.dangerSoft : colors.warningSoft }]}>
                <Text style={[styles.requestGlyph, { color: tone === 'success' ? colors.success : tone === 'danger' ? colors.danger : colors.warning }]}>▤</Text>
              </View>
              <View style={styles.requestHeading}>
                <Text style={[styles.requestType, { textAlign }]}>{t(request.type)}</Text>
                {request.category && <Text style={[styles.category, { textAlign }]}>{t(request.category)}</Text>}
              </View>
              <View style={[styles.statusBadge, badgeStyle]}>
                <Text style={[styles.statusText, { color: tone === 'success' ? colors.success : tone === 'danger' ? colors.danger : colors.warning }]}>{t(statusKeys[request.status])}</Text>
              </View>
            </View>

            <View style={styles.divider} />
            <Text style={[styles.details, { textAlign }]}>{requestDetailsText(request)}</Text>
            <Text style={[styles.submitted, { textAlign }]}>{t(request.submitted)}</Text>

            <View style={[styles.stagePanel, row]}>
              <View style={[styles.stageIndicator, { backgroundColor: tone === 'success' ? colors.success : tone === 'danger' ? colors.danger : colors.warning }]} />
              <View style={styles.stageCopy}>
                <Text style={[styles.stageCaption, { textAlign }]}>{t('approvalStage')}</Text>
                <Text style={[styles.stageValue, { textAlign }]}>{t(request.stage)}</Text>
              </View>
            </View>
            {request.hasSampleReason && <Text style={[styles.reason, { textAlign }]}>{t('sampleRejectionNote')}</Text>}
          </View>
        );
      }) : (
        <View style={styles.emptyCard}><Text style={[styles.emptyText, { textAlign }]}>{t('noRequestsForFilter')}</Text></View>
      )}

      <Modal visible={showForm} transparent animationType="slide" onRequestClose={closeForm}>
        <View style={styles.modalBackdrop}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalScroll}>
            <View style={styles.formCard}>
              <View style={[styles.formHeader, row]}>
                <Text style={[styles.formTitle, { textAlign }]}>{t('newRequest')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('cancel')} onPress={closeForm} style={styles.closeButton}>
                  <Text style={styles.closeGlyph}>×</Text>
                </Pressable>
              </View>
              <Text style={[styles.formNotice, { textAlign }]}>{t('requestPreviewNotice')}</Text>

              <Text style={[styles.fieldLabel, { textAlign }]}>{t('requestTypeLabel')}</Text>
              <View style={[styles.choices, row]}>
                {(['leave', 'loan'] as const).map(value => {
                  const selected = draftType === value;
                  return <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => { setDraftType(value); setFormError(null); }} style={[styles.choice, selected && styles.choiceSelected]}>
                    <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{t(value === 'leave' ? 'leaveRequestType' : 'loanRequestType')}</Text>
                  </Pressable>;
                })}
              </View>

              {draftType === 'leave' ? <>
                <Text style={[styles.fieldLabel, { textAlign }]}>{t('leaveTypeLabel')}</Text>
                <View style={[styles.choices, styles.choiceWrap, row]}>
                  {leaveChoices.map(value => {
                    const selected = leaveChoice === value;
                    return <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => { setLeaveChoice(value); setFormError(null); }} style={[styles.choice, selected && styles.choiceSelected]}>
                      <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{t(leaveChoiceKeys[value])}</Text>
                    </Pressable>;
                  })}
                </View>
                {leaveChoice === 'shortLeave' ? <>
                  <Text style={[styles.fieldLabel, { textAlign }]}>{t('shortLeaveReasonLabel')}</Text>
                  <View style={[styles.choices, styles.choiceWrap, row]}>
                    {selectedReasonKeys.map(value => {
                      const selected = reason === value;
                      return <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => { setReason(value); setFormError(null); }} style={[styles.choice, selected && styles.choiceSelected]}>
                        <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{t(reasonKeys[value])}</Text>
                      </Pressable>;
                    })}
                  </View>
                  <Text style={[styles.fieldLabel, { textAlign }]}>{t('durationLabel')}</Text>
                  <View style={[styles.choices, styles.choiceWrap, row]}>
                    {durations.map(value => {
                      const selected = durationMinutes === value;
                      return <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setDurationMinutes(value)} style={[styles.choice, selected && styles.choiceSelected]}>
                        <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{t(durationKeys[value])}</Text>
                      </Pressable>;
                    })}
                  </View>
                </> : <>
                  <Text style={[styles.fieldLabel, { textAlign }]}>{t('daysLabel')}</Text>
                  <TextInput accessibilityLabel={t('daysLabel')} keyboardType="number-pad" onChangeText={value => { setDays(value); setFormError(null); }} placeholder="0" value={days} style={[styles.input, { textAlign }]} />
                </>}
              </> : <>
                <Text style={[styles.fieldLabel, { textAlign }]}>{t('loanAmountLabel')}</Text>
                <TextInput accessibilityLabel={t('loanAmountLabel')} keyboardType="decimal-pad" onChangeText={value => { setLoanAmount(value); setFormError(null); }} placeholder="0.00" value={loanAmount} style={[styles.input, { textAlign }]} />
              </>}

              {formError && <Text accessibilityRole="alert" style={styles.formError}>{t(formError as 'invalidLeaveDays' | 'invalidLoanAmount' | 'missingShortLeaveReason' | 'invalidShortLeaveDuration')}</Text>}
              <View style={[styles.formActions, row]}>
                <Pressable accessibilityRole="button" onPress={closeForm} style={styles.cancelButton}><Text style={styles.cancelText}>{t('cancel')}</Text></Pressable>
                <Pressable accessibilityRole="button" onPress={addLocalRequest} style={styles.submitButton}><Text style={styles.submitText}>{t('submitPreviewRequest')}</Text></Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  headingCopy: { flex: 1, gap: spacing.sm },
  newRequestButton: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: radius.md, flexDirection: 'row', gap: 5, justifyContent: 'center', minHeight: 38, paddingHorizontal: spacing.sm },
  newRequestGlyph: { color: colors.white, fontSize: 17, fontWeight: '700' },
  newRequestText: { color: colors.white, fontSize: 9, fontWeight: '800' },
  kicker: { color: colors.brand, fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: colors.ink, fontSize: 25, fontWeight: '800', letterSpacing: -0.5 },
  copy: { color: colors.inkSecondary, fontSize: 12, lineHeight: 19 },
  notice: { alignItems: 'center', backgroundColor: colors.brandSoft, borderRadius: radius.md, gap: spacing.sm, padding: spacing.md },
  noticeMark: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.pill, color: colors.brandDeep, fontSize: 12, fontWeight: '800', height: 20, lineHeight: 20, textAlign: 'center', width: 20 },
  noticeText: { color: colors.inkSecondary, flex: 1, fontSize: 10, lineHeight: 15 },
  filters: { flexWrap: 'wrap', gap: spacing.sm },
  filter: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, flexDirection: 'row', flexGrow: 1, gap: 7, justifyContent: 'center', minHeight: 38, minWidth: '45%', paddingHorizontal: spacing.md },
  filterSelected: { backgroundColor: colors.brand, borderColor: colors.brand },
  filterText: { color: colors.inkSecondary, fontSize: 10, fontWeight: '700' },
  filterTextSelected: { color: colors.white },
  filterCount: { alignItems: 'center', backgroundColor: colors.canvas, borderRadius: radius.pill, color: colors.inkMuted, fontSize: 9, fontWeight: '800', height: 19, lineHeight: 19, overflow: 'hidden', textAlign: 'center', width: 19 },
  filterCountSelected: { backgroundColor: '#FFFFFF33', color: colors.white },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  cardTop: { alignItems: 'center', gap: spacing.md },
  requestIcon: { alignItems: 'center', borderRadius: 11, height: 40, justifyContent: 'center', width: 40 },
  requestGlyph: { fontSize: 18, fontWeight: '800' },
  requestHeading: { flex: 1, gap: 3 },
  requestType: { color: colors.ink, fontSize: 12, fontWeight: '800' },
  category: { color: colors.inkMuted, fontSize: 9 },
  statusBadge: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 5 },
  statusPending: { backgroundColor: colors.warningSoft },
  statusApproved: { backgroundColor: colors.successSoft },
  statusRejected: { backgroundColor: colors.dangerSoft },
  statusText: { fontSize: 9, fontWeight: '800' },
  divider: { backgroundColor: colors.border, height: 1 },
  details: { color: colors.ink, fontSize: 11, fontWeight: '700' },
  submitted: { color: colors.inkMuted, fontSize: 9, marginTop: -spacing.sm },
  stagePanel: { alignItems: 'center', backgroundColor: colors.canvas, borderRadius: radius.sm, gap: spacing.sm, padding: spacing.md },
  stageIndicator: { borderRadius: radius.pill, height: 8, width: 8 },
  stageCopy: { flex: 1, gap: 3 },
  stageCaption: { color: colors.inkMuted, fontSize: 9 },
  stageValue: { color: colors.inkSecondary, fontSize: 10, fontWeight: '700' },
  reason: { color: colors.danger, fontSize: 9, lineHeight: 14 },
  emptyCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, borderWidth: 1, padding: spacing.xl },
  emptyText: { color: colors.inkMuted, fontSize: 11 },
  addedNotice: { backgroundColor: colors.successSoft, borderRadius: radius.sm, color: colors.success, fontSize: 10, lineHeight: 15, padding: spacing.md },
  modalBackdrop: { backgroundColor: '#11182788', flex: 1, justifyContent: 'flex-end' },
  modalScroll: { justifyContent: 'flex-end', minHeight: '100%', padding: spacing.md },
  formCard: { backgroundColor: colors.surface, borderRadius: radius.lg, gap: spacing.md, maxHeight: '90%', padding: spacing.lg },
  formHeader: { alignItems: 'center', justifyContent: 'space-between' },
  formTitle: { color: colors.ink, flex: 1, fontSize: 19, fontWeight: '800' },
  formNotice: { backgroundColor: colors.brandSoft, borderRadius: radius.sm, color: colors.inkSecondary, fontSize: 9, lineHeight: 14, padding: spacing.sm },
  fieldLabel: { color: colors.inkSecondary, fontSize: 10, fontWeight: '800', marginTop: spacing.xs },
  choices: { gap: spacing.sm },
  choiceWrap: { flexWrap: 'wrap' },
  choice: { backgroundColor: colors.canvas, borderColor: colors.border, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  choiceSelected: { backgroundColor: colors.brand, borderColor: colors.brand },
  choiceText: { color: colors.inkSecondary, fontSize: 9, fontWeight: '700' },
  choiceTextSelected: { color: colors.white },
  input: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.sm, borderWidth: 1, color: colors.ink, fontSize: 13, minHeight: 42, paddingHorizontal: spacing.md },
  formError: { color: colors.danger, fontSize: 10, lineHeight: 15 },
  formActions: { gap: spacing.sm, justifyContent: 'flex-end', marginTop: spacing.sm },
  cancelButton: { alignItems: 'center', backgroundColor: colors.canvas, borderRadius: radius.md, justifyContent: 'center', minHeight: 42, paddingHorizontal: spacing.lg },
  cancelText: { color: colors.inkSecondary, fontSize: 10, fontWeight: '800' },
  submitButton: { alignItems: 'center', backgroundColor: colors.brand, borderRadius: radius.md, flex: 1, justifyContent: 'center', minHeight: 42, paddingHorizontal: spacing.lg },
  submitText: { color: colors.white, fontSize: 10, fontWeight: '800', textAlign: 'center' },
  closeButton: { alignItems: 'center', backgroundColor: colors.canvas, borderRadius: radius.pill, height: 32, justifyContent: 'center', width: 32 },
  closeGlyph: { color: colors.inkSecondary, fontSize: 23, lineHeight: 25 },
});
