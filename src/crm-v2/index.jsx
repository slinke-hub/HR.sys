import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, BarChart3, CalendarDays, CheckCircle2, ChevronDown, CircleDollarSign, Columns3, Download, ListChecks,
  FileUp, GripVertical, List, Pencil, Plus, Search, Target, Trash2, UserPlus, Users, X } from 'lucide-react';
import { mount as mountDashboard, unmount, localizedEmployeeName, ClientCreatorBadge, crmDateInRiyadh, money } from '../crm-dashboard.jsx';
import { destinations, followUp, groupDeals, searchKey, stageLabel, stages, visibleStage } from './pipeline.mjs';
import { closingDay, createdIn, isOverdue, primaryOwner, summarize } from './sales.mjs';
import { salesCopy } from './sales-copy.mjs';
import { Insights, rateLabel } from './Insights.jsx';
import { FollowUps } from './FollowUps.jsx';
import { ExportDialog } from './ExportDialog.jsx';
import { creatorInfo, openFromCard } from './deal-card.mjs';
import './workspace.css';
import './sales.css';

const copy = {
  en: {
    title: 'Sales pipeline', search: 'Search deals, clients or people', everyone: 'All owners', mine: 'My deals',
    next: 'Next action', any: 'All actions', documents: 'Optional documents', closing: 'Closing decision',
    board: 'Board', list: 'List', reset: 'Clear filters', overdue: 'Overdue', client: 'Client',
    move: 'Move deal', docs: 'Quote & proposal (optional)', ready: 'Closing options available',
    noMatches: 'No deals match these filters.', review: 'Needs review', empty: 'No deals',
    late: 'Closing date passed', due: 'Closing date', blocked: 'Choose an available stage from the Move deal menu.',
    failed: 'The change could not be confirmed. Refresh and try again.', owner: 'Owner', count: 'deals',
    archived: 'Historical record', unavailable: 'No closing date', rate: 'Win rate', rateHint: 'Won out of all closed deals'
  },
  ar: {
    title: 'مسار الصفقات', search: 'ابحث عن صفقة أو عميل أو موظف', everyone: 'جميع المسؤولين', mine: 'صفقاتي',
    next: 'الإجراء التالي', any: 'كل الإجراءات', documents: 'مستندات اختيارية', closing: 'قرار الإغلاق',
    board: 'اللوحة', list: 'القائمة', reset: 'مسح الفلاتر', overdue: 'متأخرة', client: 'العميل',
    move: 'نقل الصفقة', docs: 'عرض السعر والمقترح (اختياري)', ready: 'خيارات الإغلاق متاحة',
    noMatches: 'لا توجد صفقات مطابقة للفلاتر.', review: 'تحتاج مراجعة', empty: 'لا توجد صفقات',
    late: 'تجاوزت تاريخ الإغلاق', due: 'تاريخ الإغلاق', blocked: 'اختر مرحلة متاحة من قائمة نقل الصفقة.',
    failed: 'تعذّر تأكيد التغيير. حدّث الصفحة وحاول مجدداً.', owner: 'المسؤول', count: 'صفقات',
    archived: 'سجل سابق', unavailable: 'تاريخ الإغلاق غير محدد', rate: 'نسبة الفوز', rateHint: 'الصفقات المكتسبة من إجمالي الصفقات المغلقة'
  }
};

const owners = deal => deal.assignees?.length ? deal.assignees : deal.assignee ? [deal.assignee] : [];
const ownerIds = deal => (deal.assignee_ids?.length ? deal.assignee_ids : [deal.assigned_to]).filter(Boolean).map(String);

function Metric({ Icon, name, value, hint }) {
  return <div className="v2-metric" title={hint}><Icon size={18} aria-hidden="true" />
    <span>{name}</span><strong dir="auto">{value}</strong></div>;
}

function Card({ deal, creator, lang, text, t, canMove, canOpenDetails, canDeleteDeals, canViewFinancials,
  canEdit, today, pending, move, formatter, list, drag }) {
  const id = String(deal.id);
  const stage = visibleStage(deal.stage);
  const client = deal.clientName || deal.crm_clients?.name || deal.title || t.client;
  const description = [deal.title, deal.event_type, deal.details, deal.technical_description]
    .find(value => value && value !== client);
  const names = owners(deal).map(person => localizedEmployeeName(person, lang)).filter(Boolean);
  const name = names.length ? names.join(lang === 'ar' ? '، ' : ', ') : text.unassigned;
  const date = new Date(closingDay(deal) + 'T12:00:00Z');
  const late = isOverdue(deal, today);
  const options = canMove ? destinations(deal.stage) : [];
  const draggable = options.length > 0 && !pending && !list;
  const design = String(deal.design_task_status || '').toUpperCase();
  const designLabel = design === 'COMPLETED' ? text.designCompleted
    : design === 'LATE' || (deal.design_task_due_date && deal.design_task_due_date < today) ? text.designLate : text.designInProgress;
  const canOpen = canOpenDetails && !pending;
  const open = () => {
    if (!canOpen || drag.current) return;
    if (stage === 'LOST') window.openLostDealSummaryModal?.(deal);
    else window.openDealWorkflowModal?.(id);
  };
  return <article id={'deal-card-' + id} className="v2-card" data-stage={stage || ''} aria-busy={pending}
    data-openable={canOpen} onClick={canOpen ? event=>openFromCard(event,open) : undefined}
    draggable={draggable} onDragStart={event => {
      if (!draggable) return event.preventDefault();
      drag.current = id;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('dealId', id);
    }} onDragEnd={() => { drag.current = null; }}>
    <div className="v2-identity">
      <div className="v2-card-title">
        <button type="button" className="v2-open" disabled={!canOpen} onClick={open}
          aria-label={text.viewDeal + ' · ' + client} title={client}><bdi>{client}</bdi></button>
        {draggable && <GripVertical size={15} aria-hidden="true" />}
      </div>
      {description && <p dir="auto" title={description}>{description}</p>}
      <div className="v2-creator">{creator.label} <bdi>{creator.name}</bdi></div>
      {deal.crm_clients && <div className="v2-client-origin">{t.client} · <ClientCreatorBadge client={deal.crm_clients} lang={lang} /></div>}
    </div>
    {list && <span className="v2-label">{stageLabel(deal.stage, lang)}</span>}
    <div className="v2-info">
      {canViewFinancials && deal.amount != null && <strong dir="ltr">SAR {money(deal.amount)}</strong>}
      <span className={late ? 'v2-late' : ''} title={late ? t.late : t.due}><CalendarDays size={13}/>
        {Number.isNaN(date.getTime()) ? t.unavailable : formatter.format(date)}</span>
    </div>
    <div className="v2-owner" title={name}><span aria-hidden="true">{names.length ? Array.from(names[0])[0] : '–'}</span>
      <bdi>{name}</bdi></div>
    <div className="v2-workflow">
      {stage === 'DISCUSSION' && deal.design_task_id && <small>{designLabel}</small>}
      {canMove && deal.stage === 'NEGOTIATION' && <small><CheckCircle2 size={13}/>{t.ready}</small>}
      {stage === 'DISCUSSION' && !['DISCUSSION','NEGOTIATION'].includes(deal.stage) && <small>{t.archived}</small>}
      {canMove && deal.stage === 'DISCUSSION' && <button className="v2-docs" type="button" disabled={pending}
        onClick={() => move(deal, 'SUBMIT_DOCUMENTS')}><FileUp size={14}/>{t.docs}</button>}
    </div>
    <div className="v2-actions">
      {options.length > 0 && <label className="v2-move"><ArrowRightLeft size={14}/><select value="" disabled={pending}
        aria-label={t.move + ' · ' + client} onChange={event => move(deal, event.target.value)}>
        <option value="" disabled>{t.move}</option>
        {options.map(key => <option value={key} key={key}>{stageLabel(key, lang)}</option>)}
      </select></label>}
      {canEdit && stage !== 'LOST' && followUp(deal.stage) !== 'review' && <button type="button" disabled={pending} aria-label={text.editDeal + ' · ' + client}
        title={text.editDeal} onClick={() => window.showCRMDealModal?.(id)}><Pencil size={14}/></button>}
      {canDeleteDeals && followUp(deal.stage) !== 'review' && <button type="button" disabled={pending} aria-label={text.deleteDeal + ' · ' + client}
        title={text.deleteDeal} onClick={() => window.deleteCrmDeal?.(id)}><Trash2 size={14}/></button>}
    </div>
  </article>;
}

function useRiyadhDay() {
  const [today,setToday] = useState(()=>crmDateInRiyadh(new Date()));
  useEffect(()=>{
    const refresh = () => setToday(crmDateInRiyadh(new Date()));
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{ clearInterval(timer); document.removeEventListener('visibilitychange',refresh); };
  },[]);
  return today;
}

function Workspace({ payload, lang, text, deals, canOpenDetails, canViewFinancials, canDeleteDeals,
  writeExcel, onDealStageChange, query, setQuery }) {
  const t = copy[lang];
  const s = salesCopy[lang];
  const [view,setView] = useState('pipeline');
  const [period,setPeriod] = useState('');
  const [drill,setDrill] = useState(null);
  const pipelineView = view === 'pipeline';
  const [owner, setOwner] = useState('');
  const [action, setAction] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [list, setList] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(new Set());
  const pending = useRef(new Set());
  const drag = useRef(null);
  const today = useRiyadhDay();
  const formatter = useMemo(() => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory' : 'en-GB',
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Riyadh' }), [lang]);
  const canInteract = payload.canInteractCrm === true;
  const canEdit = canInteract && payload.canEditDeal === true;
  const canMove = canInteract && payload.canChangeStage === true;
  const people = useMemo(()=>new Map(deals.flatMap(owners).map(p => [String(p.id), localizedEmployeeName(p, lang)])),[deals,lang]);
  const ownerName = id => id ? people.get(String(id)) || s.unknown : text.unassigned;
  const creators = useMemo(()=>new Map(deals.map(deal=>[deal.id,creatorInfo(deal,lang,payload.users)])),[deals,lang,payload.users]);
  const needle = searchKey(query);
  const matches = deals.filter(deal => {
    if (view !== 'followups' && !createdIn(deal,period,today)) return false;
    if (pipelineView && overdue && !isOverdue(deal, today)) return false;
    if (drill?.stage && visibleStage(deal.stage)!==drill.stage) return false;
    if (drill?.owner !== undefined && (!visibleStage(deal.stage) || primaryOwner(deal)!==drill.owner)) return false;
    const ids = ownerIds(deal);
    if (owner === 'unassigned' ? ids.length : owner && !ids.includes(owner)) return false;
    return !needle || searchKey([deal.title, deal.clientName, deal.details, deal.technical_description,
      deal.event_type, creators.get(deal.id).name, deal.created_by_employee?.full_name, deal.created_by_employee?.display_name_ar,
      ...owners(deal).flatMap(p => [localizedEmployeeName(p, 'ar'), localizedEmployeeName(p, 'en')])].join(' ')).includes(needle);
  });
  const counts = { documents: 0, closing: 0, review: 0 };
  for (const deal of matches) {
    const key = followUp(deal.stage);
    if (key) counts[key]++;
    if (deal.stage === 'DISCUSSION') counts.documents++;
  }
  const filtered = pipelineView && action ? matches.filter(d => action === 'documents' ? d.stage === 'DISCUSSION' : followUp(d.stage) === action) : matches;
  const summary = summarize(filtered,today,canViewFinancials);
  const {total} = summary;
  const clients = query || owner || action || overdue || drill || period
    ? new Set(filtered.map(d=>d.client_id || d.crm_clients?.id).filter(Boolean)).size
    : payload.clients?.length ?? new Set(deals.map(d=>d.client_id).filter(Boolean)).size;
  const { groups, review } = groupDeals(filtered);
  const switchView = next => {
    setView(next); setMessage(''); setDrill(null); setAction(''); setOverdue(false);
    if (next==='followups') setPeriod('');
  };
  const inspect = selection => { switchView('pipeline'); setDrill(selection); setList(true); };
  const reset = () => { setQuery(''); setOwner(''); setAction(''); setOverdue(false); setMessage(''); setDrill(null); setPeriod(''); };
  const move = async (deal, target) => {
    const id = String(deal.id);
    if (!canMove || !target || pending.current.has(id) || target === visibleStage(deal.stage)) return;
    if (!(deal.stage === 'DISCUSSION' && target === 'SUBMIT_DOCUMENTS') && !destinations(deal.stage).includes(target)) {
      setMessage(t.blocked);
      return;
    }
    setMessage('');
    pending.current.add(id);
    setBusy(new Set(pending.current));
    try {
      const result = await window.requestCrmWebMove(id, deal.stage, target, deal.title);
      if (result?.success && !['WON','LOST','SUBMIT_DOCUMENTS'].includes(target)) onDealStageChange(id, target);
      if (!result || result.reason === 'save_failed') setMessage(result?.message || t.failed);
    } catch {
      setMessage(t.failed);
    } finally {
      pending.current.delete(id);
      setBusy(new Set(pending.current));
    }
  };
  const renderCard = deal => <Card key={deal.id} creator={creators.get(deal.id)} {...{ deal, lang, text, t, canMove, canEdit, canOpenDetails,
    canViewFinancials, canDeleteDeals, move, formatter, list, today, drag }} pending={busy.has(String(deal.id))}/>;
  return <section className="crm-v2" data-workspace={view} aria-label="CRM V2">
    <div className="v2-heading">
      <h1>{t.title} <span dir="ltr">CRM V2</span></h1>
      <div className="v2-tools">
        {pipelineView && payload.canExportCrmDeals === true && <button type="button" className="v2-download"
          aria-haspopup="dialog" onClick={()=>setExportOpen(true)}><Download size={16}/>{text.exportDeals}<ChevronDown size={15}/></button>}
        {canInteract && <button type="button" onClick={() => window.showCRMClientModal?.()}><UserPlus size={16}/>{text.addClient}</button>}
        {canEdit && <button type="button" data-crm-new-deal className="v2-primary" onClick={() => window.showCRMDealModal?.()}><Plus size={17} strokeWidth={2.5}/>{text.newDeal}</button>}
      </div>
    </div>
    {exportOpen && pipelineView && payload.canExportCrmDeals === true && <ExportDialog
      key={payload.profile?.id} {...{payload, deals, filtered, lang, text, today, writeExcel}}
      hasFilters={Boolean(query || owner || action || overdue || drill || period)}
      close={()=>setExportOpen(false)}/>}
    <nav className="v2-nav" aria-label={s.views}>
      {Object.entries({pipeline:Columns3, insights:BarChart3, followups:ListChecks}).map(([key,Icon])=>
        <button key={key} type="button" data-view-v2={key} aria-pressed={view===key}
          onClick={()=>{if (view!==key) switchView(key);}}><Icon size={17}/>{s[key]}</button>)}
    </nav>
    {view!=='followups' && <div className="v2-metrics">
      {canViewFinancials && <Metric Icon={CircleDollarSign} name={text.totalPipeline} value={'SAR ' + money(total.openValue)}/>}
      {pipelineView ? <Metric Icon={Users} name={text.activeClients} value={clients}/>
        : canViewFinancials && <Metric Icon={CheckCircle2} name={s.value} value={'SAR ' + money(total.wonValue)}/>}
      <Metric Icon={Target} name={text.openDeals} value={total.open}/>
      {pipelineView ? <Metric Icon={CheckCircle2} name={t.rate} hint={t.rateHint} value={rateLabel(total)}/>
        : <Metric Icon={CalendarDays} name={t.overdue} value={total.overdue}/>}
    </div>}
    <div className="v2-controls">
      <label className="v2-search"><Search size={17}/><input type="search" placeholder={t.search} aria-label={t.search}
        value={query} onChange={e => setQuery(e.target.value)}/></label>
      <select data-owner-filter aria-label={t.owner} value={owner} onChange={e => setOwner(e.target.value)}>
        <option value="">{t.everyone}</option>
        {payload.profile?.id && <option value={payload.profile.id}>{t.mine}</option>}
        <option value="unassigned">{text.unassigned}</option>
        {[...people].filter(([id, name]) => name && id !== String(payload.profile?.id)).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      {(view==='insights' || period) && <select data-period aria-label={s.period} value={period} onChange={e=>setPeriod(e.target.value)}>
        <option value="">{s.allTime}</option><option value="month">{s.month}</option>
        <option value="30">{s.days30}</option><option value="90">{s.days90}</option>
      </select>}
      {pipelineView && <><select data-action-filter aria-label={t.next} value={action} onChange={e => setAction(e.target.value)}>
        <option value="">{t.any}</option>
        {Object.entries(counts).map(([key, count]) => <option key={key} value={key}>{t[key]} ({count})</option>)}
      </select>
      <button type="button" aria-pressed={overdue} onClick={() => setOverdue(!overdue)}><CalendarDays size={15}/>{t.overdue}</button>
      </>}
      {(query || owner || action || overdue || drill || period) && <button type="button" onClick={reset} aria-label={t.reset} title={t.reset}><X size={16}/></button>}
      {view!=='followups' && <span role="status">{filtered.length} / {deals.length} {t.count}</span>}
      {pipelineView && <div className="v2-switch">
        <button type="button" aria-pressed={!list} onClick={() => setList(false)}><Columns3 size={15}/>{t.board}</button>
        <button type="button" aria-pressed={list} onClick={() => setList(true)}><List size={15}/>{t.list}</button>
      </div>}
    </div>
    {drill && <div className="v2-drill">
      <strong>{drill.stage ? stageLabel(drill.stage,lang) : ownerName(drill.owner)}</strong>
      <button type="button" onClick={()=>switchView('insights')}>{s.back}</button>
    </div>}
    {view==='insights' && <Insights {...{summary,lang,text,t,ownerName,inspect}} financials={canViewFinancials}/>}
    {view==='followups' && <FollowUps {...{payload,lang,t,today,formatter,ownerName,creators,canEdit,canOpenDetails}} deals={filtered}/>}
    {pipelineView && <>
    {message && <p className="v2-notice" role="alert">{message}</p>}
    {!filtered.length && deals.length > 0 && <p className="v2-notice">{t.noMatches}</p>}
    {list ? <div className="v2-list">{filtered.length ? filtered.map(renderCard) : t.empty}</div> : <>
      <div id="crmDealPipelineBoard" className="v2-board" tabIndex={0} aria-label={text.pipeline}>
        {stages.map(key => <section key={key} id={'crm-col-' + key} data-lane={key} className="v2-lane"
          onDragOver={event => { if (drag.current) event.preventDefault(); }}
          onDrop={event => {
            event.preventDefault();
            const id = drag.current;
            drag.current = null;
            const deal = filtered.find(d => String(d.id) === id);
            if (deal && event.dataTransfer.getData('dealId') === id) move(deal, key);
          }}>
          <header><h2 id={'crm-header-' + key}>{stageLabel(key, lang)}</h2><span>{groups.get(key).length}</span></header>
          <div data-crm-stage-cards>{groups.get(key).length ? groups.get(key).map(renderCard)
            : <div data-crm-stage-empty>{t.empty}</div>}</div>
        </section>)}
      </div>
      {review.length > 0 && <div className="v2-review"><h2>{t.review}</h2>{review.map(renderCard)}</div>}
    </>}
    </>}
  </section>;
}

export const pipeline = { stages, visibleStage, stageLabel, destinations, creatorInfo };
const workspace = { View: Workspace };
export function mount(root, payload) { mountDashboard(root, payload, workspace); }
export { unmount };
