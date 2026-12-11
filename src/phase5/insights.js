// Phase 5a pure insight helpers (Requirements v2.6: F-55, F-56, F-58, F-141, F-143, F-194, F-196, F-204).
// No Firebase and no DOM. Money is whole rupees, dates are 'YYYY-MM-DD'. Nothing here writes to the ledger.
import {diffDays} from '../lib/dates';
import {fmt} from '../lib/money';
import {pace,remainingOf} from '../lib/debt';

const num=v=>Number.isFinite(v)?v:0;
const round2=n=>Math.round(n*100)/100;
export const median=a=>{const s=a.filter(Number.isFinite).sort((x,y)=>x-y);if(!s.length)return 0;const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};

// ---------- F-141 mid-month check-in ----------
export const DEFAULT_CHECKIN_DAY=15;
export const checkinDayOf=H=>{const d=Math.round(num(H?.checkinDay));return d>=1&&d<=28?d:DEFAULT_CHECKIN_DAY;};
// Safe daily spend = what is left in the spending categories (never below 0 per category) over the days left, today included.
export function safeDaily({cats=[],sums={},period,today}){
  const left=Math.max(1,diffDays(period.end,today)+1);
  const room=cats.filter(c=>c.type==='spending'&&!c.archived).reduce((t,c)=>t+Math.max(0,num(c.planned)-num(sums[c.id])),0);
  return {room,daysLeft:left,perDay:Math.floor(room/left)};
}
// A category is on track when its use is not more than the share of the period gone, plus a 10 point margin.
export function checkIn({cats=[],sums={},period,today,H={}}){
  const total=Math.max(1,diffDays(period.end,period.start)+1),gone=Math.min(1,Math.max(0,(diffDays(today,period.start)+1)/total));
  const rows=cats.filter(c=>c.type==='spending'&&!c.archived&&num(c.planned)>0).map(c=>{
    const used=num(sums[c.id]),pct=Math.round(used/c.planned*100);
    const state=used>c.planned?'over':pct>Math.round(gone*100)+10?'fast':'on';
    return {id:c.id,name:c.name,used,planned:c.planned,pct,state};
  });
  const day=checkinDayOf(H),dayOfPeriod=diffDays(today,period.start)+1;
  return {day,due:dayOfPeriod>=day,gone:Math.round(gone*100),rows,onTrack:rows.filter(r=>r.state==='on'),fast:rows.filter(r=>r.state==='fast'),over:rows.filter(r=>r.state==='over'),safe:safeDaily({cats,sums,period,today})};
}
// One alert-list entry for this period; the id changes per period so it can be dismissed once per month.
export function checkinNote(ci,period,fmtFn=fmt){
  if(!ci.due)return null;
  const bits=[`${ci.onTrack.length} on track`,`${ci.fast.length} spending fast`,`${ci.over.length} over`];
  return {id:`checkin-${period.id||period.start}`,kind:'alert',level:ci.over.length?'warn':'info',title:'Mid-month check-in',text:`${bits.join(', ')}. Safe to spend about ${fmtFn(ci.safe.perDay)} a day for ${ci.safe.daysLeft} days.`};
}

// ---------- F-194 unusual-spending alerts (never block saving) ----------
export const DEFAULT_UNUSUAL={medianMultiple:3,averagePct:130,minSamples:5,minAmount:1000};
export const unusualSettings=H=>({...DEFAULT_UNUSUAL,...(H?.unusual||{})});
// An expense is unusual when it is more than N x the median of that category's earlier expenses.
export function unusualExpense({amount,history=[],settings=DEFAULT_UNUSUAL}){
  const s={...DEFAULT_UNUSUAL,...settings},h=history.map(num).filter(x=>x>0);
  if(h.length<s.minSamples||!(amount>=s.minAmount))return null; // 6.1: nothing under Rs. 1,000 is flagged
  const m=median(h);
  return m>0&&amount>m*s.medianMultiple?{kind:'expense',median:m,multiple:round2(amount/m),text:`${fmt(amount)} is ${round2(amount/m)} times the usual ${fmt(m)} for this category.`}:null;
}
// Earlier amounts in one category, from the ledger: deleted, opening and fully refunded entries are not spending.
export const categoryHistory=(expenses=[],categoryId,excludeId=null)=>expenses.filter(e=>e.categoryId===categoryId&&e.id!==excludeId&&!e.deleted&&!e.opening).map(e=>num(e.amount)-num(e.refunded)).filter(x=>x>0);
// A category is unusual when this period's use is above averagePct of its average over the previous periods (up to 3).
export function unusualCategory({used,previous=[],settings=DEFAULT_UNUSUAL}){
  const s={...DEFAULT_UNUSUAL,...settings},p=previous.slice(-3).map(num).filter(x=>x>0);
  if(!p.length)return null;
  const avg=p.reduce((a,b)=>a+b,0)/p.length,pct=Math.round(used/avg*100);
  return pct>s.averagePct?{kind:'category',average:Math.round(avg),pct,text:`${fmt(used)} so far is ${pct}% of the ${fmt(Math.round(avg))} average.`}:null;
}
export function unusualNotes({cats=[],sums={},sumsByPeriod={},periodIds=[],currentId,settings}){
  const out=[],prev=periodIds.filter(id=>id!==currentId);
  for(const c of cats){
    const r=unusualCategory({used:num(sums[c.id]),previous:prev.map(id=>num(sumsByPeriod[id]?.[c.id])),settings});
    if(r)out.push({id:`unusual-${currentId}-${c.id}`,kind:'alert',level:'warn',title:`${c.name} is higher than usual`,text:r.text});
  }
  return out;
}

// ---------- F-55 / F-196 / F-143 item price history ----------
// log: [{date,price}] in any order. Returns first, latest, percentage change and the points oldest first.
export function priceHistory(log=[]){
  const pts=log.filter(x=>x&&x.date&&num(x.price)>0).map(x=>({date:x.date,price:num(x.price)})).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
  if(!pts.length)return {points:[],first:null,latest:null,change:null,changePct:null};
  const first=pts[0],latest=pts[pts.length-1];
  return {points:pts,first,latest,change:latest.price-first.price,changePct:pts.length<2?null:round2((latest.price-first.price)/first.price*100)};
}
// F-143: biggest rises first; items with one record have nothing to compare.
export function priceRises(items=[],{min=0}={}){
  return items.map(i=>({id:i.id,name:i.name,...priceHistory(i.priceLog)})).filter(r=>r.changePct!==null&&r.changePct>=min).sort((a,b)=>b.changePct-a.changePct);
}
// Add one tick to a log; the same date replaces its earlier price so a corrected tick does not count twice.
export const addPricePoint=(log=[],date,price)=>[...log.filter(x=>x.date!==date),{date,price}].sort((a,b)=>a.date<b.date?-1:1);

// ---------- F-56 item sub-categories ----------
export const ITEM_SUBS=['Grocery','Toiletries','Cleaning','Gas','Medicine','Other'];
// items: shopping items (done ones count), each with sub and actual. Returns per sub total and count.
export function itemSubTotals(items=[]){
  const m={};
  for(const i of items){if(i.removed||!i.done)continue;const k=ITEM_SUBS.includes(i.sub)?i.sub:'Other';m[k]=m[k]||{sub:k,total:0,count:0};m[k].total+=num(i.actual);m[k].count++;}
  return Object.values(m).sort((a,b)=>b.total-a.total);
}

// ---------- F-58 quick add from past items ----------
// past: [{name,qty,unit,price,tag}] from earlier ticks. Most frequent first, then most recent price; names matched ignoring case.
export function frequentItems(past=[],{limit=8,exclude=[]}={}){
  const skip=new Set(exclude.map(n=>String(n).trim().toLowerCase())),m=new Map();
  past.forEach((p,idx)=>{const k=String(p.name||'').trim().toLowerCase();if(!k||skip.has(k))return;const e=m.get(k)||{name:p.name.trim(),count:0,last:idx};e.count++;e.last=idx;e.qty=p.qty||1;e.unit=p.unit||'';e.price=p.price||0;e.tag=p.tag||'essentials';e.sub=p.sub||'Other';m.set(k,e);});
  return [...m.values()].sort((a,b)=>b.count-a.count||b.last-a.last).slice(0,limit).map(({last,...r})=>r);
}

// ---------- F-204 what-if planner (nothing is saved) ----------
// scenario: {incomeDropPct, priceRises:[{categoryId,pct}], extraDebt:{debtId,amount}, contribution:{fundId,monthly}}
// The usual monthly payment of a debt: what was typed on the debt, else the lease instalment, else the average paid so far.
export function debtMonthly(d,payments=[],today){
  if(num(d.monthly)>0)return {amount:num(d.monthly),source:'set'};
  // A lease instalment includes the finance charge; only the principal part lowers the balance.
  if(num(d.instalment)>0)return {amount:Math.max(0,num(d.instalment)-(num(d.term)>0?Math.round(num(d.finance)/d.term):0)),source:'instalment'};
  const avg=today?pace(d,payments,today).avg:0;
  return avg>0?{amount:avg,source:'average'}:{amount:0,source:null};
}
export function whatIf({cats=[],income=0,debts=[],goals=[],scenario={},payments=[],today}){
  const s=scenario,inc=Math.round(num(income)*(1-num(s.incomeDropPct)/100));
  const rises=Object.fromEntries((s.priceRises||[]).map(r=>[r.categoryId,num(r.pct)]));
  const extra=s.extraDebt&&num(s.extraDebt.amount)>0?s.extraDebt:null;
  const contrib=s.contribution&&s.contribution.monthly>=0&&s.contribution.fundId?s.contribution:null;
  const rows=cats.filter(c=>!c.archived).map(c=>{
    let planned=Math.round(num(c.planned)*(1+(rises[c.id]||0)/100));
    if(contrib&&c.id===contrib.fundId)planned=Math.round(contrib.monthly);
    if(extra&&c.id===(debts.find(d=>d.id===extra.debtId)?.type==='lease'?'bike':'debt'))planned+=Math.round(extra.amount);
    return {id:c.id,name:c.name,before:num(c.planned),after:planned,change:planned-num(c.planned)};
  });
  const planned=rows.reduce((t,r)=>t+r.after,0),before=rows.reduce((t,r)=>t+r.before,0);
  const debtRows=debts.filter(d=>d.status!=='closed').map(d=>{
    const rem=remainingOf(d),{amount:pay,source}=debtMonthly(d,payments,today),add=extra&&extra.debtId===d.id?num(extra.amount):0;
    const m=p=>rem===null?null:rem===0?0:p>0?Math.ceil(rem/p):null;
    return {id:d.id,name:d.name,remaining:rem,monthly:pay,source,extra:add,monthsBefore:m(pay),monthsAfter:m(pay+add)};
  });
  const goalRows=goals.map(g=>{
    const gap=Math.max(0,num(g.estimate)-num(g.balance)),was=num(g.monthly),now=contrib&&contrib.fundId===g.id?num(contrib.monthly):was,m=p=>gap===0?0:p>0?Math.ceil(gap/p):null;
    return {id:g.id,name:g.name,gap,monthsBefore:m(was),monthsAfter:m(now)};
  });
  return {income:inc,incomeBefore:Math.round(num(income)),planned,plannedBefore:before,
    unallocated:inc-planned,unallocatedBefore:Math.round(num(income))-before,short:Math.max(0,planned-inc),rows:rows.filter(r=>r.change!==0),debtRows,goalRows};
}

// ---------- F-140 suggested budget (nothing changes until confirmed) ----------
// history: [{categoryId:used}] for the 3 periods before this one; periods with no records are left out by the caller.
export function suggestBudgets({cats=[],history=[],threshold=10}){
  if(history.length<3)return {ready:false,have:history.length,rows:[]};
  const rows=cats.filter(c=>!c.archived&&(c.type==='spending'||c.type==='fixed')).map(c=>{
    const average=Math.round(history.slice(-3).reduce((t,s)=>t+num(s[c.id]),0)/3),planned=num(c.planned);
    const differs=average>0&&(planned===0||Math.abs(average-planned)/planned*100>threshold);
    return {id:c.id,name:c.name,planned,average,suggested:differs?Math.round(average/100)*100:null};
  });
  return {ready:true,have:3,rows};
}

// Settings written to the household document; invalid values are dropped, not saved.
export const cleanInsightSettings=x=>{
  const o={};
  if(x.checkinDay!==undefined){const d=Math.round(+x.checkinDay);if(d>=1&&d<=28)o.checkinDay=d;}
  if(x.unusual){const m=+x.unusual.medianMultiple,a=+x.unusual.averagePct;if(m>=1&&m<=20&&a>=100&&a<=1000)o.unusual={medianMultiple:m,averagePct:a};}
  return o;
};
