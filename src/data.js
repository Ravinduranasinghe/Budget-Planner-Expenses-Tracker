import {doc,collection,writeBatch,increment,serverTimestamp,getDoc,arrayUnion} from 'firebase/firestore';
import {db} from './firebase';
import {SEED} from './lib/seed';
import {periodFor} from './lib/period';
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
  b.set(doc(db,'households',hid,'expenses',id),{...x,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
  bump(b,hid,x,1);b.commit();return {id,...x};
}
// F-171: edit keeps old values in append-only history; summaries move with the entry (also across periods).
export function editExpense(hid,user,startDay,old,e,reason=''){
  const p=periodFor(e.date,startDay),b=writeBatch(db);
  const nx={amount:e.amount,categoryId:e.categoryId,subId:e.subId||null,date:e.date,periodId:p.id,note:e.note||'',method:e.method};
  b.update(doc(db,'households',hid,'expenses',old.id),nx);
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
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid});
  bump(b,hid,x,-1);
  b.set(doc(collection(db,'households',hid,'history')),{entity:'expense',entityId:x.id,action:'delete',old:{amount:x.amount,categoryId:x.categoryId,date:x.date,note:x.note||''},by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
export function restoreExpense(hid,user,x){
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:false,deletedAt:null,deletedBy:null});
  bump(b,hid,x,1);
  b.set(doc(collection(db,'households',hid,'history')),{entity:'expense',entityId:x.id,action:'restore',by:user.uid,at:serverTimestamp()});
  return b.commit();
}
// F-12/F-20: budget change with who/when/old/new/reason
export function setPlanned(hid,user,cat,amount,reason){
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'categories',cat.id),{planned:amount});
  b.set(doc(collection(db,'households',hid,'history')),{entity:'category',entityId:cat.id,field:'planned',old:cat.planned,new:amount,by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
