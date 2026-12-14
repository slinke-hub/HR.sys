import { localizedEmployeeName } from '../crm-dashboard.jsx';

// Never use the client creator or assignee as a substitute for the deal creator.
export function creatorInfo(deal, lang, users = []) {
  const employee = deal.created_by_employee ?? (deal.created_by
    ? users.find(user => String(user.id) === String(deal.created_by)) : null);
  const ar = lang === 'ar';
  return {
    label: ar ? 'أنشأ الصفقة' : 'Deal created by',
    name: localizedEmployeeName(employee,lang) || (ar ? 'غير معروف' : 'Unknown')
  };
}

// The native title button remains the keyboard target. Other controls handle their own clicks.
export function openFromCard(event, open) {
  if (event.defaultPrevented || event.button !== 0 ||
      event.target.closest('button, a, label, input, select, textarea, [contenteditable], [role="button"]')) return;
  const selection = window.getSelection();
  if (selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(event.currentTarget)) return;
  open();
}
