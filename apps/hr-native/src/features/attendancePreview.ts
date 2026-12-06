export type AttendancePreview = {
  status: 'not-clocked-in' | 'clocked-in' | 'clocked-out';
  clockInTime: string | null;
  clockOutTime: string | null;
};

export type AttendancePreviewAccess = {
  mode: 'local-preview';
  role: 'employee';
  canViewAttendance: true;
};

export type AttendanceReadResult =
  | { kind: 'loading' }
  | { kind: 'success'; attendance: AttendancePreview | null }
  | { kind: 'offline'; attendance: AttendancePreview | null }
  | { kind: 'error' }
  | { kind: 'forbidden' };

export type AttendanceViewState =
  | { status: 'loading' }
  | { status: 'empty'; offline: boolean }
  | { status: 'ready'; attendance: AttendancePreview; offline: boolean }
  | { status: 'error' }
  | { status: 'forbidden' };

export function canViewAttendancePreview(access: unknown): access is AttendancePreviewAccess {
  if (access === null || typeof access !== 'object') return false;
  const candidate = access as Partial<AttendancePreviewAccess>;
  return candidate.mode === 'local-preview'
    && candidate.role === 'employee'
    && candidate.canViewAttendance === true;
}

export function resolveAttendanceViewState(
  access: unknown,
  result: AttendanceReadResult,
): AttendanceViewState {
  if (!canViewAttendancePreview(access) || result.kind === 'forbidden') return { status: 'forbidden' };
  if (result.kind === 'loading') return { status: 'loading' };
  if (result.kind === 'error') return { status: 'error' };

  const offline = result.kind === 'offline';
  const attendance = result.attendance;
  if (!attendance || attendance.status === 'not-clocked-in') return { status: 'empty', offline };
  return { status: 'ready', attendance, offline };
}

export function canChangeAttendancePreview(access: unknown, state: AttendanceViewState): boolean {
  return canViewAttendancePreview(access) && (state.status === 'empty' || state.status === 'ready');
}

export const initialAttendancePreview: AttendancePreview = {
  status: 'not-clocked-in',
  clockInTime: null,
  clockOutTime: null,
};

export function previewClockIn(time: string): AttendancePreview {
  return { status: 'clocked-in', clockInTime: time, clockOutTime: null };
}

export function previewClockOut(state: AttendancePreview, time: string): AttendancePreview {
  if (state.status !== 'clocked-in') return state;
  return { ...state, status: 'clocked-out', clockOutTime: time };
}
