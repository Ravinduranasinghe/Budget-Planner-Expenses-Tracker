// Phase 4e data operations: close, reopen, restate, leftover assignment and the start-day change.
// Period documents and the history collection already allow member writes, so no rules deploy is needed.
import {doc,collection,runTransaction,serverTimestamp,increment,getDocs} from 'firebase/firestore';
import {db} from './firebase';
import {post,BUCKETS} from './lib/funds';
import {periodFor} from './lib/period';
import {fmt} from './lib/money';
import {isClosed,compareClose,periodTotals,planMap} from './phase4/periods';

const R=(hid,...p)=>doc(db,'households',hid,...p);
const log=(tx,hid,user,e)=>tx.set(doc(collection(db,'households',hid,'history')),{by:user.uid,at:serverTimestamp(),...e});
const read=async(tx,ref)=>{const s=await tx.get(ref);return s.exists()?s.data():null;};
const clean=v=>String(v||'').trim();
const money=v=>Math.round(+v||0);
const who=u=>({by:u.uid,byName:u.displayName||''});
// The web SDK cannot run queries inside a transaction, so the read-only snapshot is loaded first.
// Closing is idempotent and the period document is re-read in the transaction before anything is written.
async function snapshots(hid,pid){
  const [s,c]=await Promise.all([
    getDocs(collection(db,'households',hid,'periods',pid,'summaries')),
    getDocs(collection(db,'households',hid,'categories')),
  ]);
  return {
    sums:Object.fromEntries(s.docs.map(d=>[d.id,d.data().used||0])),
    categories:c.docs.map(d=>({id:d.id,...d.data()})),
  };
}
const planTotals=period=>Object.fromEntries(Object.entries(planMap(period)).map(([id,v])=>[id,money(v?.planned)]));

// F-178/F-210: close stores a snapshot so later corrections can be detected and marked restated.
export async function closePeriod(hid,user,pid,{note=''}={}){
  const {sums,categories}=await snapshots(hid,pid);
  return runTransaction(db,async tx=>{
    const period=await read(tx,R(hid,'periods',pid));
    if(!period)throw new Error('That period no longer exists');
    if(isClosed(period))throw new Error('This period is already closed. Reopen it before closing again.');
    const totals=periodTotals({period,cats:categories,sums});
    const version=(period.closeVersion||0)+1;
    const close={
      sums,plan:planTotals(period),used:totals.used,planned:totals.planned,
      spendingUsed:totals.spendingUsed,spendingPlanned:totals.spendingPlanned,
      leftover:totals.leftover,overspend:totals.overspend,netLeftover:totals.netLeftover,
      note:clean(note),version,
    };
    tx.set(R(hid,'periods',pid),{
      status:'closed',closedAt:serverTimestamp(),closedBy:user.uid,closedByName:user.displayName||'',
      reopenedAt:null,reopenedBy:null,close,closeVersion:version,restatementKey:null,
    },{merge:true});
    log(tx,hid,user,{entity:'period',entityId:pid,action:'close',detail:`Closed ${period.label||pid}: spent ${fmt(totals.used)}, net leftover ${fmt(totals.netLeftover)}${clean(note)?` — ${clean(note)}`:''}`});
    return {version,close};
  });
}
// F-178: reopening is logged and keeps the close snapshot for the restatement comparison.
export function reopenPeriod(hid,user,pid,{reason}={}){
  const why=clean(reason);
  if(!why)return Promise.reject(new Error('A reason is required to reopen a period'));
  return runTransaction(db,async tx=>{
    const period=await read(tx,R(hid,'periods',pid));
    if(!period)throw new Error('That period no longer exists');
    if(!isClosed(period))throw new Error('This period is already open');
    const entry={by:user.uid,byName:user.displayName||'',at:new Date().toISOString(),reason:why};
    tx.set(R(hid,'periods',pid),{
      status:'open',reopenedAt:serverTimestamp(),reopenedBy:user.uid,reopenedByName:user.displayName||'',
      reopenLog:[...(period.reopenLog||[]),entry],
    },{merge:true});
    log(tx,hid,user,{entity:'period',entityId:pid,action:'reopen',detail:`Reopened ${period.label||pid}`,reason:why});
    return entry;
  });
}
// F-178: a correction after close is logged once per distinct change and marks the period restated.
export async function markPeriodRestated(hid,user,pid,{reason='Corrections after close'}={}){
  const why=clean(reason)||'Corrections after close';
  const {sums,categories}=await snapshots(hid,pid);
  return runTransaction(db,async tx=>{
    const period=await read(tx,R(hid,'periods',pid));
    if(!period)throw new Error('That period no longer exists');
    if(!period.close)return {changed:false,status:period.status||'open',changes:[]};
    const cmp=compareClose(period.close,{plan:planMap(period),sums});
    if(!cmp.changed)return {changed:false,status:period.status||'closed',changes:[]};
    const names=new Map(categories.map(c=>[c.id,c.name]));
    const changes=cmp.changes.map(c=>({...c,name:names.get(c.id)||c.id}));
    const key=changes.map(c=>`${c.id}:${c.was.used}>${c.now.used}:${c.was.planned}>${c.now.planned}`).join('|');
    if(period.status==='restated'&&period.restatementKey===key)return {changed:false,status:'restated',changes};
    tx.set(R(hid,'periods',pid),{
      status:'restated',restatedAt:serverTimestamp(),restatedBy:user.uid,restatedByName:user.displayName||'',
      restatementKey:key,restatements:[...(period.restatements||[]),{at:new Date().toISOString(),by:user.uid,byName:user.displayName||'',reason:why,changes}],
    },{merge:true});
    log(tx,hid,user,{entity:'period',entityId:pid,action:'restate',detail:`Marked ${period.label||pid} restated: ${changes.map(c=>c.name).join(', ')}`,reason:why});
    return {changed:true,status:'restated',changes};
  });
}
// The recent period list for the Month close screen. One collection read; period documents are few.
export async function loadPeriods(hid,limit=24){
  const s=await getDocs(collection(db,'households',hid,'periods'));
  return s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(b.id).localeCompare(String(a.id))).slice(0,limit);
}
// F-21/Addendum D: assign close leftovers only after the user confirms the money is really available.
// No budget expense is created: the fund ledger records the transfer and the period keeps the audit trail.
export function recordLeftoverTransfer(hid,user,{pid,fid,bucket=null,amount,date,fromAccountId=null,reason='Leftovers assigned at month close'}){
  const n=money(amount),why=clean(reason)||'Leftovers assigned at month close';
  if(!(n>0))return Promise.reject(new Error('Enter the amount to move'));
  if(!date)return Promise.reject(new Error('Choose the transfer date'));
  if(!fid)return Promise.reject(new Error('Choose a fund'));
  const b=bucket||null;
  if(b&&!BUCKETS.some(x=>x.id===b))return Promise.reject(new Error('Choose a part of Savings'));
  return runTransaction(db,async tx=>{
    const [period,fund]=await Promise.all([read(tx,R(hid,'periods',pid)),read(tx,R(hid,'funds',fid))]);
    if(!period)throw new Error('That period no longer exists');
    if(!isClosed(period))throw new Error('Close the period before assigning its leftovers');
    if(!period.close)throw new Error('Close this period again so the app can record its leftovers');
    const moved=(period.leftoverTransfers||[]).reduce((s,x)=>s+money(x.amount),0);
    const left=Math.max(0,money(period.close.netLeftover)-moved);
    if(n>left)throw new Error(`Only ${fmt(left)} of the close leftover is still unassigned`);
    const id=`left-${pid}-${crypto.randomUUID().slice(0,8)}`,seq=(fund?.n||0)+1;
    const f=post(fund||{},{amount:n,bucket:b});
    tx.set(R(hid,'funds',fid),{balance:f.balance,buckets:f.buckets,n:seq},{merge:true});
    tx.set(R(hid,'funds',fid,'ledger',id),{
      type:'contribution',amount:n,bucket:b,date,reason:`Leftovers from ${pid}`,seq,balanceAfter:f.balance,
      ...who(user),at:serverTimestamp(),leftover:true,periodId:pid,
    });
    const from=fromAccountId||null,to=fund?.accountId||null;
    // Choosing no source account means the money is already sitting in the fund's account, so no account moves.
    if(from&&from!==to)tx.set(R(hid,'accounts',from),{balance:increment(-n)},{merge:true});
    if(from&&to&&to!==from)tx.set(R(hid,'accounts',to),{balance:increment(n)},{merge:true});
    const entry={id,amount:n,fid,bucket:b,date,fromAccountId:from,at:new Date().toISOString(),...who(user)};
    tx.set(R(hid,'periods',pid),{leftoverTransfers:[...(period.leftoverTransfers||[]),entry],leftoverMoved:moved+n},{merge:true});
    log(tx,hid,user,{entity:'period',entityId:pid,action:'leftover',detail:`Assigned ${fmt(n)} of ${pid} leftovers to ${fid}${b?` (${BUCKETS.find(x=>x.id===b)?.name||b})`:''}`,reason:why});
    return {id,balance:f.balance,leftoverLeft:left-n};
  });
}
// F-102: changing the start day is allowed only after closing the latest period, and only to a day
// whose next period starts after the closed period's end, so stored periods never overlap.
export function changePeriodStartDay(hid,user,pid,day,today){
  const d=Math.round(+day||0);
  if(d<1||d>28)return Promise.reject(new Error('Choose a start day from 1 to 28'));
  return runTransaction(db,async tx=>{
    const [period,h]=await Promise.all([read(tx,R(hid,'periods',pid)),read(tx,R(hid))]);
    if(!period)throw new Error('That period no longer exists');
    if(!isClosed(period))throw new Error('Close the latest period before changing the start day');
    if(h?.lastPeriod&&h.lastPeriod!==pid)throw new Error('Close the latest period before changing the start day');
    if(periodFor(today,d).start<=period.end)throw new Error(`Day ${d} would overlap ${period.start} to ${period.end}. Choose a day whose period starts after ${period.end}.`);
    tx.set(R(hid),{startDay:d},{merge:true});
    log(tx,hid,user,{entity:'settings',entityId:'startDay',action:'edit',detail:`Period start day changed to ${d} after closing ${period.label||pid}`});
    return d;
  });
}
