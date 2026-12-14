import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, BarChart3, BriefcaseBusiness, Building2, CalendarDays,
  CheckCircle2, CircleDollarSign, GripVertical, MoreHorizontal, Plus,
  Download, Search, Target, Trash2, Users
} from 'lucide-react';

const COPY = {
  en: {
    dashboard: 'Dashboard', employees: 'Employees', payroll: 'Payroll', time: 'Time & Attendance', crm: 'CRM',
    search: 'Search where in CRM', role: 'HR & Operations Manager', title: 'Client Relationship Management (CRM)',
    subtitle: 'Manage client relationships, active opportunities, and team follow-up from one workspace.',
    addClient: 'Add Client', newDeal: 'New Deal', pipeline: 'Deals Pipeline', pipelineHint: 'Drag cards to update the relationship stage.',
    addedBy: 'Added by', legacyClient: 'Legacy client', unknownCreator: 'Unknown creator',
    lead: 'Lead', contact: 'Qualification', presentation: 'Presentation', discussion: 'Discussion', negotiation: 'Negotiation', won: 'Won', lost: 'Lost',
    noDeals: 'No deals in this stage', tasks: 'My Assigned Tasks', interactions: 'Client Interaction Logs',
    assignments: 'Employee Assignments', analytics: 'Key Client Analytics', due: 'Due', linkedClient: 'Client',
    noTasks: 'No assigned CRM tasks', noActivity: 'No client activity yet', noAssignments: 'No assignments yet',
    acquisition: 'New Client Acquisition', revenue: 'Revenue by Client Industry', totalPipeline: 'Pipeline value',
    activeClients: 'Active clients', wonDeals: 'Won deals', openDeals: 'Open deals',
    activityLabel: 'Client activity', noAnalytics: 'No client analytics yet',
    exportDeals: 'Download Excel',
    exportDateRangeTitle: 'Choose a date range',
    exportDateRangeHelp: 'Only deals created within this range will be included. Dates use Riyadh time.',
    dealCreatedDate: 'Deal created date',
    fromDate: 'From',
    toDate: 'To',
    dealsInRange: 'deals in this range',
    noDealsInRange: 'No deals match this date range.',
    invalidDateRange: 'Choose a valid date range. The start date must be before the end date.',
    cancel: 'Cancel',
    account: 'account', accounts: 'accounts', today: 'Today', daysAgo: 'days ago', viewDeal: 'View deal', editDeal: 'Edit deal', deleteDeal: 'Delete deal', unassigned: 'Unassigned',
    approvalPending: 'Approval pending', approvalApproved: 'Approved', approvalRejected: 'Needs revision',
    designInProgress: 'In progress', designLate: 'Late', designCompleted: 'Complete',
    designApprovalPending: 'Design approval pending', designRejected: 'Design changes required'
  },
  ar: {
    dashboard: 'لوحة القيادة', employees: 'الموظفين', payroll: 'الرواتب', time: 'الوقت والحضور', crm: 'إدارة علاقات العملاء',
    search: 'ابحث في إدارة علاقات العملاء', role: 'مدير الموارد البشرية والعمليات', title: 'إدارة علاقات العملاء',
    subtitle: 'إدارة علاقات العملاء والفرص النشطة ومتابعة الفريق من مساحة عمل واحدة.',
    addClient: 'إضافة عميل', newDeal: 'صفقة جديدة', pipeline: 'مسار الصفقات', pipelineHint: 'اسحب البطاقات لتحديث مرحلة العلاقة.',
    addedBy: 'أُضيف بواسطة', legacyClient: 'عميل قديم', unknownCreator: 'المنشئ غير معروف',
    lead: 'عميل محتمل', contact: 'التأهيل', presentation: 'العرض التقديمي', discussion: 'المناقشة', negotiation: 'التفاوض', won: 'مكتسبة', lost: 'مفقودة',
    noDeals: 'لا توجد صفقات في هذه المرحلة', tasks: 'المهام المعينة لي', interactions: 'سجلات تفاعل العملاء',
    assignments: 'تعيينات الموظفين', analytics: 'تحليلات العملاء الرئيسية', due: 'الاستحقاق', linkedClient: 'العميل',
    noTasks: 'لا توجد مهام CRM معيّنة', noActivity: 'لا يوجد نشاط للعملاء بعد', noAssignments: 'لا توجد تعيينات بعد',
    acquisition: 'اكتساب عملاء جدد', revenue: 'الإيرادات حسب قطاع العميل', totalPipeline: 'قيمة مسار الصفقات',
    activeClients: 'العملاء النشطون', wonDeals: 'الصفقات الفائزة', openDeals: 'الصفقات المفتوحة',
    activityLabel: 'نشاط العميل', noAnalytics: 'لا توجد تحليلات للعملاء بعد',
    exportDeals: 'تنزيل Excel',
    exportDateRangeTitle: 'اختر نطاقاً زمنياً',
    exportDateRangeHelp: 'سيتم تضمين الصفقات المنشأة ضمن هذه الفترة فقط. التواريخ حسب توقيت الرياض.',
    dealCreatedDate: 'تاريخ إنشاء الصفقة',
    fromDate: 'من',
    toDate: 'إلى',
    dealsInRange: 'صفقة ضمن هذه الفترة',
    noDealsInRange: 'لا توجد صفقات ضمن هذا النطاق الزمني.',
    invalidDateRange: 'اختر نطاقاً زمنياً صحيحاً؛ يجب أن يسبق تاريخ البداية تاريخ النهاية.',
    cancel: 'إلغاء',
    account: 'حساب', accounts: 'حسابات', today: 'اليوم', daysAgo: 'أيام مضت', viewDeal: 'عرض الصفقة', editDeal: 'تعديل الصفقة', deleteDeal: 'حذف الصفقة', unassigned: 'غير معيّن',
    approvalPending: 'بانتظار الاعتماد', approvalApproved: 'معتمدة', approvalRejected: 'تحتاج تعديلاً',
    designInProgress: 'قيد التنفيذ', designLate: 'متأخر', designCompleted: 'مكتملة',
    designApprovalPending: 'بانتظار اعتماد التصميم', designRejected: 'التصميم يحتاج تعديلاً'
  }
};

const STAGES = [
  { key: 'LEAD', dbStage: 'LEAD', label: 'lead', tone: 'tw-bg-sky-500', soft: 'tw-bg-sky-50', border: 'tw-border-sky-200' },
  { key: 'CONTACT', dbStage: 'QUALIFICATION', label: 'contact', tone: 'tw-bg-cyan-500', soft: 'tw-bg-cyan-50', border: 'tw-border-cyan-200' },
  { key: 'DISCUSSION', dbStage: 'DISCUSSION', label: 'discussion', tone: 'tw-bg-indigo-500', soft: 'tw-bg-indigo-50', border: 'tw-border-indigo-200' },
  { key: 'PRESENTATION', dbStage: 'NEGOTIATION', label: 'presentation', tone: 'tw-bg-indigo-500', soft: 'tw-bg-indigo-50', border: 'tw-border-indigo-200' },
  { key: 'WON', dbStage: 'WON', label: 'won', tone: 'tw-bg-emerald-500', soft: 'tw-bg-emerald-50', border: 'tw-border-emerald-200' },
  { key: 'LOST', dbStage: 'LOST', label: 'lost', tone: 'tw-bg-slate-500', soft: 'tw-bg-slate-50', border: 'tw-border-slate-200' },
];

const normalizeStage = stage => {
  const value = String(stage || 'LEAD').toUpperCase();
  if (['CONTACTED', 'QUALIFICATION'].includes(value)) return 'CONTACT';
  if (['PITCH', 'PROPOSAL'].includes(value)) return 'PRESENTATION';
  if (value === 'NEGOTIATION') return 'PRESENTATION';
  return value;
};
const money = value => new Intl.NumberFormat('en-SA', { maximumFractionDigits: 0 }).format(Number(value || 0));
const localizedEmployeeName = (profile, lang) => {
  if (!profile) return '';
  const candidates = lang === 'ar'
    ? [profile.display_name_ar, profile.full_name_ar, profile.full_name_en, profile.full_name, profile.display_name, profile.name]
    : [profile.full_name_en, profile.full_name, profile.display_name, profile.name, profile.display_name_ar];
  return String(candidates.find(value => typeof value === 'string' && value.trim()) || '').trim();
};
const dateLabel = (value, locale) => value
  ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA' : 'en-SA', { day: 'numeric', month: 'short' }).format(new Date(value))
  : '—';

function EmployeeName({ profile, lang }) {
  const name = localizedEmployeeName(profile, lang) || COPY[lang].unassigned;
  return <span className="tw-inline-flex tw-min-w-0 tw-items-center tw-gap-1.5 tw-text-[11px] tw-font-semibold tw-text-slate-700" title={name}>
    {profile?.avatar_url ? <img className="tw-h-6 tw-w-6 tw-flex-none tw-rounded-full tw-object-cover" src={profile.avatar_url} alt="" /> : <Users size={14} className="tw-flex-none tw-text-blue-600" />}
    <span className="tw-break-words tw-text-start tw-leading-4">{name}</span>
  </span>;
}

function ClientCreatorBadge({ client, lang }) {
  if (!client) return null;
  const text = COPY[lang];
  const name = localizedEmployeeName(client.created_by_employee, lang);
  const hasRecordedAttribution = Object.prototype.hasOwnProperty.call(client, 'created_by');
  const label = name
    ? `${text.addedBy} ${name}`
    : hasRecordedAttribution && !client.created_by
      ? text.legacyClient
      : text.unknownCreator;
  return <span className="crm-client-creator-tag" dir="auto">{label}</span>;
}

function Metric({ icon: Icon, label, value, tone }) {
  return <div className="tw-flex tw-items-center tw-gap-3 tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-4 tw-shadow-panel">
    <span className={`tw-grid tw-h-10 tw-w-10 tw-place-items-center tw-rounded-xl ${tone}`}><Icon size={19} /></span>
    <span className="tw-grid"><small className="tw-text-[11px] tw-font-semibold tw-text-slate-500">{label}</small><strong className="tw-mt-0.5 tw-text-lg tw-font-black tw-text-slate-900">{value}</strong></span>
  </div>;
}

function exportCrmDealsToExcel(payload, deals, lang, dateRange) {
  const XLSX = window.XLSX;
  if (!XLSX?.utils || typeof XLSX.writeFile !== 'function') {
    window.showToast?.(lang === 'ar' ? 'تصدير Excel غير متاح. أعد تحميل الصفحة ثم حاول مرة أخرى.' : 'Excel export is unavailable. Please reload the page and try again.', 'danger');
    return false;
  }

  const headers = lang === 'ar'
    ? ['معرّف الصفقة', 'العميل', 'عنوان الصفقة', 'الحالة', 'المبلغ (ر.س)', 'تاريخ الإغلاق', 'مسندة إلى', 'نوع الفعالية', 'تاريخ التواصل الأول', 'وسيلة التواصل', 'كيف تعرف العميل علينا', 'وصف المشروع / العرض الفني']
    : ['Deal ID', 'Client', 'Deal', 'Status', 'Amount (SAR)', 'Closing Date', 'Assigned To', 'Event Type', 'First Contact Date', 'Contact Via', 'Heard About Us From', 'Technical Presentation / Project Description'];

  const rows = deals.map(deal => {
    const assignees = Array.isArray(deal.assignees) && deal.assignees.length
      ? deal.assignees
      : (deal.assignee ? [deal.assignee] : []);
    return {
      [headers[0]]: deal.id || '',
      [headers[1]]: deal.crm_clients?.name || deal.clientName || '',
      [headers[2]]: deal.title || '',
      [headers[3]]: deal.stage || '',
      [headers[4]]: payload.canViewFinancials && deal.amount != null ? Number(deal.amount) : '',
      [headers[5]]: deal.closing_date || '',
      [headers[6]]: assignees.map(person => localizedEmployeeName(person, lang)).filter(Boolean).join(', '),
      [headers[7]]: deal.event_type || '',
      [headers[8]]: deal.first_contact_date || '',
      [headers[9]]: deal.contact_method || '',
      [headers[10]]: deal.crm_clients?.lead_source || deal.lead_source || '',
      [headers[11]]: deal.technical_description || ''
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });
  worksheet['!cols'] = headers.map(header => ({
    wch: Math.min(48, Math.max(header.length + 2, ...rows.map(row => String(row[header] ?? '').length + 2), 12))
  }));
  worksheet['!autofilter'] = { ref: worksheet['!ref'] || 'A1' };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, lang === 'ar' ? 'صفقات CRM' : 'CRM Deals');
  XLSX.writeFile(workbook, 'crm-deals-' + dateRange.from + '-to-' + dateRange.to + '.xlsx');
  return true;
}

function crmDateInRiyadh(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function DealCard({ deal, lang, canOpenDetails, canDeleteDeals, canViewFinancials }) {
  const text = COPY[lang];
  const clientName = deal.clientName || deal.crm_clients?.name || deal.title || (lang === 'ar' ? 'عميل' : 'Client');
  const details = deal.details || deal.technical_description || deal.event_type || deal.title;
  const assignees = Array.isArray(deal.assignees) && deal.assignees.length
    ? deal.assignees
    : (deal.assignee ? [deal.assignee] : []);
  const profile = assignees[0] || {};
  const isLost = normalizeStage(deal.stage) === 'LOST';
  const designTaskStatus = String(deal.design_task_status || '').toUpperCase();
  const designDueDate = deal.design_task_due_date ? new Date(`${deal.design_task_due_date}T23:59:59`) : null;
  const designIsLate = designTaskStatus !== 'COMPLETED' && (designTaskStatus === 'LATE' || (designDueDate && designDueDate < new Date()));
  const designBadge = ['DISCUSSION', 'PRESENTATION'].includes(normalizeStage(deal.stage)) && deal.design_task_id
    ? designIsLate
      ? { label: text.designLate, classes: 'tw-bg-rose-50 tw-text-rose-700 tw-ring-1 tw-ring-rose-200' }
      : designTaskStatus === 'COMPLETED'
        ? { label: text.designCompleted, classes: 'tw-bg-emerald-50 tw-text-emerald-700 tw-ring-1 tw-ring-emerald-200' }
        : { label: text.designInProgress, classes: 'tw-bg-amber-50 tw-text-amber-700 tw-ring-1 tw-ring-amber-200' }
    : null;
  const workflowBadge = designBadge;
  const openDetails = () => {
    if (!canOpenDetails) return;
    if (isLost) window.openLostDealSummaryModal?.(deal);
    else window.openDealWorkflowModal?.(String(deal.id));
  };
  return <article id={`deal-card-${deal.id}`} draggable onDragStart={event => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('dealId', String(deal.id));
    event.dataTransfer.setData('oldStage', String(deal.stage || 'LEAD'));
    window.dragDeal?.(event.nativeEvent, String(deal.id));
  }} onClick={event => {
    if (!event.target.closest('button, a, input, select, textarea')) openDetails();
  }} onKeyDown={event => {
    if (canOpenDetails && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openDetails();
    }
  }} role={canOpenDetails ? 'button' : undefined} tabIndex={canOpenDetails ? 0 : undefined} aria-label={canOpenDetails ? `${text.viewDeal}: ${clientName}` : undefined} className={`kanban-card tw-group tw-relative tw-mb-3 tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-4 tw-shadow-panel tw-transition hover:-tw-translate-y-0.5 hover:tw-border-blue-200 hover:tw-shadow-float ${canOpenDetails ? 'tw-cursor-pointer focus:tw-outline-none focus:tw-ring-2 focus:tw-ring-blue-400' : ''}`} data-stage={deal.stage} data-workflow-status={deal.workflow_status || 'NOT_STARTED'}>
    <div className="tw-flex tw-items-start tw-gap-2">
      <GripVertical size={16} className="tw-mt-0.5 tw-flex-none tw-cursor-grab tw-text-slate-300 group-hover:tw-text-blue-400" />
      <div className="tw-min-w-0 tw-flex-1">
        <div className="tw-flex tw-items-start tw-justify-between tw-gap-2"><div className="tw-grid tw-min-w-0 tw-gap-1"><h4 className="tw-m-0 tw-line-clamp-2 tw-text-sm tw-font-extrabold tw-leading-5 tw-text-slate-900">{clientName}</h4><ClientCreatorBadge client={deal.crm_clients} lang={lang} /></div></div>
        <p className="tw-mb-3 tw-mt-1.5 tw-line-clamp-2 tw-min-h-9 tw-text-xs tw-leading-[18px] tw-text-slate-500">{details}</p>
        {workflowBadge && <span className={`tw-mb-2 tw-inline-flex tw-rounded-full tw-px-2 tw-py-1 tw-text-[9px] tw-font-black ${workflowBadge.classes}`}>{workflowBadge.label}</span>}
        <div className="tw-flex tw-items-center tw-justify-between tw-gap-2 tw-border-t tw-border-slate-100 tw-pt-3">
          <span className="tw-flex tw-items-center tw-gap-1.5 tw-text-[11px] tw-font-semibold tw-text-slate-500"><CalendarDays size={13} />{dateLabel(deal.closing_date || deal.created_at, lang)}</span>
          <span className="tw-flex tw-min-w-0 tw-flex-1 tw-flex-wrap tw-justify-end tw-gap-x-2 tw-gap-y-1">
            {assignees.length ? assignees.map(person => <EmployeeName key={person.id} profile={person} lang={lang} />) : <EmployeeName profile={profile} lang={lang} />}
          </span>
        </div>
        {canViewFinancials && Number(deal.amount || 0) > 0 && <div className="tw-mt-2 tw-flex tw-items-center tw-gap-1 tw-text-[11px] tw-font-bold tw-text-emerald-700"><CircleDollarSign size={13} />SAR {money(deal.amount)}</div>}
      </div>
      <div className="tw-flex tw-flex-col tw-gap-1 tw-opacity-0 tw-transition group-hover:tw-opacity-100 focus-within:tw-opacity-100">
        <button aria-label={text.viewDeal} title={text.viewDeal} onClick={event => { event.stopPropagation(); openDetails(); }} className="tw-grid tw-h-7 tw-w-7 tw-place-items-center tw-rounded-lg tw-border-0 tw-bg-slate-50 tw-text-slate-500 hover:tw-bg-blue-50 hover:tw-text-blue-700"><Search size={13} /></button>
        {!isLost && <button aria-label={text.editDeal} title={text.editDeal} onClick={event => { event.stopPropagation(); window.showCRMDealModal?.(String(deal.id)); }} className="tw-grid tw-h-7 tw-w-7 tw-place-items-center tw-rounded-lg tw-border-0 tw-bg-slate-50 tw-text-slate-500 hover:tw-bg-blue-50 hover:tw-text-blue-700"><MoreHorizontal size={14} /></button>}
        {canDeleteDeals && <button aria-label={text.deleteDeal} title={text.deleteDeal} onClick={event => { event.stopPropagation(); window.deleteCrmDeal?.(String(deal.id)); }} className="tw-grid tw-h-7 tw-w-7 tw-place-items-center tw-rounded-lg tw-border-0 tw-bg-rose-50 tw-text-rose-600 hover:tw-bg-rose-100 hover:tw-text-rose-700"><Trash2 size={13} /></button>}
      </div>
    </div>
  </article>;
}

function PipelineBoard({ lang, deals, onDealStageChange, canOpenDetails, canDeleteDeals, canViewFinancials }) {
  const text = COPY[lang];
  const handleDrop = async (event, stage) => {
    event.preventDefault();
    if (stage.historical) return;
    const dealId = event.dataTransfer.getData('dealId');
    const deal = deals.find(item => String(item.id) === String(dealId));
    if (!deal) return;
    const oldStage = deal.stage;
    if (oldStage === stage.dbStage || normalizeStage(oldStage) === stage.key) return;
    const workflowRequired = oldStage === 'DISCUSSION' && stage.dbStage === 'NEGOTIATION';
    if (workflowRequired) {
      await window.dropDeal?.(event.nativeEvent, stage.dbStage);
      return;
    }
    const requiresDetails = ['DISCUSSION', 'NEGOTIATION', 'WON', 'LOST'].includes(stage.dbStage);
    const canMoveImmediately = !requiresDetails;
    if (canMoveImmediately) onDealStageChange(dealId, stage.dbStage);
    const result = await window.dropDeal?.(event.nativeEvent, stage.dbStage);
    if (canMoveImmediately && !result?.success) onDealStageChange(dealId, oldStage);
  };
  return <section className="tw-rounded-3xl tw-border tw-border-slate-200 tw-bg-white tw-p-4 tw-shadow-panel sm:tw-p-5">
    <div className="tw-mb-4 tw-flex tw-flex-wrap tw-items-end tw-justify-between tw-gap-2">
      <div><h2 className="tw-m-0 tw-flex tw-items-center tw-gap-2 tw-text-base tw-font-black tw-text-slate-900"><Target size={19} className="tw-text-blue-600" />{text.pipeline}</h2><p className="tw-mb-0 tw-mt-1 tw-text-xs tw-text-slate-500">{text.pipelineHint}</p></div>
      <span className="tw-rounded-full tw-bg-slate-100 tw-px-3 tw-py-1 tw-text-[11px] tw-font-bold tw-text-slate-600">{deals.length} {lang === 'ar' ? 'صفقة' : 'deals'}</span>
    </div>
    <div id="crmDealPipelineBoard" className="tw-flex tw-snap-x tw-gap-4 tw-overflow-x-auto tw-pb-2 [scrollbar-width:thin]">
      {STAGES.filter(stage => !stage.historical || deals.some(deal => normalizeStage(deal.stage) === stage.key)).map(stage => {
        const stageDeals = deals.filter(deal => normalizeStage(deal.stage) === stage.key);
        return <section key={stage.key} id={`crm-col-${stage.key}`} onDragOver={event => event.preventDefault()} onDrop={event => handleDrop(event, stage)} className={`kanban-col tw-min-h-[390px] tw-w-[286px] tw-flex-none tw-snap-start tw-rounded-2xl tw-border tw-p-3 ${stage.soft} ${stage.border}`}>
          <header className="tw-mb-3 tw-flex tw-items-center tw-justify-between tw-gap-2 tw-px-1"><h3 id={`crm-header-${stage.key}`} className="tw-m-0 tw-flex tw-items-center tw-gap-2 tw-text-xs tw-font-black tw-uppercase tw-tracking-[.08em] tw-text-slate-700"><i className={`tw-h-2.5 tw-w-2.5 tw-rounded-full ${stage.tone}`} />{text[stage.label]}</h3><span className="tw-grid tw-h-6 tw-min-w-6 tw-place-items-center tw-rounded-full tw-bg-white tw-px-1.5 tw-text-[10px] tw-font-black tw-text-slate-600 tw-shadow-sm">{stageDeals.length}</span></header>
          <div data-crm-stage-cards className="tw-min-h-[320px]">{stageDeals.map(deal => <DealCard key={deal.id} deal={deal} lang={lang} canOpenDetails={canOpenDetails} canDeleteDeals={canDeleteDeals} canViewFinancials={canViewFinancials} />)}{stageDeals.length === 0 && <div data-crm-stage-empty className="tw-grid tw-min-h-32 tw-place-items-center tw-rounded-2xl tw-border tw-border-dashed tw-border-slate-300 tw-bg-white/50 tw-p-4 tw-text-center tw-text-xs tw-text-slate-400">{text.noDeals}</div>}</div>
        </section>;
      })}
    </div>
  </section>;
}

function WidgetShell({ icon: Icon, title, children, accent = 'tw-bg-blue-50 tw-text-blue-700' }) {
  return <section className="tw-min-w-0 tw-rounded-3xl tw-border tw-border-slate-200 tw-bg-white tw-p-5 tw-shadow-panel">
    <header className="tw-mb-4 tw-flex tw-items-center tw-gap-3"><span className={`tw-grid tw-h-9 tw-w-9 tw-place-items-center tw-rounded-xl ${accent}`}><Icon size={18} /></span><h3 className="tw-m-0 tw-text-sm tw-font-black tw-text-slate-900">{title}</h3></header>{children}
  </section>;
}

function TasksWidget({ lang, tasks, deals }) {
  const text = COPY[lang];
  const rows = tasks.slice(0, 4).map(task => {
    const linked = deals.find(deal => deal.client_id && deal.client_id === (task.client_id || task.crm_client_id));
    return { ...task, clientName: linked?.clientName || linked?.crm_clients?.name || linked?.title || '—' };
  });
  return <WidgetShell icon={CheckCircle2} title={text.tasks} accent="tw-bg-emerald-50 tw-text-emerald-700"><div className="tw-grid tw-gap-2.5">{rows.length ? rows.map(task => <div key={task.id} className="tw-flex tw-items-start tw-gap-3 tw-rounded-2xl tw-border tw-border-slate-100 tw-bg-slate-50/70 tw-p-3"><button className="tw-mt-0.5 tw-h-4 tw-w-4 tw-flex-none tw-rounded-full tw-border-2 tw-border-emerald-400 tw-bg-white" aria-label={task.title} /><div className="tw-min-w-0 tw-flex-1"><strong className="tw-block tw-truncate tw-text-xs tw-text-slate-800">{task.displayTitle || task.title}</strong><span className="tw-mt-1 tw-flex tw-flex-wrap tw-gap-x-2 tw-gap-y-1 tw-text-[10px] tw-text-slate-500"><em className="tw-not-italic">{text.due}: {dateLabel(task.due_date, lang)}</em><em className="tw-not-italic">{text.linkedClient}: {task.clientName}</em></span></div></div>) : <p className="tw-m-0 tw-py-8 tw-text-center tw-text-xs tw-text-slate-400">{text.noTasks}</p>}</div></WidgetShell>;
}

function ActivityWidget({ lang, activity }) {
  const text = COPY[lang];
  const rows = activity.slice(0, 4);
  return <WidgetShell icon={Activity} title={text.interactions} accent="tw-bg-violet-50 tw-text-violet-700"><div className="tw-relative tw-grid tw-gap-0 before:tw-absolute before:tw-bottom-3 before:tw-start-[7px] before:tw-top-3 before:tw-w-px before:tw-bg-slate-200">{rows.length ? rows.map((item, index) => <div key={item.id || index} className="tw-relative tw-grid tw-grid-cols-[16px_minmax(0,1fr)] tw-gap-3 tw-pb-4 last:tw-pb-0"><i className="tw-relative tw-z-10 tw-mt-1 tw-h-3.5 tw-w-3.5 tw-rounded-full tw-border-[3px] tw-border-white tw-bg-violet-500 tw-ring-1 tw-ring-violet-200" /><div className="tw-min-w-0"><span className="tw-flex tw-items-center tw-justify-between tw-gap-2"><strong className="tw-truncate tw-text-xs tw-text-slate-800">{String(item.action || text.activityLabel).replaceAll('_', ' ')}</strong><small className="tw-flex-none tw-text-[9px] tw-text-slate-400">{dateLabel(item.created_at, lang)}</small></span><p className="tw-mb-0 tw-mt-1 tw-text-[10px] tw-leading-4 tw-text-slate-500">{localizedEmployeeName(item.profiles, lang) || (lang === 'ar' ? 'فريق مُقام' : 'Mogam team')} · {item.client || item.crm_deals?.crm_clients?.name || item.crm_deals?.title || 'CRM'}</p></div></div>) : <p className="tw-m-0 tw-py-8 tw-text-center tw-text-xs tw-text-slate-400">{text.noActivity}</p>}</div></WidgetShell>;
}

function AssignmentsWidget({ lang, deals, users }) {
  const text = COPY[lang];
  const byUser = useMemo(() => {
    const groups = new Map();
    deals.filter(deal => deal.assigned_to || deal.assignee).forEach(deal => {
      const key = String(deal.assigned_to || deal.assignee?.id || deal.assignee?.initials || 'team');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(deal);
    });
    return [...groups.entries()].slice(0, 6).map(([id, assignedDeals]) => ({ profile: users.find(user => String(user.id) === id) || assignedDeals[0].assignee || { full_name: lang === 'ar' ? 'فريق مُقام' : 'Mogam team' }, deals: assignedDeals }));
  }, [deals, users, lang]);
  return <WidgetShell icon={Users} title={text.assignments} accent="tw-bg-cyan-50 tw-text-cyan-700"><div className="tw-grid tw-grid-cols-2 tw-gap-2.5">{byUser.length ? byUser.map((item, index) => <div key={item.profile.id || index} className="tw-rounded-2xl tw-border tw-border-slate-100 tw-bg-slate-50/70 tw-p-3 tw-text-center"><span className="tw-flex tw-justify-center"><EmployeeName profile={item.profile} lang={lang} /></span><small className="tw-mt-1 tw-block tw-text-[9px] tw-font-semibold tw-text-cyan-700">{item.deals.length} {item.deals.length === 1 ? text.account : text.accounts}</small></div>) : <p className="tw-col-span-2 tw-m-0 tw-py-8 tw-text-center tw-text-xs tw-text-slate-400">{text.noAssignments}</p>}</div></WidgetShell>;
}

function AnalyticsWidget({ lang, deals, clients, canViewFinancials }) {
  const text = COPY[lang];
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - (5 - index));
    return { key: `${date.getFullYear()}-${date.getMonth()}`, label: new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en', { month: 'short' }).format(date), count: 0 };
  });
  const monthByKey = new Map(months.map(month => [month.key, month]));
  clients.forEach(client => {
    const createdAt = new Date(client.created_at);
    const month = monthByKey.get(`${createdAt.getFullYear()}-${createdAt.getMonth()}`);
    if (!Number.isNaN(createdAt.getTime()) && month) month.count += 1;
  });
  const maxMonthCount = Math.max(0, ...months.map(month => month.count));
  const clientById = new Map(clients.map(client => [String(client.id), client]));
  const industryRevenue = deals.reduce((result, deal) => {
    const client = clientById.get(String(deal.client_id));
    const key = String(client?.industry || '').trim();
    const amount = Number(deal.amount || 0);
    if (key && amount > 0) result[key] = (result[key] || 0) + amount;
    return result;
  }, {});
  const industries = Object.entries(industryRevenue).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const industryTotal = industries.reduce((sum, [, count]) => sum + count, 0);
  let cursor = 0;
  const colors = ['var(--chart-series-1)', 'var(--chart-series-5)', 'var(--chart-series-3)'];
  const segments = industries.map(([, count], index) => {
    const start = cursor;
    cursor += industryTotal ? (count / industryTotal) * 100 : 0;
    return `${colors[index]} ${start}% ${cursor}%`;
  });
  const doughnutBackground = segments.length ? `conic-gradient(${segments.join(', ')})` : 'var(--color-bg-base)';
  return <WidgetShell icon={BarChart3} title={text.analytics} accent="tw-bg-amber-50 tw-text-amber-700"><div className={`tw-grid tw-gap-4 ${canViewFinancials ? 'tw-grid-cols-2' : 'tw-grid-cols-1'}`}><div className="tw-min-w-0"><p className="tw-m-0 tw-text-[10px] tw-font-bold tw-text-slate-500">{text.acquisition}</p><div className="tw-mt-4 tw-flex tw-h-24 tw-items-end tw-gap-1.5">{months.map(month => <span key={month.key} title={`${month.label}: ${month.count}`} className="crm-acquisition-chart-bar tw-flex-1 tw-rounded-t-md" style={{ height: maxMonthCount ? `${Math.max(8, (month.count / maxMonthCount) * 100)}%` : '0%' }} />)}</div><div className="tw-mt-2 tw-flex tw-justify-between tw-text-[8px] tw-text-slate-400"><span>{months[0].label}</span><span>{months[5].label}</span></div></div>{canViewFinancials && <div className="tw-min-w-0"><p className="tw-m-0 tw-text-[10px] tw-font-bold tw-text-slate-500">{text.revenue}</p>{industries.length ? <><div className="tw-mx-auto tw-mt-3 tw-h-20 tw-w-20 tw-rounded-full" style={{ background: doughnutBackground }}><div className="tw-relative tw-left-1/2 tw-top-1/2 tw-h-11 tw-w-11 -tw-translate-x-1/2 -tw-translate-y-1/2 tw-rounded-full tw-bg-white" /></div><div className="tw-mt-3 tw-grid tw-gap-1">{industries.map(([label, amount], index) => <span key={label} className="tw-flex tw-items-center tw-gap-1.5 tw-text-[8px] tw-text-slate-500"><i className={`tw-h-2 tw-w-2 tw-rounded-full ${['tw-bg-blue-600', 'tw-bg-emerald-500', 'tw-bg-amber-500'][index]}`} />{label} · SAR {money(amount)}</span>)}</div></> : <p className="tw-m-0 tw-py-10 tw-text-center tw-text-[10px] tw-text-slate-400">{text.noAnalytics}</p>}</div>}</div></WidgetShell>;
}

function CrmDashboard({ payload = {}, workspace }) {
  const Workspace = workspace?.View;
  const lang = payload.lang === 'en' ? 'en' : 'ar';
  const text = COPY[lang];
  const [query, setQuery] = useState('');
  const [exportRange, setExportRange] = useState({ from: '', to: '' });
  const [isExportRangeOpen, setIsExportRangeOpen] = useState(false);
  const accessValues = [payload.role, payload.profile?.role, payload.profile?.job_title]
    .map(value => String(value || '').trim().toUpperCase().replace(/[_-]+/g, ' '));
  const canOpenDetails = payload.canInteractCrm === true || accessValues.some(value =>
    ['ADMIN', 'OWNER', 'ROLE SYSTEM ADMIN', 'SYSTEM ADMIN', 'MANAGER', 'CEO', 'GM', 'GENERAL MANAGER'].includes(value)
      || /\b(MANAGER|SALES|MARKETING)\b/.test(value)
  );
  const canDeleteDeals = window.canCurrentUserDeleteCrmDeals?.() === true;
  const canViewFinancials = payload.canViewFinancials === true;
  const sourceDeals = useMemo(() => (payload.deals || []).map(deal => {
    const ids = Array.isArray(deal.assignee_ids) && deal.assignee_ids.length
      ? deal.assignee_ids.map(String)
      : (deal.assigned_to ? [String(deal.assigned_to)] : []);
    const assignees = ids.map(id => payload.users?.find(user => String(user.id) === id)).filter(Boolean);
    return {
      ...deal,
      clientName: deal.crm_clients?.name,
      assignee: assignees[0] || payload.users?.find(user => String(user.id) === String(deal.assigned_to)),
      assignees
    };
  }), [payload.deals, payload.users]);
  const [deals, setDeals] = useState(sourceDeals);
  useEffect(() => setDeals(sourceDeals), [sourceDeals]);
  const handleDealStageChange = (dealId, stage) => {
    setDeals(previous => previous.map(deal => String(deal.id) === String(dealId) ? { ...deal, stage } : deal));
  };
  const handleDealDelete = dealId => {
    setDeals(previous => previous.filter(deal => String(deal.id) !== String(dealId)));
  };
  useEffect(() => {
    window.setCrmDealStageLocally = handleDealStageChange;
    window.removeCrmDealLocally = handleDealDelete;
    return () => {
      if (window.setCrmDealStageLocally === handleDealStageChange) delete window.setCrmDealStageLocally;
      if (window.removeCrmDealLocally === handleDealDelete) delete window.removeCrmDealLocally;
    };
  }, []);
  const filteredDeals = useMemo(() => {
    const value = query.trim().toLocaleLowerCase(lang === 'ar' ? 'ar' : 'en');
    if (!value) return deals;
    return deals.filter(deal => [deal.title, deal.clientName, deal.crm_clients?.name, deal.details, deal.technical_description, deal.event_type].filter(Boolean).join(' ').toLocaleLowerCase(lang === 'ar' ? 'ar' : 'en').includes(value));
  }, [deals, query, lang]);
  const rangeIsValid = Boolean(exportRange.from && exportRange.to && exportRange.from <= exportRange.to);
  const exportDealsInRange = useMemo(() => {
    if (!rangeIsValid) return [];
    return deals.filter(deal => {
      const createdDate = crmDateInRiyadh(deal.created_at);
      return createdDate && createdDate >= exportRange.from && createdDate <= exportRange.to;
    });
  }, [deals, exportRange.from, exportRange.to, rangeIsValid]);
  const openExportRange = () => {
    const today = crmDateInRiyadh(new Date());
    setExportRange({ from: today ? today.slice(0, 7) + '-01' : '', to: today });
    setIsExportRangeOpen(true);
  };
  const downloadExportRange = () => {
    if (!rangeIsValid || !exportDealsInRange.length) return;
    const exportRows = workspace
      ? exportDealsInRange.map(deal => ({ ...deal, stage: workspace.stageLabel(deal.stage, lang) }))
      : exportDealsInRange;
    if (exportCrmDealsToExcel(payload, exportRows, lang, exportRange)) setIsExportRangeOpen(false);
  };
  const openDeals = deals.filter(deal => !['WON', 'LOST'].includes(normalizeStage(deal.stage)));
  const wonDeals = deals.filter(deal => normalizeStage(deal.stage) === 'WON');
  const pipelineValue = openDeals.reduce((sum, deal) => sum + Number(deal.amount || 0), 0);
  return <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="mogam-crm-react tw-min-w-0 tw-w-full tw-bg-transparent tw-font-sans tw-text-ink">
        <div className="tw-mx-auto tw-w-full tw-max-w-[1800px]">
          {Workspace ? <Workspace payload={payload} lang={lang} text={text} deals={deals}
            canOpenDetails={canOpenDetails} canDeleteDeals={canDeleteDeals} canViewFinancials={canViewFinancials}
            openExportRange={openExportRange} onDealStageChange={handleDealStageChange}
            query={query} setQuery={setQuery} /> : <>
          <section className="page-header tw-flex-wrap tw-gap-4"><div className="tw-max-w-3xl"><span className="tw-mb-2 tw-inline-flex tw-items-center tw-gap-1.5 tw-rounded-full tw-bg-blue-50 tw-px-3 tw-py-1 tw-text-[10px] tw-font-black tw-uppercase tw-tracking-[.12em] tw-text-blue-700"><BriefcaseBusiness size={13} />Mogam CRM</span><h1 className="page-title tw-m-0">{text.title}</h1><p className="page-subtitle tw-mb-0 tw-mt-2">{text.subtitle}</p></div><div className="tw-flex tw-w-full tw-flex-wrap tw-items-center tw-justify-end tw-gap-3 sm:tw-w-auto"><label className="search-container crm-dashboard-search tw-m-0 tw-min-w-0 tw-flex-1 sm:tw-w-72 sm:tw-flex-none"><Search size={18} className="search-icon tw-m-0 tw-flex-none" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={text.search} className="search-input" /></label>{payload.canExportCrmDeals && <button type="button" onClick={openExportRange} className="btn btn-secondary tw-inline-flex tw-min-h-10 tw-items-center tw-justify-center tw-gap-2"><Download size={17} />{text.exportDeals}</button>}<button type="button" data-crm-new-deal onClick={() => window.showCRMDealModal?.()} className="btn btn-primary tw-inline-flex tw-min-h-10 tw-items-center tw-justify-center tw-gap-2"><Plus size={17} />{text.newDeal}</button><button type="button" onClick={() => window.showCRMClientModal?.()} className="btn btn-secondary tw-inline-flex tw-min-h-10 tw-items-center tw-justify-center tw-gap-2"><Building2 size={17} />{text.addClient}</button></div></section>
          <section className="tw-mb-5 tw-grid tw-grid-cols-1 tw-gap-3 sm:tw-grid-cols-2 xl:tw-grid-cols-4">{canViewFinancials && <Metric icon={CircleDollarSign} label={text.totalPipeline} value={`SAR ${money(pipelineValue)}`} tone="tw-bg-blue-50 tw-text-blue-700" />}<Metric icon={Building2} label={text.activeClients} value={payload.clients?.length || new Set(deals.map(deal => deal.clientName)).size} tone="tw-bg-cyan-50 tw-text-cyan-700" /><Metric icon={Target} label={text.openDeals} value={openDeals.length} tone="tw-bg-amber-50 tw-text-amber-700" /><Metric icon={CheckCircle2} label={text.wonDeals} value={wonDeals.length} tone="tw-bg-emerald-50 tw-text-emerald-700" /></section>
          <PipelineBoard lang={lang} deals={filteredDeals} onDealStageChange={handleDealStageChange} canOpenDetails={canOpenDetails} canDeleteDeals={canDeleteDeals} canViewFinancials={canViewFinancials} />
          </>}
          <section className="tw-mt-5 tw-grid tw-grid-cols-1 tw-gap-4 md:tw-grid-cols-2 2xl:tw-grid-cols-4"><TasksWidget lang={lang} tasks={payload.tasks || []} deals={deals} /><ActivityWidget lang={lang} activity={payload.activity || []} /><AssignmentsWidget lang={lang} deals={deals} users={payload.users || []} /><AnalyticsWidget lang={lang} deals={deals} clients={payload.clients || []} canViewFinancials={canViewFinancials} /></section>
          {isExportRangeOpen && <div className="tw-fixed tw-inset-0 tw-grid tw-place-items-center tw-bg-slate-950/55 tw-p-4" style={{ zIndex: 10000 }} onClick={event => { if (event.target === event.currentTarget) setIsExportRangeOpen(false); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="crm-export-range-title" className="tw-w-full tw-max-w-lg tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-5 tw-shadow-2xl sm:tw-p-6" onKeyDown={event => { if (event.key === 'Escape') setIsExportRangeOpen(false); }}>
              <h2 id="crm-export-range-title" className="tw-m-0 tw-text-lg tw-font-black tw-text-slate-900">{text.exportDateRangeTitle}</h2>
              <p className="tw-mb-5 tw-mt-2 tw-text-sm tw-leading-6 tw-text-slate-600">{text.exportDateRangeHelp}</p>
              <p className="tw-mb-2 tw-text-xs tw-font-bold tw-text-slate-700">{text.dealCreatedDate}</p>
              <div className="tw-grid tw-grid-cols-1 tw-gap-3 sm:tw-grid-cols-2">
                <label className="tw-grid tw-gap-1.5"><span className="tw-text-xs tw-font-semibold tw-text-slate-600">{text.fromDate}</span><input type="date" value={exportRange.from} max={exportRange.to || undefined} onChange={event => setExportRange(range => ({ ...range, from: event.target.value }))} className="tw-min-h-11 tw-w-full tw-rounded-xl tw-border tw-border-slate-300 tw-bg-white tw-px-3 tw-text-sm tw-text-slate-900 focus:tw-border-blue-500 focus:tw-outline-none focus:tw-ring-2 focus:tw-ring-blue-100" /></label>
                <label className="tw-grid tw-gap-1.5"><span className="tw-text-xs tw-font-semibold tw-text-slate-600">{text.toDate}</span><input type="date" value={exportRange.to} min={exportRange.from || undefined} max={crmDateInRiyadh(new Date()) || undefined} onChange={event => setExportRange(range => ({ ...range, to: event.target.value }))} className="tw-min-h-11 tw-w-full tw-rounded-xl tw-border tw-border-slate-300 tw-bg-white tw-px-3 tw-text-sm tw-text-slate-900 focus:tw-border-blue-500 focus:tw-outline-none focus:tw-ring-2 focus:tw-ring-blue-100" /></label>
              </div>
              <p className="tw-mb-5 tw-mt-3 tw-text-xs tw-text-slate-600" aria-live="polite">{rangeIsValid ? String(exportDealsInRange.length) + ' ' + text.dealsInRange : text.invalidDateRange}{rangeIsValid && exportDealsInRange.length === 0 ? ' ' + text.noDealsInRange : ''}</p>
              <div className="tw-flex tw-flex-wrap tw-justify-end tw-gap-2"><button type="button" onClick={() => setIsExportRangeOpen(false)} className="btn btn-secondary">{text.cancel}</button><button type="button" onClick={downloadExportRange} disabled={!rangeIsValid || exportDealsInRange.length === 0} className="btn btn-primary disabled:tw-cursor-not-allowed disabled:tw-opacity-50"><Download size={16} />{text.exportDeals}</button></div>
            </section>
          </div>}
        </div>
  </div>;
}

let activeRoot = null;
let activeElement = null;

export { localizedEmployeeName, ClientCreatorBadge, crmDateInRiyadh, money };

export function mount(element, payload, workspace) {
  if (!element) return;
  if (activeRoot && activeElement !== element) activeRoot.unmount();
  if (!activeRoot || activeElement !== element) {
    activeRoot = createRoot(element);
    activeElement = element;
  }
  activeRoot.render(<CrmDashboard key={workspace ? payload.profile?.id : undefined} payload={payload} workspace={workspace} />);
}

export function unmount() {
  if (activeRoot) activeRoot.unmount();
  activeRoot = null;
  activeElement = null;
}
