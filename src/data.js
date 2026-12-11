import {doc,collection,writeBatch,increment,serverTimestamp,getDoc,arrayUnion,setDoc,updateDoc,getDocs,getDocsFromServer,getDocFromServer,query,limit,where,Timestamp} from 'firebase/firestore';
import {db} from './firebase';
import {SEED} from './lib/seed';
import {periodFor} from './lib/period';
import {fmt,round2} from './lib/money';
import {totalPlanned,validThresholds,transferDeltas,parseRef} from './lib/calc';import {parseReminderDays,validBillLead,MAX_BILL_LEAD} from './lib/reminders';import {parseTags} from './lib/tags';import {reportFailure} from './lib/sync';
import {restoreState} from './lib/restore';import {receiptId} from './lib/income';import {TAGS,itemExpenseId,listIdFor,itemsFromTemplate} from './lib/shop';import {renewalId} from './lib/pawn';
import {ser,revive,SCHEMA} from './lib/backup';import {migrateLive} from './lib/migrate';import {addPricePoint} from './phase5/insights';
const hh=id=>doc(db,'households',id);

// F-02/F-160: single-use, 7-day, revocable invite. Code = "<hid>.<secret>"
export async function createHousehold(user,name='Our household'){
  const id=crypto.randomUUID(),b=writeBatch(db);
  b.set(hh(id),{name,members:[user.uid],startDay:1,schema:SCHEMA,tz:'Asia/Colombo',createdAt:serverTimestamp()});
  b.set(doc(db,'households',id,'users',user.uid),{name:user.displayName||'',email:user.email||''});
  SEED.forEach((c,i)=>b.set(doc(db,'households',id,'categories',c.id),{name:c.name,type:c.type,planned:c.planned,subs:c.subs,order:i,archived:false}));
  await b.commit();return id;
}
export async function createInvite(hid,user,old){
  // Lifetime code: no expiry, still single-use (household is capped at 2 members by rules) and revocable. Stored on the household doc so members can always see it.
  const secret=crypto.randomUUID().replace(/-/g,'').slice(0,12),code=`${hid}.${secret}`;
  const b=writeBatch(db);
  if(old){const[h,s]=old.split('.');b.update(doc(db,'invites',`${h}_${s}`),{revoked:true});}
  b.set(doc(db,'invites',`${hid}_${secret}`),{hid,createdBy:user.uid,expiresAt:new Date('2100-01-01'),used:false,revoked:false});
  b.update(hh(hid),{inviteCode:code});
  await b.commit();return code;
}
export async function revokeInvite(code){const[h,s]=code.split('.');const b=writeBatch(db);b.update(doc(db,'invites',`${h}_${s}`),{revoked:true});await b.commit();}
export async function joinHousehold(user,code){
  const[hid,secret]=code.trim().split('.');if(!hid||!secret)throw new Error('Bad code');
  const b=writeBatch(db);
  b.set(doc(db,'households',hid,'joins',user.uid),{secret});
  b.update(hh(hid),{members:arrayUnion(user.uid)});
  b.update(doc(db,'invites',`${hid}_${secret}`),{used:true,usedBy:user.uid});
  b.set(doc(db,'households',hid,'users',user.uid),{name:user.displayName||'',email:user.email||''});
  await b.commit();return hid;
}
// A household being restored from a backup is hidden until the restore finishes. If this account belongs to several, the last chosen one wins.
const KEY='fb.hh';
export const setActiveHousehold=id=>{try{localStorage.setItem(KEY,id);}catch{}};
export async function findHouseholds(uid){
  const {query,where,getDocs,collection:c}=await import('firebase/firestore');
  const s=await getDocs(query(c(db,'households'),where('members','array-contains',uid)));
  return s.docs.map(d=>({id:d.id,...d.data()})).filter(h=>!h.restoring);
}
export async function findHousehold(uid){
  const all=await findHouseholds(uid);let pref;try{pref=localStorage.getItem(KEY);}catch{}
  return all.find(h=>h.id===pref)||all[0]||null;
}

const catRef=(hid,cid)=>doc(db,'households',hid,'categories',cid);
const per=(hid,pid)=>doc(db,'households',hid,'periods',pid);
const sumRef=(hid,pid,cid)=>doc(db,'households',hid,'periods',pid,'summaries',cid);
const hist=(hid)=>doc(collection(db,'households',hid,'history'));
// F-131: optional account link. The account balance moves in the same batch as the entry (sign: +1 money in, -1 money out).
const acctBump=(b,hid,id,delta)=>{if(id&&delta)b.set(doc(db,'households',hid,'accounts',id),{balance:increment(delta)},{merge:true});};
function bump(b,hid,x,sign){ // F-189 summary doc, incl. per-sub-category totals
  const n=sign*x.amount,u={used:increment(n),count:increment(sign)};
  if(x.subId)u.subs={[x.subId]:increment(n)};
  b.set(sumRef(hid,x.periodId,x.categoryId),u,{merge:true});
}
// F-170: caller supplies the id up front so offline retries/undo work without waiting for the server.
// `batch`: pass one to add this entry to a larger write; the caller then commits it.
export function addExpense(hid,user,startDay,e,batch){
  const id=e.id,p=periodFor(e.date,startDay),b=batch||writeBatch(db);
  const x={amount:e.amount,categoryId:e.categoryId,subId:e.subId||null,date:e.date,periodId:p.id,note:e.note||'',merchant:e.merchant||'',method:e.method};
  b.set(doc(db,'households',hid,'expenses',id),{...x,accountId:e.accountId||null,...(parseTags(e.tags).length?{tags:parseTags(e.tags)}:{}),...(e.receiptId?{receiptId:e.receiptId}:{}),rev:0,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
  bump(b,hid,x,1);acctBump(b,hid,e.accountId,-x.amount);if(!batch)b.commit().catch(er=>{console.error('addExpense',er);reportFailure(id,er,()=>addExpense(hid,user,startDay,e));});return {id,rev:0,...x,...(parseTags(e.tags).length?{tags:parseTags(e.tags)}:{})};
}
// F-171: edit keeps old values in append-only history; summaries move with the entry (also across periods).
export function editExpense(hid,user,startDay,old,e,reason=''){
  const p=periodFor(e.date,startDay),b=writeBatch(db);
  const nx={amount:e.amount,categoryId:e.categoryId,subId:e.subId||null,date:e.date,periodId:p.id,note:e.note||'',method:e.method},na=e.accountId||null;
  b.update(doc(db,'households',hid,'expenses',old.id),{...nx,accountId:na,tags:parseTags(e.tags),rev:(old.rev||0)+1});
  bump(b,hid,old,-1);bump(b,hid,nx,1);
  if((old.accountId||null)!==na||old.amount!==nx.amount){acctBump(b,hid,old.accountId,old.amount);acctBump(b,hid,na,-nx.amount);}
  const pick=o=>({amount:o.amount,categoryId:o.categoryId,subId:o.subId||null,date:o.date,note:o.note||'',method:o.method,tags:o.tags||[]});
  b.set(hist(hid),{entity:'expense',entityId:old.id,action:'edit',old:pick(old),new:pick({...nx,tags:parseTags(e.tags)}),by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
// F-20: move budget between categories or sub-categories ('cat' or 'cat/sub'); needs a connection (F-91).
// Used(from)+=amt, Used(to)-=amt per 6.1. `labels` ({from,to}) are the readable names, kept in the append-only history.
export function transferBudget(hid,user,periodId,from,to,amount,reason,labels={}){
  const f=parseRef(from),t=parseRef(to),d=transferDeltas(from,to,amount);
  if(!Object.keys(d).length)return Promise.reject(new Error('Choose two different lines to move between (a category cannot move into its own sub-category).'));
  const b=writeBatch(db),tr=doc(collection(db,'households',hid,'transfers'));
  b.set(tr,{periodId,from:f.cat,to:t.cat,fromSub:f.sub,toSub:t.sub,amount,reason,by:user.uid,at:serverTimestamp()});
  for(const [c,v] of Object.entries(d)){
    const u={};if(v.used)u.used=increment(v.used);
    if(Object.keys(v.subs).length)u.subs=Object.fromEntries(Object.entries(v.subs).map(([k,a])=>[k,increment(a)]));
    b.set(sumRef(hid,periodId,c),u,{merge:true});
  }
  b.set(hist(hid),{entity:'transfer',entityId:tr.id,action:'transfer',old:{from:f.cat,to:t.cat,fromSub:f.sub,toSub:t.sub,...(labels.from?{fromLabel:labels.from}:{}),...(labels.to?{toLabel:labels.to}:{})},new:{amount},by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
export const savePreset=(hid,p)=>writeBatch(db).set(doc(collection(db,'households',hid,'presets')),p).commit();
// F-31/F-171/F-186: soft delete, summary reversed, append-only history with old values.
export function deleteExpense(hid,user,x,reason=''){
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(x.rev||0)+1});
  bump(b,hid,{...x,amount:x.amount-(x.refunded||0)},-1);acctBump(b,hid,x.accountId,x.amount-(x.refunded||0));
  b.set(doc(collection(db,'households',hid,'history')),{entity:'expense',entityId:x.id,action:'delete',old:{amount:x.amount,categoryId:x.categoryId,date:x.date,note:x.note||''},by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
export function restoreExpense(hid,user,x){
  const st=restoreState(x);if(!st.can)return Promise.reject(new Error(st.reason)); // F-171: 30-day window
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:false,deletedAt:null,deletedBy:null,rev:(x.rev||0)+1});
  bump(b,hid,{...x,amount:x.amount-(x.refunded||0)},1);acctBump(b,hid,x.accountId,-(x.amount-(x.refunded||0)));
  b.set(doc(collection(db,'households',hid,'history')),{entity:'expense',entityId:x.id,action:'restore',by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// F-12/F-20: budget change with who/when/old/new/reason. Also keeps the period's plan snapshot current (F-19).
export const updateCategory=(hid,user,cat,patch,reason='',pid)=>{
  const b=writeBatch(db),upd={};
  for(const [k,v] of Object.entries(patch)){
    if(cat[k]===v)continue;upd[k]=v;
    const detail=k==='planned'?`${cat.name}: ${fmt(cat.planned)} → ${fmt(v)}`:k==='name'?`Renamed "${cat.name}" to "${v}"`:k==='archived'?`${v?'Archived':'Restored'} ${cat.name}`:`${cat.name}: ${k} changed`;
    b.set(hist(hid),{entity:'category',entityId:cat.id,field:k,old:cat[k]??null,new:v,detail,by:user.uid,at:serverTimestamp(),reason});
  }
  if(!Object.keys(upd).length)return Promise.resolve();
  b.update(catRef(hid,cat.id),upd);
  if(pid&&('planned' in upd||'name' in upd))b.set(per(hid,pid),{plan:{[cat.id]:{name:upd.name??cat.name,planned:upd.planned??cat.planned}},updatedAt:serverTimestamp()},{merge:true});
  return b.commit();
};
export const setPlanned=(hid,user,cat,amount,reason,pid)=>updateCategory(hid,user,cat,{planned:amount},reason,pid);
// F-13: add a category (appended to the end) and swap order with a neighbour. Never deletes; archive instead (F-18 keeps past entries).
export function addCategory(hid,user,{name,type,planned,note=''},order,reason,pid){
  const id=`c-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  b.set(catRef(hid,id),{name,type,planned,subs:[],order,archived:false,...(note?{note}:{})});
  b.set(hist(hid),{entity:'category',entityId:id,action:'add',detail:`Added category "${name}" (${fmt(planned)})`,by:user.uid,at:serverTimestamp(),reason});
  if(pid)b.set(per(hid,pid),{plan:{[id]:{name,planned}},updatedAt:serverTimestamp()},{merge:true});
  return b.commit();
}
export function swapCategories(hid,user,a,c){
  const b=writeBatch(db);
  b.update(catRef(hid,a.id),{order:c.order});b.update(catRef(hid,c.id),{order:a.order});
  b.set(hist(hid),{entity:'category',entityId:a.id,action:'reorder',detail:`Moved "${a.name}" ${a.order<c.order?'down':'up'}`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// F-14/F-16: sub-categories live in an array on the category; archived ones stay so old entries still resolve.
export function saveSubs(hid,user,cat,subs,detail,reason='',pid){
  const b=writeBatch(db);
  b.update(catRef(hid,cat.id),{subs});
  b.set(hist(hid),{entity:'subcategory',entityId:cat.id,action:'subs',old:cat.subs||[],new:subs,detail:`${cat.name}: ${detail}`,by:user.uid,at:serverTimestamp(),reason});
  if(pid)b.set(per(hid,pid),{plan:{[cat.id]:{name:cat.name,planned:cat.planned,subs:subs.filter(s=>!s.archived).map(s=>({id:s.id,name:s.name,planned:s.planned||0}))}},updatedAt:serverTimestamp()},{merge:true});
  return b.commit();
}
// F-19: starting a period stores a snapshot of the plan (copied from the carried-over budget) and remembers the latest period.
export function startPeriod(hid,user,p,cats,from){
  const plan={};cats.forEach(c=>{plan[c.id]={name:c.name,planned:c.planned,subs:(c.subs||[]).filter(s=>!s.archived).map(s=>({id:s.id,name:s.name,planned:s.planned||0}))};});
  const b=writeBatch(db);
  b.set(per(hid,p.id),{start:p.start,end:p.end,plan,allocated:totalPlanned(cats),copiedFrom:from||null,startedBy:user.uid,startedAt:serverTimestamp()},{merge:true});
  b.update(hh(hid),{lastPeriod:p.id});
  if(from)b.set(hist(hid),{entity:'period',entityId:p.id,action:'period',detail:`Started ${p.label} with the budget from ${from}`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// F-150 / rule 11: opening entries raise Used so Remaining is right, but are flagged `opening` (never income, never "new spending").
// Ids are deterministic so a retry cannot double count.
export function recordOpening(hid,user,p,date,amounts){
  const b=writeBatch(db);let total=0;
  for(const [cid,n] of Object.entries(amounts)){
    if(!(n>0))continue;total+=n;
    const x={amount:n,categoryId:cid,subId:null,date:p.start,periodId:p.id,note:'Already spent before first use',merchant:'',method:'Opening'};
    b.set(doc(db,'households',hid,'expenses',`open-${p.id}-${cid}`),{...x,opening:true,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    bump(b,hid,x,1);
  }
  b.update(hh(hid),{'setup.midMonth':'done',firstUseDate:date});
  b.set(hist(hid),{entity:'setup',entityId:'midMonth',action:'opening',detail:`Entered ${fmt(total)} already spent before first use (${date})`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
export const skipSetup=(hid,key)=>updateDoc(hh(hid),{[`setup.${key}`]:'skipped'});
// F-152: every setup step uses the same done/skipped switch and leaves an audit trail.
export function setSetupStep(hid,user,key,status){
  const s=status==='done'?'done':status==='skipped'?'skipped':'todo';
  const b=writeBatch(db);
  b.update(hh(hid),{[`setup.${key}`]:s});
  b.set(hist(hid),{entity:'setup',entityId:key,action:s==='done'?'done':s==='skipped'?'skip':'reopen',detail:`Setup step "${key}" ${s==='done'?'marked done':s==='skipped'?'skipped':'reopened'}`,by:user?.uid||null,at:serverTimestamp()});
  return b.commit();
}
// F-102: only changed before any expense exists (see README: a mid-use change needs month close, Phase 4).
export function setStartDay(hid,user,day){
  const b=writeBatch(db);
  b.update(hh(hid),{startDay:day});
  b.set(hist(hid),{entity:'settings',entityId:'startDay',action:'edit',detail:`Period start day set to ${day}`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// F-41: editable status thresholds, stored on the household document (members may already update it; no rules change).
export function saveThresholds(hid,user,t){
  const bad=validThresholds(t);if(bad)return Promise.reject(new Error(bad));
  const v={warn:t.warn,over:t.over,alert:t.alert},b=writeBatch(db);
  b.update(hh(hid),{thresholds:v});
  b.set(hist(hid),{entity:'settings',entityId:'thresholds',action:'edit',detail:`Status colours: amber ${v.warn}%, red ${v.over}%, alert ${v.alert}%`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// F-197: chosen reminder steps and the bill lead time, stored on the household document (no rules change).
export function saveReminders(hid,user,{days,billLead}){
  const r=parseReminderDays(days);if(!r.ok)return Promise.reject(new Error(r.error));
  if(!validBillLead(billLead))return Promise.reject(new Error(`Bill reminder must be 0 to ${MAX_BILL_LEAD} days before the due date`));
  const b=writeBatch(db);
  b.update(hh(hid),{reminderDays:r.days,billLeadDays:billLead});
  b.set(hist(hid),{entity:'settings',entityId:'reminders',action:'edit',detail:`Reminders: pawn, documents and calendar ${r.days.join(', ')} days before; bills ${billLead} day${billLead===1?'':'s'} before`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// F-163 per-user prefs and read marker; F-161 devices.
export const savePrefs=(hid,uid,prefs)=>setDoc(doc(db,'households',hid,'users',uid),{prefs},{merge:true});
export const markSeen=(hid,uid)=>setDoc(doc(db,'households',hid,'users',uid),{lastSeen:serverTimestamp()},{merge:true});
export const touchDevice=(hid,uid,d)=>setDoc(doc(db,'households',hid,'devices',d.id),{uid,name:d.name,lastActive:serverTimestamp()},{merge:true});
export const revokeDevice=(hid,id)=>setDoc(doc(db,'households',hid,'devices',id),{revoked:true,revokedAt:serverTimestamp()},{merge:true});
export const hasExpenses=async hid=>!(await getDocs(query(collection(db,'households',hid,'expenses'),limit(1)))).empty;
// F-130: editable payment-method list on the household. Old entries keep the label they were saved with.
export function saveMethods(hid,user,methods,detail){
  const b=writeBatch(db);
  b.update(hh(hid),{methods});
  b.set(hist(hid),{entity:'settings',entityId:'methods',action:'edit',detail,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// I.24: read the ledger and summaries from the server (a cached read could hide the very problem being checked).
export async function loadLedger(hid,pid){
  const base=['households',hid],q=n=>getDocsFromServer(query(collection(db,...base,n),where('periodId','==',pid)));
  const [e,t,s,rf]=await Promise.all([q('expenses'),q('transfers'),getDocsFromServer(collection(db,...base,'periods',pid,'summaries')),q('refunds')]);
  return {expenses:e.docs.map(x=>({id:x.id,...x.data()})),transfers:t.docs.map(x=>x.data()),refunds:rf.docs.map(x=>x.data()),summaries:Object.fromEntries(s.docs.map(x=>[x.id,x.data()]))};
}
export function applyRebuild(hid,user,pid,rebuilt,diffs){
  const b=writeBatch(db);
  for(const x of diffs){const r=rebuilt[x.id]||{used:0,count:0,subs:{}};b.set(sumRef(hid,pid,x.id),{used:round2(r.used),count:r.count,subs:Object.fromEntries(Object.entries(r.subs).map(([k,v])=>[k,round2(v)]))});}
  b.set(hist(hid),{entity:'summary',entityId:pid,action:'rebuild',detail:`Rebuilt ${diffs.length} summary document${diffs.length===1?'':'s'} for ${pid} from the ledger`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}

// ---------- Phase 1b: income (F-06 to F-09) ----------
const dref=(hid,...p)=>doc(db,'households',hid,...p);
const logH=(b,hid,user,e)=>b.set(hist(hid),{by:user.uid,at:serverTimestamp(),...e});
export function saveIncomeSource(hid,user,src,v,reason=''){
  const id=src?.id||`inc-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  b.set(dref(hid,'incomeSources',id),{name:v.name,receiver:v.receiver||'',receiverUid:v.receiverUid||null,expected:v.expected,expectedDay:v.expectedDay||null,archived:!!v.archived},{merge:true});
  const detail=!src?`Added income source "${v.name}" (${fmt(v.expected)}, day ${v.expectedDay||'-'})`:v.archived&&!src.archived?`Archived income source "${src.name}"`:`${v.name}: ${fmt(src.expected)} → ${fmt(v.expected)}${v.expectedDay!==src.expectedDay?`, day ${v.expectedDay||'-'}`:''}`;
  logH(b,hid,user,{entity:'income',entityId:id,action:src?'edit':'add',detail,reason});
  return b.commit();
}
export function markReceived(hid,user,period,src,amount,date){
  const id=receiptId(period.id,src.id),b=writeBatch(db);
  b.set(dref(hid,'incomeReceipts',id),{periodId:period.id,sourceId:src.id,label:src.name,amount,date,by:user.uid,byName:user.displayName||'',deleted:false,at:serverTimestamp()});
  logH(b,hid,user,{entity:'income',entityId:id,action:'received',detail:`${src.name}: received ${fmt(amount)} on ${date}`});
  return b.commit();
}
export function unmarkReceived(hid,user,r,reason){
  const b=writeBatch(db);
  b.update(dref(hid,'incomeReceipts',r.id),{deleted:true});
  logH(b,hid,user,{entity:'income',entityId:r.id,action:'delete',detail:`Removed received income ${r.label}: ${fmt(r.amount)} (${r.date})`,reason});
  return b.commit();
}
export function addOneOff(hid,user,period,v){
  const id=`one-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  b.set(dref(hid,'incomeReceipts',id),{periodId:period.id,sourceId:null,label:v.label,amount:v.amount,date:v.date,by:user.uid,byName:user.displayName||'',deleted:false,at:serverTimestamp()});
  logH(b,hid,user,{entity:'income',entityId:id,action:'one-off',detail:`One-off income "${v.label}": ${fmt(v.amount)} on ${v.date}`});
  return b.commit();
}

// ---------- Phase 1b: shopping (F-50 to F-54, F-57) ----------
export function createMonthList(hid,user,period,tpl){
  const lid=listIdFor(period.id),b=writeBatch(db);
  b.set(dref(hid,'lists',lid),{name:`Monthly essentials ${period.label}`,periodId:period.id,createdBy:user.uid,createdAt:serverTimestamp()});
  // The period is part of the item id: the expense id is shop-<itemId>, so an id repeated next month would hit last month's expense.
  itemsFromTemplate(tpl).forEach(it=>b.set(dref(hid,'lists',lid,'items',`t-${period.id}-${it.templateId}`),it));
  return b.commit();
}
// F-59: any number of extra lists (vegetables, pharmacy, ad hoc) beside the monthly one.
export const newListId=pid=>`x-${pid}-${crypto.randomUUID().slice(0,8)}`;
export const createList=(hid,user,period,id,name)=>setDoc(dref(hid,'lists',id),{name,periodId:period.id,createdBy:user.uid,createdAt:serverTimestamp()});
export const newTemplateId=()=>`tpl-${crypto.randomUUID().slice(0,8)}`;
export const saveItem=(hid,lid,id,v)=>setDoc(dref(hid,'lists',lid,'items',id||`i-${crypto.randomUUID().slice(0,8)}`),{...v,...(id?{}:{done:false,actual:0,removed:false,order:Date.now()})},{merge:true});
export const removeItem=(hid,lid,id)=>updateDoc(dref(hid,'lists',lid,'items',id),{removed:true});
export const saveTemplateItem=(hid,id,v)=>setDoc(dref(hid,'templateItems',id||newTemplateId()),v,{merge:true});
export const removeTemplateItem=(hid,id)=>writeBatch(db).delete(dref(hid,'templateItems',id)).commit();
// Tick = ask for the actual price, then ONE expense with a fixed id (shop-<item>) is created, or revived if the item was unticked before.
// The expense rule (rev must go up by exactly 1) makes a second phone's simultaneous tick fail instead of double counting.
export function tickItem(hid,user,startDay,lid,item,exp,{price,method,store,date,template,accountId=null,receiptId=null},batch){
  const tag=TAGS[item.tag||'essentials'],p=periodFor(date,startDay),eid=itemExpenseId(item.id),b=batch||writeBatch(db);
  const link={...(accountId?{accountId}:{}),...(receiptId?{receiptId}:{})};
  const x={amount:price,categoryId:tag.categoryId,subId:tag.subId,date,periodId:p.id,note:item.name,merchant:store||item.store||'',method};
  // `price` is the total paid; lastPrice and the price log are per unit, like the planned price (which is multiplied by qty).
  const each=round2(price/(item.qty||1));
  let rev=0;
  if(exp){rev=(exp.rev||0)+1;b.update(dref(hid,'expenses',eid),{...x,accountId,receiptId,deleted:false,deletedAt:null,deletedBy:null,rev});}
  else b.set(dref(hid,'expenses',eid),{...x,...link,rev:0,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp(),shopItem:item.id,listId:lid});
  bump(b,hid,x,1);acctBump(b,hid,accountId,-price);
  b.update(dref(hid,'lists',lid,'items',item.id),{done:true,actual:price,store:x.merchant,lastPrice:each,doneBy:user.uid,doneAt:serverTimestamp()});
  if(template)b.update(dref(hid,'templateItems',template.id),{lastPrice:each,priceLog:addPricePoint(template.priceLog||[],date,each).slice(-60)});
  return batch?b:b.commit();
}
export function untickItem(hid,user,lid,item,exp){
  const b=writeBatch(db);
  if(exp&&!exp.deleted){
    b.update(dref(hid,'expenses',exp.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(exp.rev||0)+1});
    bump(b,hid,exp,-1);acctBump(b,hid,exp.accountId,exp.amount-(exp.refunded||0));
    logH(b,hid,user,{entity:'expense',entityId:exp.id,action:'delete',old:{amount:exp.amount,categoryId:exp.categoryId,date:exp.date,note:exp.note||''},reason:'Shopping item unticked'});
  }
  b.update(dref(hid,'lists',lid,'items',item.id),{done:false});
  return b.commit();
}

// ---------- Phase 1b: pawn watch (F-113, F-115, F-117) ----------
export function savePawn(hid,user,pawn,v){
  const id=pawn?.id||`pawn-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  b.set(dref(hid,'pawns',id),{shop:v.shop,ticket:v.ticket,item:v.item,principal:v.principal,rate:v.rate,ratePeriod:v.ratePeriod,pawnDate:v.pawnDate,termMonths:v.termMonths,renewalDate:v.renewalDate,termStart:pawn?.termStart||v.pawnDate,status:pawn?.status||'active',note:v.note||''},{merge:true});
  logH(b,hid,user,{entity:'pawn',entityId:id,action:pawn?'edit':'add',detail:pawn?`Edited pawn loan ${v.ticket||v.item}`:`Added pawn loan ${v.ticket||v.item}: ${fmt(v.principal)}, renews ${v.renewalDate}`});
  return b.commit();
}
export function renewPawn(hid,user,startDay,pawn,{interest,date,newDate,note,record,method,fromReserve=0,accountId=null}){
  const rid=renewalId(pawn.id,pawn.renewalDate),b=writeBatch(db),cost=interest-fromReserve,eid=record&&cost>0?`renew-${rid}`:null;
  b.set(dref(hid,'pawns',pawn.id,'renewals',rid),{pawnId:pawn.id,renewedOn:date,interestPaid:interest,oldDate:pawn.renewalDate,newDate,principal:pawn.principal,by:user.uid,byName:user.displayName||'',at:serverTimestamp(),note:note||'',expenseId:eid,fromReserve});
  b.update(dref(hid,'pawns',pawn.id),{renewalDate:newDate,termStart:date,interestPaid:increment(interest||0),...(fromReserve?{reserve:increment(-fromReserve)}:{})});
  acctBump(b,hid,accountId,-interest);
  if(eid){const p=periodFor(date,startDay),x={amount:cost,categoryId:'debt',subId:null,date,periodId:p.id,note:`Pawn renewal interest · ${pawn.ticket||pawn.item}`,merchant:pawn.shop||'',method};
    b.set(dref(hid,'expenses',eid),{...x,accountId,rev:0,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});bump(b,hid,x,1);}
  logH(b,hid,user,{entity:'pawn',entityId:pawn.id,action:'renew',detail:`Renewed ${pawn.ticket||pawn.item}: interest ${fmt(interest)}, principal unchanged ${fmt(pawn.principal)}, next renewal ${newDate}`});
  return b.commit();
}
export function redeemPawn(hid,user,pawn,date){
  const b=writeBatch(db);
  b.update(dref(hid,'pawns',pawn.id),{status:'redeemed',redeemedOn:date});
  logH(b,hid,user,{entity:'pawn',entityId:pawn.id,action:'redeem',detail:`Redeemed ${pawn.ticket||pawn.item} on ${date}`});
  return b.commit();
}

// ---------- Phase 1b: backup, restore, export (F-92, F-93, F-162, F-182, F-184, F-198) ----------
// Reads everything from the server (not the cache) so a backup reflects what is really stored.
export async function collectAll(hid){
  const get=async(...p)=>(await getDocsFromServer(collection(db,'households',hid,...p))).docs.map(d=>({id:d.id,...d.data()}));
  const names=['categories','expenses','transfers','presets','history','users','incomeSources','incomeReceipts','templateItems','pawns','lists','periods','funds','contributions','accounts','accountMoves','reconciliations','refunds','debts','debtPayments','bills','billMonths','documents','receipts'];
  const [hs,...rest]=await Promise.all([getDocFromServer(doc(db,'households',hid)),...names.map(n=>get(n))]);
  const d=Object.fromEntries(names.map((n,i)=>[n,rest[i]]));
  const [items,sums,rens,leds]=await Promise.all([
    Promise.all(d.lists.map(async l=>(await get('lists',l.id,'items')).map(x=>({...x,listId:l.id})))),
    Promise.all(d.periods.map(async p=>(await get('periods',p.id,'summaries')).map(x=>({...x,periodId:p.id})))),
    Promise.all(d.pawns.map(async p=>(await get('pawns',p.id,'renewals')).map(x=>({...x,pawnId:p.id})))),
    Promise.all(d.funds.map(async f=>(await get('funds',f.id,'ledger')).map(x=>({...x,fundId:f.id}))))]);
  const {inviteCode,...household}=hs.data();
  return ser({household:{id:hid,...household},...d,listItems:items.flat(),summaries:sums.flat(),renewals:rens.flat(),ledger:leds.flat()});
}
// F-183: bring a live household up to the current schema. Each finished step is saved on the household doc, so a retry resumes where it stopped.
export const migrateHousehold=(hid,household)=>migrateLive({hid,hh:household},v=>updateDoc(hh(hid),{schema:v,migratedAt:Date.now()}));
export function recordBackup(hid,user,rec){
  const b=writeBatch(db),id=crypto.randomUUID();
  b.set(dref(hid,'backups',id),{at:serverTimestamp(),by:user.uid,...rec});
  b.update(hh(hid),rec.verified?{lastVerifiedBackup:Date.now(),lastBackupError:null}:{lastBackupError:{at:Date.now(),reason:rec.error||'Unknown'}});
  return b.commit();
}
// Restore always goes into a NEW household (nothing is replaced or merged), hidden until complete. History keeps who did what in `origBy`.
export async function restoreHousehold(user,data,onProgress=()=>{}){
  const nid=crypto.randomUUID(),mk=Timestamp.fromMillis.bind(Timestamp),R=x=>revive(x,mk),ops=[];
  const {id:oldId,inviteCode,members,restoring,...hdoc}=R(data.household||{});
  const put=(path,id,v)=>ops.push([doc(db,'households',nid,...path,id),v]);
  const strip=({id,...v})=>v;
  // The rules require `by` to be the signed-in user on ledger, reconciliation and refund records, so a restore re-stamps it and keeps the original in `origBy`.
  const restamp=v=>({...v,origBy:v.by||null,by:user.uid,restored:true});
  for(const c of ['categories','presets','incomeSources','incomeReceipts','templateItems','pawns','lists','periods','transfers','expenses','funds','contributions','accounts','accountMoves','debts','bills','billMonths','documents','receipts'])for(const x of data[c]||[])put([c],x.id,strip(R(x)));
  for(const c of ['reconciliations','refunds','debtPayments'])for(const x of data[c]||[])put([c],x.id,restamp(strip(R(x))));
  for(const x of data.listItems||[])ops.push([doc(db,'households',nid,'lists',x.listId,'items',x.id),(({id,listId,...v})=>v)(R(x))]);
  for(const x of data.summaries||[])ops.push([doc(db,'households',nid,'periods',x.periodId,'summaries',x.id),(({id,periodId,...v})=>v)(R(x))]);
  for(const x of data.ledger||[])ops.push([doc(db,'households',nid,'funds',x.fundId,'ledger',x.id),restamp((({id,fundId,...v})=>v)(R(x)))]);
  for(const x of data.renewals||[])ops.push([doc(db,'households',nid,'pawns',x.pawnId,'renewals',x.id),(({id,pawnId,...v})=>v)(R(x))]);
  for(const x of data.history||[]){const v=strip(R(x));put(['history'],x.id,{...v,origBy:v.by||null,by:user.uid,restored:true});}
  for(const x of data.users||[])put(['users'],x.id,strip(R(x)));
  ops.push([doc(db,'households',nid,'users',user.uid),{name:user.displayName||'',email:user.email||''}]);
  let first=writeBatch(db);
  first.set(doc(db,'households',nid),{...hdoc,members:[user.uid],restoring:true,restoredFrom:oldId||null,restoredAt:serverTimestamp(),createdAt:serverTimestamp()});
  await first.commit();
  for(let i=0;i<ops.length;i+=400){const b=writeBatch(db);ops.slice(i,i+400).forEach(([r,v])=>b.set(r,v));await b.commit();onProgress(Math.min(ops.length,i+400),ops.length);}
  const last=writeBatch(db);last.update(doc(db,'households',nid),{restoring:false,inviteCode:null});await last.commit();
  return nid;
}
export async function loadExpense(hid,id){const s=await getDoc(dref(hid,'expenses',id));return s.exists()?{id:s.id,...s.data()}:null;}
