import React,{useState} from 'react';
import {saveAccount,moveMoney,reconcile,saveAllocNote} from '../data2';
import {fmt} from '../lib/money';
import {ACCOUNT_KINDS,position,reconcileDiff} from '../lib/funds';
import {Sheet,whole,digits,saveError} from './ui';
const online=()=>navigator.onLine;
const run=async(p,done)=>{if(!online()){alert('This needs a connection.');return;}try{await p;done&&done();}catch(e){saveError(e);}};

// F-131 accounts, F-133 reconciliation, F-134 transfers, F-177 balances, fund allocations and free cash shown separately.
export default function Accounts({hid,user,today,H,accounts,funds,recs}){
  const [sheet,setSheet]=useState(null);
  const live=accounts.filter(a=>!a.archived),pos=position(accounts,funds,H.allocNote||'');
  return <>
    <div className="card"><div className="row"><span>Money in tracked accounts</span><b>{fmt(pos.tracked)}</b></div>
      <div className="row"><span>Allocated to funds</span><b>{fmt(pos.allocated)}</b></div>
      <div className="row"><span>Free cash</span><b style={{color:pos.free<0?'var(--over)':undefined}}>{fmt(pos.free)}</b></div>
      {pos.warn&&<div className="warnbox overbox" role="alert">Funds hold {fmt(pos.over)} more than your tracked accounts. Check the balances, or record why.
        <button className="ghost sm" onClick={()=>{const n=prompt('Why do funds exceed tracked money? (for example cash kept at home)');if(n)run(saveAllocNote(hid,user,n));}}>Record why</button></div>}
      {H.allocNote&&<p className="mu">Recorded: {H.allocNote} <button className="ghost sm" onClick={()=>run(saveAllocNote(hid,user,''))}>Clear</button></p>}
      {live.length===0&&<p className="mu">Accounts are optional. Add cash in hand and each bank or savings account to see free cash.</p>}</div>
    {live.map(a=><div key={a.id} className="card"><div className="row"><h2>{a.name}</h2><b>{fmt(a.balance||0)}</b></div>
      <div className="mu">{ACCOUNT_KINDS.find(k=>k[0]===a.kind)?.[1]||a.kind} · opened with {fmt(a.opening||0)}</div>
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}><button className="sm" onClick={()=>setSheet({t:'rec',a})}>Reconcile</button><button className="ghost sm" onClick={()=>setSheet({t:'acc',a})}>Edit</button></div></div>)}
    <button onClick={()=>setSheet({t:'acc'})}>+ Add account</button>{' '}
    {live.length>1&&<button className="ghost" style={{marginTop:8}} onClick={()=>setSheet({t:'move'})}>Move money between accounts</button>}
    {recs.length>0&&<><h2 style={{marginTop:16}}>Reconciliations</h2>{recs.slice(0,10).map(r=><div key={r.id} className="card"><div className="row"><b>{r.accountName}</b><span className="mu">{r.date}</span></div>
      <div className="mu">Real {fmt(r.real)} · calculated {fmt(r.calculated)} · difference {r.diff>=0?'+':'−'}{fmt(Math.abs(r.diff))}{r.adjusted?' · adjusted':''}{r.reason?` · ${r.reason}`:''}</div></div>)}</>}
    {sheet?.t==='acc'&&<AccSheet a={sheet.a} onClose={()=>setSheet(null)} onSave={v=>run(saveAccount(hid,user,sheet.a,v),()=>setSheet(null))}/>}
    {sheet?.t==='move'&&<Move accounts={live} today={today} onClose={()=>setSheet(null)} onSave={v=>run(moveMoney(hid,user,v),()=>setSheet(null))}/>}
    {sheet?.t==='rec'&&<Rec a={sheet.a} today={today} onClose={()=>setSheet(null)} onSave={v=>run(reconcile(hid,user,sheet.a.id,v),()=>setSheet(null))}/>}
  </>;
}
function AccSheet({a,onSave,onClose}){
  const [n,setN]=useState(a?.name||''),[k,setK]=useState(a?.kind||'bank'),[o,setO]=useState(String(a?.opening??'')),[ar,setAr]=useState(!!a?.archived);
  return <Sheet title={a?'Edit account':'Add account'} onClose={onClose}>
    <input placeholder="Name (for example Cash in hand)" value={n} onChange={e=>setN(e.target.value)}/>
    <select aria-label="Kind" value={k} onChange={e=>setK(e.target.value)}>{ACCOUNT_KINDS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
    <label className="mu">Opening balance (Rs.)<input inputMode="numeric" value={o} onChange={e=>setO(digits(e.target.value))}/></label>
    {a&&<label className="mu"><input type="checkbox" style={{width:'auto',minHeight:0}} checked={ar} onChange={e=>setAr(e.target.checked)}/> Archived</label>}
    <button disabled={!n.trim()||o===''} onClick={()=>onSave({name:n.trim(),kind:k,opening:whole(o),archived:ar})}>Save</button></Sheet>;
}
function Move({accounts,today,onSave,onClose}){
  const [f,setF]=useState(''),[t,setT]=useState(''),[a,setA]=useState(''),[d,setD]=useState(today),[nt,setNt]=useState('');
  const src=accounts.find(x=>x.id===f),short=src&&whole(a)>(src.balance||0);
  const Sel=({v,set,ph})=><select value={v} onChange={e=>set(e.target.value)} aria-label={ph}><option value="">{ph}</option>{accounts.map(x=><option key={x.id} value={x.id}>{x.name} ({fmt(x.balance||0)})</option>)}</select>;
  return <Sheet title="Move money between accounts" onClose={onClose}>
    <Sel v={f} set={setF} ph="From"/><Sel v={t} set={setT} ph="To"/>
    <input inputMode="numeric" placeholder="Amount (Rs.)" value={a} onChange={e=>setA(digits(e.target.value))}/>
    <input type="date" aria-label="Date" value={d} onChange={e=>setD(e.target.value)}/><input placeholder="Note (optional)" value={nt} onChange={e=>setNt(e.target.value)}/>
    {short&&<div className="warnbox overbox" role="alert">{src.name} only has {fmt(src.balance||0)}.</div>}
    <button disabled={!f||!t||f===t||!(+a>0)||short} onClick={()=>onSave({from:f,to:t,amount:whole(a),date:d,note:nt})}>Move</button></Sheet>;
}
function Rec({a,today,onSave,onClose}){
  const [r,setR]=useState(''),[adj,setAdj]=useState(true),[why,setWhy]=useState('');
  const diff=r===''?null:reconcileDiff(a.balance||0,whole(r));
  return <Sheet title={`Reconcile ${a.name}`} onClose={onClose}>
    <div className="row"><span>Calculated balance</span><b>{fmt(a.balance||0)}</b></div>
    <input inputMode="numeric" placeholder="Real balance (Rs.)" value={r} onChange={e=>setR(digits(e.target.value))}/>
    {diff!==null&&<p className={diff===0?'':'warnbox'} style={diff===0?{color:'var(--ok)'}:{}}>{diff===0?'Matches.':`Difference ${diff>0?'+':'−'}${fmt(Math.abs(diff))}`}</p>}
    {diff!==null&&diff!==0&&<><label className="mu"><input type="checkbox" style={{width:'auto',minHeight:0}} checked={adj} onChange={e=>setAdj(e.target.checked)}/> Add an adjustment so the balance matches</label>
      {adj&&<input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>}</>}
    <button disabled={diff===null||(diff!==0&&adj&&!why.trim())} onClick={()=>onSave({real:whole(r),adjust:adj,reason:why.trim(),date:today})}>Save reconciliation</button></Sheet>;
}
