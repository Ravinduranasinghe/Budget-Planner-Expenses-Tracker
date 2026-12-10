import {parse,dim,addDays,diffDays} from './dates';
// F-06/F-07: first date inside the period whose day-of-month is `day` (short months use their last day).
export function expectedDate(p,day){
  if(!day)return null;
  for(let d=p.start;d<=p.end;d=addDays(d,1)){const {y,m,d:dd}=parse(d);if(dd===Math.min(day,dim(y,m)))return d;}
  return null;
}
export const receiptId=(pid,sid)=>`${pid}_${sid}`;
// F-08 / 6.1: expected = sum of source amounts (falls back to the plan's income until sources exist); received = sources + one-offs.
export function incomeSummary({sources,receipts,period,today,fallback,planned}){
  const act=sources.filter(s=>!s.archived),mine=receipts.filter(r=>r.periodId===period.id&&!r.deleted);
  const rows=act.map(s=>{const r=mine.find(x=>x.sourceId===s.id),due=expectedDate(period,s.expectedDay);
    return {s,r:r||null,due,status:r?'received':(due&&today>due?'late':'pending')};});
  const sum=a=>a.reduce((t,x)=>t+x.amount,0);
  const expected=act.length?act.reduce((t,s)=>t+(s.expected||0),0):fallback;
  const fromSources=sum(rows.filter(x=>x.r).map(x=>x.r)),oneOffs=mine.filter(r=>!r.sourceId),extra=sum(oneOffs),received=fromSources+extra;
  const dueSoFar=rows.filter(x=>x.due&&x.due<=today).reduce((t,x)=>t+(x.s.expected||0),0);
  const shortSoFar=Math.max(0,dueSoFar-fromSources);
  const allIn=rows.length>0&&rows.every(x=>x.r);
  return {rows,oneOffs,expected,fromSources,extra,received,shortSoFar,late:rows.filter(x=>x.status==='late'),
    belowPlan:allIn&&planned!=null&&received<planned,belowBy:allIn&&planned!=null?Math.max(0,planned-received):0};
}
export {diffDays};
