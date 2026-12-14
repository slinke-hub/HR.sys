import { followUp, stages, visibleStage } from './pipeline.mjs';

const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'
});
export function dayOf(value) {
  if (!value) return '';
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return instant.toISOString().slice(0,10) === value ? value : '';
  }
  return calendar.format(instant);
}

export function shiftDay(day, delta) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0,10);
}

export function createdIn(deal, period, today) {
  if (!period) return true;
  const start = period === 'month' ? today.slice(0,7) + '-01' : shiftDay(today, 1 - Number(period));
  const date = dayOf(deal.created_at);
  return date >= start && date <= today;
}

export const primaryOwner = deal => String(deal.assigned_to || deal.assignee_ids?.[0] || '');
export const closingDay = deal => dayOf(deal.closing_date);
export const isOpen = deal => ['LEAD','QUALIFICATION','DISCUSSION'].includes(visibleStage(deal.stage));
export function isOverdue(deal, today) {
  const due = closingDay(deal);
  return !!due && due < today && isOpen(deal);
}
export const winRate = ({won, lost}) => won + lost ? Math.round(100 * won / (won + lost)) : null;

// Aggregate from the visible deal set. Only the primary owner receives credit on shared deals.
export function summarize(deals, today, financials) {
  const counts = () => ({open:0, won:0, lost:0, overdue:0, review:0,
    ...(financials ? {openValue:0, wonValue:0} : {})});
  const total = counts();
  const byStage = new Map(stages.map(stage => [stage, {count:0, ...(financials ? {value:0} : {})}]));
  const byOwner = new Map();
  for (const deal of deals) {
    const stage = visibleStage(deal.stage);
    if (!stage) { total.review++; continue; }
    const amount = financials && Number.isFinite(Number(deal.amount)) ? Math.round(Number(deal.amount) * 100) / 100 : 0;
    const lane = byStage.get(stage);
    lane.count++;
    if (financials) lane.value += amount;
    const id = primaryOwner(deal);
    if (!byOwner.has(id)) byOwner.set(id, {id, ...counts()});
    const outcome = stage === 'WON' ? 'won' : stage === 'LOST' ? 'lost' : 'open';
    for (const row of [total, byOwner.get(id)]) {
      row[outcome]++;
      if (isOverdue(deal,today)) row.overdue++;
      if (financials && outcome !== 'lost') row[outcome + 'Value'] += amount;
    }
  }
  const team = [...byOwner.values()].sort((a,b) => b.won-a.won || b.open-a.open || b.lost-a.lost);
  return {total, byStage, team};
}

export const buckets = ['late','today','week','later','undated'];
const closedTask = new Set(['completed','approved','cancelled','canceled','archived']);
export const reminderTag = id => 'CRM V2 · ' + id;

export function buildQueue(deals, tasks, reminders, userId, today) {
  const linked = new Map();
  const pending = new Map();
  for (const task of tasks) {
    if (!task.crm_deal_id || !task.id || task.is_archived || task.archived_at ||
        closedTask.has(String(task.status).toLowerCase()) || !userId ||
        ![task.assignee_id, ...(task.assignee_ids || [])].some(id => id && String(id) === String(userId))) continue;
    const key = String(task.crm_deal_id);
    if (!linked.has(key)) linked.set(key, []);
    linked.get(key).push(task);
  }
  for (const r of reminders) {
    if (!userId || String(r.user_id) !== String(userId) || !r.id || r.status !== 'pending' || !dayOf(r.due_date)) continue;
    if (!pending.has(r.description) || new Date(r.due_date) < new Date(pending.get(r.description).due_date)) pending.set(r.description,r);
  }
  const weekEnd = shiftDay(today, 7);
  const rows = [];
  for (const deal of deals) {
    if (!isOpen(deal) || followUp(deal.stage) === 'review') continue;
    const assigned = linked.get(String(deal.id)) || [];
    const reminder = pending.get(reminderTag(deal.id));
    const dates = [[dayOf(reminder?.due_date),'reminder'],...assigned.map(task => [dayOf(task.due_date),'task']),[closingDay(deal),'close']];
    const [day, source] = dates.filter(([date]) => date).sort(([a],[b]) => a.localeCompare(b))[0] || [];
    const bucket = !day ? 'undated' : day < today ? 'late' : day === today ? 'today' : day <= weekEnd ? 'week' : 'later';
    rows.push({deal, assigned, reminder, day, source, bucket});
  }
  return rows.sort((a,b) => (a.day || 'z').localeCompare(b.day || 'z'));
}

export function reminderTime(date, time, now = Date.now()) {
  if (!date || dayOf(date) !== date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const when = new Date(date + 'T' + time + ':00+03:00');
  return when.getTime() > now ? when.toISOString() : null;
}
