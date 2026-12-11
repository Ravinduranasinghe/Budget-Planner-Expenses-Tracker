// Phase 5b pure receipt logic (F-81, F-83, F-84, F-85, F-195). No Firebase and no DOM. Money is whole rupees.
// Everything parsed here is only a suggestion for the review screen; nothing is saved without a tap (I.29).
import {diffDays} from '../lib/dates';

const AMOUNT=/(?:\d{1,3}(?:[,\s]\d{3})+|\d+)\.\d{2}(?!\d)|\d{1,3}(?:,\d{3})+(?![\d.])/g;
const numOf=s=>parseFloat(String(s).replace(/[,\s]/g,''));
const amounts=line=>(line.match(AMOUNT)||[]).map(numOf);
const lastNumber=line=>{const a=amounts(line);if(a.length)return a[a.length-1];const m=line.match(/(\d{2,7})\s*(?:\/[-=])?\s*$/);return m?+m[1]:null;};

const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const iso=(y,m,d)=>{const t=new Date(Date.UTC(y,m-1,d));return t.getUTCMonth()===m-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):null;};
// Day comes before month, as on Sri Lankan bills. A future date is treated as a misread.
export function findDate(text,today){
  const full=y=>y<100?2000+y:y,found=[];
  for(const m of text.matchAll(/\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/g))found.push(iso(+m[1],+m[2],+m[3]));
  for(const m of text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d|\d\d)\b/g))found.push(iso(full(+m[3]),+m[2],+m[1]));
  for(const m of text.matchAll(/\b(\d{1,2})[-\s]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s,']{0,2}(20\d\d|\d\d)\b/gi))found.push(iso(full(+m[3]),MONTHS.indexOf(m[2].toLowerCase())+1,+m[1]));
  return found.find(d=>d&&(!today||(d<=today&&diffDays(today,d)<730)))||null;
}
// Strongest wording first; within one wording the last line wins (the total is printed after the items).
const TOTALS=[/\b(net|grand)\s*(total|amount|amt)|\bamount\s*(due|payable)|\btotal\s*(due|payable)/i,/(?<!sub[\s-]?)\btotal\b|එකතුව|මුළු/i,/\bsub[\s-]?total\b/i];
const NOT_TOTAL=/\b(items?|qty|quantity|pieces?|discount|saving|savings|points?)\b/i;
export function findTotal(lines){
  for(const re of TOTALS){
    for(let i=lines.length-1;i>=0;i--){
      if(!re.test(lines[i])||NOT_TOTAL.test(lines[i]))continue;
      const n=lastNumber(lines[i])??(lines[i+1]&&/^[^a-z]*$/i.test(lines[i+1])?lastNumber(lines[i+1]):null);
      if(n>0)return Math.round(n);
    }
  }
  return null;
}
const NOISE=/total|cash|change|balance|tax|vat|nbt|sscl|discount|saving|card|visa|master|invoice|bill\s*no|receipt|cashier|date|time|tel|phone|fax|reg\.?\s*no|thank|points|loyalty|qty|price|amount|එකතුව|මුළු/i;
const nameOf=s=>s.replace(/^\s*\d{1,3}[.)]\s+/,'').replace(/^\d{6,}\s*/,'').replace(/[|*_~]+/g,' ').replace(/\s{2,}/g,' ').trim();
const letters=s=>(s.match(/[a-z඀-෿]/gi)||[]).length;
// Handles "Name qty x price total", "Name total", and a name line followed by a line of numbers only.
export function findItems(lines){
  const out=[];let pending='';
  for(const line of lines){
    if(NOISE.test(line)){pending='';continue;}
    const a=amounts(line);
    if(!a.length){pending=letters(line)>=3?nameOf(line):'';continue;}
    const head=nameOf(line.slice(0,line.search(AMOUNT)).replace(/\b\d+(\.\d+)?\s*[x@*]?\s*$/i,''));
    const name=letters(head)>=3?head:pending;pending='';
    if(!name)continue;
    const lineTotal=Math.round(a[a.length-1]);
    if(!(lineTotal>0))continue;
    let qty=1,unitPrice=lineTotal;
    const q=line.match(/(\d+(?:\.\d+)?)\s*[x@*]\s*[\d,]+\.\d{2}/i);
    if(q&&a.length>1){qty=+q[1];unitPrice=Math.round(a[a.length-2]);}
    else if(a.length>1){const unit=a[a.length-2],lead=line.slice(0,line.search(AMOUNT)).match(/(\d+(?:\.\d+)?)\s*$/),n=lead?+lead[1]:a.length>2?a[a.length-3]:null;
      if(n>0&&Math.abs(n*unit-a[a.length-1])<=1){qty=n;unitPrice=Math.round(unit);}}
    out.push({name,qty,unitPrice,lineTotal});
  }
  return out.slice(0,60);
}
export function parseReceipt(text='',{confidence=0,today}={}){
  const lines=String(text).split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  const store=lines.slice(0,6).map(nameOf).find(l=>letters(l)>=3&&!/invoice|receipt|bill|welcome/i.test(l))||'';
  const tax=lines.filter(l=>/\b(vat|tax|sscl|nbt)\b/i.test(l)&&!/invoice|reg|no\b/i.test(l)).map(lastNumber).find(n=>n>0);
  return {store:store.slice(0,60),date:findDate(text,today),currency:'LKR',total:findTotal(lines),tax:tax?Math.round(tax):null,items:findItems(lines),confidence};
}

// ---------- F-83 category suggestion, learned from what you confirmed ----------
export const storeKey=s=>String(s||'').toLowerCase().replace(/[^a-z඀-෿ ]/g,' ').split(/\s+/).filter(w=>w.length>2&&!['pvt','ltd','plc','the','super','supermarket','stores','store','city','centre','center'].includes(w)).slice(0,2).join(' ');
const WORDS=[
  ['essentials',/keells|cargills|food city|arpico|laugfs|glomark|spar\b|sathosa|grocer|supermarket|rice|sugar|dhal|soap|detergent|shampoo|toothpaste|milk powder/i],
  ['food',/restaurant|cafe|hotel|bakery|kfc|pizza|burger|kottu|dine|bites|ice\s?cream/i],
  ['transport',/fuel|petrol|diesel|ceypetco|ioc\b|filling station|pickme|uber|taxi|railway/i],
  ['fixed',/ceylon electricity|\bceb\b|leco|water board|dialog|mobitel|hutch|airtel|telecom|\bslt\b/i],
];
export function suggestCategory({store='',items=[]},past=[],cats=[]){
  const live=new Set(cats.filter(c=>!c.archived).map(c=>c.id)),key=storeKey(store);
  if(key){const hit=[...past].filter(r=>!r.removed&&live.has(r.categoryId)&&storeKey(r.store)===key).sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0];
    if(hit)return {categoryId:hit.categoryId,why:'you chose it for this store before'};}
  for(const text of [store,items.map(i=>i.name).join(' ')])
    for(const [id,re] of WORDS)if(live.has(id)&&re.test(text))return {categoryId:id,why:'guessed from the words on the bill'};
  return {categoryId:'',why:''};
}

// ---------- F-84 match bill lines to unticked shopping items ----------
const words=s=>String(s).toLowerCase().replace(/[^a-z඀-෿ ]/g,' ').split(/\s+/).filter(w=>w.length>2);
const same=(a,b)=>a===b||(Math.min(a.length,b.length)>=4&&(a.startsWith(b)||b.startsWith(a)));
export function matchItems(lines=[],listItems=[]){
  const used=new Set(),out=[];
  for(const item of listItems){
    if(item.done||item.removed)continue;
    const want=words(item.name);if(!want.length)continue;
    const i=lines.findIndex((l,idx)=>!used.has(idx)&&want.every(w=>words(l.name).some(x=>same(w,x))));
    if(i>=0){used.add(i);out.push({itemId:item.id,line:i,price:lines[i].lineTotal});}
  }
  return out;
}
// A matched item becomes its own expense, so only what is left of the total goes into the chosen category (never counted twice).
export function splitScan(total,matched=[]){
  const items=matched.reduce((t,m)=>t+(m.price||0),0);
  return {items,remainder:total-items,ok:total>0&&items<=total&&matched.every(m=>m.price>0)};
}

// ---------- F-85 duplicate bills ----------
export function duplicates({fingerprint,total,date,store},receipts=[],expenses=[]){
  const out=[],key=storeKey(store);
  for(const r of receipts){
    if(r.removed)continue;
    if(fingerprint&&r.fingerprint===fingerprint)out.push({strength:'photo',text:`This same photo was saved on ${r.date} (${r.store||'no store name'}).`});
    else if(total>0&&r.total===total&&r.date===date&&(!key||!storeKey(r.store)||storeKey(r.store)===key))out.push({strength:'bill',text:`A bill with the same total and date is already saved (${r.store||'no store name'}).`});
  }
  if(!out.length&&total>0&&expenses.some(e=>!e.deleted&&e.amount===total&&e.date===date))out.push({strength:'expense',text:'An expense with the same amount and date already exists.'});
  return out.slice(0,3);
}

// ---------- F-195 library search ----------
// F-195: also searches the note and merchant of the linked expenses. `expenseText` is saved on the receipt when it is linked
// (so older months need no extra reads); `expenses` are the ones already on the phone, which also covers older receipts.
export const linkedText=(r,expenses=[])=>{
  const by=new Map(expenses.map(e=>[e.id,e]));
  return [r.expenseText,...(r.expenseIds||[]).map(id=>by.get(id)).filter(Boolean).flatMap(e=>[e.note,e.merchant])].filter(Boolean).join(' ');
};
export function searchReceipts(receipts=[],{q='',from='',to=''}={},catName=id=>id,expenses=[]){
  const s=q.trim().toLowerCase();
  return receipts.filter(r=>!r.removed&&(!from||r.date>=from)&&(!to||r.date<=to)&&(!s||[r.store,r.total,r.date,catName(r.categoryId),r.note,linkedText(r,expenses),...(r.items||[]).map(i=>i.name)].join(' ').toLowerCase().includes(s)))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}
