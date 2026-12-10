// Phase 4c goal data operations: dated estimates, price quotes and the emergency target (F-63, F-65, F-78).
// They live on the fund document, so the existing funds security rule already covers them: no rule change.
import {doc,collection,runTransaction,serverTimestamp} from 'firebase/firestore';
import {db} from './firebase';
import {fmt} from './lib/money';

const R=(hid,...p)=>doc(db,'households',hid,...p);
const log=(tx,hid,user,e)=>tx.set(doc(collection(db,'households',hid,'history')),{by:user.uid,at:serverTimestamp(),...e});
const read=async(tx,ref)=>{const s=await tx.get(ref);return s.exists()?s.data():null;};
const clean=v=>String(v||'').trim();
const byDate=(a,b)=>String(a.date).localeCompare(String(b.date));
const money=v=>Math.round(+v||0);

// F-63: one current estimate, kept in a dated history, with the fund balance at that date for the gap calculation.
export function saveGoalEstimate(hid,user,fid,{amount,date,source='',note=''}){
  const n=money(amount);
  if(!(n>0))return Promise.reject(new Error('Enter the current estimate'));
  if(!date)return Promise.reject(new Error('Choose the date of this estimate'));
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds',fid)))||{};
    const entry={id:`est-${crypto.randomUUID().slice(0,10)}`,date,amount:n,balance:Math.round(fund.balance||0),source:clean(source),note:clean(note)};
    // The same date replaces the earlier figure instead of adding a duplicate point.
    const estimates=[...(fund.estimates||[]).filter(x=>x.date!==date),entry].sort(byDate);
    const priceLog=[...(fund.priceLog||[]).filter(x=>!(x.kind==='estimate'&&x.date===date)),{...entry,kind:'estimate',label:'Goal estimate'}].sort(byDate);
    tx.set(R(hid,'funds',fid),{estimate:n,estimateDate:date,estimateSource:entry.source,estimates,priceLog},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:fid,action:'estimate',detail:`${fid} estimate set to ${fmt(n)} on ${date}${entry.source?` (${entry.source})`:''}`});
  });
}

// F-65: a dated quote for one item (bike model, cement, steel, labour), with its source.
export function savePriceQuote(hid,user,fid,{amount,date,label,source='',note=''}){
  const n=money(amount);
  if(!(n>0))return Promise.reject(new Error('Enter the quoted price'));
  if(!date)return Promise.reject(new Error('Choose the quote date'));
  const item=clean(label)||'Quote';
  return runTransaction(db,async tx=>{
    const fund=(await read(tx,R(hid,'funds',fid)))||{};
    const entry={id:`q-${crypto.randomUUID().slice(0,10)}`,date,amount:n,label:item,source:clean(source),note:clean(note),kind:'quote'};
    const priceLog=[...(fund.priceLog||[]),entry].sort(byDate);
    tx.set(R(hid,'funds',fid),{priceLog},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:fid,action:'price-quote',detail:`${fid}: ${item} quoted at ${fmt(n)} on ${date}${entry.source?` (${entry.source})`:''}`});
  });
}

// F-78: choose 1 to 6 months of living costs or a fixed amount. The monthly amount is not stored; it is calculated.
export function saveEmergencyTarget(hid,user,{mode='months',months=3,amount=0}){
  const fixed=mode==='fixed';
  const m=Math.min(6,Math.max(1,Math.round(+months||3)));
  const a=fixed?money(amount):null;
  if(fixed&&!(a>0))return Promise.reject(new Error('Enter the fixed emergency target'));
  return runTransaction(db,async tx=>{
    tx.set(R(hid,'funds','savings'),{emergency:{mode:fixed?'fixed':'months',months:m,amount:a}},{merge:true});
    log(tx,hid,user,{entity:'fund',entityId:'savings',action:'emergency-target',
      detail:fixed?`Emergency target set to a fixed ${fmt(a)}`:`Emergency target set to ${m} month${m===1?'':'s'} of living costs`});
  });
}
