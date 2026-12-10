// F-190: one list of everything with a date. Overdue items stay in it until dealt with.
import {addDays,addMonths} from './dates';
import {occurrences} from './bills';
import {expectedRenewalInterest,pawnEvents} from './pawn';
import {isLiveLease} from './bike';
export function calendarEvents({bills=[],billMonths={},pawns=[],debts=[],vault=[]},today,months=3){
  const end=addMonths(today,months),out=[];
  for(const r of occurrences(bills,billMonths,today,end.slice(0,7)))if(r.state!=='paid'&&r.state!=='skipped'&&r.due<=end)
    out.push({uid:`bill-${r.key}`,date:r.due,title:`Bill: ${r.bill.name}`,amount:r.left,go:'bills'});
  // Pawn renewals are listed even beyond the window: they are the dates that must not be missed.
  for(const p of pawns.filter(x=>x.status!=='redeemed')){const e=pawnEvents([p])[0],t=expectedRenewalInterest(p);
    out.push({...e,amount:t,note:p.reserve>0?`${p.reserve} set aside`:'',go:'pawn'});}
  for(const d of debts.filter(isLiveLease))for(let i=d.instalments||0;i<d.term;i++){
    const date=addMonths(d.firstDue,i);if(date>end)break;
    out.push({uid:`${d.id}-${i}`,date,title:`Lease instalment ${i+1} of ${d.term}: ${d.creditor}`,amount:d.instalment,go:'debts'});}
  for(const d of vault.filter(x=>!x.removed&&x.expiry&&x.expiry<=end))out.push({uid:d.id,date:d.expiry,title:`Expires: ${d.name}`,amount:0,go:'vault'});
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}
export const dueWithin=(events,today,days)=>events.filter(e=>e.date<=addDays(today,days)).reduce((s,e)=>s+(e.amount||0),0);
