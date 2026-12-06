export type ProfilePreviewStatus = 'ready' | 'offline' | 'error' | 'forbidden';

export type PreviewProfile = {
  initials: string;
  displayName: string;
  role: string;
  department: string;
  employeeId: string;
  email: string;
  status: 'active' | 'preview';
};

export const previewProfile: PreviewProfile = {
  initials: 'AK',
  displayName: 'Amina Khalid',
  role: 'People Operations Specialist',
  department: 'Human Resources',
  employeeId: 'EMP-2048',
  email: 'amina.khalid@example.test',
  status: 'preview',
};

export function resolveProfilePreviewStatus(
  canView: boolean | undefined,
  result: 'success' | 'offline' | 'error',
): ProfilePreviewStatus {
  if (canView !== true) return 'forbidden';
  if (result === 'offline') return 'offline';
  if (result === 'error') return 'error';
  return 'ready';
}
