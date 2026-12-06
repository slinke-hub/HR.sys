export type PreviewWorkStatus = 'ready' | 'inProgress' | 'waiting' | 'blocked' | 'completed';
export type PreviewWorkAction = 'start' | 'resume' | 'waiting' | 'blocked' | 'complete';
export type WorkReasonCategory = 'CLIENT' | 'SUPPLIER' | 'MANAGEMENT' | 'APPROVAL' | 'DESIGN' | 'PRODUCTION' | 'ANOTHER_EMPLOYEE' | 'MISSING_INFORMATION' | 'TECHNICAL_PROBLEM' | 'OTHER';

export const waitingReasonCategories: WorkReasonCategory[] = [
  'CLIENT', 'SUPPLIER', 'MANAGEMENT', 'APPROVAL', 'DESIGN', 'PRODUCTION', 'ANOTHER_EMPLOYEE', 'MISSING_INFORMATION', 'OTHER',
];
export const blockedReasonCategories: WorkReasonCategory[] = [
  'CLIENT', 'SUPPLIER', 'ANOTHER_EMPLOYEE', 'MANAGEMENT', 'APPROVAL', 'MISSING_INFORMATION', 'TECHNICAL_PROBLEM', 'OTHER',
];

export function previewWorkActions(status: PreviewWorkStatus): PreviewWorkAction[] {
  if (status === 'waiting' || status === 'blocked') return ['resume'];
  if (status === 'completed') return [];
  return status === 'ready'
    ? ['start', 'waiting', 'blocked', 'complete']
    : ['waiting', 'blocked', 'complete'];
}

export type PreviewTask = {
  id: number;
  title: 'previewTaskOne' | 'previewTaskTwo' | 'previewTaskThree' | 'previewTaskFour';
  description: 'taskOneDescription' | 'taskTwoDescription' | 'taskThreeDescription' | 'taskFourDescription';
  due: 'dueToday' | 'dueTomorrow';
  priority: 'priorityHigh' | 'priorityNormal';
  status: PreviewWorkStatus;
  workReason?: WorkReasonCategory;
  workNote?: string | null;
};

export type TaskFilter = 'all' | 'open' | 'done';

export function parseTaskFilter(value: unknown): TaskFilter {
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate === 'open' || candidate === 'done' ? candidate : 'all';
}

export const initialTaskPreview: PreviewTask[] = [
  { id: 1, title: 'previewTaskOne', description: 'taskOneDescription', due: 'dueToday', priority: 'priorityHigh', status: 'inProgress' },
  { id: 2, title: 'previewTaskTwo', description: 'taskTwoDescription', due: 'dueToday', priority: 'priorityNormal', status: 'ready' },
  { id: 3, title: 'previewTaskThree', description: 'taskThreeDescription', due: 'dueTomorrow', priority: 'priorityNormal', status: 'waiting' },
  { id: 4, title: 'previewTaskFour', description: 'taskFourDescription', due: 'dueToday', priority: 'priorityHigh', status: 'completed' },
];

export function nextPreviewWorkStatus(status: PreviewWorkStatus): PreviewWorkStatus {
  if (status === 'ready' || status === 'waiting' || status === 'blocked') return 'inProgress';
  if (status === 'inProgress') return 'completed';
  return 'completed';
}

export function filterPreviewTasks(tasks: PreviewTask[], filter: TaskFilter): PreviewTask[] {
  return tasks.filter(task => filter === 'all' || (filter === 'done' ? task.status === 'completed' : task.status !== 'completed'));
}

export function togglePreviewTask(tasks: PreviewTask[], id: number): PreviewTask[] {
  return tasks.map(task => task.id === id
    ? { ...task, status: task.status === 'completed' ? 'ready' : 'completed' }
    : task);
}

export function setPreviewTaskStatus(tasks: PreviewTask[], id: number, status: PreviewWorkStatus): PreviewTask[] {
  return tasks.map(task => task.id === id
    ? { ...task, status, ...(status === 'waiting' || status === 'blocked' ? {} : { workReason: undefined, workNote: undefined }) }
    : task);
}

export function setPreviewTaskWorkState(
  tasks: PreviewTask[],
  id: number,
  status: 'waiting' | 'blocked',
  reason: WorkReasonCategory,
  note?: string | null,
): PreviewTask[] {
  return tasks.map(task => task.id === id
    ? { ...task, status, workReason: reason, workNote: note?.trim() || null }
    : task);
}
