import {round2} from './money';
export const totalPlanned=c=>c.reduce((s,x)=>s+x.planned,0);
export const unallocated=(income,c)=>income-totalPlanned(c);
// F-41: green <75, amber 75-99, red >=100. Label always present (not colour only).
// F-41 (editable) and F-43 (alerts at 80% and 100%): household thresholds with safe defaults.
export const DEFAULT_THRESHOLDS={warn:75,over:100,alert:80};
export function validThresholds(t){
  const w=t?.warn,o=t?.over,a=t?.alert;
  if(![w,o,a].every(Number.isInteger))return 'Use whole numbers.';
  if(w<1||w>=o)return 'Amber must be at least 1 and below red.';
  if(o<50||o>200)return 'Red must be between 50 and 200.';
  if(a<w||a>o)return 'The alert must be between amber and red.';
  return '';
}
// Falls back to the defaults when the stored value is missing or invalid, so a bad write never breaks the dashboard.
export function thresholdsOf(h){const t={...DEFAULT_THRESHOLDS,...(h&&h.thresholds)};return validThresholds(t)?{...DEFAULT_THRESHOLDS}:t;}
// F-41: compare the raw share with the threshold. Rounding first made 74.6% amber and 99.6% red,
// which is wrong at the edges; `pct` stays whole only for display.
export function status(used,planned,t={warn:75,over:100}){
  const u=Number(used)||0,p=Number(planned)||0;
  const share=p>0?u/p*100:(u>0?100:0),pct=Math.round(share);
  return share>=t.over?{pct,key:'over',label:'Over budget'}:share>=t.warn?{pct,key:'warn',label:'Watch'}:{pct,key:'ok',label:'On track'};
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
export function itemised(cat,extra=[]){
  const subs=[...(cat.subs||[]).filter(s=>!s.archived),...extra],sum=subs.reduce((s,x)=>s+(x.planned||0),0);
  return {sum,count:subs.length,remainder:Math.max(0,cat.planned-sum),over:Math.max(0,sum-cat.planned)};
}

// F-20: a budget move names a whole category ('food') or one of its sub-categories ('food/veg'); ids never contain '/'.
export const refOf=(cat,sub)=>sub?`${cat}/${sub}`:cat;
export const parseRef=r=>{const [cat,sub]=String(r||'').split('/');return {cat:cat||'',sub:sub||null};};
// What a move does to the summaries: Used(from)+=amount, Used(to)-=amount (6.1), per category and per sub-category.
// Two sub-categories of the SAME category only shift the itemised split: the category's own used stays put.
export function transferDeltas(from,to,amount){
  const f=parseRef(from),t=parseRef(to),out={},row=c=>out[c]||(out[c]={used:0,subs:{}});
  if(!f.cat||!t.cat||!(amount>0)||(f.cat===t.cat&&f.sub===t.sub))return out;
  if(f.cat===t.cat&&(!f.sub||!t.sub))return out; // a category cannot be moved into its own sub-category
  if(f.cat!==t.cat){row(f.cat).used+=amount;row(t.cat).used-=amount;}
  if(f.sub)row(f.cat).subs[f.sub]=(row(f.cat).subs[f.sub]||0)+amount;
  if(t.sub)row(t.cat).subs[t.sub]=(row(t.cat).subs[t.sub]||0)-amount;
  return out;
}
// I.24: rebuild per-category summaries from the ledger and compare with the stored summary documents.
export function rebuild(expenses,transfers=[],refunds=[]){
  const out={},row=c=>out[c]||(out[c]={used:0,count:0,subs:{}}),live={};
  // Expenses paid from a fund (fundId) never touch a category summary (F-72); refunds reduce the original category (F-172).
  for(const x of expenses){if(x.deleted||x.fundId)continue;if(x.id)live[x.id]=x;const r=row(x.categoryId);r.used+=x.amount;r.count+=1;if(x.subId)r.subs[x.subId]=(r.subs[x.subId]||0)+x.amount;}
  for(const t of transfers)for(const [c,v] of Object.entries(transferDeltas(refOf(t.from,t.fromSub),refOf(t.to,t.toSub),t.amount))){
    const r=row(c);r.used+=v.used;for(const [sb,a] of Object.entries(v.subs))r.subs[sb]=(r.subs[sb]||0)+a;
  }
  for(const f of refunds){const e=live[f.expenseId];if(!e)continue;const r=row(e.categoryId);r.used-=f.amount;if(e.subId)r.subs[e.subId]=(r.subs[e.subId]||0)-f.amount;}
  return out;
}
export function diffSummaries(summaries,rebuilt){
  const out=[];
  for(const id of new Set([...Object.keys(summaries),...Object.keys(rebuilt)])){
    const s=summaries[id]||{},r=rebuilt[id]||{used:0,count:0,subs:{}},ss=s.subs||{};
    const subs=[...new Set([...Object.keys(ss),...Object.keys(r.subs)])].filter(k=>round2(ss[k]||0)!==round2(r.subs[k]||0)); // F-101: cents add up with tiny float error, so compare to 2 decimals
    if(round2(s.used||0)!==round2(r.used)||(s.count||0)!==r.count||subs.length)out.push({id,stored:{used:s.used||0,count:s.count||0},ledger:{used:r.used,count:r.count},subs});
  }
  return out;
}
// F-173: same date, amount, payment method and merchant/description (ignoring case). Saving anyway stays possible.
export function findDuplicate(list,e){
  const n=s=>(s||'').trim().toLowerCase();
  return list.find(x=>!x.deleted&&!x.opening&&x.id!==e.id&&x.date===e.date&&x.amount===e.amount&&x.method===e.method&&n(x.note||x.merchant)===n(e.note||e.merchant))||null;
}
// F-36 (date, category, person, method, amount range; tags and funding source arrive with Phase 2).
export const filterExpenses=(list,f)=>list.filter(x=>(!f.cat||x.categoryId===f.cat)&&(!f.method||x.method===f.method)&&(!f.by||x.paidBy===f.by)
  &&(!f.from||x.date>=f.from)&&(!f.to||x.date<=f.to)&&(!f.min||x.amount>=+f.min)&&(!f.max||x.amount<=+f.max)&&(!f.tag||(x.tags||[]).includes(f.tag)));
export const hasFilter=f=>Object.values(f).some(Boolean);
// F-32: last-used categories, newest first (entries still waiting for a server time count as newest).
export function recentCategories(list,n=4){
  const t=x=>x.createdAt?.toMillis?.()??9e15,seen=[];
  for(const x of [...list].filter(x=>!x.deleted&&!x.opening).sort((a,b)=>t(b)-t(a)))if(!seen.includes(x.categoryId))seen.push(x.categoryId);
  return seen.slice(0,n);
}
