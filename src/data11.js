// Phase 6 writes: CSV import (F-95).
import {doc,collection,writeBatch,getDocsFromServer,getDocFromServer,query,where,serverTimestamp} from 'firebase/firestore';
import {db} from './firebase';
import {addExpense} from './data';
import {periodFor} from './lib/period';
import {fmt} from './lib/money';
const chunk=(l,n)=>Array.from({length:Math.ceil(l.length/n)},(_,i)=>l.slice(i*n,i*n+n));
// Ids of every stored expense (deleted ones too) in the periods the file touches. Read from the server so nothing is added twice.
export async function existingIds(hid,startDay,dates){
  const ids=new Set();
  for(const part of chunk([...new Set(dates.map(d=>periodFor(d,startDay).id))],30)){
    const s=await getDocsFromServer(query(collection(db,'households',hid,'expenses'),where('periodId','in',part)));
    s.docs.forEach(d=>ids.add(d.id));
  }
  return ids;
}
// Each chunk is one batch (a batch is capped at 500 writes). If one fails, importing the file again adds only what is missing.
export async function importExpenses(hid,user,startDay,rows,currentPid){
  const periods=[...new Map(rows.map(r=>{const p=periodFor(r.date,startDay);return [p.id,p];})).values()];
  // Past months get a period record so Reports include them. An existing record is never touched.
  for(const p of periods.filter(p=>p.id<currentPid)){
    const ref=doc(db,'households',hid,'periods',p.id);
    if(!(await getDocFromServer(ref)).exists()){const b=writeBatch(db);b.set(ref,{start:p.start,end:p.end,imported:true},{merge:true});await b.commit();}
  }
  for(const part of chunk(rows,100)){
    const b=writeBatch(db);
    part.forEach(r=>addExpense(hid,user,startDay,r,b));
    b.set(doc(collection(db,'households',hid,'history')),{entity:'expense',entityId:part[0].id,action:'import',detail:`Imported ${part.length} expenses from CSV, ${fmt(part.reduce((t,r)=>t+r.amount,0))}`,by:user.uid,at:serverTimestamp()});
    await b.commit();
  }
  return rows.length;
}
