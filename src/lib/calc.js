export const totalPlanned=c=>c.reduce((s,x)=>s+x.planned,0);
export const unallocated=(income,c)=>income-totalPlanned(c);
// F-41: green <75, amber 75-99, red >=100. Label always present (not colour only).
export function status(used,planned,t={warn:75,over:100}){
  const pct=planned>0?Math.round(used/planned*100):(used>0?100:0);
  return pct>=t.over?{pct,key:'over',label:'Over budget'}:pct>=t.warn?{pct,key:'warn',label:'Watch'}:{pct,key:'ok',label:'On track'};
}
// F-42 / 6.1: Spending-type lines only; 0 + "over by" when negative.
export function monthSummary(cats,used,left){
  const sp=cats.filter(c=>c.type==='spending');
  const remaining=sp.reduce((s,c)=>s+c.planned-(used[c.id]||0),0);
  return {remaining,safeDaily:Math.max(0,Math.floor(remaining/Math.max(1,left))),overBy:remaining<0?-remaining:0,
    spent:cats.reduce((s,c)=>s+(used[c.id]?.valueOf()||0),0)};
}

export const active=c=>c.filter(x=>!x.archived);
// F-15: itemised total vs not-yet-itemised remainder; `over` > 0 means sub-categories exceed the parent.
export function itemised(cat){
  const subs=(cat.subs||[]).filter(s=>!s.archived),sum=subs.reduce((s,x)=>s+(x.planned||0),0);
  return {sum,count:subs.length,remainder:Math.max(0,cat.planned-sum),over:Math.max(0,sum-cat.planned)};
}
