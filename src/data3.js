// Phase 3a data operations: debts and debt payments (atomic). A payment creates the Debt repayment expense, the payment record
// and the balance change together, or none of them (F-114, F-176).
import {doc,collection,runTransaction,writeBatch,increment,serverTimestamp} from 'firebase/firestore';
import {db} from './firebase';
import {drawFromFund} from './data2';
import {periodFor} from './lib/period';import {fmt} from './lib/money';
import {allocationCheck,debtPaymentId,debtExpenseId,remainingOf,paidOf,principalCheck} from './lib/debt';
const R=(hid,...p)=>doc(db,'households',hid,...p);
const log=(w,hid,user,e)=>w.set(doc(collection(db,'households',hid,'history')),{by:user.uid,at:serverTimestamp(),...e});
const read=async(tx,ref)=>{const s=await tx.get(ref);return s.exists()?s.data():null;};
const bump=(w,hid,x,sign=1)=>w.set(R(hid,'periods',x.periodId,'summaries',x.categoryId),{used:increment(sign*x.amount),count:increment(sign),...(x.subId?{subs:{[x.subId]:increment(sign*x.amount)}}:{})},{merge:true});
const acct=(w,hid,id,delta)=>{if(id)w.set(R(hid,'accounts',id),{balance:increment(delta)},{merge:true});};

// F-110, F-111: add or edit a debt. Total is optional and any change is logged.
export function saveDebt(hid,user,src,v){
  const id=src?.id||`debt-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  const already=paidOf({openingPaid:v.openingPaid,paid:src?.paid});
  if(v.total>0&&v.total<already)return Promise.reject(new Error(`The total cannot be less than what is already paid (${fmt(already)})`));
  b.set(R(hid,'debts',id),{name:v.name,creditor:v.creditor||'',type:v.type,total:v.total||0,openingPaid:v.openingPaid||0,monthly:v.monthly||0,note:v.note||'',status:src?.status||'open',...(src?{}:{paid:0,startDate:v.startDate})},{merge:true});
  const tot=(src?.total||0)!==(v.total||0);
  log(b,hid,user,{entity:'debt',entityId:id,action:src?'edit':'add',detail:src?`Edited debt "${v.name}"${tot?`; total ${src.total?fmt(src.total):'not set'} → ${v.total?fmt(v.total):'not set'}`:''}`:`Added debt "${v.name}"${v.total?` with total ${fmt(v.total)}`:''}${v.openingPaid?`, ${fmt(v.openingPaid)} paid before using the app`:''}`});
  return b.commit();
}
export function setDebtStatus(hid,user,debt,status){
  const b=writeBatch(db);b.update(R(hid,'debts',debt.id),{status});
  log(b,hid,user,{entity:'debt',entityId:debt.id,action:status==='closed'?'close':'reopen',detail:`${status==='closed'?'Closed':'Reopened'} debt "${debt.name}"`});return b.commit();
}
// Pay a debt or a pawn loan. kind 'debt' targets debts/{id}; kind 'pawn' targets pawns/{id} (principal part lowers the loan).
export function payDebt(hid,user,startDay,{id,kind='debt',targetId,date,amount,principal=0,interest=0,renewal=0,fees=0,method,note='',accountId=null,redeem=false}){
  const al=allocationCheck(amount,{principal,interest,renewal,fees});if(!al.ok)return Promise.reject(new Error(al.msg));
  const pid=debtPaymentId(id),eid=debtExpenseId(id),p=periodFor(date,startDay),col=kind==='pawn'?'pawns':'debts';
  return runTransaction(db,async tx=>{
    const [t,dup]=await Promise.all([read(tx,R(hid,col,targetId)),read(tx,R(hid,'debtPayments',pid))]);
    if(!t)throw new Error('Debt not found');if(dup)throw new Error('This payment was already saved.');
    if(t.status==='closed'||t.status==='redeemed')throw new Error('This debt is closed.');
    const rem=kind==='pawn'?(t.principal||0):remainingOf(t),bad=principalCheck(rem,principal);if(bad)throw new Error(bad);
    if(redeem&&(kind!=='pawn'||principal!==(t.principal||0)))throw new Error('Redeeming must pay the whole principal. Reopen the screen and try again.');
    const label=kind==='pawn'?`${t.item||'Pawn'} (${t.shop||''})`:t.name;
    const fromReserve=redeem?Math.min(t.reserve||0,amount):0;
    tx.set(R(hid,'debtPayments',pid),{fromReserve,accountId,debtId:targetId,kind,pawnId:kind==='pawn'?targetId:null,date,amount,principal,interest,renewal,fees,expenseId:eid,voided:false,redeem,periodId:p.id,method,note,by:user.uid,byName:user.displayName||'',at:serverTimestamp()});
    const cat=t.type==='lease'?'bike':'debt';
    const x={amount:amount-fromReserve,categoryId:cat,subId:targetId,date,periodId:p.id,note:note||`Payment · ${label}`,merchant:'',method};
    tx.set(R(hid,'expenses',eid),{...x,rev:0,debtPayment:true,accountId,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    tx.set(R(hid,'periods',p.id,'summaries',cat),{used:increment(x.amount),count:increment(1),subs:{[targetId]:increment(x.amount)}},{merge:true});
    if(accountId)tx.set(R(hid,'accounts',accountId),{balance:increment(-amount)},{merge:true});
    if(kind==='pawn')tx.update(R(hid,'pawns',targetId),{principal:increment(-principal),principalPaid:increment(principal),interestPaid:increment(interest+renewal),feesPaid:increment(fees),pays:{...t.pays,[pid]:{date,principal,interest:interest+renewal}},...(redeem?{status:'redeemed',redeemedOn:date}:{}),...(fromReserve?{reserve:increment(-fromReserve)}:{})});
    else tx.update(R(hid,'debts',targetId),{...(cat==='bike'?{instalments:increment(1)}:{}),paid:increment(principal),interestPaid:increment(interest+renewal),feesPaid:increment(fees)});
    log(tx,hid,user,{entity:'debt',entityId:targetId,action:'payment',detail:`Paid ${fmt(amount)} on ${label}: principal ${fmt(principal)}, interest ${fmt(interest+renewal)}, fees ${fmt(fees)}`});
  });
}
// F-118: money set aside counts in Debt repayment now. It stays in your account until the interest is paid.
export function setAside(hid,user,startDay,pawn,{id,amount,date,method}){
  if(!Number.isInteger(amount)||amount<=0)return Promise.reject(new Error('Enter an amount'));
  const eid=`reserve-${id}`,p=periodFor(date,startDay);
  return runTransaction(db,async tx=>{
    const [w,dup]=await Promise.all([read(tx,R(hid,'pawns',pawn.id)),read(tx,R(hid,'expenses',eid))]);
    if(!w||w.status==='redeemed')throw new Error('This loan is closed.');
    if(dup)throw new Error('This was already saved.');
    tx.set(R(hid,'expenses',eid),{amount,categoryId:'debt',subId:pawn.id,date,periodId:p.id,note:`Renewal reserve · ${w.item||'pawn'}`,merchant:'',method,rev:0,reserve:true,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    tx.set(R(hid,'periods',p.id,'summaries','debt'),{used:increment(amount),count:increment(1),subs:{[pawn.id]:increment(amount)}},{merge:true});
    tx.update(R(hid,'pawns',pawn.id),{reserve:increment(amount)});
    log(tx,hid,user,{entity:'pawn',entityId:pawn.id,action:'set-aside',detail:`${w.item||'Pawn'}: set aside ${fmt(amount)} for renewal`});
  });
}
export function undoSetAside(hid,user,x){
  return runTransaction(db,async tx=>{
    const [exp,w]=await Promise.all([read(tx,R(hid,'expenses',x.id)),read(tx,R(hid,'pawns',x.subId))]);
    if(!exp||exp.deleted)throw new Error('This was already undone.');
    if((w?.reserve||0)<exp.amount)throw new Error('That money has already been used for a payment.');
    tx.update(R(hid,'expenses',x.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(exp.rev||0)+1});
    tx.set(R(hid,'periods',exp.periodId,'summaries','debt'),{used:increment(-exp.amount),count:increment(-1),subs:{[x.subId]:increment(-exp.amount)}},{merge:true});
    tx.update(R(hid,'pawns',x.subId),{reserve:increment(-exp.amount)});
    log(tx,hid,user,{entity:'pawn',entityId:x.subId,action:'set-aside-undone',detail:`Undid a set-aside of ${fmt(exp.amount)}`});
  });
}
// F-116: keep the redemption figure the pawn shop quoted.
export function saveQuote(hid,user,pawn,amount,date){
  const b=writeBatch(db);b.update(R(hid,'pawns',pawn.id),{quote:{amount,date,principal:pawn.principal}});
  log(b,hid,user,{entity:'pawn',entityId:pawn.id,action:'quote',detail:`${pawn.item||'Pawn'}: shop quoted ${fmt(amount)} to redeem`});return b.commit();
}
// A wrong payment is voided (kept, marked, reason), which reverses the balance and the expense in one step.
export function voidDebtPayment(hid,user,pay,reason){
  if(!String(reason||'').trim())return Promise.reject(new Error('A reason is required'));
  const pid=debtPaymentId(pay.id.replace(/^dp-/,'')),col=pay.kind==='pawn'?'pawns':'debts';
  return runTransaction(db,async tx=>{
    const [cur,exp,t]=await Promise.all([read(tx,R(hid,'debtPayments',pid)),read(tx,R(hid,'expenses',pay.expenseId)),read(tx,R(hid,col,pay.debtId))]);
    if(!cur||cur.voided)throw new Error('This payment was already voided.');
    if(cur.kind==='pawn'&&t?.status==='redeemed'&&!cur.redeem)throw new Error('This loan is redeemed. Void the redemption payment first.');
    tx.update(R(hid,'debtPayments',pid),{voided:true,voidReason:reason,voidedBy:user.uid});
    if(exp&&!exp.deleted){
      tx.update(R(hid,'expenses',pay.expenseId),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(exp.rev||0)+1});
      tx.set(R(hid,'periods',exp.periodId,'summaries',exp.categoryId),{used:increment(-exp.amount),count:increment(-1),subs:{[cur.debtId]:increment(-exp.amount)}},{merge:true});
    }
    const back=cur.accountId||exp?.accountId;
    if(back)tx.set(R(hid,'accounts',back),{balance:increment(cur.amount)},{merge:true});
    const u={interestPaid:increment(-(cur.interest+cur.renewal)),feesPaid:increment(-cur.fees)};
    const {[pid]:gone,...pays}=t?.pays||{};
    if(cur.kind==='pawn')tx.update(R(hid,col,cur.debtId),{...u,principal:increment(cur.principal),principalPaid:increment(-cur.principal),pays,...(cur.redeem?{status:'active',redeemedOn:null}:{}),...(cur.fromReserve?{reserve:increment(cur.fromReserve)}:{})});
    else tx.update(R(hid,col,cur.debtId),{...u,paid:increment(-cur.principal),...(t?.type==='lease'?{instalments:increment(-1)}:{})});
    log(tx,hid,user,{entity:'debt',entityId:cur.debtId,action:'payment-voided',detail:`Voided payment of ${fmt(cur.amount)} dated ${cur.date}`,reason});
  });
}

// ---------- F-74, F-75, F-122: bike and housing goals ----------
export function saveBikeCheck(hid,user,check){
  const b=writeBatch(db);b.set(R(hid,'funds','bike'),{check},{merge:true});
  log(b,hid,user,{entity:'fund',entityId:'bike',action:'check',detail:`Bike check: price ${fmt(check.price)}, advance ${fmt(check.advance)}, instalment ${fmt(check.instalment)} × ${check.term}`});return b.commit();
}
export function setGoalStatus(hid,user,fid,status){
  const b=writeBatch(db);b.set(R(hid,'funds',fid),{status:status==='collecting'?null:status},{merge:true});
  log(b,hid,user,{entity:'fund',entityId:fid,action:'status',detail:`${fid} status set to ${status}`});return b.commit();
}
export const buyBike=(hid,user,startDay,{amount,date,method,bike})=>drawFromFund(hid,user,startDay,{id:`bike-buy-${crypto.randomUUID().slice(0,8)}`,fid:'bike',amount,date,method,reason:`Bike purchase${bike?`: ${bike}`:''}`,setStatus:'purchased'});
// One transaction: only the advance leaves the fund, and the lease is created with it.
export function leaseBike(hid,user,startDay,v){
  const id=`lease-${crypto.randomUUID().slice(0,8)}`;
  const data={name:`Bike lease · ${v.company}`,creditor:v.company,type:'lease',total:v.financed,openingPaid:0,paid:0,status:'open',startDate:v.date,note:'',bike:v.bike||'',cashPrice:v.price||0,advance:v.advance,instalment:v.instalment,term:v.term,fees:v.fees||0,firstDue:v.firstDue,finance:Math.max(0,v.instalment*v.term-v.financed),totalPayable:v.advance+v.instalment*v.term+(v.fees||0),instalments:0};
  return drawFromFund(hid,user,startDay,{id,fid:'bike',amount:v.advance,date:v.date,method:v.method,reason:`Lease advance: ${v.company}`,setStatus:'leased',lease:{id,data}});
}

// ---------- F-35, F-175: monthly bills, with part payments and skipped months ----------
export function saveBill(hid,user,src,v){
  const id=src?.id||`bill-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  b.set(R(hid,'bills',id),v,{merge:true});
  log(b,hid,user,{entity:'bill',entityId:id,action:src?'edit':'add',detail:`${src?'Edited':'Added'} bill "${v.name}": ${fmt(v.amount)} on day ${v.dueDay}${v.archived?' (stopped)':''}`});return b.commit();
}
export function skipBill(hid,user,r,skipped,reason){
  const b=writeBatch(db);b.set(R(hid,'billMonths',r.key),{billId:r.bill.id,month:r.month,skipped},{merge:true});
  log(b,hid,user,{entity:'bill',entityId:r.bill.id,action:skipped?'skip':'unskip',detail:`${r.bill.name} ${r.month}: ${skipped?'skipped':'no longer skipped'}`,reason});return b.commit();
}
export function payBill(hid,user,startDay,r,{id,amount,settle=false,date,method,accountId=null}){
  if(!Number.isInteger(amount)||amount<=0)return Promise.reject(new Error('Enter a payment amount'));
  const eid=`billpay-${id}`,p=periodFor(date,startDay),bl=r.bill;
  return runTransaction(db,async tx=>{
    const [rec,dup]=await Promise.all([read(tx,R(hid,'billMonths',r.key)),read(tx,R(hid,'expenses',eid))]);
    if(dup)throw new Error('This payment was already saved.');
    const due=rec?.amount??bl.amount,paid=rec?.paid||0;
    if(paid>=due)throw new Error('This bill is already paid.');
    if(!settle&&amount>due-paid)throw new Error(`Only ${fmt(due-paid)} is left on this bill`);
    const x={amount,categoryId:bl.categoryId,subId:bl.subId||null,date,periodId:p.id,note:`${bl.name} · ${r.month}`,merchant:'',method};
    tx.set(R(hid,'expenses',eid),{...x,rev:0,billKey:r.key,billDue:due,billSettled:settle,accountId,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    bump(tx,hid,x);acct(tx,hid,accountId,-amount);
    tx.set(R(hid,'billMonths',r.key),{billId:bl.id,month:r.month,paid:paid+amount,amount:settle?paid+amount:due,skipped:false},{merge:true});
    log(tx,hid,user,{entity:'bill',entityId:bl.id,action:'payment',detail:`${bl.name} ${r.month}: paid ${fmt(amount)}`});
  });
}
export function undoBillPayment(hid,user,x){
  return runTransaction(db,async tx=>{
    const exp=await read(tx,R(hid,'expenses',x.id));
    if(!exp||exp.deleted)throw new Error('This was already undone.');
    const rec=await read(tx,R(hid,'billMonths',exp.billKey));
    tx.update(R(hid,'expenses',x.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(exp.rev||0)+1});
    bump(tx,hid,exp,-1);acct(tx,hid,exp.accountId,exp.amount);
    tx.set(R(hid,'billMonths',exp.billKey),{paid:Math.max(0,(rec?.paid||0)-exp.amount),...(exp.billSettled?{amount:exp.billDue}:{})},{merge:true});
    log(tx,hid,user,{entity:'bill',entityId:rec?.billId||'',action:'payment-undone',detail:`Undid a bill payment of ${fmt(exp.amount)}`});
  });
}

// ---------- F-205, F-206 ----------
export function saveDocument(hid,user,v){
  const id=`doc-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  b.set(R(hid,'documents',id),{...v,removed:false,by:user.uid,byName:user.displayName||'',at:serverTimestamp()});
  log(b,hid,user,{entity:'document',entityId:id,action:'add',detail:`Added document "${v.name}"`});return b.commit();
}
export function removeDocument(hid,user,d){
  const b=writeBatch(db);b.update(R(hid,'documents',d.id),{removed:true});
  log(b,hid,user,{entity:'document',entityId:d.id,action:'remove',detail:`Removed document "${d.name}" from the list`});return b.commit();
}
export function saveValuation(hid,user,pawn,valuation){
  const b=writeBatch(db);b.update(R(hid,'pawns',pawn.id),{valuation});
  log(b,hid,user,{entity:'pawn',entityId:pawn.id,action:'valuation',detail:`${pawn.item||'Pawn'}: valued at ${fmt(valuation.value)} on ${valuation.date}`});return b.commit();
}
