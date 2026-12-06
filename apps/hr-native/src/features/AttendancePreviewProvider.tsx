import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import {
  canChangeAttendancePreview,
  canViewAttendancePreview,
  initialAttendancePreview,
  previewClockIn,
  previewClockOut,
  resolveAttendanceViewState,
  type AttendancePreview,
  type AttendanceViewState,
} from '@/features/attendancePreview';

const localPreviewAccess = {
  mode: 'local-preview',
  role: 'employee',
  canViewAttendance: true,
} as const;

type AttendancePreviewContextValue = {
  attendance: AttendancePreview;
  viewState: AttendanceViewState;
  canChange: boolean;
  togglePunch: () => void;
  resetAttendance: () => void;
  retry: () => void;
};

const AttendancePreviewContext = createContext<AttendancePreviewContextValue | null>(null);

function currentRiyadhTime() {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh',
  }).format(new Date());
}

export function AttendancePreviewProvider({ children }: PropsWithChildren) {
  const [attendance, setAttendance] = useState<AttendancePreview>(initialAttendancePreview);
  const [viewState, setViewState] = useState<AttendanceViewState>(
    resolveAttendanceViewState(localPreviewAccess, { kind: 'loading' }),
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setViewState(resolveAttendanceViewState(localPreviewAccess, { kind: 'offline', attendance: null }));
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const value = useMemo<AttendancePreviewContextValue>(() => ({
    attendance,
    viewState,
    canChange: canChangeAttendancePreview(localPreviewAccess, viewState),
    togglePunch: () => {
      if (!canChangeAttendancePreview(localPreviewAccess, viewState)) return;
      const time = currentRiyadhTime();
      const next = attendance.status === 'clocked-in'
        ? previewClockOut(attendance, time)
        : previewClockIn(time);
      setAttendance(next);
      setViewState(current => current.status === 'empty'
        ? { status: 'ready', attendance: next, offline: current.offline }
        : current.status === 'ready' ? { ...current, attendance: next } : current);
    },
    resetAttendance: () => {
      if (!canChangeAttendancePreview(localPreviewAccess, viewState)) return;
      setAttendance(initialAttendancePreview);
      setViewState(current => current.status === 'ready' || current.status === 'empty'
        ? { status: 'empty', offline: current.offline }
        : current);
    },
    retry: () => {
      if (!canViewAttendancePreview(localPreviewAccess) || viewState.status !== 'error') return;
      setViewState({ status: 'loading' });
      setTimeout(() => {
        setViewState(resolveAttendanceViewState(localPreviewAccess, { kind: 'offline', attendance: null }));
      }, 0);
    },
  }), [attendance, viewState]);

  return (
    <AttendancePreviewContext.Provider value={value}>
      {children}
    </AttendancePreviewContext.Provider>
  );
}

export function useAttendancePreview() {
  const context = useContext(AttendancePreviewContext);
  if (!context) throw new Error('useAttendancePreview must be used inside AttendancePreviewProvider');
  return context;
}
