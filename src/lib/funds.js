// Phase 2 pure logic (no Firestore): fund ledgers, contributions, accounts, refunds, splits, partial payments.
export const FUND_IDS=['savings','housing','bike'];
export const FUNDED='funded'; // pseudo category for expenses paid from a fund (F-72: no monthly plan line)
export const BUCKETS=[{id:'s-emg',name:'Emergency & medical reserve'},{id:'s-ann',name:'Annual & irregular expenses'},{id:'s-gen',name:'General'}];
export const ACCOUNT_KINDS=[['cash','Cash in hand'],['bank','Bank account'],['savings','Savings account']];
export const DRAW_TAGS=['Medical','Emergency'];
// F-69 default order for emergency and medical draws: Savings (reserve, then General), Bike, Housing. Editable in the UI.
export const DRAW_ORDER=[{fundId:'savings',bucket:'s-emg'},{fundId:'savings',bucket:'s-gen'},{fundId:'bike',bucket:null},{fundId:'housing',bucket:null}];

export const contributionId=(pid,fid)=>`contrib-${pid}-${fid}`;
export const contribExpenseId=(pid,fid)=>`cx-${pid}-${fid}`;
export const drawExpenseId=id=>`draw-${id}`;
export const isFundLinked=x=>!!(x&&(x.fundId||x.contribution||x.opening||x.debtPayment||x.reserve||x.billKey));

// F-176: the one place a fund balance can change. Throws instead of going below zero (total or bucket).
export function post(fund,{amount,bucket}){
  const f={balance:fund?.balance||0,buckets:{...(fund?.buckets||{})}};
  if(!Number.isFinite(amount)||amount===0)throw new Error('Amount must not be zero');
  const nb=f.balance+amount;if(nb<0)throw new Error('Not enough in this fund');
  if(bucket){const bb=(f.buckets[bucket]||0)+amount;if(bb<0)throw new Error('Not enough in that part of the fund');f.buckets[bucket]=bb;}
  f.balance=nb;return f;
}
// F-61: ledger with running balance, oldest first. `verify` compares the ledger with the stored balance (cached summary check, F-176).
export function runningLedger(entries){
  let bal=0;return [...entries].sort((a,b)=>(a.seq??0)-(b.seq??0)||String(a.date).localeCompare(String(b.date))).map(e=>({...e,running:bal+=e.amount}));
}
export function verifyFund(fund,entries){
  const ledger=entries.reduce((s,e)=>s+e.amount,0),stored=fund?.balance||0;
  const bk={};for(const e of entries)if(e.bucket)bk[e.bucket]=(bk[e.bucket]||0)+e.amount;
  const sb=fund?.buckets||{},drift=[...new Set([...Object.keys(bk),...Object.keys(sb)])].filter(k=>(bk[k]||0)!==(sb[k]||0));
  return {ok:ledger===stored&&!drift.length,ledger,stored,drift};
}
// F-64 (before an estimate exists): balance and average monthly contribution.
export function avgContribution(entries){
  const c=entries.filter(e=>e.type==='contribution'||(e.type==='reversal'&&e.of==='contribution'));
  const months=new Set(c.map(e=>String(e.date).slice(0,7)));
  return months.size?Math.round(c.reduce((s,e)=>s+e.amount,0)/months.size):0;
}
// F-76: one contribution per fund per period; Pending until marked Transferred.
export function contributionRows(cats,contribs,pid,committed={}){
  const byId=Object.fromEntries(contribs.filter(c=>c.periodId===pid).map(c=>[c.fundId,c]));
  return cats.filter(c=>c.type==='fund'&&!c.archived).map(c=>{
    const k=byId[c.id],transferred=k?.status==='transferred',planned=Math.max(0,c.planned-(committed[c.id]||0));
    return {fundId:c.id,name:c.name,planned,status:transferred?'transferred':'pending',amount:transferred?k.amount:planned,contribution:k||null};
  });
}
export const pendingTotal=rows=>rows.filter(r=>r.status==='pending').reduce((s,r)=>s+r.planned,0);
// F-69/F-70: first fund in the order that can cover the draw. Returns null when none can.
export function suggestDraw(funds,amount,order=DRAW_ORDER){
  for(const o of order){const f=funds[o.fundId];if(!f)continue;const ok=(f.balance||0)>=amount&&(!o.bucket||(f.buckets?.[o.bucket]||0)>=amount);if(ok)return o;}
  return null;
}
// F-177: accounts, fund allocations and free cash shown separately; warn when allocated money exceeds tracked money unless explained.
export function position(accounts,funds,note=''){
  const tracked=accounts.filter(a=>!a.archived).reduce((s,a)=>s+(a.balance||0),0),allocated=Object.values(funds).reduce((s,f)=>s+(f?.balance||0),0);
  const has=accounts.some(a=>!a.archived);
  return {tracked,allocated,free:tracked-allocated,warn:has&&allocated>tracked&&!String(note).trim(),over:Math.max(0,allocated-tracked)};
}
export const reconcileDiff=(calculated,real)=>real-calculated; // F-133
// F-172: refunds are linked to the original, capped at what is left, and never income.
export function refundCheck(exp,amount){
  if(!exp||exp.deleted)throw new Error('This expense was deleted');
  if(isFundLinked(exp)&&!exp.fundId)throw new Error('Contributions and opening entries cannot be refunded; reverse them instead');
  const left=exp.amount-(exp.refunded||0)-(exp.repaid||0); // F-71: money already paid back into the fund cannot be refunded again
  if(!Number.isInteger(amount)||amount<=0)throw new Error('Enter a refund amount');
  if(amount>left)throw new Error(`Only ${left} is left to refund`);
  return {refunded:(exp.refunded||0)+amount,left:left-amount,full:left-amount===0};
}
// F-71: a draw can be paid back into the fund it came from, in part or in full, as often as needed.
// A repayment is one ledger entry plus a `repaid` total on the draw. It is never income and never spending.
export const repaymentLedgerId=id=>`rp-${id}`;
export const drawLeft=exp=>Math.max(0,exp.amount-(exp.refunded||0)-(exp.repaid||0));
export function repayCheck(exp,amount){
  if(!exp||exp.deleted)throw new Error('This draw was reversed');
  if(!exp.fundId||exp.categoryId!==FUNDED)throw new Error('Only a draw from a fund can be repaid');
  if(exp.materialId||exp.sinkingId||exp.leaseId||exp.setStatus)throw new Error('This draw paid for a purchase, lease or sinking item. Reverse it instead of repaying it');
  const left=drawLeft(exp);
  if(!Number.isInteger(amount)||amount<=0)throw new Error('Enter a repayment amount');
  if(amount>left)throw new Error(`Only ${left} is still to repay`);
  return {repaid:(exp.repaid||0)+amount,left:left-amount,full:left-amount===0};
}
// Draws still to repay, worked out from a fund's ledger entries, newest first. Reversed draws are skipped;
// refunds count as paid back. Draws saved before F-71 have no `toRepay` flag, so they stay tracked.
export function drawRows(entries){
  const list=entries||[];
  const reversed=new Set(list.filter(e=>e.type==='reversal'&&e.of==='withdrawal').map(e=>e.reverses));
  return list.filter(e=>e.type==='withdrawal'&&e.expenseId&&!reversed.has(e.id)).map(w=>{
    const back=list.filter(r=>r.expenseId===w.expenseId&&(r.type==='repayment'||r.type==='refund')).reduce((s,r)=>s+r.amount,0);
    return {...w,drawn:-w.amount,left:Math.max(0,-w.amount-back),toRepay:w.toRepay!==false};
  }).filter(w=>w.left>0).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}
export const drawsToRepay=entries=>drawRows(entries).filter(w=>w.toRepay);
export const drawsNotToRepay=entries=>drawRows(entries).filter(w=>!w.toRepay);
// Split payment: the lines must add up to the total exactly.
export function splitCheck(total,lines){
  const sum=lines.reduce((s,l)=>s+(l.amount||0),0);
  if(!(total>0))return {ok:false,diff:total,msg:'Enter the total'};
  if(lines.length<2)return {ok:false,diff:total-sum,msg:'Add at least two lines'};
  if(lines.some(l=>!(l.amount>0)||!l.categoryId))return {ok:false,diff:total-sum,msg:'Every line needs a category and an amount'};
  return sum===total?{ok:true,diff:0,msg:''}:{ok:false,diff:total-sum,msg:sum<total?`${total-sum} still to place`:`Lines exceed the total by ${sum-total}`};
}
// F-175: outstanding falls by exactly what was paid; history is kept. Used by bills and debts (Phase 3 screens).
export function applyPayment(ob,amount,date){
  const paid=ob.paid||0,out=ob.original-paid;
  if(!Number.isInteger(amount)||amount<=0)throw new Error('Enter a payment amount');
  if(amount>out)throw new Error(`Only ${out} is outstanding`);
  return {...ob,paid:paid+amount,outstanding:out-amount,history:[...(ob.history||[]),{amount,date}]};
}
