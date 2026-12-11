// Phase 2 data operations (funds, accounts, refunds, splits). Every money movement is ONE transaction or ONE batch,
// so all linked entries save or none do (F-176). Transactions need a connection; the UI says so instead of queueing.
import {doc,collection,runTransaction,writeBatch,increment,serverTimestamp,getDocsFromServer,getDocFromServer} from 'firebase/firestore';
import {db} from './firebase';
import {periodFor} from './lib/period';import {fmt} from './lib/money';
import {post,contributionId,contribExpenseId,drawExpenseId,FUNDED,refundCheck,splitCheck,BUCKETS,repayCheck,repaymentLedgerId} from './lib/funds';
const R=(hid,...p)=>doc(db,'households',hid,...p);
const sumRef=(hid,pid,cid)=>R(hid,'periods',pid,'summaries',cid);
const log=(w,hid,user,e)=>w.set(doc(collection(db,'households',hid,'history')),{by:user.uid,at:serverTimestamp(),...e});
const read=async(tx,ref)=>{const s=await tx.get(ref);return s.exists()?s.data():null;};
const who=u=>({by:u.uid,byName:u.displayName||''});
const bucketName=id=>BUCKETS.find(b=>b.id===id)?.name||id;
// Summary document bump, same shape as data.js (F-189), including sub-category totals.
function bump(w,hid,x,sign,count=sign){ // count=0 for refunds: the entry still exists, only its net amount changes
  const n=sign*x.amount,u={used:increment(n),count:increment(count)};if(x.subId)u.subs={[x.subId]:increment(n)};
  w.set(sumRef(hid,x.periodId,x.categoryId),u,{merge:true});
}
const acct=(w,hid,id,delta)=>{if(id&&delta)w.set(R(hid,'accounts',id),{balance:increment(delta)},{merge:true});};
// One ledger entry + the fund document, computed from the fund as read inside the transaction.
function ent(tx,hid,user,fid,cur,{id,amount,bucket=null,type,date,reason='',of=null,extra={}}){
  const f=post(cur,{amount,bucket}),n=(cur?.n||0)+1,next={...cur,balance:f.balance,buckets:f.buckets,n};
  tx.set(R(hid,'funds',fid),{balance:f.balance,buckets:f.buckets,n},{merge:true});
  tx.set(R(hid,'funds',fid,'ledger',id),{type,of,amount,bucket,date,reason,seq:n,balanceAfter:f.balance,...who(user),at:serverTimestamp(),...extra});
  return next;
}

// ---------- F-60, F-151: opening position (ledger entries only, never income or spending) ----------
export function setFundOpening(hid,user,fid,{amount=0,buckets=null,accountId=null,date}){
  return runTransaction(db,async tx=>{
    const fund=await read(tx,R(hid,'funds',fid));
    if(fund?.openingSet)throw new Error('The opening balance is already recorded. Use an adjustment to correct it.');
    const lines=buckets?Object.entries(buckets).filter(([,v])=>v>0):(amount>0?[[null,amount]]:[]);
    if(lines.some(([,v])=>!Number.isInteger(v)))throw new Error('Amounts must be whole rupees');
    let cur={...(fund||{})},total=0;
    for(const [b,v] of lines){cur=ent(tx,hid,user,fid,cur,{id:b?`opening-${b}`:'opening',amount:v,bucket:b,type:'opening',date,reason:'Opening balance'});total+=v;}
    tx.set(R(hid,'funds',fid),{balance:cur.balance||0,buckets:cur.buckets||{},n:cur.n||0,opening:total,openingSet:true,accountId:accountId||fund?.accountId||null},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:fid,action:'opening',detail:`Opening balance ${fmt(total)} recorded for ${fid}`});
  });
}
// F-61: manual adjustment with a required reason (signed amount).
export function adjustFund(hid,user,fid,{amount,bucket=null,reason,date}){
  if(!String(reason||'').trim())return Promise.reject(new Error('A reason is required'));
  const id=`adj-${crypto.randomUUID().slice(0,10)}`;
  return runTransaction(db,async tx=>{
    const fund=await read(tx,R(hid,'funds',fid));
    ent(tx,hid,user,fid,fund||{},{id,amount,bucket,type:'adjustment',date,reason});
    log(tx,hid,user,{entity:'fund',entityId:fid,action:'adjust',detail:`${fid} adjusted by ${amount>0?'+':'−'}${fmt(Math.abs(amount))}${bucket?` (${bucketName(bucket)})`:''}`,reason});
  });
}
export function mapFundAccount(hid,user,fid,accountId){
  const b=writeBatch(db);
  b.set(R(hid,'funds',fid),{accountId:accountId||null},{merge:true});
  log(b,hid,user,{entity:'fund',entityId:fid,action:'account',detail:`${fid} money is held in account ${accountId||'(none)'}`});
  return b.commit();
}

// ---------- F-76: contributions are Pending until marked Transferred ----------
export function transferContribution(hid,user,{pid,fid,name,amount,bucket=null,fromAccountId=null,date}){
  const cid=contributionId(pid,fid),eid=contribExpenseId(pid,fid);
  return runTransaction(db,async tx=>{
    const [k,fund,exp]=await Promise.all([read(tx,R(hid,'contributions',cid)),read(tx,R(hid,'funds',fid)),read(tx,R(hid,'expenses',eid))]);
    if(k?.status==='transferred')throw new Error('This contribution is already marked Transferred.');
    if(!Number.isInteger(amount)||amount<=0)throw new Error('Enter the amount transferred');
    const times=(k?.times||0)+1,lid=`c-${cid}-${times}`,toAccountId=fund?.accountId||null;
    ent(tx,hid,user,fid,fund||{},{id:lid,amount,bucket,type:'contribution',date,reason:`Contribution ${pid}`,extra:{contributionId:cid,periodId:pid}});
    const x={amount,categoryId:fid,subId:fid==='savings'?bucket:null,date,periodId:pid,note:`Contribution to ${name||fid}`,merchant:'',method:'Transfer'};
    if(exp)tx.update(R(hid,'expenses',eid),{...x,deleted:false,deletedAt:null,deletedBy:null,rev:(exp.rev||0)+1});
    else tx.set(R(hid,'expenses',eid),{...x,rev:0,contribution:true,toFund:fid,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    bump(tx,hid,x,1);
    if(fromAccountId&&fromAccountId!==toAccountId)acct(tx,hid,fromAccountId,-amount);
    if(toAccountId&&toAccountId!==fromAccountId)acct(tx,hid,toAccountId,amount);
    tx.set(R(hid,'contributions',cid),{periodId:pid,fundId:fid,amount,bucket,status:'transferred',times,expenseId:eid,ledgerId:lid,fromAccountId,toAccountId,date,...who(user),at:serverTimestamp()},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:fid,action:'contribution',detail:`${name||fid}: ${fmt(amount)} marked Transferred for ${pid}`});
  });
}
// F-171/F-176: undone by a linked reversing entry, never a plain delete. Blocked if the money has already been spent.
export function revertContribution(hid,user,k,reason){
  if(!String(reason||'').trim())return Promise.reject(new Error('A reason is required'));
  const cid=contributionId(k.periodId,k.fundId);
  return runTransaction(db,async tx=>{
    const [cur,fund,exp]=await Promise.all([read(tx,R(hid,'contributions',cid)),read(tx,R(hid,'funds',k.fundId)),read(tx,R(hid,'expenses',k.expenseId))]);
    if(cur?.status!=='transferred')throw new Error('This contribution is not marked Transferred.');
    ent(tx,hid,user,k.fundId,fund||{},{id:`r-${cur.ledgerId}`,amount:-cur.amount,bucket:cur.bucket,type:'reversal',of:'contribution',date:cur.date,reason,extra:{reverses:cur.ledgerId}});
    if(exp&&!exp.deleted){tx.update(R(hid,'expenses',cur.expenseId),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(exp.rev||0)+1});bump(tx,hid,exp,-1);}
    if(cur.fromAccountId&&cur.fromAccountId!==cur.toAccountId)acct(tx,hid,cur.fromAccountId,cur.amount);
    if(cur.toAccountId&&cur.toAccountId!==cur.fromAccountId)acct(tx,hid,cur.toAccountId,-cur.amount);
    tx.set(R(hid,'contributions',cid),{status:'pending',revertedBy:user.uid,revertedAt:serverTimestamp()},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:k.fundId,action:'contribution-reversed',detail:`${k.fundId}: Transferred ${fmt(cur.amount)} reversed for ${k.periodId}`,reason});
  });
}

// ---------- F-69, F-70, F-77: draw from a fund (linked expense + ledger entry, blocked if overdrawn) ----------
export function drawFromFund(hid,user,startDay,{id,fid,bucket=null,amount,date,reason,method,tag='',note='',accountId=null,setStatus=null,lease=null,toRepay=true}){
  if(!String(reason||'').trim())return Promise.reject(new Error('A reason is required'));
  const eid=drawExpenseId(id),p=periodFor(date,startDay);
  return runTransaction(db,async tx=>{
    const [fund,exp]=await Promise.all([read(tx,R(hid,'funds',fid)),read(tx,R(hid,'expenses',eid))]);
    if(exp)throw new Error('This draw was already saved.');
    if(!Number.isInteger(amount)||amount<=0)throw new Error('Enter an amount');
    const marked=toRepay!==false;
    ent(tx,hid,user,fid,fund||{},{id:`w-${id}`,amount:-amount,bucket,type:'withdrawal',date,reason,extra:{expenseId:eid,toRepay:marked}});
    tx.set(R(hid,'expenses',eid),{amount,categoryId:FUNDED,subId:null,date,periodId:p.id,note:note||reason,merchant:'',method,rev:0,fundId:fid,bucket,tag,reason,toRepay:marked,...(setStatus?{setStatus}:{}),...(lease?{leaseId:lease.id}:{}),accountId:accountId||fund?.accountId||null,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    acct(tx,hid,accountId||fund?.accountId||null,-amount);
    if(setStatus)tx.set(R(hid,'funds',fid),{status:setStatus},{merge:true});
    if(lease)tx.set(R(hid,'debts',lease.id),lease.data);
    log(tx,hid,user,{entity:'fund',entityId:fid,action:'draw',detail:`${fmt(amount)} drawn from ${fid}${bucket?` (${bucketName(bucket)})`:''}${tag?` · ${tag}`:''}`,reason});
  });
}
export function reverseDraw(hid,user,x,reason){
  if(!String(reason||'').trim())return Promise.reject(new Error('A reason is required'));
  return runTransaction(db,async tx=>{
    const [fund,exp]=await Promise.all([read(tx,R(hid,'funds',x.fundId)),read(tx,R(hid,'expenses',x.id))]);
    if(!exp||exp.deleted)throw new Error('This draw was already reversed.');
    const ls=exp.leaseId?await read(tx,R(hid,'debts',exp.leaseId)):null;
    if(ls?.paid>0||ls?.instalments>0)throw new Error('Instalments are already paid on this lease. Void them first.');
    if(ls)tx.update(R(hid,'debts',exp.leaseId),{status:'closed'});
    const back=exp.amount-(exp.refunded||0)-(exp.repaid||0); // F-71: what was already paid back into the fund is not returned twice
    if(back>0)ent(tx,hid,user,x.fundId,fund||{},{id:`r-${x.id}-${(exp.rev||0)+1}`,amount:back,bucket:exp.bucket,type:'reversal',of:'withdrawal',date:exp.date,reason,extra:{reverses:`w-${x.id.replace(/^draw-/,'')}`}});
    // F-67/F-79: keep the phase log and the sinking item in step with the reversed money.
    if(exp.materialId){
      const phases=(fund?.phases||[]).map(p=>({...p,items:(p.items||[]).filter(m=>m.id!==exp.materialId)}));
      tx.set(R(hid,'funds',exp.fundId),{phases},{merge:true});
    }
    if(exp.sinkingId){
      const items=(fund?.sinking||[]).map(m=>m.id===exp.sinkingId
        ?{...m,saved:Math.max(0,(m.saved||0)+back),paid:Math.max(0,(m.paid||0)-back),done:false,paidOn:null}
        :m);
      tx.set(R(hid,'funds','savings'),{sinking:items},{merge:true});
    }
    if(exp.setStatus)tx.set(R(hid,'funds',x.fundId),{status:null},{merge:true});
    tx.update(R(hid,'expenses',x.id),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(exp.rev||0)+1});
    acct(tx,hid,exp.accountId,back);
    log(tx,hid,user,{entity:'fund',entityId:x.fundId,action:'draw-reversed',detail:`Draw of ${fmt(exp.amount)} from ${x.fundId} reversed`,reason});
  });
}

// ---------- F-71: repay a draw (the money goes back into the fund it came from; never income, never spending) ----------
export function repayDraw(hid,user,fid,expenseId,{id=crypto.randomUUID(),amount,date,reason='',fromAccountId=null}){
  const lid=repaymentLedgerId(id);
  return runTransaction(db,async tx=>{
    const [exp,dup,fund]=await Promise.all([read(tx,R(hid,'expenses',expenseId)),read(tx,R(hid,'funds',fid,'ledger',lid)),read(tx,R(hid,'funds',fid))]);
    if(dup)throw new Error('This repayment was already saved.');
    if(exp&&exp.fundId!==fid)throw new Error('This draw belongs to a different fund.');
    const c=repayCheck(exp,amount),toAccountId=fund?.accountId||exp.accountId||null;
    ent(tx,hid,user,fid,fund||{},{id:lid,amount,bucket:exp.bucket||null,type:'repayment',of:'withdrawal',date,reason:reason||'Repayment',extra:{expenseId,repaymentId:id}});
    tx.update(R(hid,'expenses',expenseId),{repaid:c.repaid,rev:(exp.rev||0)+1});
    if(fromAccountId&&fromAccountId!==toAccountId)acct(tx,hid,fromAccountId,-amount);
    if(toAccountId&&toAccountId!==fromAccountId)acct(tx,hid,toAccountId,amount);
    log(tx,hid,user,{entity:'fund',entityId:fid,action:'repayment',detail:`${fmt(amount)} repaid to ${fid}${exp.bucket?` (${bucketName(exp.bucket)})`:''}${c.full?' (draw fully repaid)':`, ${fmt(c.left)} still to repay`}`,reason});
  });
}

// ---------- F-131 to F-134, F-177: accounts ----------
export function saveAccount(hid,user,src,v){
  const id=src?.id||`acc-${crypto.randomUUID().slice(0,8)}`,b=writeBatch(db);
  const balance=src?(src.balance||0)+(v.opening-(src.opening||0)):v.opening;
  b.set(R(hid,'accounts',id),{name:v.name,kind:v.kind,opening:v.opening,balance,archived:!!v.archived},{merge:true});
  log(b,hid,user,{entity:'account',entityId:id,action:src?'edit':'add',detail:src?`Edited account "${v.name}"`:`Added account "${v.name}" with opening balance ${fmt(v.opening)}`});
  return b.commit();
}
export function moveMoney(hid,user,{id=crypto.randomUUID(),from,to,amount,date,note=''}){
  return runTransaction(db,async tx=>{
    if(from===to)throw new Error('Choose two different accounts');
    if(!Number.isInteger(amount)||amount<=0)throw new Error('Enter an amount');
    const [a,c,dup]=await Promise.all([read(tx,R(hid,'accounts',from)),read(tx,R(hid,'accounts',to)),read(tx,R(hid,'accountMoves',id))]);
    if(!a||!c)throw new Error('Account not found');
    if(dup)throw new Error('This transfer was already saved.');
    if((a.balance||0)<amount)throw new Error(`${a.name} only has ${fmt(a.balance||0)}`);
    tx.set(R(hid,'accountMoves',id),{from,to,amount,date,note,...who(user),at:serverTimestamp()});
    acct(tx,hid,from,-amount);acct(tx,hid,to,amount);
    log(tx,hid,user,{entity:'account',entityId:id,action:'transfer',detail:`Moved ${fmt(amount)} from ${a.name} to ${c.name}`});
  });
}
// F-133: keep every reconciliation; an adjustment needs a reason.
export function reconcile(hid,user,accountId,{real,adjust,reason,date}){
  const id=`rec-${crypto.randomUUID().slice(0,10)}`;
  return runTransaction(db,async tx=>{
    const a=await read(tx,R(hid,'accounts',accountId));if(!a)throw new Error('Account not found');
    if(!Number.isInteger(real)||real<0)throw new Error('Enter the real balance');
    const calculated=a.balance||0,diff=real-calculated;
    if(adjust&&diff!==0&&!String(reason||'').trim())throw new Error('A reason is required for an adjustment');
    tx.set(R(hid,'reconciliations',id),{accountId,accountName:a.name,date,calculated,real,diff,adjusted:!!(adjust&&diff!==0),reason:reason||'',...who(user),at:serverTimestamp()});
    tx.set(R(hid,'accounts',accountId),{lastReconciledAt:serverTimestamp(),lastReconciledDate:date,...(adjust&&diff!==0?{balance:real}:{})},{merge:true});
    log(tx,hid,user,{entity:'account',entityId:accountId,action:'reconcile',detail:`${a.name}: real ${fmt(real)}, calculated ${fmt(calculated)}, difference ${diff>=0?'+':'−'}${fmt(Math.abs(diff))}${adjust&&diff!==0?' (adjusted)':''}`,reason:reason||''});
  });
}
export const saveAllocNote=(hid,user,note)=>{const b=writeBatch(db);b.update(R(hid),{allocNote:note});log(b,hid,user,{entity:'settings',entityId:'allocNote',action:'edit',detail:note.trim()?`Recorded why funds exceed tracked money: ${note.trim()}`:'Cleared the funds explanation'});return b.commit();};

// ---------- F-172: refunds linked to the original; reverse category, fund and account; never income ----------
export function refundExpense(hid,user,x,{id=crypto.randomUUID(),amount,date,reason=''}){
  return runTransaction(db,async tx=>{
    const [exp,dup,fund]=await Promise.all([read(tx,R(hid,'expenses',x.id)),read(tx,R(hid,'refunds',id)),x.fundId?read(tx,R(hid,'funds',x.fundId)):Promise.resolve(null)]);
    if(dup)throw new Error('This refund was already saved.');
    const c=refundCheck(exp&&{...exp,id:x.id},amount);
    tx.set(R(hid,'refunds',id),{expenseId:x.id,amount,date,reason,periodId:exp.periodId,categoryId:exp.categoryId,subId:exp.subId||null,fundId:exp.fundId||null,accountId:exp.accountId||null,full:c.full,...who(user),at:serverTimestamp()});
    tx.update(R(hid,'expenses',x.id),{refunded:c.refunded,rev:(exp.rev||0)+1});
    if(exp.fundId)ent(tx,hid,user,exp.fundId,fund||{},{id:`rf-${id}`,amount,bucket:exp.bucket||null,type:'refund',date,reason:reason||'Refund',extra:{expenseId:x.id,refundId:id}});
    else bump(tx,hid,{amount,categoryId:exp.categoryId,subId:exp.subId,periodId:exp.periodId},-1,0);
    acct(tx,hid,exp.accountId,amount);
    log(tx,hid,user,{entity:'expense',entityId:x.id,action:'refund',detail:`${c.full?'Full':'Partial'} refund of ${fmt(amount)} on ${fmt(exp.amount)} (${exp.note||exp.categoryId})`,reason});
  });
}

// ---------- Split payment: one purchase placed in several categories, saved together ----------
export function addSplit(hid,user,startDay,{id,date,method,merchant='',note='',accountId=null,total,lines}){
  const chk=splitCheck(total,lines);if(!chk.ok)return Promise.reject(new Error(chk.msg));
  const p=periodFor(date,startDay),b=writeBatch(db);
  lines.forEach((l,i)=>{
    const x={amount:l.amount,categoryId:l.categoryId,subId:l.subId||null,date,periodId:p.id,note:l.note||note,merchant,method};
    b.set(R(hid,'expenses',`${id}-s${i+1}`),{...x,rev:0,splitGroup:id,splitOf:total,accountId,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    bump(b,hid,x,1);
  });
  acct(b,hid,accountId,-total);
  log(b,hid,user,{entity:'expense',entityId:id,action:'split',detail:`Split purchase ${fmt(total)} into ${lines.length} lines${merchant?` at ${merchant}`:''}`});
  return b.commit();
}

// F-176: read every fund and its ledger from the server so the stored balance can be checked against the ledger.
export async function loadFundLedgers(hid,ids){
  const out={};
  for(const fid of ids){
    const [f,l]=await Promise.all([getDocFromServer(R(hid,'funds',fid)),getDocsFromServer(collection(db,'households',hid,'funds',fid,'ledger'))]);
    out[fid]={fund:f.exists()?f.data():null,entries:l.docs.map(d=>({id:d.id,...d.data()}))};
  }
  return out;
}
// Fix a drifted fund document so it matches its ledger (the ledger is the truth).
export function repairFund(hid,user,fid,ledger){
  const b=writeBatch(db),bk={};let bal=0,n=0;
  for(const e of ledger){bal+=e.amount;n=Math.max(n,e.seq||0);if(e.bucket)bk[e.bucket]=(bk[e.bucket]||0)+e.amount;}
  b.update(R(hid,'funds',fid),{balance:bal,buckets:bk,n});
  log(b,hid,user,{entity:'fund',entityId:fid,action:'repair',detail:`Rebuilt ${fid} balance from its ledger: ${fmt(bal)}`});
  return b.commit();
}
