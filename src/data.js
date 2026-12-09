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

// F-170/F-189: id is client-generated (idempotent); summary doc updated in the same atomic batch (works offline).
export function addExpense(hid,user,startDay,e){
  const id=e.id||crypto.randomUUID(),p=periodFor(e.date,startDay),b=writeBatch(db);
  b.set(doc(db,'households',hid,'expenses',id),{
    amount:e.amount,categoryId:e.categoryId,subId:e.subId||null,date:e.date,periodId:p.id,note:e.note||'',merchant:e.merchant||'',
    method:e.method,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
  b.set(doc(db,'households',hid,'periods',p.id,'summaries',e.categoryId),{used:increment(e.amount),count:increment(1)},{merge:true});
  return b.commit().then(()=>id);
}
// F-31/F-171/F-186: soft delete, summary reversed, append-only history with old values.
export function deleteExpense(hid,user,x,reason=''){
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid});
  b.set(doc(db,'households',hid,'periods',x.periodId,'summaries',x.categoryId),{used:increment(-x.amount),count:increment(-1)},{merge:true});
  b.set(doc(collection(db,'households',hid,'history')),{entity:'expense',entityId:x.id,action:'delete',old:{amount:x.amount,categoryId:x.categoryId,date:x.date,note:x.note||''},by:user.uid,at:serverTimestamp(),reason});
  return b.commit();
}
export function restoreExpense(hid,user,x){
  const b=writeBatch(db);
  b.update(doc(db,'households',hid,'expenses',x.id),{deleted:false,deletedAt:null,deletedBy:null});
  b.set(doc(db,'households',hid,'periods',x.periodId,'summaries',x.categoryId),{used:increment(x.amount),count:increment(1)},{merge:true});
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
