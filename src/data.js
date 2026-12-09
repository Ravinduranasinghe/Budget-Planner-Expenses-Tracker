import {doc,collection,writeBatch,increment,serverTimestamp,getDoc,arrayUnion,setDoc,updateDoc,getDocs,getDocsFromServer,query,limit,where} from 'firebase/firestore';
import {db} from './firebase';
import {SEED} from './lib/seed';
import {periodFor} from './lib/period';
import {fmt} from './lib/money';
import {totalPlanned} from './lib/calc';
const hh=id=>doc(db,'households',id);

// F-02/F-160: single-use, 7-day, revocable invite. Code = "<hid>.<secret>"
export async function createHousehold(user,name='Our household'){
  const id=crypto.randomUUID(),b=writeBatch(db);
  b.set(hh(id),{name,members:[user.uid],startDay:1,schema:1,tz:'Asia/Colombo',createdAt:serverTimestamp()});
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
export async function findHousehold(uid){
  const {query,where,getDocs,collection:c}=await import('firebase/firestore');
  const s=await getDocs(query(c(db,'households'),where('members','array-contains',uid)));
  return s.empty?null:{id:s.docs[0].id,...s.docs[0].data()};
}

const catRef=(hid,cid)=>doc(db,'households',hid,'categories',cid);
const per=(hid,pid)=>doc(db,'households',hid,'periods',pid);
const sumRef=(hid,pid,cid)=>doc(db,'households',hid,'periods',pid,'summaries',cid);
const hist=(hid)=>doc(collection(db,'households',hid,'history'));
function bump(b,hid,x,sign){ // F-189 summary doc, incl. per-sub-category totals
  const n=sign*x.amount,u={used:increment(n),count:increment(sign)};
  if(x.subId)u.subs={[x.subId]:increment(n)};
  b.set(sumRef(hid,x.periodId,x.categoryId),u,{merge:true});
}
// F-170: caller supplies the id up front so offline retries/undo work without waiting for the server.
export function addExpense(hid,user,startDay,e){
  const id=e.id,p=periodFor(e.date,startDay),b=writeBatch(db);
  const x={amount:e.amount,categoryId:e.categoryId,subId:e.subId||null,date:e.date,periodId:p.id,note:e.note||'',merchant:e.merchant||'',method:e.method};
  b.set(doc(db,'households',hid,'expenses',id),{...x,rev:0,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
  bump(b,hid,x,1);b.commit().catch(e=>console.error('addExpense',e));return {id,rev:0,...x};
}
// F-171: edit keeps old values in append-only history; summaries move with the entry (also across periods).
export function editExpense(hid,user,startDay,old,e,reason=''){
  const p=periodFor(e.date,startDay),b=writeBatch(db);
  const nx={amount:e.amount,categoryId:e.categoryId,subId:e.subId||null,date:e.date,periodId:p.id,note:e.note||'',method:e.method};
  b.update(doc(db,'households',hid,'expenses',old.id),{...nx,rev:(old.rev||0)+1});
  bump(b,hid,old,-1);bump(b,hid,nx,1);
  const pick=o=>({amount:o.amount,categoryId:o.categoryId,subId:o.subId||null,date:o.date,note:o.note||'',method:o.method});
  b.set(hist(hid),{entity:'expense',entityId:old.id,action:'edit',old:pick(old),new:pick(nx),by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
// F-20: move budget between categories; needs a connection (F-91). Used(from)+=amt, Used(to)-=amt per 6.1.
export function transferBudget(hid,user,periodId,from,to,amount,reason){
  const b=writeBatch(db),t=doc(collection(db,'households',hid,'transfers'));
  b.set(t,{periodId,from,to,amount,reason,by:user.uid,at:serverTimestamp()});
  b.set(sumRef(hid,periodId,from),{used:increment(amount)},{merge:true});
  b.set(sumRef(hid,periodId,to),{used:increment(-amount)},{merge:true});
  b.set(hist(hid),{entity:'transfer',entityId:t.id,action:'transfer',old:{from,to},new:{amount},by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
export const savePreset=(hid,p)=>writeBatch(db).set(doc(collection(db,'households',hid,'presets')),p).commit();
// F-31/F-171/F-186: soft delete, summary reversed, append-only history with old values.
export function deleteExpense(hid,user,x,reason=''){
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(x.rev||0)+1});
  bump(b,hid,x,-1);
  b.set(doc(collection(db,'households',hid,'history')),{entity:'expense',entityId:x.id,action:'delete',old:{amount:x.amount,categoryId:x.categoryId,date:x.date,note:x.note||''},by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
export function restoreExpense(hid,user,x){
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:false,deletedAt:null,deletedBy:null,rev:(x.rev||0)+1});
  bump(b,hid,x,1);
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
export function addCategory(hid,user,{name,type,planned},order,reason,pid){
  const id=`c-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  b.set(catRef(hid,id),{name,type,planned,subs:[],order,archived:false});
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
// F-102: only changed before any expense exists (see README: a mid-use change needs month close, Phase 4).
export function setStartDay(hid,user,day){
  const b=writeBatch(db);
  b.update(hh(hid),{startDay:day});
  b.set(hist(hid),{entity:'settings',entityId:'startDay',action:'edit',detail:`Period start day set to ${day}`,by:user.uid,at:serverTimestamp()});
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
  const [e,t,s]=await Promise.all([q('expenses'),q('transfers'),getDocsFromServer(collection(db,...base,'periods',pid,'summaries'))]);
  return {expenses:e.docs.map(x=>x.data()),transfers:t.docs.map(x=>x.data()),summaries:Object.fromEntries(s.docs.map(x=>[x.id,x.data()]))};
}
export function applyRebuild(hid,user,pid,rebuilt,diffs){
  const b=writeBatch(db);
  for(const x of diffs){const r=rebuilt[x.id]||{used:0,count:0,subs:{}};b.set(sumRef(hid,pid,x.id),{used:r.used,count:r.count,subs:r.subs});}
  b.set(hist(hid),{entity:'summary',entityId:pid,action:'rebuild',detail:`Rebuilt ${diffs.length} summary document${diffs.length===1?'':'s'} for ${pid} from the ledger`,by:user.uid,at:serverTimestamp()});
  return b.commit();
}
