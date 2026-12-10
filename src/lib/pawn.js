import {addMonths,diffDays,addDays,parse,fmtDate} from './dates';
// F-117: banner from 30 days before; tier = the reminder step reached (30, 14, 7 or 1 days). Past due and not renewed = overdue.
export function pawnStatus(p,today){
  if(p.status==='redeemed')return {state:'closed',days:null,tier:null};
  const days=diffDays(p.renewalDate,today),state=days<0?'overdue':days<=30?'soon':'ok';
  const tier=days<0?0:days<=1?1:days<=7?7:days<=14?14:days<=30?30:null;
  return {state,days,tier};
}
// 6.1: principal x annual rate x days / 365 (monthly rate x 12), whole rupees.
export const annualRate=p=>(p.rate||0)/100*(p.ratePeriod==='month'?12:1);
export const interestFor=(p,days)=>Math.round((p.principal||0)*annualRate(p)*Math.max(0,days)/365);
export const accruedInterest=(p,today)=>interestFor(p,diffDays(today,p.termStart||p.pawnDate));
export const expectedRenewalInterest=p=>interestFor(p,diffDays(p.renewalDate,p.termStart||p.pawnDate));
export const defaultNextRenewal=p=>addMonths(p.renewalDate,p.termMonths||12);
export const renewalId=(pawnId,oldDate)=>`${pawnId}_${oldDate}`;
export const dueSoon=(pawns,today)=>pawns.map(p=>({p,...pawnStatus(p,today)})).filter(x=>x.state==='soon'||x.state==='overdue').sort((a,b)=>a.days-b.days);

// F-199: iCalendar file. All-day events with alarms 30, 14, 7 and 1 days before; stable UID so re-importing updates rather than duplicates.
const esc=s=>String(s??'').replace(/\\/g,'\\\\').replace(/;/g,'\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
const stamp=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d+/,'');
export function fold(line){ // 75 octets per physical line, continuation lines start with a space
  const enc=new TextEncoder(),out=[];let cur='',len=0;
  for(const ch of line){const n=enc.encode(ch).length,lim=out.length?74:75;if(len+n>lim){out.push(cur);cur='';len=0;}cur+=ch;len+=n;}
  out.push(cur);return out.map((l,i)=>i?' '+l:l);
}
export function buildIcs(events,now=new Date()){
  const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Family Budget//Reminders//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Family Budget reminders'];
  const seq=Math.floor(now.getTime()/1000);
  for(const e of events){
    const {y,m,d}=parse(e.date),ymd=s=>s.replace(/-/g,'');
    L.push('BEGIN:VEVENT',`UID:${e.uid}@family-budget`,`DTSTAMP:${stamp(now)}`,`SEQUENCE:${seq}`,`DTSTART;VALUE=DATE:${fmtDate(y,m,d).replace(/-/g,'')}`,`DTEND;VALUE=DATE:${ymd(addDays(e.date,1))}`,`SUMMARY:${esc(e.title)}`,`DESCRIPTION:${esc(e.desc)}`);
    for(const n of [30,14,7,1])L.push('BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${esc(`${e.title} in ${n} day${n>1?'s':''}`)}`,`TRIGGER:-P${n}D`,'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.flatMap(fold).join('\r\n')+'\r\n';
}
export const pawnEvents=pawns=>pawns.filter(p=>p.status!=='redeemed').map(p=>({uid:`pawn-${p.id}`,date:p.renewalDate,title:`Pawn renewal: ${p.item||'item'} (${p.shop||'pawn shop'})`,desc:`Ticket ${p.ticket||'-'}. Principal Rs. ${p.principal}. Renew or redeem before this date.`}));
