// Phase 5b writes. A receipt record holds what was read and a Drive file id; the image itself is never stored in Firestore.
import {doc,writeBatch,serverTimestamp,updateDoc} from 'firebase/firestore';
import {db} from './firebase';
import {addExpense,tickItem} from './data';
const R=(hid,...p)=>doc(db,'households',hid,...p);
const record=(user,r)=>({store:r.store||'',date:r.date,total:r.total||0,tax:r.tax||null,currency:'LKR',items:r.items||[],confidence:r.confidence??null,
  fingerprint:r.fingerprint||null,driveFileId:r.driveFileId||null,categoryId:r.categoryId||null,expenseIds:r.expenseIds,expenseText:String(r.expenseText||'').slice(0,200),removed:false,createdBy:user.uid,byName:user.displayName||'',createdAt:serverTimestamp()});
// One batch: ticked shopping items, the rest of the bill as one expense, and the receipt record. All or nothing.
export function saveScan(hid,user,startDay,{id,receipt,categoryId,method,accountId=null,remainder,matches=[]}){
  const b=writeBatch(db),expenseIds=[];
  for(const m of matches){
    tickItem(hid,user,startDay,m.listId,m.item,m.exp,{price:m.price,method,store:receipt.store,date:receipt.date,template:m.template,accountId,receiptId:id},b);
    expenseIds.push(`shop-${m.item.id}`);
  }
  if(remainder>0){
    const eid=`rcp-${id}`;
    addExpense(hid,user,startDay,{id:eid,amount:remainder,categoryId,date:receipt.date,method,accountId,merchant:receipt.store,note:receipt.store||'Scanned bill',receiptId:id},b);
    expenseIds.push(eid);
  }
  b.set(R(hid,'receipts',id),record(user,{...receipt,categoryId:remainder>0?categoryId:matches[0]?.item.tag||'essentials',expenseIds,expenseText:[remainder>0&&(receipt.store||'Scanned bill'),...matches.map(m=>m.item.name)].filter(Boolean).join(' ')}));
  return b.commit();
}
// F-37: attach a photo to an expense that already exists. The rev bump keeps the stale-copy guard (F-181).
export function attachReceipt(hid,user,expense,{id,driveFileId,fingerprint}){
  const b=writeBatch(db);
  b.update(R(hid,'expenses',expense.id),{receiptId:id,rev:(expense.rev||0)+1});
  b.set(R(hid,'receipts',id),record(user,{store:expense.merchant||expense.note||'',date:expense.date,total:expense.amount,categoryId:expense.categoryId,driveFileId,fingerprint,expenseIds:[expense.id],expenseText:[expense.note,expense.merchant].filter(Boolean).join(' ')}));
  return b.commit();
}
export const setReceiptImage=(hid,id,driveFileId,fingerprint)=>updateDoc(R(hid,'receipts',id),{driveFileId,fingerprint});
// Removes it from the library only; the expense and the Drive file stay.
export const removeReceipt=(hid,id)=>updateDoc(R(hid,'receipts',id),{removed:true});
