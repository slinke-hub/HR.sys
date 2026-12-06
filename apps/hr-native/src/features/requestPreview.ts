export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type RequestFilter = 'ALL' | RequestStatus;
export type LeaveCategory = 'annual' | 'sick' | 'unpaid' | 'bereavement' | 'maternityPaternity';
export type ShortLeaveReason = 'runningLate' | 'meeting' | 'familyMatter' | 'outing';

export type RequestSubmission =
  | { kind: 'leave'; category: LeaveCategory; days: number }
  | { kind: 'shortLeave'; reason: ShortLeaveReason; durationMinutes: number }
  | { kind: 'loan'; amount: number };

export type RequestDetails =
  | { kind: 'sample'; key: 'sampleLeaveDetails' | 'sampleShortLeaveDetails' | 'sampleLoanDetails' }
  | { kind: 'leave'; category: LeaveCategory; days: number }
  | { kind: 'shortLeave'; reason: ShortLeaveReason; durationMinutes: number }
  | { kind: 'loan'; amount: number };

export type RequestDetailError = 'invalidLeaveDays' | 'invalidLoanAmount' | 'missingShortLeaveReason' | 'invalidShortLeaveDuration';

export type PreviewRequest = {
  id: number;
  type: 'leaveRequestType' | 'shortLeaveRequestType' | 'loanRequestType';
  category?: 'annualLeaveType' | 'sickLeaveType' | 'unpaidLeaveType' | 'bereavementLeaveType' | 'maternityPaternityLeaveType';
  details: RequestDetails;
  submitted: 'submittedToday' | 'submittedYesterday' | 'submittedEarlier';
  status: RequestStatus;
  stage: 'awaitingApproval' | 'completedStage' | 'rejectedStage';
  hasSampleReason?: boolean;
};

export const previewRequests: PreviewRequest[] = [
  { id: 1, type: 'leaveRequestType', category: 'annualLeaveType', details: { kind: 'sample', key: 'sampleLeaveDetails' }, submitted: 'submittedYesterday', status: 'PENDING', stage: 'awaitingApproval' },
  { id: 2, type: 'shortLeaveRequestType', details: { kind: 'sample', key: 'sampleShortLeaveDetails' }, submitted: 'submittedToday', status: 'REJECTED', stage: 'rejectedStage', hasSampleReason: true },
  { id: 3, type: 'loanRequestType', details: { kind: 'sample', key: 'sampleLoanDetails' }, submitted: 'submittedEarlier', status: 'APPROVED', stage: 'completedStage' },
];

const SHORT_LEAVE_DURATIONS = [15, 60, 120, 180, 1440];

export function validateRequestSubmission(submission: RequestSubmission): RequestDetailError | null {
  if (submission.kind === 'leave' && (!Number.isInteger(submission.days) || submission.days <= 0)) return 'invalidLeaveDays';
  if (submission.kind === 'loan' && (!Number.isFinite(submission.amount) || submission.amount <= 0)) return 'invalidLoanAmount';
  if (submission.kind === 'shortLeave') {
    if (!submission.reason) return 'missingShortLeaveReason';
    if (!SHORT_LEAVE_DURATIONS.includes(submission.durationMinutes)) return 'invalidShortLeaveDuration';
  }
  return null;
}

export function createPreviewRequest(requests: PreviewRequest[], submission: RequestSubmission): PreviewRequest | null {
  if (validateRequestSubmission(submission)) return null;
  const id = requests.reduce((maximum, request) => Math.max(maximum, request.id), 0) + 1;
  if (submission.kind === 'loan') {
    return { id, type: 'loanRequestType', details: { kind: 'loan', amount: submission.amount }, submitted: 'submittedToday', status: 'PENDING', stage: 'awaitingApproval' };
  }
  if (submission.kind === 'shortLeave') {
    return { id, type: 'shortLeaveRequestType', details: { kind: 'shortLeave', reason: submission.reason, durationMinutes: submission.durationMinutes }, submitted: 'submittedToday', status: 'PENDING', stage: 'awaitingApproval' };
  }
  return {
    id,
    type: 'leaveRequestType',
    category: `${submission.category}LeaveType` as PreviewRequest['category'],
    details: { kind: 'leave', category: submission.category, days: submission.days },
    submitted: 'submittedToday',
    status: 'PENDING',
    stage: 'awaitingApproval',
  };
}

export function filterPreviewRequests(requests: PreviewRequest[], filter: RequestFilter): PreviewRequest[] {
  return requests.filter(request => filter === 'ALL' || request.status === filter);
}
