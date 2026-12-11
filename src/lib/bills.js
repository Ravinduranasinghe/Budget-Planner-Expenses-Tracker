// F-35: monthly bills. The app reminds; nothing is recorded until you pay. Pure logic.
import {dim,fmtDate,diffDays,addDays,addMonths} from './dates';
export const billKey=(id,month)=>`${id}_${month}`;
export const dueDate=(bill,month)=>{const [y,m]=month.split('-').map(Number);return fmtDate(y,m,Math.min(bill.dueDay,dim(y,m)));};
export const oldestMonth=today=>addMonths(`${today.slice(0,7)}-01`,-11).slice(0,7);
// One row per bill per month, from its first month (at most 12 back) to a week ahead.
export function occurrences(bills,records,today,end=addDays(today,7).slice(0,7),lead=3){
  const out=[],floor=oldestMonth(today);
  for(const b of bills.filter(x=>!x.archived))for(let m=b.start>floor?b.start:floor;m<=end;m=addMonths(`${m}-01`,1).slice(0,7)){
    const r=records[billKey(b.id,m)],amount=r?.amount??b.amount,paid=r?.paid||0,left=Math.max(0,amount-paid),due=dueDate(b,m),days=diffDays(due,today);
    const state=r?.skipped?'skipped':left===0?'paid':days<0?'missed':days<=lead?'due':'upcoming';
    out.push({key:billKey(b.id,m),bill:b,month:m,due,days,amount,paid,left,state});
  }
  return out.sort((a,b)=>a.due.localeCompare(b.due));
}
export const needsAction=rows=>rows.filter(r=>r.state==='missed'||r.state==='due');
