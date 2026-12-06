import { createContext, useContext, useMemo, useState, type PropsWithChildren } from 'react';
import {
  initialTaskPreview,
  setPreviewTaskStatus,
  setPreviewTaskWorkState,
  togglePreviewTask,
  type PreviewTask,
  type PreviewWorkStatus,
  type WorkReasonCategory,
} from '@/features/taskPreview';

type TaskPreviewContextValue = {
  tasks: PreviewTask[];
  toggleTask: (id: number) => void;
  setTaskStatus: (id: number, status: PreviewWorkStatus) => void;
  setTaskWorkState: (id: number, status: 'waiting' | 'blocked', reason: WorkReasonCategory, note?: string | null) => void;
};

const TaskPreviewContext = createContext<TaskPreviewContextValue | null>(null);

export function TaskPreviewProvider({ children }: PropsWithChildren) {
  const [tasks, setTasks] = useState(initialTaskPreview);

  const value = useMemo<TaskPreviewContextValue>(() => ({
    tasks,
    toggleTask: id => setTasks(current => togglePreviewTask(current, id)),
    setTaskStatus: (id, status) => setTasks(current => setPreviewTaskStatus(current, id, status)),
    setTaskWorkState: (id, status, reason, note) => setTasks(current => setPreviewTaskWorkState(current, id, status, reason, note)),
  }), [tasks]);

  return (
    <TaskPreviewContext.Provider value={value}>
      {children}
    </TaskPreviewContext.Provider>
  );
}

export function useTaskPreview() {
  const context = useContext(TaskPreviewContext);
  if (!context) throw new Error('useTaskPreview must be used inside TaskPreviewProvider');
  return context;
}
