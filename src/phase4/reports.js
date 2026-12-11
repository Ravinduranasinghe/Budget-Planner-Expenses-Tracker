// Phase 4b pure report aggregation (Requirements v2.6, F-44, F-142, F-191, F-192, F-201).
// No Firebase, no DOM. The calculators live in ./calc.js; this file turns app data into their inputs.
import {compareCategories,pctChange,rollingAverage,sumPeriodReports,forecastCashFlow} from './calc';
import {addDays,addMonths,dim,fmtDate} from '../lib/dates';
import {remainingOf} from '../lib/debt';
import {occurrences} from '../lib/bills';
import {isLiveLease} from '../lib/bike';
import {expectedRenewalInterest} from '../lib/pawn';
import {BUCKETS} from '../lib/funds';

const num=v=>Number.isFinite(v)?v:0;
const pad=n=>String(n).padStart(2,'0');
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);

// Period ids are the period start date, so shifting by months must respect the household start day
// (for example start day 31: 2026-03-31 -> 2026-02-28 -> 2026-01-31).
export function shiftPeriodId(periodId,months,startDay=1){
  const [y,m]=periodId.split('-').map(Number);
  const t=y*12+(m-1)+months,ny=Math.floor(t/12),nm=t%12+1;
  return `${ny}-${pad(nm)}-${pad(Math.min(startDay,dim(ny,nm)))}`;
}
export const periodLabel=id=>String(id).slice(0,7);
export const totalOf=sums=>Object.values(sums||{}).reduce((s,v)=>s+num(v),0);

// A comparison cell: amount, rupee change and percentage change, with null meaning "n/a".
const cell=(current,base)=>base===null||base===undefined
  ?{amount:null,change:null,pct:null}
  :{amount:base,change:current-base,pct:pctChange(current,base)};

// F-44/F-191: current period vs previous, rolling 3-period average and same period last year.
// sumsByPeriod: { [periodId]: { [categoryId]: used } }. A key that exists with {} is a real empty period;
// a missing key is "no record" and shows n/a.
export function monthlyComparison({periodId,startDay=1,sumsByPeriod={}}){
  const current=sumsByPeriod[periodId]||{};
  const previousId=shiftPeriodId(periodId,-1,startDay),lastYearId=shiftPeriodId(periodId,-12,startDay);
  const historyIds=[-3,-2,-1].map(k=>shiftPeriodId(periodId,k,startDay)).filter(id=>has(sumsByPeriod,id));
  const previous=has(sumsByPeriod,previousId)?sumsByPeriod[previousId]:null;
  const lastYear=has(sumsByPeriod,lastYearId)?sumsByPeriod[lastYearId]:null;
  const closedHistory=historyIds.map(id=>sumsByPeriod[id]);
  const rows=compareCategories({current,previous,lastYear,closedHistory});
  const total=totalOf(current);
  const totalBase=id=>has(sumsByPeriod,id)?totalOf(sumsByPeriod[id]):null;
  const totals={
    current:total,
    previous:cell(total,totalBase(previousId)),
    rolling3:cell(total,closedHistory.length?rollingAverage(closedHistory.map(totalOf)):null),
    lastYear:cell(total,totalBase(lastYearId)),
  };
  return {periodId,previousId:has(sumsByPeriod,previousId)?previousId:null,lastYearId:has(sumsByPeriod,lastYearId)?lastYearId:null,historyIds,rows,totals};
}

// F-44: simple trend series for the last n periods. Missing periods are skipped rather than drawn as zero.
export function spendingSeries(periodIds,sumsByPeriod,{oldestFirst=true}={}){
  const rows=periodIds.filter(id=>has(sumsByPeriod,id)).map(id=>({periodId:id,label:periodLabel(id),total:totalOf(sumsByPeriod[id])}));
  return oldestFirst?rows.reverse():rows;
}

// F-63/F-142: goal estimate history, if the goals screen has recorded any. Supports `estimates` and `estimateHistory`.
function estimateRows(funds,year){
  const out=[];
  for(const [fundId,f] of Object.entries(funds||{})){
    const list=(f?.estimates||f?.estimateHistory||[]).filter(x=>x&&String(x.date||'').startsWith(`${year}-`)).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    if(list.length<2)continue;
    const rise=num(list[list.length-1].amount)-num(list[0].amount);
    out.push({fundId,from:num(list[0].amount),to:num(list[list.length-1].amount),rise,count:list.length});
  }
  return out;
}

// F-142 / I.20: yearly summary built by summing the monthly reports so the two always agree.
export function yearReport({year,periodIds=[],sumsByPeriod={},receipts=[],debtPays=[],renewals=[],ledgers=[],funds={},fundIds=[]}){
  const ids=[...new Set(periodIds)].filter(id=>String(id).startsWith(`${year}-`)).sort();
  const months=ids.map(pid=>({
    periodId:pid,label:periodLabel(pid),
    income:receipts.filter(r=>r.periodId===pid&&!r.deleted).reduce((s,r)=>s+num(r.amount),0),
    spending:sumsByPeriod[pid]||{},
  }));
  const totals=sumPeriodReports(months);
  const fundSpending=months.reduce((s,m)=>s+fundIds.reduce((a,id)=>a+num(m.spending[id]),0),0);
  const livePays=debtPays.filter(p=>!p.voided&&String(p.periodId||p.date||'').startsWith(`${year}-`));
  const rises=estimateRows(funds,year);
  return {
    year,months,
    income:totals.income,spending:totals.spending,totalSpending:totals.totalSpending,
    fundSpending,consumption:totals.totalSpending-fundSpending,
    // Opening entries are the starting position, not growth.
    fundGrowth:ledgers.filter(e=>e.type!=='opening'&&String(e.date||'').startsWith(`${year}-`)).reduce((s,e)=>s+num(e.amount),0),
    debtPaid:livePays.reduce((s,p)=>s+num(p.principal),0),
    pawnInterest:livePays.filter(p=>p.kind==='pawn').reduce((s,p)=>s+num(p.interest)+num(p.renewal),0)
      +renewals.filter(r=>String(r.renewedOn||r.date||'').startsWith(`${year}-`)).reduce((s,r)=>s+num(r.interestPaid),0),
    estimateRise:rises.reduce((s,r)=>s+r.rise,0),estimateRows:rises,
  };
}

const FUND_NAMES={savings:'Savings',housing:'Housing construction',bike:'Bike purchase fund'};

// F-192: tracked accounts are the assets. Fund allocations sit inside those accounts and are never added again.
// Liabilities are known debt balances plus open pawn principal. Unknown debt totals and lease charges are labelled separately.
export function netWorth({accounts=[],funds={},debts=[],pawns=[]}){
  const live=accounts.filter(a=>!a.archived);
  const assets=live.reduce((s,a)=>s+num(a.balance),0);
  const fundAllocations=Object.entries(funds||{}).filter(([id])=>id!=='pawnReserves').map(([id,f])=>({id,name:FUND_NAMES[id]||id,balance:num(f?.balance)})).filter(f=>f.balance!==0);
  const reserve=num(funds?.pawnReserves?.balance)||pawns.reduce((s,p)=>s+num(p.reserve),0);
  const allocated=fundAllocations.reduce((s,f)=>s+f.balance,0)+reserve;
  const open=debts.filter(d=>d.status!=='closed');
  const debtRows=open.map(d=>({id:d.id,name:d.name||'Debt',type:d.type,remaining:remainingOf(d)})).filter(d=>d.remaining!==null);
  const unknownDebts=open.filter(d=>remainingOf(d)===null).length;
  const pawnRows=pawns.filter(p=>p.status!=='redeemed').map(p=>({id:p.id,name:p.item||p.ticket||'Pawn loan',principal:num(p.principal)}));
  const liabilities=debtRows.reduce((s,d)=>s+d.remaining,0)+pawnRows.reduce((s,p)=>s+p.principal,0);
  const estimates=open.filter(d=>d.type==='lease').map(d=>({id:d.id,label:`${d.name||'Lease'}: finance charges and fees`,amount:num(d.finance)+num(d.fees)}));
  for(const f of fundAllocations){
    const estimate=num(funds?.[f.id]?.estimate);
    if(estimate>0)estimates.push({id:`est-${f.id}`,label:`${f.name} goal estimate`,amount:estimate});
  }
  return {assets,accounts:live,fundAllocations,reserve,allocated,liabilities,debtRows,pawnRows,unknownDebts,net:assets-liabilities,estimates};
}

// 6.1 free cash: tracked money minus fund allocations, unpaid bills due this period and Pending contributions.
export function unpaidBills(rows,period){
  return (rows||[]).filter(r=>r.left>0&&r.state!=='paid'&&r.state!=='skipped'&&(!period||r.due<=period.end));
}
export function freeCash({accounts,funds,debts,pawns,rows,period,pendingContrib=0}){
  const nw=netWorth({accounts,funds,debts,pawns});
  const unpaid=unpaidBills(rows,period).reduce((s,r)=>s+r.left,0);
  const pending=num(pendingContrib);
  return {netWorth:nw,unpaid,pending,free:nw.assets-nw.allocated-unpaid-pending,tracked:nw.assets,allocated:nw.allocated};
}

// F-201: events for the 60-day forecast. Income uses each source's expected day; bills and lease instalments are
// reminders, not recorded spending, so they never double count. Overdue items are treated as due today.
const dueInMonth=(month,day)=>{const [y,m]=month.split('-').map(Number);return fmtDate(y,m,Math.min(Math.max(1,day||1),dim(y,m)));};
export function forecastEvents({today,days=60,period,sources=[],receipts=[],billRows=[],debts=[],pawns=[]}){
  const end=addDays(today,days-1),events=[];
  // Skip an expected income only when a receipt for that source already exists in the same calendar month.
  const received=new Set(receipts.filter(r=>!r.deleted).map(r=>`${r.sourceId}|${String(r.date||r.periodId||'').slice(0,7)}`));
  const firstMonth=today.slice(0,7),lastMonth=end.slice(0,7);
  for(let m=firstMonth;m<=lastMonth;m=addMonths(`${m}-01`,1).slice(0,7)){
    for(const s of sources.filter(x=>!x.archived&&num(x.expected)>0)){
      if(received.has(`${s.id}|${m}`))continue;
      const date=dueInMonth(m,s.expectedDay);
      if(date<today||date>end)continue;
      events.push({date,amount:num(s.expected),label:`Income: ${s.name}`});
    }
  }
  for(const r of billRows){
    if(r.left<=0||r.state==='paid'||r.state==='skipped')continue;
    const date=r.due<today?today:r.due;
    if(date>end)continue;
    events.push({date,amount:-r.left,label:`${r.bill.name}${r.due<today?' (overdue)':''}`});
  }
  for(const d of debts.filter(isLiveLease)){
    if(!d.firstDue)continue;
    for(let i=d.instalments||0;i<(d.term||0);i++){
      const due=addMonths(d.firstDue,i),date=due<today?today:due;
      if(date>end)continue;
      events.push({date,amount:-num(d.instalment),label:`Lease instalment: ${d.name||d.bike||'Bike'}`});
    }
  }
  for(const p of pawns.filter(x=>x.status!=='redeemed'&&x.renewalDate)){
    const date=p.renewalDate<today?today:p.renewalDate;
    if(date>end)continue;
    const interest=expectedRenewalInterest(p);
    if(interest>0)events.push({date,amount:-interest,label:`Pawn renewal interest: ${p.item||p.ticket||'Pawn'}`});
  }
  return events.sort((a,b)=>a.date.localeCompare(b.date)||a.label.localeCompare(b.label));
}

// F-201 wrapper: build the events and run the pure day-by-day calculator.
export function cashFlowForecast({openingFreeCash,today,days=60,period,sources,receipts,bills,billMonths,debts,pawns,rows:givenRows}){
  const end=addDays(today,days).slice(0,7);
  const rows=givenRows||occurrences(bills||[],billMonths||{},today,end);
  const events=forecastEvents({today,days,period,sources,receipts,billRows:rows,debts,pawns});
  return {events,rows,...forecastCashFlow({startDate:today,openingFreeCash,events,days})};
}

// F-72: Medical and Emergency spending has no plan line. It is a draw from a fund (category `funded`) carrying a tag,
// so it is listed here with its tag and funding source, for one period (monthly) or a year.
export const MEDICAL_TAGS=['Medical','Emergency'];
export function medicalSpending({expenses=[],periodId=null,year=null,fundNames=FUND_NAMES,bucketNames=Object.fromEntries(BUCKETS.map(b=>[b.id,b.name]))}={}){
  const keep=e=>e&&!e.deleted&&e.categoryId==='funded'&&MEDICAL_TAGS.includes(e.tag)
    &&(periodId?e.periodId===periodId:true)&&(year?String(e.periodId||e.date||'').startsWith(`${year}-`):true);
  const rows=expenses.filter(keep).map(e=>({
    id:e.id,date:String(e.date||''),tag:e.tag,amount:num(e.amount)-num(e.refunded),
    reason:String(e.reason||e.note||''),fundId:e.fundId||'',
    source:`${fundNames[e.fundId]||e.fundId||'Fund'}${e.bucket?` · ${bucketNames[e.bucket]||e.bucket}`:''}`,
  })).filter(r=>r.amount>0).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  const byTag=Object.fromEntries(MEDICAL_TAGS.map(t=>[t,rows.filter(r=>r.tag===t).reduce((s,r)=>s+r.amount,0)]));
  return {rows,byTag,total:rows.reduce((s,r)=>s+r.amount,0)};
}
