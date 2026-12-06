import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canChangeAttendancePreview,
  canViewAttendancePreview,
  initialAttendancePreview,
  previewClockIn,
  previewClockOut,
  resolveAttendanceViewState,
} from '../src/features/attendancePreview.ts';

const employeePreviewAccess = { mode: 'local-preview', role: 'employee', canViewAttendance: true } as const;

test('attendance starts empty and local clock-in only fills the preview', () => {
  assert.deepEqual(initialAttendancePreview, {
    status: 'not-clocked-in', clockInTime: null, clockOutTime: null,
  });
  assert.deepEqual(previewClockIn('8:45 AM'), {
    status: 'clocked-in', clockInTime: '8:45 AM', clockOutTime: null,
  });
});

test('clock-out only ends an active preview punch', () => {
  const active = previewClockIn('8:45 AM');
  assert.deepEqual(previewClockOut(active, '5:10 PM'), {
    status: 'clocked-out', clockInTime: '8:45 AM', clockOutTime: '5:10 PM',
  });
  assert.equal(previewClockOut(initialAttendancePreview, '5:10 PM'), initialAttendancePreview);
});

test('a new local clock-in clears the prior clock-out time', () => {
  const ended = previewClockOut(previewClockIn('8:45 AM'), '5:10 PM');
  assert.deepEqual(previewClockIn('8:50 AM'), {
    status: 'clocked-in', clockInTime: '8:50 AM', clockOutTime: null,
  });
});

test('attendance preview access requires the explicit local employee fixture capability', () => {
  assert.equal(canViewAttendancePreview(employeePreviewAccess), true);
  assert.equal(canViewAttendancePreview(null), false);
  assert.equal(canViewAttendancePreview(undefined), false);
  assert.equal(canViewAttendancePreview({ mode: 'local-preview', role: 'manager', canViewAttendance: true }), false);
  assert.equal(canViewAttendancePreview({ mode: 'production', role: 'employee', canViewAttendance: true }), false);
  assert.equal(canViewAttendancePreview({ mode: 'local-preview', role: 'employee', canViewAttendance: false }), false);
});

test('attendance read state fails closed before showing a loading or success state', () => {
  assert.deepEqual(resolveAttendanceViewState(undefined, { kind: 'loading' }), { status: 'forbidden' });
  assert.deepEqual(resolveAttendanceViewState(undefined, { kind: 'success', attendance: previewClockIn('8:45 AM') }), { status: 'forbidden' });
});

test('attendance loading, error, and backend-forbidden results are distinct', () => {
  assert.deepEqual(resolveAttendanceViewState(employeePreviewAccess, { kind: 'loading' }), { status: 'loading' });
  assert.deepEqual(resolveAttendanceViewState(employeePreviewAccess, { kind: 'error' }), { status: 'error' });
  assert.deepEqual(resolveAttendanceViewState(employeePreviewAccess, { kind: 'forbidden' }), { status: 'forbidden' });
});

test('attendance empty, ready, and offline states preserve the local-only boundary', () => {
  assert.deepEqual(resolveAttendanceViewState(employeePreviewAccess, { kind: 'success', attendance: null }), {
    status: 'empty', offline: false,
  });
  assert.deepEqual(resolveAttendanceViewState(employeePreviewAccess, { kind: 'offline', attendance: null }), {
    status: 'empty', offline: true,
  });
  assert.deepEqual(resolveAttendanceViewState(employeePreviewAccess, { kind: 'success', attendance: previewClockIn('8:45 AM') }), {
    status: 'ready', attendance: previewClockIn('8:45 AM'), offline: false,
  });
  assert.deepEqual(resolveAttendanceViewState(employeePreviewAccess, { kind: 'offline', attendance: previewClockIn('8:45 AM') }), {
    status: 'ready', attendance: previewClockIn('8:45 AM'), offline: true,
  });
});

test('preview punch controls are denied for loading, errors, forbidden, and unknown access', () => {
  assert.equal(canChangeAttendancePreview(employeePreviewAccess, { status: 'empty', offline: true }), true);
  assert.equal(canChangeAttendancePreview(employeePreviewAccess, { status: 'ready', attendance: previewClockIn('8:45 AM'), offline: true }), true);
  assert.equal(canChangeAttendancePreview(employeePreviewAccess, { status: 'loading' }), false);
  assert.equal(canChangeAttendancePreview(employeePreviewAccess, { status: 'error' }), false);
  assert.equal(canChangeAttendancePreview(employeePreviewAccess, { status: 'forbidden' }), false);
  assert.equal(canChangeAttendancePreview(undefined, { status: 'empty', offline: false }), false);
});
