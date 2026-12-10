// Phase 4d pure sinking-fund aggregation (Requirements v2.6, F-79 and the section 6.1 set-aside formula).
// Items live inside Savings (Annual & irregular). `saved` is the part of that bucket earmarked for an item;
// `paid` is what has already been spent from it. No Firebase here.
import {diffDays} from '../lib/dates';
import {fmt} from '../lib/money';
const num=v=>Number.isFinite(v)?v:0;
const clean=v=>String(v||'').trim();
const clampDays=v=>Math.min(90,Math.max(1,Math.round(num(v)||30)));

const item=(x,i)=>({
  id:x.id||`sink-${i}`,
  name:clean(x.name)||`Item ${i+1}`,
  target:num(x.target),
  dueDate:String(x.dueDate||''),
  reminderDays:clampDays(x.reminderDays),
  saved:Math.max(0,num(x.saved)),
  paid:Math.max(0,num(x.paid)),
  done:!!x.done,
  paidOn:x.paidOn||null,
});

export function sinkingItems(fund){
  const raw=fund?.sinking||fund?.sinkingFunds||[];
  return (Array.isArray(raw)?raw:[]).map(item);
}
// Whole months until the due date, minimum 1; overdue and missing dates count as 1 for the set-aside formula.
export function monthsUntil(dueDate,today){
  if(!dueDate||!today)return 1;
  return Math.max(1,Math.ceil(diffDays(dueDate,today)/30.44));
}
// Section 6.1: max(0, target - saved so far) divided by months until due (minimum 1).
export function monthlySetAside(i,today){
  if(!i?.dueDate)return null;
  const gap=Math.max(0,num(i.target)-num(i.paid)-num(i.saved));
  return Math.ceil(gap/monthsUntil(i.dueDate,today));
}
export function itemState(i,today){
  const covered=Math.min(num(i.target),num(i.paid)+num(i.saved));
  const gap=Math.max(0,num(i.target)-covered);
  const days=i.dueDate?diffDays(i.dueDate,today):null;
  return {
    ...i,covered,gap,days,
    toPay:Math.max(0,num(i.target)-num(i.paid)),
    progress:i.target>0?covered/i.target:null,
    monthly:monthlySetAside(i,today),
    overdue:!i.done&&days!==null&&days<0,
    dueSoon:!i.done&&days!==null&&days>=0&&days<=i.reminderDays,
    due:!i.done&&days!==null&&days<=i.reminderDays,
  };
}
export function sinkingState(fund,today){
  const items=sinkingItems(fund).map(i=>itemState(i,today));
  const active=items.filter(i=>!i.done),done=items.filter(i=>i.done);
  const bucket=num(fund?.buckets?.['s-ann']);
  const allocated=active.reduce((s,i)=>s+i.saved,0);
  return {
    items,active,done,bucket,allocated,
    unallocated:Math.max(0,bucket-allocated),
    target:active.reduce((s,i)=>s+i.target,0),
    saved:active.reduce((s,i)=>s+i.saved,0),
    paid:active.reduce((s,i)=>s+i.paid,0),
  };
}
// F-79: reminders before the due date, and overdue items, as notification-shaped objects.
export function sinkingReminders(funds,today){
  const out=[];
  for(const i of sinkingItems(funds?.savings).map(x=>itemState(x,today))){
    if(i.done||!i.dueDate||!i.due)continue;
    out.push({
      id:`sink-${i.id}`,sinkingId:i.id,date:i.dueDate,days:i.days,
      kind:'alert',level:i.overdue?'over':'warn',
      title:i.overdue?`Sinking fund overdue: ${i.name}`:`Sinking fund due in ${i.days} day${i.days===1?'':'s'}: ${i.name}`,
      text:i.gap>0
        ?`${fmt(i.gap)} still to save by ${i.dueDate}${i.monthly!==null?`; set aside ${fmt(i.monthly)} a month`:''}.`
        :`The target is covered; pay it from Annual & irregular by ${i.dueDate}.`,
    });
  }
  return out;
}
