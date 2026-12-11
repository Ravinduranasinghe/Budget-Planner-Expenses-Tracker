// F-189: past-period expense history for the unusual-spending check (F-194), cached on the phone.
// Opening Add used to read every expense of six periods each time. A closed period barely changes, so each one is
// read once and kept; only the most recent past period is refreshed (backdated entries) every couple of days.
// The current period is not read here at all: the dashboard listener already holds it.
// No Firebase and no DOM: the reader and the storage are passed in, so this is testable and fails safe.
const DAY=864e5;
export const RECENT_TTL=2*DAY;   // the latest finished period can still get backdated entries
export const OLDER_TTL=30*DAY;   // earlier periods are effectively final
const PREFIX='fb.hist.';
export const histKey=(hid,pid)=>`${PREFIX}${hid}.${pid}`;
// Only what categoryHistory() needs, net of refunds; deleted, opening and non-positive entries are dropped.
export const compactExpenses=(rows=[])=>rows
  .filter(e=>e&&!e.deleted&&!e.opening&&e.categoryId)
  .map(e=>({id:e.id,categoryId:e.categoryId,amount:(+e.amount||0)-(+e.refunded||0)}))
  .filter(e=>e.amount>0);
const safe=(f,d)=>{try{return f();}catch{return d;}};
const readEntry=(store,k)=>safe(()=>{const v=JSON.parse(store.getItem(k));return v&&Array.isArray(v.rows)&&Number.isFinite(v.at)?v:null;},null);
const ttlFor=(i,n)=>i===n-1?RECENT_TTL:OLDER_TTL;   // periodIds are oldest first
// periodIds: PAST periods only, oldest first. fetchPeriod(pid) -> raw expense rows. Returns compact rows of all periods.
export async function loadHistory({hid,periodIds,fetchPeriod,store,now=Date.now()}){
  const out=[],keep=new Set(periodIds.map(p=>histKey(hid,p)));
  for(let i=0;i<periodIds.length;i++){
    const pid=periodIds[i],k=histKey(hid,pid),hit=store?readEntry(store,k):null;
    if(hit&&now-hit.at<ttlFor(i,periodIds.length)&&hit.at<=now){out.push(...hit.rows);continue;}
    try{
      const rows=compactExpenses(await fetchPeriod(pid));
      if(store)safe(()=>store.setItem(k,JSON.stringify({at:now,rows})));
      out.push(...rows);
    }catch(e){ if(hit)out.push(...hit.rows); else console.error('expense history',pid,e); } // offline or refused: stale copy beats nothing
  }
  if(store)safe(()=>{ // drop periods that have fallen out of the window so storage stays small
    const dead=[];for(let i=0;i<store.length;i++){const k=store.key(i);if(k&&k.startsWith(`${PREFIX}${hid}.`)&&!keep.has(k))dead.push(k);}
    dead.forEach(k=>store.removeItem(k));
  });
  return out;
}
