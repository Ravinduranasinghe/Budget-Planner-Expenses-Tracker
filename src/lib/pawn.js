import {addMonths,diffDays,addDays,parse,fmtDate} from './dates';
// F-117/F-197: the banner starts at the largest reminder step (default 30 days); tier = the smallest step reached.
// Past due and not renewed = overdue (tier 0). `steps` are the household's chosen days-before values.
export function pawnStatus(p,today,steps=[30,14,7,1]){
  if(p.status==='redeemed')return {state:'closed',days:null,tier:null};
  const asc=[...steps].sort((a,b)=>a-b),days=diffDays(p.renewalDate,today),state=days<0?'overdue':days<=asc[asc.length-1]?'soon':'ok';
  const tier=days<0?0:asc.find(n=>days<=n)??null;
  return {state,days,tier};
}
// 6.1: principal x annual rate x days / 365 (monthly rate x 12), whole rupees.
export const annualRate=p=>(p.rate||0)/100*(p.ratePeriod==='month'?12:1);
export const interestFor=(p,days)=>Math.round((p.principal||0)*annualRate(p)*Math.max(0,days)/365);
// 6.5 rule 5: a part payment of principal lowers interest from its date only. `p.pays` holds the payments made on this loan.
const termStart=p=>p.termStart||p.pawnDate;
const thisTerm=p=>Object.values(p.pays||{}).filter(x=>x.date>termStart(p));
export const accruedInterest=(p,today)=>thisTerm(p).reduce((s,x)=>s+interestFor({...p,principal:x.principal},diffDays(x.date<today?x.date:today,termStart(p))),interestFor(p,diffDays(today,termStart(p))));
export const unpaidInterest=(p,today)=>Math.max(0,accruedInterest(p,today)-thisTerm(p).reduce((s,x)=>s+x.interest,0));
export const expectedRenewalInterest=p=>unpaidInterest(p,p.renewalDate);
// F-116: the shop's quoted redemption figure counts until the next renewal or principal change.
export const liveQuote=p=>p.quote&&p.quote.date>=termStart(p)&&p.quote.principal===p.principal?p.quote:null;
export const redemptionAmount=(p,today)=>liveQuote(p)?.amount??(p.principal||0)+unpaidInterest(p,today);
// F-118 / 6.1: set-aside = max(0, target - saved) / months until the renewal date (at least 1).
export function reservePlan(p,today){
  const n=s=>s.split('-').map(Number),[y,m,d]=n(today),[ry,rm,rd]=n(p.renewalDate);
  const months=Math.max(1,(ry-y)*12+rm-m-(rd<d?1:0)),target=expectedRenewalInterest(p),saved=p.reserve||0;
  return {target,saved,months,monthly:Math.ceil(Math.max(0,target-saved)/months)};
}
export const defaultNextRenewal=p=>addMonths(p.renewalDate,p.termMonths||12);
export const renewalId=(pawnId,oldDate)=>`${pawnId}_${oldDate}`;
export const dueSoon=(pawns,today,steps)=>pawns.map(p=>({p,...pawnStatus(p,today,steps)})).filter(x=>x.state==='soon'||x.state==='overdue').sort((a,b)=>a.days-b.days);

// F-199: iCalendar file. All-day events with alarms 30, 14, 7 and 1 days before; stable UID so re-importing updates rather than duplicates.
const esc=s=>String(s??'').replace(/\\/g,'\\\\').replace(/;/g,'\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
const stamp=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d+/,'');
export function fold(line){ // 75 octets per physical line, continuation lines start with a space
  const enc=new TextEncoder(),out=[];let cur='',len=0;
  for(const ch of line){const n=enc.encode(ch).length,lim=out.length?74:75;if(len+n>lim){out.push(cur);cur='';len=0;}cur+=ch;len+=n;}
  out.push(cur);return out.map((l,i)=>i?' '+l:l);
}
export function buildIcs(events,now=new Date(),steps=[30,14,7,1]){
  const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Family Budget//Reminders//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Family Budget reminders'];
  const seq=Math.floor(now.getTime()/1000);
  for(const e of events){
    const {y,m,d}=parse(e.date),ymd=s=>s.replace(/-/g,'');
    L.push('BEGIN:VEVENT',`UID:${e.uid}@family-budget`,`DTSTAMP:${stamp(now)}`,`SEQUENCE:${seq}`,`DTSTART;VALUE=DATE:${fmtDate(y,m,d).replace(/-/g,'')}`,`DTEND;VALUE=DATE:${ymd(addDays(e.date,1))}`,`SUMMARY:${esc(e.title)}`,`DESCRIPTION:${esc(e.desc)}`);
    for(const n of steps)L.push('BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${esc(`${e.title} in ${n} day${n>1?'s':''}`)}`,`TRIGGER:-P${n}D`,'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.flatMap(fold).join('\r\n')+'\r\n';
}
export const pawnEvents=pawns=>pawns.filter(p=>p.status!=='redeemed').map(p=>({uid:`pawn-${p.id}`,date:p.renewalDate,title:`Pawn renewal: ${p.item||'item'} (${p.shop||'pawn shop'})`,desc:`Ticket ${p.ticket||'-'}. Principal Rs. ${p.principal}. Renew or redeem before this date.`}));
