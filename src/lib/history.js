// F-73: filter and export the adjustment history (user, fund, date). Pure; the screen reads only what the app already loaded.
import {toCsv} from './backup';
const DAY=19800000; // Asia/Colombo, UTC+5:30
export const dayOf=l=>{const m=l?.at?.toMillis?.();return m==null?'':new Date(m+DAY).toISOString().slice(0,10);};
const fundOf=l=>l.entity==='fund'?l.entityId:(l.fundId||l.new?.fundId||l.old?.fundId||'');
export const historyEntities=log=>[...new Set((log||[]).map(l=>l.entity).filter(Boolean))].sort();
export function filterHistory(log,f={}){
  return (log||[]).filter(l=>{
    if(f.by&&(l.origBy||l.by)!==f.by)return false;
    if(f.entity&&l.entity!==f.entity)return false;
    if(f.fund&&fundOf(l)!==f.fund)return false;
    const d=dayOf(l);
    if(f.from&&(!d||d<f.from))return false;
    if(f.to&&(!d||d>f.to))return false;
    return true;
  });
}
export const hasHistoryFilter=f=>!!(f&&(f.by||f.entity||f.fund||f.from||f.to));
// F-73: the live listener keeps the newest page; older pages are fetched on demand. Merge by id so a
// snapshot refresh cannot duplicate or drop an already-loaded entry.
const atMs=l=>l?.at?.toMillis?.()??0;
export const historyCursor=log=>{const l=(log||[]).filter(x=>x?.at?.toMillis);return l.length?l[l.length-1].at:null;};
export function mergeHistory(latest=[],older=[],extra=[]){
  const seen=new Set(),out=[];
  for(const l of [...latest,...older,...extra]){
    if(!l?.id||seen.has(l.id))continue;
    seen.add(l.id);out.push(l);
  }
  return out.sort((a,b)=>atMs(b)-atMs(a));
}
// One row per entry. Amounts in old/new are kept as plain JSON text so nothing is lost.
export function historyCsv(log,users={}){
  const j=v=>v==null?'':typeof v==='object'?JSON.stringify(v):String(v);
  return toCsv(log||[],[['date',dayOf],['time',l=>{const m=l.at?.toMillis?.();return m==null?'':new Date(m+DAY).toISOString().slice(11,16);}],
    ['by',l=>users[l.origBy||l.by]||l.origBy||l.by||''],'entity','entityId','action',['field',l=>l.field||''],['detail',l=>l.detail||''],['reason',l=>l.reason||''],['old',l=>j(l.old)],['new',l=>j(l.new)]]);
}
