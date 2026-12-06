import assert from 'node:assert/strict';
import test from 'node:test';
import { messages } from '../src/i18n/messages.ts';

test('English and Arabic dictionaries have matching keys', () => {
  assert.deepEqual(Object.keys(messages.en).sort(), Object.keys(messages.ar).sort());
});

test('Arabic copy is present for navigation and environment states', () => {
  assert.match(messages.ar.dashboard, /[\u0600-\u06ff]/);
  assert.match(messages.ar.environmentTitle, /[\u0600-\u06ff]/);
  assert.match(messages.ar.tasks, /[\u0600-\u06ff]/);
});

test('Arabic preview screens include translated task and request workflow labels', () => {
  for (const key of ['myDayTitle', 'readyToStart', 'requestPreviewNotice', 'awaitingApproval', 'rejectedStatus', 'attendanceHeading', 'attendancePreviewNotice', 'previewClockIn', 'dashboardClockIn', 'dashboardClockOut', 'taskDetails', 'taskOneDescription', 'taskActionComplete'] as const) {
    assert.match(messages.ar[key], /[\u0600-\u06ff]/, `${key} should have Arabic copy`);
  }
});

test('documents preview labels are localized in Arabic', () => {
  for (const key of ['documents', 'documentsPreviewNotice', 'documentsNotDownloaded', 'documentsCategoryPolicy', 'documentsAvailabilityAvailable', 'documentMarkRead'] as const) {
    assert.match(messages.ar[key], /[\u0600-\u06ff]/, `${key} should have Arabic copy`);
  }
});
