import { pageReport } from './expense-pages.mjs';
import { palette } from './expense-reports.mjs';

// Recheck the result size across pages. Never silently export a truncated date range.
async function records(client, table, columns, field, filter, active) {
  const {from,to,person} = filter;
  const timestamp = field === 'published_at';
  const rows = [];
  let count;
  do {
    if (!active()) throw Error('Report canceled');
    let query = client.from(table).select('id,employee_id,'+columns,{count:'exact'});
    if (person) query = query.eq('employee_id',person);
    if (timestamp) {
      const next = new Date(Date.parse(to)+86400000).toISOString().slice(0,10);
      query = query.in('status',['PUBLISHED','ACKNOWLEDGED'])
        .gte(field,from+'T00:00:00+03:00').lt(field,next+'T00:00:00+03:00');
    } else query = query.gte(field,from).lte(field,to);
    const result = await query.order(field).order('id').range(rows.length,rows.length+249);
    if (result.error || !Array.isArray(result.data) || !Number.isSafeInteger(result.count) ||
        (count!==undefined && count!==result.count) || (!result.data.length && rows.length<result.count))
      throw Error('Incomplete report');
    count = result.count;
    rows.push(...result.data);
  } while (rows.length<count);
  if (rows.length!==count || new Set(rows.map(r=>r.id)).size!==count) throw Error('Data changed');
  return rows;
}

// Draw the marks as paths so they print consistently without emoji or icon fonts.
const paths = {
  success:'M-5 0 L-1 4 L6 -4', info:'M0 -5 V0 L4 2',
  warning:'M0 -5 V1 M0 5 V5.1', muted:'M-4 0 H4'
};
function icon(tone) {
  return (ctx,x,y)=>{
    ctx.save();
    ctx.translate(x,y);
    ctx.strokeStyle='#'+palette[tone][1];
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.lineWidth=1.8;
    ctx.beginPath();
    ctx.arc(0,0,9,0,Math.PI*2);
    ctx.stroke();
    ctx.stroke(new Path2D(paths[tone]));
    ctx.restore();
  };
}

function banner(ar,t,metrics,notes) {
  const legend = [
    ['success',t('Green check · Complete','صح بالأخضر · مكتمل')],
    ['info',t('Blue clock · Open or partial','ساعة زرقاء · مفتوح أو جزئي')],
    ['warning',t('Amber ! · Needs review','تعجب برتقالي · يحتاج مراجعة')],
    ['muted',t('Gray dash · No data or canceled','شرطة رمادية · لا بيانات أو ملغى')]
  ];
  return {metrics,notes,legend,height:112+notes.length*20,draw({ctx,y,pad,full,label,fill}){
    const w=(full-30)/4;
    for(let i=0;i<4;i++) {
      const x=pad+(ar?3-i:i)*(w+10);
      const start=x+(ar?w-13:13);
      const [key,value]=metrics[i];
      const [tone,meaning]=legend[i];
      const [bg,fg]=palette[tone];
      fill(x,y,w,59,'#EDF3FA');
      label(key,start,y+15,14,'#425976',true);
      label(String(value),start,y+40,22,'#183453',true,ar?'right':'left',false);
      fill(x,y+67,w,31,'#'+bg);
      icon(tone)(ctx,x+(ar?w-17:17),y+82.5);
      label(meaning,x+(ar?w-34:34),y+83,14,'#'+fg,true);
    }
    notes.forEach((note,i)=>label(note,ar?pad+full:pad,y+113+i*20,14,'#364E67'));
  }};
}

const mark = (text,tone)=>({text,tone,icon:icon(tone),ltr:/^\d/.test(text)});
const ratio = (done,total)=>total ? mark(done+' / '+total,done===total?'success':'info') : mark('—','muted');
const duration = ms=> {
  if (ms==null) return '—';
  const mins=Math.round(ms/60000);
  return Math.floor(mins/60)+':'+String(mins%60).padStart(2,'0');
};
function table(name,widths,banner,headers,data,empty) {
  if (!data.length) data=[[empty,...headers.slice(1).map(()=>'—')]];
  const rows=[headers,...data].map((row,i)=>row.map(value=>{
    const cell=typeof value==='object'?value:{text:String(value),ltr:/^\d{4}-\d{2}-\d{2}$/.test(String(value))};
    const tone=cell.tone || (!i?'header':i%2?'plain':'alternate');
    const [fill,color]=palette[tone];
    return {...cell,tone,fill,color,bold:!i||!!cell.icon};
  }));
  return {name,widths,banner,rows};
}

export async function adminPdf({client,filter,people,readTasks,attendance,active,ar,t,today,basis,scope,review:onReview}) {
  const {kind,from,to,person}=filter;
  const include = key=>kind==='all'||kind===key||(kind==='full' && key!=='overall');
  const overview=include('overall');
  const read = (...args)=>records(client,...args,filter,active);
  const [logs,visible,goals,training,reviews]=await Promise.all([
    kind!=='tasks'?read('attendance','date,clock_in_time,clock_out_time,clock_out_type','date'):[],
    kind!=='attendance'?readTasks():[],
    overview?read('performance_goals','status','due_date'):[],
    overview?read('employee_training','status','due_date'):[],
    overview?read('performance_reviews','status','published_at'):[]
  ]);
  if(!active()) return;
  const tasks=visible.filter(r=>!person || r.assignees.some(p=>p.id===person));
  const punches=logs.flatMap(r=>{
    const common={attendance_id:r.id,employee_id:r.employee_id,attendance_date:r.date};
    const pair=[{...common,punch_type:'IN',punch_time:r.clock_in_time}];
    if(r.clock_out_time) pair.push({...common,punch_type:'OUT',punch_time:r.clock_out_time,clock_out_type:r.clock_out_type});
    return pair;
  });
  const shifts=attendance.group(punches,today,{});
  const empty=t('No records in this period','لا توجد سجلات في الفترة');
  const results=[];
  const employee=t('Employee','الموظف'), completed=t('Completed','مكتمل'), overdue=t('Overdue','متأخرة');
  const hours=t('Hours (h:mm)','الساعات (س:د)'), review=t('Shift flags','ورديات للمراجعة'), shiftLabel=t('Shifts','الورديات');
  const taskNote=t('Task date · ','المهام حسب ')+basis+t(' · Includes archived tasks. Status as of ',' · تشمل المهام المؤرشفة. الحالة في ')+(ar?'\u2066'+today+'\u2069':today);
  const summary=(metrics,...notes)=>banner(ar,t,metrics,notes);
  // Keep the summary on the active roster, but label historical shifts where RLS allows it.
  const names=new Map(people);
  if (include('attendance')) {
    const missing=[...new Set(logs.map(r=>r.employee_id).filter(id=>id && !names.has(id)))];
    for(let i=0;i<missing.length;i+=80) {
      if(!active()) return;
      const {data,error}=await client.from('profiles').select('id,full_name,display_name_ar').in('id',missing.slice(i,i+80));
      if(error || !Array.isArray(data)) throw Error('Employee names unavailable');
      for(const p of data) names.set(p.id,t(p.full_name,p.display_name_ar)||p.full_name||p.display_name_ar);
    }
  }
  const employeeName=id=>names.get(id)||t('Name unavailable','الاسم غير متاح');
  const elapsed=shifts.reduce((n,r)=>n+(r.elapsed??0),0);
  if (overview) {
    const rows=new Map([...people].map(([id,name])=>[id,{name,shifts:0,review:0,ms:null,total:0,done:0,late:0,
      goals:0,met:0,training:0,trained:0,shared:0,ack:0}]));
    for(const r of shifts) {
      const p=rows.get(r.start.employee_id);
      if(!p) continue;
      p.shifts++;
      if(r.review) p.review++;
      if(r.elapsed!=null) p.ms=(p.ms??0)+r.elapsed;
    }
    for(const r of tasks) {
      if(r.group==='canceled') continue;
      for(const a of r.assignees) {
        const p=rows.get(a.id);
        if(!p) continue;
        p.total++;
        if(r.group==='done') p.done++;
        if(r.group==='overdue') p.late++;
      }
    }
    for (const [list,key,done,status] of [[goals,'goals','met','COMPLETED'],[training,'training','trained','COMPLETED'],
      [reviews,'shared','ack','ACKNOWLEDGED']]) {
      for(const r of list) {
        const p=rows.get(r.employee_id);
        if(!p) continue;
        p[key]++;
        if(r.status===status) p[done]++;
      }
    }
    const data=[...rows.values()];
    const sum=key=>data.reduce((n,p)=>n+p[key],0);
    const warning=n=>n?mark(String(n),'warning'):'0';
    results.push(table(t('Overall performance','الأداء العام'),[21,7,9,8,11,8,8,9,9,10],
      summary([[t('Active employees','الموظفون النشطون'),data.length],[shiftLabel,sum('shifts')],
        [t('Assignments completed','التكليفات المنجزة'),sum('done')+' / '+sum('total')],[overdue,sum('late')]],
        taskNote,
        t('Each assignee counts once per task. Canceled tasks are excluded. Hours include automatic clock-outs. Missing shifts do not imply absence.',
          'تُحسب المهمة لكل مكلّف مرة واحدة وتُستبعد المهام الملغاة. تشمل الساعات الانصراف التلقائي. عدم وجود ورديات لا يعني الغياب.'),
        t('Ratios show completed / total. Goals and training use due dates. Reviews show acknowledged / published by publication date.',
          'النسب تعرض المكتمل من الإجمالي. الأهداف والتدريب حسب الاستحقاق، والتقييمات التي تم الاطلاع عليها من المنشورة حسب تاريخ النشر.')),
      [employee,shiftLabel,hours,review,t('Tasks','المهام'),overdue,t('Tasks %','إنجاز المهام ٪'),t('Goals','الأهداف'),t('Training','التدريب'),t('Reviews','التقييمات')],
      data.map(p=>[p.name,p.shifts,duration(p.ms),warning(p.review),ratio(p.done,p.total),warning(p.late),
        p.total?Math.round(100*p.done/p.total)+'%':'—',ratio(p.met,p.goals),ratio(p.trained,p.training),ratio(p.ack,p.shared)]),empty));
  }
  if (include('attendance')) {
    const tones={closed:'success',active:'info',auto:'warning',invalid:'warning',missing:'warning'};
    const checkTime=stamp=>stamp?attendance.time(stamp):'—';
    results.push(table(t('Attendance','الحضور والانصراف'),[23,14,12,12,12,21],
      summary([[shiftLabel,shifts.length],[completed,shifts.filter(r=>r.state==='closed').length],
        [review,shifts.filter(r=>r.review).length],[hours,duration(elapsed)]],
        t('By work date. Hours include automatic clock-outs. Review automatic, invalid or missing punches. Open shifts have no duration yet.',
          'حسب تاريخ العمل. تشمل الساعات الانصراف التلقائي. راجع البصمات التلقائية أو غير الصالحة أو الناقصة. لا تُحسب مدة الوردية المفتوحة.')),
      [employee,t('Work date','تاريخ العمل'),t('Clock in','الحضور'),t('Clock out','الانصراف'),hours,t('Shift status','حالة الوردية')],
      shifts.map(r=>[employeeName(r.start.employee_id),r.day,checkTime(r.start.punch_time),checkTime(r.end?.punch_time),
        duration(r.elapsed),mark(attendance.status(r.state),tones[r.state])]),empty));
  }
  if (include('tasks')) {
    const count=group=>tasks.filter(r=>r.group===group).length;
    const tones={done:'success',overdue:'warning',open:'info',canceled:'muted'};
    results.push(table(t('Tasks','المهام'),[25,19,11,11,11,10,15],
      summary([[t('Tasks','المهام'),tasks.length],[completed,count('done')],[overdue,count('overdue')],[t('Other open','مفتوحة أخرى'),count('open')]],
        taskNote,t('Each task appears once. Open tasks past their due date are overdue. Canceled tasks appear only in the total.',
          'تظهر كل مهمة مرة واحدة. المهام المفتوحة التي تجاوزت تاريخ الاستحقاق متأخرة. يشمل الإجمالي المهام الملغاة.')),
      [t('Task','المهمة'),t('Assigned to','المكلفون'),t('Created','الإنشاء'),t('Due','الاستحقاق'),t('Completed on','تاريخ الإنجاز'),t('Priority','الأولوية'),t('Status','الحالة')],
      tasks.map(({cells:c,group})=>[c[0],c[1],c[4]||'—',c[5]||'—',c[6]||'—',c[3],
        mark(group==='overdue'?overdue:c[2],tones[group])]),empty));
  }
  // Use the same ordered tables, metrics and labels for review and the PDF.
  if(kind==='full' && !await onReview({tables:results,scope,from,to})) return;
  if(!active()) return;
  return pageReport({tables:results,ar,t,from,to,active,format:'pdf',
    heading:kind==='full'?t('Full employee report','تقرير الموظفين الشامل'):kind==='all'?t('Employee report','تقرير الموظفين'):results[0].name,
    subtitle:t('Confidential · Riyadh time','سري · توقيت الرياض')+' · '+(scope.length>40?scope.slice(0,39)+'…':scope)});
}
