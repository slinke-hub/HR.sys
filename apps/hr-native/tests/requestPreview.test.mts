import assert from 'node:assert/strict';
import test from 'node:test';
import { createPreviewRequest, filterPreviewRequests, previewRequests, validateRequestSubmission } from '../src/features/requestPreview.ts';

test('request preview contains only synthetic examples with unique IDs', () => {
  assert.equal(new Set(previewRequests.map(request => request.id)).size, previewRequests.length);
  assert.deepEqual(new Set(previewRequests.map(request => request.status)), new Set(['PENDING', 'APPROVED', 'REJECTED']));
});

test('request status filters match the web app status values', () => {
  assert.equal(filterPreviewRequests(previewRequests, 'ALL').length, 3);
  assert.deepEqual(filterPreviewRequests(previewRequests, 'PENDING').map(request => request.id), [1]);
  assert.deepEqual(filterPreviewRequests(previewRequests, 'APPROVED').map(request => request.id), [3]);
  assert.deepEqual(filterPreviewRequests(previewRequests, 'REJECTED').map(request => request.id), [2]);
});

test('local request preview uses the established leave, short-leave, and loan fields', () => {
  const leave = createPreviewRequest(previewRequests, { kind: 'leave', category: 'annual', days: 2 });
  assert.equal(leave?.id, 4);
  assert.equal(leave?.status, 'PENDING');
  assert.equal(leave?.stage, 'awaitingApproval');
  assert.deepEqual(leave?.details, { kind: 'leave', category: 'annual', days: 2 });

  const shortLeave = createPreviewRequest(previewRequests, { kind: 'shortLeave', reason: 'meeting', durationMinutes: 60 });
  assert.equal(shortLeave?.type, 'shortLeaveRequestType');
  assert.deepEqual(shortLeave?.details, { kind: 'shortLeave', reason: 'meeting', durationMinutes: 60 });

  const loan = createPreviewRequest(previewRequests, { kind: 'loan', amount: 1250.5 });
  assert.equal(loan?.type, 'loanRequestType');
  assert.deepEqual(loan?.details, { kind: 'loan', amount: 1250.5 });
  assert.equal(previewRequests.length, 3);
});

test('local request preview enforces the current web form numeric and short-leave choices', () => {
  assert.equal(validateRequestSubmission({ kind: 'leave', category: 'annual', days: 0 }), 'invalidLeaveDays');
  assert.equal(validateRequestSubmission({ kind: 'leave', category: 'annual', days: 1.5 }), 'invalidLeaveDays');
  assert.equal(validateRequestSubmission({ kind: 'loan', amount: 0 }), 'invalidLoanAmount');
  assert.equal(validateRequestSubmission({ kind: 'loan', amount: Number.NaN }), 'invalidLoanAmount');
  assert.equal(validateRequestSubmission({ kind: 'shortLeave', reason: 'meeting', durationMinutes: 30 }), 'invalidShortLeaveDuration');
  assert.equal(validateRequestSubmission({ kind: 'shortLeave', reason: 'familyMatter', durationMinutes: 1440 }), null);
  assert.equal(createPreviewRequest(previewRequests, { kind: 'loan', amount: -10 }), null);
});
