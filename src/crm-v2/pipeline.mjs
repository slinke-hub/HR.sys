// The web board projects storage states. Never write a projection back on read.
export const stages = Object.freeze(['LEAD', 'QUALIFICATION', 'DISCUSSION', 'WON', 'LOST']);
const labels = {
  en: ['Lead', 'Qualification', 'Discussion', 'Won', 'Lost'],
  ar: ['عميل محتمل', 'التأهيل', 'المناقشة', 'مكتسبة', 'مفقودة']
};
const aliases = new Map([
  ['CONTACT', 'QUALIFICATION'], ['CONTACTED', 'QUALIFICATION'],
  ['PITCH', 'DISCUSSION'], ['PROPOSAL', 'DISCUSSION'],
  ['PRESENTATION', 'DISCUSSION'], ['NEGOTIATION', 'DISCUSSION']
]);

export function visibleStage(value) {
  const raw = String(value || '').trim().toUpperCase();
  return aliases.get(raw) || (stages.includes(raw) ? raw : null);
}

export function stageLabel(value, lang) {
  const index = stages.indexOf(visibleStage(value));
  return labels[lang === 'ar' ? 'ar' : 'en'][index] || (lang === 'ar' ? 'تحتاج مراجعة' : 'Needs review');
}

// These are UI affordances only. The existing workflow RPCs enforce access,
// loss reasons and project creation.
export function destinations(raw) {
  switch (raw) {
    case 'LEAD': return ['QUALIFICATION', 'LOST'];
    case 'CONTACT':
    case 'CONTACTED':
    case 'QUALIFICATION': return ['LEAD', 'DISCUSSION', 'LOST'];
    case 'PITCH':
    case 'PROPOSAL':
    case 'PRESENTATION': return ['QUALIFICATION', 'LOST'];
    // Closing from Discussion starts the required forms. It never writes a terminal stage directly.
    case 'DISCUSSION':
    case 'NEGOTIATION': return ['QUALIFICATION', 'WON', 'LOST'];
    default: return [];
  }
}

export function groupDeals(deals) {
  const groups = new Map(stages.map(key => [key, []]));
  const review = [];
  for (const deal of deals) (groups.get(visibleStage(deal.stage)) || review).push(deal);
  return { groups, review };
}

// Work queues are filters, never new workflow states. A deal can need attention
// even when it has a design task, so don't infer document status from the task.
export function followUp(raw) {
  if (raw === 'DISCUSSION' || raw === 'NEGOTIATION') return 'closing';
  if (!visibleStage(raw) || visibleStage(raw) === 'DISCUSSION') return 'review';
  return null;
}

export function searchKey(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\u0640\u064b-\u065f\u0670]/g, '').replace(/[إأآ]/g, 'ا').trim();
}
