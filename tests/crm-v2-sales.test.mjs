import assert from 'node:assert/strict';
import {buildQueue, createdIn, dayOf, reminderTag, reminderTime, summarize, winRate} from '../src/crm-v2/sales.mjs';

const today='2026-12-14';
assert.equal(dayOf('2026-12-13T21:00:00Z'),today);
assert.equal(dayOf('2026-12-13T20:59:59Z'),'2026-12-13');
assert.equal(dayOf('2026-02-30'),'');
assert.ok(createdIn({created_at:'2026-11-14T21:00:00Z'},'30',today));
assert.ok(!createdIn({created_at:'2026-11-14T20:59:59Z'},'30',today));
assert.ok(!createdIn({created_at:'2026-12-15'},'month',today));
assert.ok(!createdIn({},'90',today));
assert.ok(createdIn({},'',today));
assert.equal(reminderTime(today,'09:00',0),'2026-12-14T06:00:00.000Z');
assert.equal(reminderTime(today,'09:00',Date.parse('2026-12-14T06:00:00Z')),null);
assert.equal(reminderTime('2026-02-30','13:00',0),null);
const deals=[
  {id:'a',stage:'LEAD',amount:400,assigned_to:'A',assignee_ids:['B','A'],closing_date:'2026-12-13'},
  {id:'b',stage:'NEGOTIATION',amount:'20',assignee_ids:['B','A'],closing_date:'2026-12-23'},
  {id:'c',stage:'WON',amount:100,assigned_to:'B',closing_date:'2026-12-10'},
  {id:'d',stage:'LOST',amount:123,assigned_to:'B'},
  {id:'e',stage:'QUALIFICATION',amount:null,closing_date:'2026-12-21'},
  {id:'f',stage:'CONTACTED',amount:'bad',closing_date:null},
  {id:'g',stage:'PITCH',amount:50},
  {id:'h',stage:'UNKNOWN',amount:90},
  {id:'i',stage:'DISCUSSION',amount:0,closing_date:'2026-12-22'}
].map(row=>Object.freeze(row));
const {total,team,byStage}=summarize(deals,today,true);
assert.deepEqual(total,{open:6,won:1,lost:1,overdue:1,review:1,openValue:470,wonValue:100});
assert.deepEqual(byStage.get('DISCUSSION'),{count:3,value:70});
assert.equal(team.find(row=>row.id==='B').open,1);
assert.equal(team.find(row=>row.id==='A').open,1);
assert.equal(team.reduce((n,row)=>n+row.wonValue,0),100);
assert.equal(winRate(total),50);
assert.equal(winRate(summarize([],today,false).total),null);
const privateSummary=summarize([{stage:'WON',get amount(){throw Error('Financial value accessed');}}],today,false);
assert.ok(!('wonValue' in privateSummary.team[0]));
assert.ok(!('value' in privateSummary.byStage.get('WON')));
const task={id:'1',assignee_id:'A',crm_deal_id:'b',due_date:today};
const tasks=[task,{...task,id:'2',status:'Approved',due_date:'2026-12-12'},
  {...task,id:'3',assignee_id:'B',due_date:'2026-12-10'},
  {...task,id:'4',is_archived:true},{...task,id:'5',status:'completed'},
  {...task,id:'6',assignee_id:'B',assignee_ids:['B','A'],due_date:'2026-12-16'}];
const rem={id:'x',description:reminderTag('f'),user_id:'A',status:'pending',due_date:'2026-12-13T21:01:00Z'};
const rows=buildQueue(deals,tasks,[{...rem,user_id:'B'},{...rem,status:'completed'}],'A',today);
assert.deepEqual(rows.map(r=>[r.deal.id,r.bucket]),[['a','late'],['b','today'],['e','week'],['i','later'],['f','undated']]);
assert.deepEqual(rows[1].assigned.map(t=>t.id),['1','6']);
assert.equal(rows[1].source,'task');
assert.equal(buildQueue(deals,[],[rem],'A',today)[1].source,'reminder');
assert.equal(buildQueue(deals,tasks,[rem],'B',today).find(row=>row.deal.id==='f').reminder,undefined);
console.log('PASS date boundaries, stage projection, single owner credit, redaction, deadline sources and user isolation');
