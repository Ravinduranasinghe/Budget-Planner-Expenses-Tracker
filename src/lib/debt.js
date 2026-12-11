// Phase 3a pure logic: debts, payment allocation, overview, projections (F-110 to F-114, F-120, F-121).
import {annualRate} from './pawn';
import {diffDays,addMonths} from './dates';
export const DEBT_TYPES=[['open','Interest-free open-ended loan'],['other','Other loan']];
export const debtPaymentId=id=>`dp-${id}`;
export const debtExpenseId=id=>`debtpay-${id}`;
// F-114: Principal + Interest + Renewal interest + Fees must add up to the payment; only Principal reduces the balance.
export function allocationCheck(amount,{principal=0,interest=0,renewal=0,fees=0}){
  const parts=[principal,interest,renewal,fees];
  if(!Number.isInteger(amount)||amount<=0)return {ok:false,msg:'Enter the payment amount'};
  if(parts.some(p=>!Number.isInteger(p)||p<0))return {ok:false,msg:'Parts must be whole rupees'};
  const sum=parts.reduce((s,p)=>s+p,0);
  return sum===amount?{ok:true,msg:''}:{ok:false,msg:sum<amount?`${amount-sum} still to allocate`:`Parts exceed the payment by ${sum-amount}`,diff:amount-sum};
}
// F-111: paid = opening amount paid before the app + principal paid since. Remaining only when a total is set.
export const paidOf=d=>(d.openingPaid||0)+(d.paid||0);
export const remainingOf=d=>d.total>0?Math.max(0,d.total-paidOf(d)):null;
export const progressOf=d=>d.total>0?Math.min(1,paidOf(d)/d.total):null;
// F-114 guard: principal cannot exceed what is left (debt with a total, or a pawn loan's principal).
export function principalCheck(rem,principal){return rem!==null&&principal>rem?`Only ${rem} principal is left`:'';}
// F-112: average monthly principal paid and the clear date at that pace.
export function pace(d,payments,today){
  const live=payments.filter(p=>p.debtId===d.id&&!p.voided&&p.principal>0);
  if(!live.length)return {avg:0,months:null,clear:null};
  const first=live.reduce((m,p)=>p.date<m?p.date:m,live[0].date),span=Math.max(1,Math.round(diffDays(today,first)/30.4375)||1);
  const avg=Math.round(live.reduce((s,p)=>s+p.principal,0)/span),rem=remainingOf(d);
  return {avg,months:rem!==null&&avg>0?Math.ceil(rem/avg):null,clear:rem!==null&&avg>0?addMonths(today,Math.ceil(rem/avg)):null};
}
export const monthsToClear=(rem,monthly)=>rem>0&&monthly>0?Math.ceil(rem/monthly):null;
// F-121: for a pawn loan, interest saved by paying `extra` principal now instead of at renewal (simple interest on the remaining term).
export function interestSaved(pawn,extra,today){
  const days=Math.max(0,diffDays(pawn.renewalDate,today)),x=Math.min(extra,pawn.principal||0);
  return Math.round(x*annualRate(pawn)*days/365);
}
// F-120: totals across debts and pawn loans. Pawn principal counts as outstanding while the loan is open.
export function overview(debts,pawns){
  const dOpen=debts.filter(d=>d.status!=='closed'),pOpen=pawns.filter(p=>p.status!=='redeemed');
  const known=dOpen.reduce((s,d)=>s+(remainingOf(d)||0),0)+pOpen.reduce((s,p)=>s+(p.principal||0),0);
  const unknown=dOpen.filter(d=>remainingOf(d)===null).length;
  return {outstanding:known,unknownTotals:unknown,
    paidSinceStart:debts.reduce((s,d)=>s+paidOf(d),0)+pawns.reduce((s,p)=>s+(p.principalPaid||0),0),
    pawnInterest:pawns.reduce((s,p)=>s+(p.interestPaid||0),0),
    nextRenewals:pOpen.map(p=>({id:p.id,item:p.item,date:p.renewalDate})).sort((a,b)=>a.date.localeCompare(b.date))};
}
// F-121: suggestion only. Highest interest rate first; ties by nearest renewal; open-ended loans last.
export function priority(pawns){
  return pawns.filter(p=>p.status!=='redeemed').map(p=>({id:p.id,item:p.item,rate:annualRate(p),date:p.renewalDate})).sort((a,b)=>b.rate-a.rate||a.date.localeCompare(b.date));
}

// F-110: every open debt is a sub-category of Debt repayment. Lines are derived from the debts (never stored on the
// category), so a closed or edited debt can never leave a stale copy behind. Leases count in the Bike line, not here.
export const debtSubLines=(debts=[])=>debts.filter(d=>d.type!=='lease'&&d.status!=='closed')
  .map(d=>({id:d.id,name:d.name,planned:d.monthly||0,debt:true,note:d.creditor||''}));
