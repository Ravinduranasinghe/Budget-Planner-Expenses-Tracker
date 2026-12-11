import React,{useState} from 'react';
import {setFundOpening,adjustFund,transferContribution,revertContribution,drawFromFund,repayDraw,mapFundAccount,loadFundLedgers,repairFund} from '../data2';
import {saveGoalEstimate,savePriceQuote,saveEmergencyTarget} from '../data5';
import {saveHousingPhase,removeHousingPhase,addMaterialPurchase,removeMaterialPurchase,saveSinkingItem,allocateSinking,paySinkingItem} from '../data6';
import {fmt} from '../lib/money';
import {BUCKETS,DRAW_TAGS,FUND_IDS,contributionRows,pendingTotal,runningLedger,avgContribution,suggestDraw,verifyFund,drawsToRepay} from '../lib/funds';
import Bike,{HousingStatus} from './Bike';
import {GoalPanel,EmergencyPanel} from './Goals';
import {HousingPhases} from './Housing';
import {SinkingPanel} from './Sinking';
import {leaseDue} from '../lib/bike';
import {Sheet,fire,whole,digits} from './ui';
import {reportFailure,isWriteFailure} from '../lib/sync';
const bn=id=>BUCKETS.find(b=>b.id===id)?.name||id;
const TYPE={opening:'Opening',contribution:'Contribution',withdrawal:'Draw',adjustment:'Adjustment',reversal:'Reversal',refund:'Refund',repayment:'Repayment'};
const online=()=>navigator.onLine;
const run=async(p,done)=>{if(!online()){alert('This needs a connection.');return;}try{await p;done&&done();}catch(e){
  if(isWriteFailure(e))reportFailure(globalThis.crypto?.randomUUID?.()||`fund-${Date.now()}`,e);
  alert(e.message);
}};

// F-60/F-61 fund balance and ledger, F-62 savings buckets, F-69/F-70 draws, F-76 contributions (Pending until Transferred), F-132 account mapping.
export default function Funds({hid,user,startDay,today,period,cats,funds,contribs,ledgers,accounts,methods,debts=[]}){
  const [sheet,setSheet]=useState(null),[chk,setChk]=useState(null);
  const rows=contributionRows(cats,contribs,period.id,{bike:leaseDue(debts)}).filter(r=>FUND_IDS.includes(r.fundId)),pend=pendingTotal(rows);
  const acc=accounts.filter(a=>!a.archived);
  const check=async()=>{if(!online())return alert('This needs a connection.');setChk({busy:true});try{const L=await loadFundLedgers(hid,FUND_IDS);setChk({res:FUND_IDS.map(id=>({id,...verifyFund(L[id].fund,L[id].entries),entries:L[id].entries}))});}catch(e){setChk({err:e.message});}};
  return <>
    {pend>0&&<div className="warnbox">Pending contributions this period: {fmt(pend)}. Only Transferred contributions count as used and add to the fund.</div>}
    {rows.map(r=>{const f=funds[r.fundId]||{},led=runningLedger(ledgers[r.fundId]||[]),saving=r.fundId==='savings',avg=avgContribution(led),owed=drawsToRepay(led);
      return <div key={r.fundId} className="card">
        <div className="row"><h2>{r.name}</h2><b>{fmt(f.balance||0)}</b></div>
        {saving&&<div className="sub">{BUCKETS.map(b=><div key={b.id} className="row mu"><span>{b.name}</span><span>{fmt(f.buckets?.[b.id]||0)}</span></div>)}</div>}
        <div className="mu">Average monthly contribution {fmt(avg)} · Held in {acc.find(a=>a.id===f.accountId)?.name||'no account'}{f.openingSet?'':' · opening balance not entered'}</div>
        {saving&&<EmergencyPanel fund={f} cats={cats} entries={ledgers.savings||[]} today={today} onSaveTarget={v=>run(()=>saveEmergencyTarget(hid,user,v))}/>}
        {saving&&<SinkingPanel fund={f} today={today} methods={methods} onSaveItem={v=>run(()=>saveSinkingItem(hid,user,v))}
          onAllocate={(id,v)=>run(()=>allocateSinking(hid,user,id,v))} onPay={(id,v)=>run(()=>paySinkingItem(hid,user,startDay,id,v))}/>}
        {(r.fundId==='bike'||r.fundId==='housing')&&<GoalPanel fid={r.fundId} name={r.name} fund={f} monthly={r.planned} entries={ledgers[r.fundId]||[]} today={today}
          onSaveEstimate={v=>run(()=>saveGoalEstimate(hid,user,r.fundId,v))} onSaveQuote={v=>run(()=>savePriceQuote(hid,user,r.fundId,v))}/>}
        {r.fundId==='housing'&&<HousingPhases fund={f} today={today} methods={methods}
          onSavePhase={v=>run(()=>saveHousingPhase(hid,user,v))}
          onRemovePhase={id=>confirm('Remove this empty phase?')&&run(()=>removeHousingPhase(hid,user,id))}
          onAddPurchase={v=>run(()=>addMaterialPurchase(hid,user,startDay,v))}
          onRemovePurchase={id=>confirm('Undo this purchase? The Housing fund is credited back and the linked expense is reversed.')&&run(()=>removeMaterialPurchase(hid,user,id))}/>}
        {r.fundId==='bike'&&<Bike hid={hid} user={user} startDay={startDay} today={today} fund={f} monthly={cats.find(c=>c.id==='bike')?.planned||0} methods={methods}/>}
        {r.fundId==='bike'&&leaseDue(debts)>0&&<p className="mu">{fmt(leaseDue(debts))} of the Bike line goes to the lease instalment; pay it under More › Debts.</p>}
        {r.fundId==='housing'&&<HousingStatus hid={hid} user={user} fund={f}/>}
        <div className="row" style={{marginTop:6}}><span>This period: {r.status==='transferred'?`Transferred ${fmt(r.amount)}`:`Pending ${fmt(r.planned)}`}</span>
          {r.status==='transferred'?<button className="ghost sm" onClick={()=>{const why=prompt('Why undo this transfer? (a reversing entry is added)');if(why)run(revertContribution(hid,user,r.contribution,why));}}>Undo transfer</button>
            :<button className="sm" onClick={()=>setSheet({t:'contrib',r})}>Mark transferred</button>}</div>
        <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}>
          <button className="ghost sm" onClick={()=>setSheet({t:'draw',fid:r.fundId})}>Draw</button>
          {!f.openingSet&&<button className="ghost sm" onClick={()=>setSheet({t:'open',r})}>Opening balance</button>}
          <button className="ghost sm" onClick={()=>setSheet({t:'adj',r})}>Adjust</button>
          {acc.length>0&&<select aria-label={`Account holding ${r.name}`} style={{width:'auto',minHeight:36}} value={f.accountId||''} onChange={e=>run(mapFundAccount(hid,user,r.fundId,e.target.value))}><option value="">Held in…</option>{acc.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}</div>
        {owed.length>0&&<div className="sub"><div className="mu">Drawn and not yet repaid <span className="badge">to repay</span></div>{owed.map(w=><div key={w.id} className="row mu"><span>{w.date} · {w.reason||'Draw'} · {fmt(w.left)} of {fmt(w.drawn)} left</span><button className="ghost sm" onClick={()=>setSheet({t:'repay',fid:r.fundId,w})}>Repay</button></div>)}</div>}
        <details><summary className="mu">Ledger ({led.length})</summary>
          {led.length===0&&<p className="mu">No entries yet.</p>}
          {[...led].reverse().slice(0,30).map(e=><div key={e.id} className="row mu" style={{padding:'3px 0'}}><span>{e.date} · {TYPE[e.type]||e.type}{e.toRepay?' - to repay':''}{e.bucket?` · ${bn(e.bucket)}`:''}{e.reason?` · ${e.reason}`:''}</span><span>{e.amount>0?'+':'−'}{fmt(Math.abs(e.amount))} → {fmt(e.running)}</span></div>)}</details>
      </div>;})}
    <button className="ghost" onClick={check} disabled={chk?.busy}>{chk?.busy?'Checking…':'Check fund balances against the ledger'}</button>
    {chk?.err&&<p className="warnbox overbox">{chk.err}</p>}
    {chk?.res&&chk.res.map(r=><div key={r.id} className={`warnbox ${r.ok?'':'overbox'}`} style={r.ok?{borderColor:'var(--ok)',color:'var(--ok)'}:{}}>
      {r.id}: {r.ok?'matches the ledger':`stored ${fmt(r.stored)}, ledger ${fmt(r.ledger)}`} {!r.ok&&<button className="ghost sm" onClick={()=>run(repairFund(hid,user,r.id,r.entries),()=>setChk(null))}>Fix from ledger</button>}</div>)}
    {sheet?.t==='contrib'&&<Contrib r={sheet.r} f={funds[sheet.r.fundId]||{}} acc={acc} today={today} onClose={()=>setSheet(null)} onSave={v=>run(transferContribution(hid,user,{pid:period.id,fid:sheet.r.fundId,name:sheet.r.name,...v}),()=>setSheet(null))}/>}
    {sheet?.t==='draw'&&<Draw fid={sheet.fid} funds={funds} cats={cats} acc={acc} methods={methods} today={today} onClose={()=>setSheet(null)} onSave={v=>run(drawFromFund(hid,user,startDay,{id:crypto.randomUUID(),...v}),()=>setSheet(null))}/>}
    {sheet?.t==='open'&&<Opening r={sheet.r} acc={acc} today={today} onClose={()=>setSheet(null)} onSave={v=>run(setFundOpening(hid,user,sheet.r.fundId,v),()=>setSheet(null))}/>}
    {sheet?.t==='adj'&&<Adjust r={sheet.r} today={today} onClose={()=>setSheet(null)} onSave={v=>run(adjustFund(hid,user,sheet.r.fundId,v),()=>setSheet(null))}/>}
    {sheet?.t==='repay'&&<Repay w={sheet.w} acc={acc} today={today} onClose={()=>setSheet(null)} onSave={v=>run(repayDraw(hid,user,sheet.fid,sheet.w.expenseId,v),()=>setSheet(null))}/>}
  </>;
}
const BucketPick=({v,set})=><select aria-label="Part of Savings" value={v} onChange={e=>set(e.target.value)}>{BUCKETS.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>;
function Contrib({r,f,acc,today,onSave,onClose}){
  const [a,setA]=useState(String(r.planned)),[b,setB]=useState('s-gen'),[from,setFrom]=useState(''),[d,setD]=useState(today);
  return <Sheet title={`${r.name}: mark transferred`} onClose={onClose}>
    <label className="mu">Amount actually transferred (Rs.)<input inputMode="numeric" value={a} onChange={e=>setA(digits(e.target.value))}/></label>
    {r.fundId==='savings'&&<BucketPick v={b} set={setB}/>}
    {acc.length>0&&<select aria-label="Paid from account" value={from} onChange={e=>setFrom(e.target.value)}><option value="">Paid from (optional)</option>{acc.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    <input type="date" aria-label="Date" value={d} onChange={e=>setD(e.target.value)}/>
    <button disabled={!(+a>0)||!d} onClick={()=>onSave({amount:whole(a),bucket:r.fundId==='savings'?b:null,fromAccountId:from||null,date:d})}>Mark transferred</button></Sheet>;
}
function Draw({fid,funds,cats,acc,methods,today,onSave,onClose}){
  const [f,setF]=useState(fid),[b,setB]=useState(fid==='savings'?'s-emg':''),[a,setA]=useState(''),[why,setWhy]=useState(''),[tag,setTag]=useState('Medical'),[m,setM]=useState(methods[0]),[d,setD]=useState(today),[repay,setRepay]=useState(true);
  const n=whole(a),fund=funds[f]||{},short=n>0&&((fund.balance||0)<n||(f==='savings'&&b&&(fund.buckets?.[b]||0)<n)),sug=n>0&&short?suggestDraw(funds,n):null;
  const name=id=>cats.find(c=>c.id===id)?.name||id;
  return <Sheet title="Draw from a fund" onClose={onClose}>
    <p className="mu">For emergency or medical costs. It lowers the fund, has no monthly plan line and the other phone is told.</p>
    <select aria-label="Fund" value={f} onChange={e=>{setF(e.target.value);setB(e.target.value==='savings'?'s-emg':'');}}>{FUND_IDS.map(id=><option key={id} value={id}>{name(id)} ({fmt(funds[id]?.balance||0)})</option>)}</select>
    {f==='savings'&&<BucketPick v={b} set={setB}/>}
    <input inputMode="numeric" placeholder="Amount (Rs.)" value={a} onChange={e=>setA(digits(e.target.value))}/>
    <div className="seg">{DRAW_TAGS.map(t=><button key={t} className={tag===t?'on':''} onClick={()=>setTag(t)}>{t}</button>)}</div>
    <input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>
    <select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>
    <input type="date" aria-label="Date" value={d} onChange={e=>setD(e.target.value)}/>
    <label className="row" style={{alignItems:'flex-start'}}><input type="checkbox" checked={repay} onChange={e=>setRepay(e.target.checked)} style={{width:'auto',minHeight:0,marginTop:3}}/>
      <span>Mark this draw <b>"to repay"</b><br/><span className="mu">It then appears under "Drawn and not yet repaid", and month close suggests paying it back from leftovers. Leave it unticked for a draw you do not intend to repay.</span></span></label>
    {short&&<div className="warnbox overbox" role="alert">Not enough in {name(f)}{f==='savings'&&b?` (${bn(b)})`:''}. {sug?`${name(sug.fundId)}${sug.bucket?` (${bn(sug.bucket)})`:''} can cover it.`:'No fund can cover this amount.'}</div>}
    <button disabled={!(n>0)||!why.trim()||short} onClick={()=>onSave({fid:f,bucket:f==='savings'?b:null,amount:n,reason:why.trim(),tag,method:m,date:d,toRepay:repay})}>Draw {n>0?fmt(n):''}</button></Sheet>;
}
// F-71: pay a draw back into the fund it came from, in part or in full.
function Repay({w,acc,today,onSave,onClose}){
  const [a,setA]=useState(String(w.left)),[from,setFrom]=useState(''),[why,setWhy]=useState(''),[d,setD]=useState(today);
  const n=whole(a),over=n>w.left;
  return <Sheet title="Repay a draw" onClose={onClose}>
    <p className="mu">Puts money back into the fund. It is not income and not spending. {fmt(w.left)} of the {fmt(w.drawn)} drawn is still to repay.</p>
    <input inputMode="numeric" aria-label="Amount repaid (Rs.)" placeholder="Amount (Rs.)" value={a} onChange={e=>setA(digits(e.target.value))}/>
    {acc.length>0&&<select aria-label="Paid from account" value={from} onChange={e=>setFrom(e.target.value)}><option value="">Paid from (optional)</option>{acc.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    <input placeholder="Note (optional)" value={why} onChange={e=>setWhy(e.target.value)}/>
    <input type="date" aria-label="Date" value={d} onChange={e=>setD(e.target.value)}/>
    {over&&<div className="warnbox overbox" role="alert">Only {fmt(w.left)} is still to repay.</div>}
    <button disabled={!(n>0)||over||!d} onClick={()=>onSave({amount:n,fromAccountId:from||null,reason:why.trim(),date:d})}>Repay {n>0&&!over?fmt(n):''}</button></Sheet>;
}
function Opening({r,acc,today,onSave,onClose}){
  const [a,setA]=useState(''),[bk,setBk]=useState({}),[ac,setAc]=useState(''),[d,setD]=useState(today);
  const sav=r.fundId==='savings',total=sav?Object.values(bk).reduce((s,v)=>s+v,0):whole(a);
  return <Sheet title={`${r.name}: opening balance`} onClose={onClose}>
    <p className="mu">What the fund already holds today. This is saved as an opening entry, never as income or spending.</p>
    {sav?BUCKETS.map(b=><label key={b.id} className="mu">{b.name}<input inputMode="numeric" value={bk[b.id]??''} onChange={e=>setBk({...bk,[b.id]:whole(digits(e.target.value))})}/></label>)
      :<input inputMode="numeric" placeholder="Current balance (Rs.)" value={a} onChange={e=>setA(digits(e.target.value))}/>}
    {acc.length>0&&<select aria-label="Account holding this fund" value={ac} onChange={e=>setAc(e.target.value)}><option value="">Held in (optional)</option>{acc.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    <input type="date" aria-label="As of" value={d} onChange={e=>setD(e.target.value)}/>
    <button onClick={()=>onSave({amount:total,buckets:sav?bk:null,accountId:ac||null,date:d})}>Save {fmt(total)}</button></Sheet>;
}
function Adjust({r,today,onSave,onClose}){
  const [a,setA]=useState(''),[neg,setNeg]=useState(false),[b,setB]=useState('s-gen'),[why,setWhy]=useState('');
  return <Sheet title={`${r.name}: adjustment`} onClose={onClose}>
    <div className="seg"><button className={!neg?'on':''} onClick={()=>setNeg(false)}>Add</button><button className={neg?'on':''} onClick={()=>setNeg(true)}>Remove</button></div>
    <input inputMode="numeric" placeholder="Amount (Rs.)" value={a} onChange={e=>setA(digits(e.target.value))}/>
    {r.fundId==='savings'&&<BucketPick v={b} set={setB}/>}
    <input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>
    <button disabled={!(+a>0)||!why.trim()} onClick={()=>onSave({amount:(neg?-1:1)*whole(a),bucket:r.fundId==='savings'?b:null,reason:why.trim(),date:today})}>Save adjustment</button></Sheet>;
}
