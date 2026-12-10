// Phase 4d data operations: Housing phases, material purchases and sinking-fund items.
// Everything stays on the existing fund document (plus the fund ledger, the linked FUNDED expense, the account and history),
// so the Phase 2 security rules already cover it: no rules change.
import {doc,collection,runTransaction,serverTimestamp,increment} from 'firebase/firestore';
import {db} from './firebase';
import {post,FUNDED,drawExpenseId} from './lib/funds';
import {periodFor} from './lib/period';
import {fmt} from './lib/money';

const R=(hid,...p)=>doc(db,'households',hid,...p);
const log=(tx,hid,user,e)=>tx.set(doc(collection(db,'households',hid,'history')),{by:user.uid,at:serverTimestamp(),...e});
const read=async(tx,ref)=>{const s=await tx.get(ref);return s.exists()?s.data():null;};
const clean=v=>String(v||'').trim();
const money=v=>Math.round(+v||0);
const who=u=>({by:u.uid,byName:u.displayName||''});
// One ledger entry plus the fund document, computed from the fund read inside the transaction (same shape as data2).
function move(tx,hid,user,fid,fund,{id,amount,bucket=null,type,date,reason,of=null,extra={}}){
  const f=post(fund,{amount,bucket}),n=(fund?.n||0)+1;
  tx.set(R(hid,'funds',fid),{balance:f.balance,buckets:f.buckets,n},{merge:true});
  tx.set(R(hid,'funds',fid,'ledger',id),{type,of,amount,bucket,date,reason,seq:n,balanceAfter:f.balance,at:serverTimestamp(),...who(user),...extra});
  return {...fund,balance:f.balance,buckets:f.buckets,n};
}
const acct=(tx,hid,id,delta)=>{if(id&&delta)tx.set(R(hid,'accounts',id),{balance:increment(delta)},{merge:true});};

// F-67: add or rename a phase and set its estimated cost.
export function saveHousingPhase(hid,user,{id,name,estimate}){
  const n=clean(name);
  if(!n)return Promise.reject(new Error('Name the phase'));
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds','housing')))||{};
    const phases=[...(fund.phases||[])].map(p=>({...p}));
    const pid=id||`phase-${crypto.randomUUID().slice(0,8)}`;
    const i=phases.findIndex(p=>p.id===pid);
    if(i>=0)phases[i]={...phases[i],name:n,estimate:money(estimate)};
    else phases.push({id:pid,name:n,estimate:money(estimate),order:phases.length,items:[]});
    tx.set(R(hid,'funds','housing'),{phases},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:'housing',action:id?'phase-edit':'phase-add',detail:`Housing phase "${n}" estimate ${fmt(money(estimate))}`});
    return pid;
  });
}
export function removeHousingPhase(hid,user,phaseId){
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds','housing')))||{};
    const p=(fund.phases||[]).find(x=>x.id===phaseId);
    if(!p)throw new Error('That phase no longer exists');
    if((p.items||[]).length)throw new Error('Remove or keep the material purchases before removing this phase');
    tx.set(R(hid,'funds','housing'),{phases:(fund.phases||[]).filter(x=>x.id!==phaseId)},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:'housing',action:'phase-remove',detail:`Removed housing phase "${p.name}"`});
  });
}

// F-67/F-77: a material purchase is one transaction: the item, the Housing fund withdrawal, the FUNDED expense and the account.
export function addMaterialPurchase(hid,user,startDay,{phaseId,item,quantity,unit='',unitPrice,supplier='',date,method='Transfer',accountId=null}){
  const name=clean(item);
  const qty=+quantity||0,price=money(unitPrice),amount=Math.round(qty*price);
  if(!phaseId)return Promise.reject(new Error('Choose a phase'));
  if(!name)return Promise.reject(new Error('Name the material'));
  if(!(qty>0))return Promise.reject(new Error('Enter the quantity'));
  if(!(price>0)||!(amount>0))return Promise.reject(new Error('Enter the unit price'));
  if(!date)return Promise.reject(new Error('Choose the purchase date'));
  const id=`mat-${crypto.randomUUID().slice(0,10)}`,eid=drawExpenseId(id);
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds','housing')))||{};
    const phases=[...(fund.phases||[])].map(p=>({...p,items:[...(p.items||[])]}));
    const p=phases.find(x=>x.id===phaseId);
    if(!p)throw new Error('That phase no longer exists');
    const row={id,item:name,quantity:qty,unit:clean(unit),unitPrice:price,amount,supplier:clean(supplier),date};
    p.items.push(row);
    const f=move(tx,hid,user,'housing',fund,{id:`w-${id}`,amount:-amount,type:'withdrawal',date,reason:`Housing material: ${name}`,extra:{expenseId:eid,phaseId,materialId:id}});
    tx.set(R(hid,'funds','housing'),{phases},{merge:true});
    tx.set(R(hid,'expenses',eid),{amount,categoryId:FUNDED,subId:null,date,periodId:periodFor(date,startDay).id,note:`${name} · ${p.name}`,merchant:clean(supplier),method,rev:0,fundId:'housing',bucket:null,tag:'',reason:`Housing material: ${name}`,phaseId,materialId:id,accountId:accountId||fund.accountId||null,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    acct(tx,hid,accountId||fund.accountId||null,-amount);
    log(tx,hid,user,{entity:'fund',entityId:'housing',action:'material',detail:`${p.name}: ${name}${qty?` × ${qty}${clean(unit)}`:''} at ${fmt(price)} = ${fmt(amount)}${clean(supplier)?` (${clean(supplier)})`:''}`});
    return {id,balance:f.balance};
  });
}
// F-171/F-176: undo a mistaken purchase; the withdrawal is reversed, never silently deleted.
export function removeMaterialPurchase(hid,user,materialId){
  const eid=drawExpenseId(materialId);
  return runTransaction(db,async tx=>{
    const [fund,exp]=await Promise.all([read(tx,R(hid,'funds','housing')),read(tx,R(hid,'expenses',eid))]);
    if(!exp||exp.deleted)throw new Error('This purchase was already removed');
    const phases=[...(fund?.phases||[])].map(p=>({...p,items:[...(p.items||[])]}));
    let row=null;
    for(const p of phases){const i=p.items.findIndex(x=>x.id===materialId);if(i>=0){row=p.items[i];p.items.splice(i,1);break;}}
    if(!row)throw new Error('This purchase is not in a phase');
    move(tx,hid,user,'housing',fund||{},{id:`r-${materialId}`,amount:row.amount,type:'reversal',of:'withdrawal',date:row.date,reason:`Removed ${row.item}`,extra:{reverses:`w-${materialId}`}});
    tx.set(R(hid,'funds','housing'),{phases},{merge:true});
    tx.update(R(hid,'expenses',eid),{deleted:true,deletedAt:serverTimestamp(),deletedBy:user.uid,rev:(exp.rev||0)+1});
    acct(tx,hid,exp.accountId,row.amount);
    log(tx,hid,user,{entity:'fund',entityId:'housing',action:'material-removed',detail:`Removed ${row.item} (${fmt(row.amount)}) from Housing phases`});
  });
}

// F-79: sinking-fund items live inside Savings (Annual & irregular). `saved` is an earmark, not extra money.
export function saveSinkingItem(hid,user,{id,name,target,dueDate,reminderDays=30}){
  const n=clean(name),t=money(target),days=Math.min(90,Math.max(1,Math.round(+reminderDays||30)));
  if(!n)return Promise.reject(new Error('Name the item'));
  if(!(t>0))return Promise.reject(new Error('Enter the target amount'));
  if(!dueDate)return Promise.reject(new Error('Choose the due date'));
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds','savings')))||{};
    const items=[...(fund.sinking||[])].map(x=>({...x}));
    const sid=id||`sink-${crypto.randomUUID().slice(0,8)}`;
    const i=items.findIndex(x=>x.id===sid);
    if(i>=0)items[i]={...items[i],name:n,target:t,dueDate,reminderDays:days,...(items[i].done&&(items[i].paid||0)<t?{done:false,paidOn:null}:{})};
    else items.push({id:sid,name:n,target:t,dueDate,reminderDays:days,saved:0,paid:0,done:false,paidOn:null});
    tx.set(R(hid,'funds','savings'),{sinking:items},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:'savings',action:id?'sinking-edit':'sinking-add',detail:`Sinking fund "${n}": ${fmt(t)} due ${dueDate}`});
    return sid;
  });
}
// Earmark part of the Annual & irregular bucket for an item. A negative amount releases it again.
export function allocateSinking(hid,user,itemId,{amount,date}){
  const n=Math.round(+amount||0);
  if(!n)return Promise.reject(new Error('Enter an amount to set aside'));
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds','savings')))||{};
    const items=[...(fund.sinking||[])].map(x=>({...x}));
    const i=items.findIndex(x=>x.id===itemId);
    if(i<0)throw new Error('That item no longer exists');
    const next=Math.max(0,(items[i].saved||0)+n);
    if((items[i].saved||0)+n<0)throw new Error('The item has less than that set aside');
    const bucket=Math.max(0,fund.buckets?.['s-ann']||0);
    const gap=Math.max(0,(items[i].target||0)-(items[i].paid||0)-(items[i].saved||0));
    if(n>0&&n>gap)throw new Error(`Only ${fmt(gap)} is left on this item`);
    const other=items.reduce((s,x,k)=>s+(k===i?0:(x.done?0:x.saved||0)),0);
    if(other+next>bucket)throw new Error(`Only ${fmt(Math.max(0,bucket-other))} is unassigned in Annual & irregular`);
    items[i]={...items[i],saved:next};
    tx.set(R(hid,'funds','savings'),{sinking:items},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:'savings',action:'sinking-set-aside',detail:`${items[i].name}: ${n>0?'set aside':'released'} ${fmt(Math.abs(n))}${date?` on ${date}`:''}`});
  });
}
// Pay an item from its own earmark: the Savings Annual & irregular bucket and fund balance fall, and a FUNDED expense is saved.
export function paySinkingItem(hid,user,startDay,itemId,{amount,date,method='Transfer',accountId=null}){
  const n=money(amount);
  if(!(n>0))return Promise.reject(new Error('Enter the amount paid'));
  if(!date)return Promise.reject(new Error('Choose the payment date'));
  const eid=`draw-sink-${crypto.randomUUID().slice(0,10)}`;
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds','savings')))||{};
    const items=[...(fund.sinking||[])].map(x=>({...x}));
    const i=items.findIndex(x=>x.id===itemId);
    if(i<0)throw new Error('That item no longer exists');
    const it=items[i],saved=Math.max(0,it.saved||0),paid=Math.max(0,it.paid||0);
    const toPay=Math.max(0,(it.target||0)-paid);
    if(n>saved)throw new Error(`Only ${fmt(saved)} is set aside for this item`);
    if(n>toPay)throw new Error(`Only ${fmt(toPay)} is left to pay on this item`);
    const f=move(tx,hid,user,'savings',fund,{id:`w-${eid}`,amount:-n,bucket:'s-ann',type:'withdrawal',date,reason:`Sinking fund: ${it.name}`,extra:{expenseId:eid,sinkingId:itemId}});
    const done=paid+n>=(it.target||0);
    items[i]={...it,saved:done?0:saved-n,paid:paid+n,done,paidOn:done?date:it.paidOn||null};
    tx.set(R(hid,'funds','savings'),{sinking:items},{merge:true});
    tx.set(R(hid,'expenses',eid),{amount:n,categoryId:FUNDED,subId:null,date,periodId:periodFor(date,startDay).id,note:`Sinking fund: ${it.name}`,merchant:'',method,rev:0,fundId:'savings',bucket:'s-ann',tag:'',reason:`Sinking fund: ${it.name}`,sinkingId:itemId,accountId:accountId||fund.accountId||null,paidBy:user.uid,paidByName:user.displayName||'',deleted:false,createdBy:user.uid,createdAt:serverTimestamp()});
    acct(tx,hid,accountId||fund.accountId||null,-n);
    log(tx,hid,user,{entity:'fund',entityId:'savings',action:'sinking-paid',detail:`${it.name}: paid ${fmt(n)} from Annual & irregular${done?' (item complete)':''}`});
    return {balance:f.balance,done};
  });
}
