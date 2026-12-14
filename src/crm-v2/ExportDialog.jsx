import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Download, FileSpreadsheet, X } from 'lucide-react';
import { dayOf, shiftDay } from './sales.mjs';
import { stageLabel } from './pipeline.mjs';
import './export.css';

const labels = {
  en: {
    title: 'Download CRM deals', hint: 'Choose when deals were created. Both dates are included, in Riyadh time.',
    today: 'Today', week: 'Last 7 days', recent: 'Last 30 days', month: 'This month', previous: 'Last month',
    all: 'All dates', custom: 'Custom dates', count: 'Deals to download', filtered: 'Apply current pipeline filters',
    invalid: 'Choose both dates, starting with the earlier date. Dates cannot be in the future.',
    failed: 'Could not create the Excel file. Please try again.'
  },
  ar: {
    title: 'تنزيل الصفقات', hint: 'اختر فترة إنشاء الصفقات. تشمل الفترة يومي البداية والنهاية بتوقيت الرياض.',
    today: 'اليوم', week: 'آخر ٧ أيام', recent: 'آخر ٣٠ يومًا', month: 'هذا الشهر', previous: 'الشهر الماضي',
    all: 'كل التواريخ', custom: 'تاريخ مخصص', count: 'عدد الصفقات للتنزيل', filtered: 'تطبيق عوامل التصفية الحالية',
    invalid: 'اختر تاريخ البداية ثم تاريخ النهاية. لا يمكن اختيار تاريخ في المستقبل.',
    failed: 'تعذر إنشاء ملف Excel. يرجى المحاولة مرة أخرى.'
  }
};

function interval(key, today, earliest) {
  const first = today.slice(0,7) + '-01';
  const last = shiftDay(first,-1);
  const to = key === 'previous' ? last : today;
  const from = {
    today, week: shiftDay(today,-6), recent: shiftDay(today,-29),
    month: first, previous: last.slice(0,7) + '-01', all: earliest
  }[key];
  return { from, to };
}

export function ExportDialog({payload, deals, filtered, hasFilters, lang, text, today, writeExcel, close}) {
  const modal = useRef(null);
  const t = labels[lang];
  const [preset, setPreset] = useState('month');
  const [custom, setCustom] = useState(null);
  const [useFilters, setUseFilters] = useState(hasFilters);
  const [failed, setFailed] = useState(false);
  const scope = hasFilters && useFilters ? filtered : deals;
  const dated = useMemo(()=>scope.map(deal=>({deal, day:dayOf(deal.created_at)})),[scope]);
  const earliest = dated.reduce((first,{day})=>day && day < first ? day : first,today);
  const range = custom ?? interval(preset,today,earliest);
  const valid = range.from && range.to && range.from <= range.to && range.to <= today;
  const selected = valid ? dated.filter(({day})=>day >= range.from && day <= range.to) : [];
  useEffect(()=>{
    const dialog = modal.current;
    const trigger = document.activeElement;
    dialog.showModal();
    return ()=>{ dialog.close(); trigger?.focus(); };
  },[]);
  function download(event) {
    event.preventDefault();
    if (!selected.length || payload.canExportCrmDeals !== true) return;
    const rows = selected.map(({deal})=>({...deal,stage:stageLabel(deal.stage,lang)}));
    try {
      if (writeExcel(payload,rows,lang,range)) close();
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  }
  return <dialog ref={modal} className="v2-export" aria-labelledby="crm-export-range-title"
    aria-describedby="v2-export-help" onCancel={close} onClick={e=>{if(e.target===e.currentTarget) close();}}>
    <form onSubmit={download}>
      <div className="v2-export-heading">
        <FileSpreadsheet size={22}/>
        <h2 id="crm-export-range-title">{t.title}</h2>
        <button type="button" aria-label={text.cancel} onClick={close}><X size={19}/></button>
      </div>
      <p id="v2-export-help">{t.hint}</p>
      <div className="v2-presets" role="group" aria-label={text.exportDateRangeTitle}>
        {['today','week','recent','month','previous','all'].map(key=>
          <button type="button" key={key} data-interval={key} aria-pressed={key===preset}
            onClick={()=>{ setCustom(null); setPreset(key); setFailed(false); }}>{t[key]}</button>)}
      </div>
      <div className="v2-export-dates" role="group" aria-label={t.custom}>
        {['from','to'].map(field=><label key={field}>
          {field==='from' ? text.fromDate : text.toDate}
          <input type="date" name={field} dir="ltr" required max={today} value={range[field]}
            onChange={event=>{setPreset('');setCustom({...range,[field]:event.target.value});setFailed(false);}}/>
        </label>)}
      </div>
      {hasFilters && <label className="v2-export-filter">
        <input type="checkbox" checked={useFilters} onChange={e=>setUseFilters(e.target.checked)}/>{t.filtered}
      </label>}
      <div role="status" className="v2-export-count" data-empty={!selected.length}>
        <CalendarDays size={16}/>
        {!valid ? t.invalid : selected.length ? <>{t.count}<strong>{selected.length.toLocaleString(lang)}</strong></> : text.noDealsInRange}
      </div>
      {failed && <p role="alert">{t.failed}</p>}
      <div className="v2-export-actions">
        <button type="button" onClick={close}>{text.cancel}</button>
        <button type="submit" className="v2-save" disabled={!selected.length}><Download size={16}/>{text.exportDeals}</button>
      </div>
    </form>
  </dialog>;
}
