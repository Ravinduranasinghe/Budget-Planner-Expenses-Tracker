// Backup format. F-182: a backup is only "verified" after upload when the re-downloaded bytes hash to the same checksum and the counts match.
import {SCHEMA} from './migrate';
export {SCHEMA};
export const COLLECTIONS=['categories','expenses','transfers','presets','history','users','incomeSources','incomeReceipts','templateItems','pawns','lists','periods'];
// Firestore Timestamps become {_t:ms} so JSON round-trips; `mk` rebuilds them on restore.
export function ser(v){
  if(v==null||typeof v!=='object')return v;
  if(typeof v.toMillis==='function')return {_t:v.toMillis()};
  if(v instanceof Date)return {_t:v.getTime()};
  if(Array.isArray(v))return v.map(ser);
  return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,ser(x)]));
}
export function revive(v,mk){
  if(v==null||typeof v!=='object')return v;
  if(Array.isArray(v))return v.map(x=>revive(x,mk));
  const k=Object.keys(v);if(k.length===1&&k[0]==='_t'&&typeof v._t==='number')return mk(v._t);
  return Object.fromEntries(k.map(n=>[n,revive(v[n],mk)]));
}
export const countsOf=d=>Object.fromEntries(Object.entries(d).map(([k,v])=>[k,Array.isArray(v)?v.length:(v?1:0)]));
export async function sha256(text){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}
export const makeBackup=async(data,now=new Date())=>{const body=JSON.stringify({app:'family-budget',schema:SCHEMA,createdAt:now.toISOString(),counts:countsOf(data),data});return {body,checksum:await sha256(body),counts:countsOf(data),name:`family-budget-${now.toISOString().slice(0,16).replace(/[-:T]/g,'')}`};};
// Returns {ok,reason,parsed}. Used after upload (F-182) and before restore (F-93).
export async function verifyBackup(text,expect){
  const sum=await sha256(text);
  if(expect?.checksum&&sum!==expect.checksum)return {ok:false,reason:'Checksum does not match'};
  let parsed;try{parsed=JSON.parse(text);}catch{return {ok:false,reason:'File is not valid JSON'};}
  if(parsed.app!=='family-budget'||!parsed.data)return {ok:false,reason:'Not a Family Budget backup'};
  const c=countsOf(parsed.data);
  for(const k of Object.keys(parsed.counts||{}))if(c[k]!==parsed.counts[k])return {ok:false,reason:`Record count differs for ${k}`};
  if(expect?.counts)for(const k of Object.keys(expect.counts))if(c[k]!==expect.counts[k])return {ok:false,reason:`Record count differs for ${k}`};
  return {ok:true,parsed};
}
export const isOlderThan=(ms,hours,now=Date.now())=>!ms||now-ms>hours*36e5;
// CSV. Text cells starting with = + - @ are prefixed with ' so a spreadsheet never runs them as formulas.
export const cell=v=>{if(v==null)return '';let s=typeof v==='number'?String(v):String(v);if(typeof v==='string'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
// cols: a field name, or [header, getter].
export const toCsv=(rows,cols)=>{const h=c=>Array.isArray(c)?c[0]:c,g=(r,c)=>Array.isArray(c)?c[1](r):r[c];
  return [cols.map(h).join(','),...rows.map(r=>cols.map(c=>cell(g(r,c))).join(','))].join('\r\n')+'\r\n';};
const ms=t=>t&&t._t?new Date(t._t).toISOString():'';
export function csvFiles(d){
  const cat=Object.fromEntries((d.categories||[]).map(c=>[c.id,c])),catName=id=>cat[id]?.name||id,subName=(cid,sid)=>cat[cid]?.subs?.find(s=>s.id===sid)?.name||d.debts?.find(x=>x.id===sid)?.name||d.pawns?.find(x=>x.id===sid)?.item||sid||'';
  return {
    'expenses.csv':toCsv(d.expenses||[],['date','amount',['category',r=>catName(r.categoryId)],['sub_category',r=>subName(r.categoryId,r.subId)],'method',['paid_by',r=>r.paidByName],'note','merchant',['tags',r=>(r.tags||[]).join(' ')],['deleted',r=>r.deleted?'yes':''],['opening',r=>r.opening?'yes':''],['period',r=>r.periodId],'id']),
    'income.csv':toCsv(d.incomeReceipts||[],['date','amount','label',['source',r=>r.sourceId||'one-off'],['period',r=>r.periodId],['by',r=>r.byName],['deleted',r=>r.deleted?'yes':''],'id']),
    'categories.csv':toCsv(d.categories||[],['name','type','planned',['archived',r=>r.archived?'yes':''],'id']),
    'history.csv':toCsv(d.history||[],[['at',r=>ms(r.at)],'entity','action','detail','reason','by','id']),
    // F-198 receipt index.
    'receipts.csv':toCsv(d.receipts||[],['date','total','store',['category',r=>catName(r.categoryId)],['drive_file',r=>r.driveFileId||''],['expenses',r=>(r.expenseIds||[]).join(' ')],['removed',r=>r.removed?'yes':''],'id']),
    'pawns.csv':toCsv(d.pawns||[],['shop','ticket','item','principal','rate',['rate_period',r=>r.ratePeriod],['pawn_date',r=>r.pawnDate],['renewal_date',r=>r.renewalDate],'status','id']),
  };
}
