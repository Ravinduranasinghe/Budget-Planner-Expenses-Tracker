// Phase 4e pure month-close helpers (Requirements v2.6, F-21, F-178, F-210; Addendum D).
// No Firebase and no DOM: period documents hold the plan and status, this file only reads and totals them.
import {occurrences} from '../lib/bills';
import {overview} from '../lib/debt';
import {isOlderThan} from '../lib/backup';
import {periodFor} from '../lib/period';
import {fmt} from '../lib/money';
import {drawsToRepay} from '../lib/funds';

const num=v=>Number.isFinite(v)?v:0;
// The plan map holds `{name, planned}` while a stored close snapshot holds plain numbers.
const plannedOf=v=>typeof v==='number'?num(v):num(v?.planned);
const nameOf=v=>typeof v==='object'&&v?v.name:undefined;
export const OPEN='open',CLOSED='closed',RESTATED='restated';
export const periodStatus=p=>p?.status===RESTATED?RESTATED:p?.status===CLOSED?CLOSED:OPEN;
export const isClosed=p=>periodStatus(p)!==OPEN;
export const statusText=p=>periodStatus(p)===RESTATED?'Restated':periodStatus(p)===CLOSED?'Closed':'Open';

export const planMap=period=>period?.plan&&typeof period.plan==='object'?period.plan:{};
// A category row combines the plan snapshot stored on the period with the live summary totals.
export function categoryRows({period,cats=[],sums={}}={}){
  const plan=planMap(period),known=new Map(cats.map(c=>[c.id,c]));
  const ids=new Set([...Object.keys(plan),...Object.keys(sums||{})]);
  return [...ids].map(id=>{
    const c=known.get(id),p=plan[id];
    const planned=plannedOf(p!==undefined?p:c?.planned);
    const used=num(sums?.[id]);
    return {
      id,name:nameOf(p)||c?.name||id,type:c?.type||'spending',
      planned,used,leftover:Math.max(0,planned-used),over:Math.max(0,used-planned),
    };
  }).sort((a,b)=>a.name.localeCompare(b.name));
}
// Addendum D: show spending, underspend and overspend; only Spending-type lines can leave a leftover.
export function periodTotals({period,cats=[],sums={}}={}){
  const rows=categoryRows({period,cats,sums}),spending=rows.filter(r=>r.type==='spending');
  const planned=rows.reduce((s,r)=>s+r.planned,0),used=rows.reduce((s,r)=>s+r.used,0);
  const spendingPlanned=spending.reduce((s,r)=>s+r.planned,0),spendingUsed=spending.reduce((s,r)=>s+r.used,0);
  const leftover=spending.reduce((s,r)=>s+r.leftover,0),overspend=spending.reduce((s,r)=>s+r.over,0);
  return {
    rows,spending,planned,used,spendingPlanned,spendingUsed,leftover,overspend,
    netLeftover:Math.max(0,leftover-overspend),remaining:spendingPlanned-spendingUsed,
    leftovers:spending.filter(r=>r.leftover>0),overspent:spending.filter(r=>r.over>0),
  };
}
// F-178: compare the stored close snapshot with the current plan and summaries.
export function compareClose(close,{plan={},sums={}}={}){
  if(!close)return {changed:false,changes:[],usedDelta:0,plannedDelta:0};
  const ids=new Set([...Object.keys(close.sums||{}),...Object.keys(close.plan||{}),...Object.keys(plan||{}),...Object.keys(sums||{})]);
  const changes=[];
  for(const id of ids){
    const wasUsed=num(close.sums?.[id]),nowUsed=num(sums?.[id]);
    const wasPlanned=plannedOf(close.plan?.[id]),nowPlanned=plannedOf(plan?.[id]);
    if(wasUsed===nowUsed&&wasPlanned===nowPlanned)continue;
    changes.push({id,was:{used:wasUsed,planned:wasPlanned},now:{used:nowUsed,planned:nowPlanned},usedDelta:nowUsed-wasUsed,plannedDelta:nowPlanned-wasPlanned});
  }
  return {
    changed:changes.length>0,changes,
    usedDelta:changes.reduce((s,c)=>s+c.usedDelta,0),
    plannedDelta:changes.reduce((s,c)=>s+c.plannedDelta,0),
  };
}
// Bills whose due date falls inside the period and that are neither paid nor skipped stay outstanding (Addendum D).
export function unpaidBills(bills=[],billMonths={},period,today){
  if(!period)return [];
  return occurrences(bills,billMonths,today,period.end.slice(0,7))
    .filter(r=>r.due>=period.start&&r.due<=period.end&&r.state!=='paid'&&r.state!=='skipped');
}

// F-210: the guided steps before close. `state` is done, warn, todo or info.
export function monthEndChecklist({income={},unpaid=[],pending=[],accounts=[],missingAccounts=[],backupOk=false,backupText='',leftoversReviewed=false,netLeftover=0,repayable=0,repaySuggestion=0}={}){
  const late=income.late||[],received=num(income.received),expected=num(income.expected);
  const incomeState=late.length?'warn':received>0?'done':expected>0?'todo':'info';
  const incomeText=late.length
    ?`Income still expected: ${late.map(r=>`${r.s?.name||'source'} (due ${r.due||'this period'})`).join(', ')}.`
    :received>0?`Received ${fmt(received)}${expected?` of ${fmt(expected)}`:''}.`
    :expected>0?`No income recorded yet; ${fmt(expected)} is expected.`:'No income sources or plan income recorded.';
  const steps=[
    {id:'income',label:'Income recorded',state:incomeState,detail:incomeText,go:'income'},
    {id:'bills',label:'Bills paid or carried forward',state:unpaid.length?'warn':'done',
      detail:unpaid.length?`${unpaid.length} bill${unpaid.length===1?' is':'s are'} still outstanding: ${unpaid.slice(0,4).map(r=>`${r.bill.name} ${fmt(r.left)} due ${r.due}`).join(', ')}${unpaid.length>4?'…':''}. Unpaid bills stay outstanding; nothing is marked paid.`
        :'Every bill due in this period is paid or skipped.',go:'bills'},
    {id:'contributions',label:'Contributions marked',state:pending.length?'warn':'done',
      detail:pending.length?`Pending: ${pending.map(r=>`${r.name} ${fmt(r.planned)}`).join(', ')}. Mark each transfer under Funds.`:'Every fund contribution is marked Transferred.',go:'funds'},
    {id:'repay',label:'Fund draws marked to repay',state:repayable>0?'todo':'done',
      detail:repayable>0
        ?(repaySuggestion>0?`${fmt(repaySuggestion)} of the ${fmt(repayable)} marked "to repay" can be paid back from this close's net leftover. Repay it under Funds (or assign the leftover to the fund).`: `${fmt(repayable)} is marked "to repay". There is no net leftover this period; repay it under Funds when you can.`)
        :'No draw is marked "to repay".',go:'funds'},
    {id:'accounts',label:'Reconciliations done',state:!accounts.length?'info':missingAccounts.length?'warn':'done',
      detail:!accounts.length?'No accounts to reconcile.':missingAccounts.length?`Not reconciled this period: ${missingAccounts.map(a=>a.name).join(', ')}.`:'Every account is reconciled this period.',go:'accounts'},
    {id:'backup',label:'Backup verified',state:backupOk?'done':'warn',
      detail:backupText||(backupOk?'A verified backup exists.':'The last verified backup is missing or older than 24 hours.'),go:'backup'},
    {id:'leftovers',label:'Leftovers reviewed',state:leftoversReviewed?'done':'todo',
      detail:netLeftover>0?`${fmt(netLeftover)} net leftover is ready to review. It is not real cash until you confirm the money remains available.`:'No net spending leftover this period.',go:null},
  ];
  return {steps,open:steps.filter(s=>s.state==='warn'||s.state==='todo').length,done:steps.filter(s=>s.state==='done').length};
}

// Everything the Month close screen shows before close is confirmed (Addendum D).
export function buildCloseModel({period,cats=[],sums={},income={},bills=[],billMonths={},contribRows=[],accounts=[],reconciliations=[],funds={},debts=[],pawns=[],draws=[],lastVerifiedBackup,backupError,leftoversReviewed=false,today,now=Date.now()}={}){
  if(!period)return null;
  const totals=periodTotals({period,cats,sums});
  const unpaid=unpaidBills(bills,billMonths,period,today);
  const pending=contribRows.filter(r=>r.status==='pending');
  const active=accounts.filter(a=>!a.archived);
  const missingAccounts=active.filter(a=>!reconciliations.some(r=>r.accountId===a.id&&r.date>=period.start&&r.date<=period.end));
  const backupOk=!backupError&&!isOlderThan(lastVerifiedBackup,24,now);
  const backupText=backupError?'The last backup failed. Back up again and check the result.':!lastVerifiedBackup?'No verified backup yet.':'The last verified backup is older than 24 hours.';
  const debt=overview(debts,pawns);
  const repayable=drawsToRepay(draws).reduce((s,w)=>s+num(w.left),0),repaySuggestion=Math.min(totals.netLeftover,repayable);
  const checklist=monthEndChecklist({income,unpaid,pending,accounts:active,missingAccounts,backupOk,backupText,leftoversReviewed,netLeftover:totals.netLeftover,repayable,repaySuggestion});
  return {
    totals,unpaidBills:unpaid,pendingContributions:pending,pendingAmount:pending.reduce((s,r)=>s+num(r.planned),0),
    repayable,repaySuggestion,
    missingAccounts,backupOk,backupText,
    income:{expected:num(income.expected),received:num(income.received),late:income.late||[],shortSoFar:num(income.shortSoFar)},
    fundTotal:Object.values(funds||{}).reduce((s,f)=>s+num(f?.balance),0),
    accountTotal:active.reduce((s,a)=>s+num(a.balance),0),
    debtOutstanding:debt.outstanding,debtCount:debts.filter(d=>d.status!=='closed').length+pawns.filter(p=>p.status!=='redeemed').length,unknownDebtTotals:debt.unknownTotals,
    checklist:checklist.steps,openSteps:checklist.open,doneSteps:checklist.done,
  };
}
// F-102: a start-day change is only safe when the next period starts after the closed period's end.
export function safeStartDays(today,period,days=Array.from({length:28},(_,i)=>i+1)){
  if(!period||!today)return [];
  return days.filter(d=>periodFor(today,d).start>period.end);
}
