import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellPlus, CalendarDays, Check, ListChecks, Pencil } from 'lucide-react';
import { stageLabel, visibleStage } from './pipeline.mjs';
import { openFromCard } from './deal-card.mjs';
import { buckets, buildQueue, closingDay, dayOf, primaryOwner, reminderTag, reminderTime, shiftDay } from './sales.mjs';
import { salesCopy } from './sales-copy.mjs';

// The classic app scripts expose these bindings when the web workspace mounts.
// The web feature uses the existing personal Schedule API without changing the task schema.
function granted(user, page) {
  return !!user && typeof currentUser !== 'undefined' && currentUser?.id === user &&
    typeof hasExplicitPageGrant === 'function' && hasExplicitPageGrant(page) === true;
}
function canSchedule(user) {
  return granted(user, 'crm') && granted(user, 'schedule') && typeof db !== 'undefined' &&
    !!db?.createReminder && !!window.supabaseClient?.from && !!db.updateReminderStatus;
}

async function readSchedule(user, {dealId, reminderId} = {}) {
  // The shared Schedule list returns [] on network errors. A failed duplicate check
  // must stop the insert, so read only this user's CRM fields with explicit errors.
  if (!canSchedule(user)) throw Error();
  let query = window.supabaseClient.from('reminders')
    .select('id,user_id,description,title,status,due_date')
    .eq('user_id',user);
  if (dealId != null) query = query.eq('description',reminderTag(dealId));
  else query = query.like('description',reminderTag('%'));
  if (reminderId) query = query.eq('id',reminderId);
  else query = query.eq('status','pending');
  const {data:rows,error} = await query.order('due_date',{ascending:true});
  if (error || !canSchedule(user) || !Array.isArray(rows)) throw Error();
  return rows.filter(row=>row.user_id === user && row.description?.startsWith('CRM V2 · '));
}

function ReminderForm({deal, today, s, save, busy, cancel, error}) {
  const dialog = useRef(null);
  const [invalid,setInvalid] = useState(false);
  useEffect(() => {
    const modal = dialog.current;
    modal.showModal();
    return () => modal.close();
  }, []);
  return <dialog className="v2-remind" ref={dialog} onCancel={event=>{event.preventDefault(); if (!busy) cancel();}}
    aria-labelledby="v2-reminder-title">
    <form onSubmit={event=>{
      event.preventDefault();
      if (busy) return;
      if (error) return save(deal, {}, true);
      const data = new FormData(event.currentTarget);
      const due = reminderTime(data.get('date'),data.get('time'));
      setInvalid(!due);
      if (due) save(deal, {title:'CRM · ' + s[data.get('kind')], due_date:due});
    }}>
      <h2 id="v2-reminder-title"><Bell size={18}/>{s.scheduleTitle}</h2>
      <strong><bdi>{deal.clientName || deal.title}</bdi></strong>
      <label>{s.kind}<select name="kind" disabled={busy || error}>
        {['call','email','meeting'].map(key => <option key={key} value={key}>{s[key]}</option>)}
      </select></label>
      <label>{s.when}<input name="date" type="date" min={today} defaultValue={shiftDay(today,1)} required disabled={busy || error}/></label>
      <label>{s.time}<input name="time" type="time" defaultValue="09:00" required disabled={busy || error}/></label>
      <p>{s.reminderHint}</p>
      {(error || invalid) && <p className="v2-warning" role="alert">{invalid ? s.invalid : s.saveError}</p>}
      <footer><button type="button" disabled={busy} onClick={cancel}>{s.cancel}</button>
        <button type="submit" className="v2-save" disabled={busy}>{busy ? s.pending : error ? s.check : s.save}</button></footer>
    </form>
  </dialog>;
}

export function FollowUps({deals, payload, lang, t, today, formatter, ownerName, creators, canEdit, canOpenDetails}) {
  const s = salesCopy[lang];
  const user = payload.profile?.id;
  const schedule = payload.canInteractCrm === true && canSchedule(user);
  const [selected,setSelected] = useState('');
  const [bucket,setBucket] = useState('');
  const [notice,setNotice] = useState('');
  const [reminders,setReminders] = useState([]);
  const [loading,setLoading] = useState(schedule);
  const locked = useRef(false);
  const activeSession = useRef(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  useEffect(()=>{
    if (!schedule) return;
    const session = {};
    activeSession.current = session;
    setLoading(true);
    readSchedule(user).then(rows=>{
      if (activeSession.current === session) setReminders(rows);
    }).catch(()=>{if (activeSession.current === session) setNotice('loadError');})
      .finally(()=>{if (activeSession.current === session) setLoading(false);});
    return ()=>{ activeSession.current=null; };
  },[user,schedule]);
  const rows = buildQueue(deals, granted(user,'tasks') ? payload.tasks || [] : [], schedule ? reminders : [], user, today);
  const chosen = rows.find(row=>row.deal.id===selected);
  const shown = bucket ? rows.filter(row=>row.bucket===bucket) : rows;
  const date = day => formatter.format(new Date(day+'T12:00:00Z'));
  const time = new Intl.DateTimeFormat(lang==='ar'?'ar-SA-u-ca-gregory':'en-GB',{
    timeZone:'Asia/Riyadh',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'
  });
  async function changeReminder(deal, fields, checkOnly=false) {
    const session = activeSession.current;
    if (!session || locked.current || !schedule || !canSchedule(user)) return;
    const row = rows.find(item=>item.deal.id===deal.id);
    if (!row || Boolean(row.reminder) === Boolean(fields)) return;
    locked.current = true;
    setBusy(true);
    setNotice('');
    try {
      if (fields) {
        // Recheck before insert in case Schedule changed in another tab. A retry after
        // uncertain delivery must only look up the existing reminder.
        const existing = await readSchedule(user,{dealId:deal.id});
        if (activeSession.current !== session) return;
        if (existing.some(item=>item.status==='pending' && item.description===reminderTag(deal.id))) {
          setReminders(previous=>[...previous.filter(item=>item.description!==reminderTag(deal.id)), ...existing]);
          setSelected('');
          setNotice('found');
          return;
        }
        if (checkOnly || !canSchedule(user)) throw Error();
      }
      const id = fields ? crypto.randomUUID() : row.reminder.id;
      const result = fields ? await db.createReminder({
        ...fields, id, user_id:user, description:reminderTag(deal.id), status:'pending',
        recurrence_type:'NONE', recurrence_interval:1
      }) : await db.updateReminderStatus(id,'completed');
      if (activeSession.current !== session) return;
      if (!result?.success || !canSchedule(user)) throw Error();
      // The Schedule API returns no affected rows. Confirm the current user's record.
      const saved = await readSchedule(user,{dealId:deal.id,reminderId:id});
      if (activeSession.current !== session) return;
      if (!saved.some(item=>item.id===id &&
        item.description===reminderTag(deal.id) && item.status===(fields?'pending':'completed'))) throw Error();
      setReminders(previous=>[...previous.filter(item=>item.id!==id),...saved.filter(item=>item.status==='pending')]);
      setSelected('');
      setNotice(fields?'saved':'completed');
    } catch {
      if (fields) setError(true);
      else setNotice('saveError');
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }
  return <section className="v2-panel v2-queue" aria-label={s.followups}>
    <h2><ListChecks size={19}/>{s.queue}</h2><p>{s.ordered}</p>
    <div className="v2-buckets">
      {['',...buckets].map(k=><button type="button" key={k} data-due={k} aria-pressed={k===bucket}
        onClick={()=>setBucket(k)}>{s[k || 'all']}<b>{k ? rows.filter(row=>row.bucket===k).length : rows.length}</b></button>)}
    </div>
    {loading && <p role="status">{s.loading}</p>}
    {notice && <p role="status" className={notice.endsWith('Error')?'v2-warning':'v2-success'}>{s[notice]}</p>}
    {!shown.length && !loading && <p className="v2-queue-empty">{s.noQueue}</p>}
    {shown.map(({deal,assigned,reminder,day,source,bucket:key})=>
      <article data-followup={deal.id} data-urgency={key} key={deal.id} data-openable={canOpenDetails}
        onClick={canOpenDetails ? event=>openFromCard(event,()=>window.openDealWorkflowModal?.(deal.id)) : undefined}>
        <div className="v2-deadline"><span><CalendarDays size={14}/>{s[key]}</span>
          {day && <><strong>{date(day)}</strong><small>{s[source]}</small></>}</div>
        <div className="v2-queue-deal">
          <button type="button" disabled={!canOpenDetails} onClick={()=>window.openDealWorkflowModal?.(deal.id)}>
            <bdi>{deal.clientName || deal.title || t.client}</bdi></button>
          <small><bdi>{deal.title}</bdi> · {stageLabel(deal.stage,lang)}</small>
          <small className="v2-creator">{creators.get(deal.id).label} <bdi>{creators.get(deal.id).name}</bdi></small>
          <small>{t.owner} · <bdi>{ownerName(primaryOwner(deal))}</bdi></small>
        </div>
        <div className="v2-queue-work">
          <strong>{s[deal.stage==='NEGOTIATION'?'NEGOTIATION':visibleStage(deal.stage)]}</strong>
          {source!=='close' && closingDay(deal) && <small>{s.close} · {date(closingDay(deal))}</small>}
          {assigned.map(task=><button key={task.id} type="button" onClick={()=>window.openTaskDetailsModal?.(task.id)}>
            <ListChecks size={14}/><bdi>{task.displayTitle || task.title || s.openTasks}
              {dayOf(task.due_date) && ' · ' + date(dayOf(task.due_date))}</bdi>
          </button>)}
          {reminder && <small><Bell size={13}/>{reminder.title} · {time.format(new Date(reminder.due_date))}</small>}
        </div>
        <div className="v2-queue-actions">
          {schedule && !loading && notice!=='loadError' && <button type="button" data-reminder={reminder?'done':'new'} disabled={busy}
            onClick={()=>{if (reminder) changeReminder(deal); else {setError(false);setSelected(deal.id);}}}>
            {reminder?<Check size={15}/>:<BellPlus size={15}/>}{reminder?s.done:s.schedule}
          </button>}
          {canEdit && <button type="button" onClick={()=>window.showCRMDealModal?.(deal.id)}
            aria-label={s.editDate+' · '+(deal.clientName||deal.title)} title={s.editDate}><Pencil size={15}/></button>}
        </div>
      </article>)}
    {chosen && schedule && !chosen.reminder && <ReminderForm deal={chosen.deal} {...{s,today,busy,error}}
      save={changeReminder} cancel={()=>setSelected('')}/>}
  </section>;
}
