import React,{useState} from 'react';
import {saveBikeCheck,buyBike,leaseBike,setGoalStatus} from '../data3';
import {fmt} from '../lib/money';import {addMonths} from '../lib/dates';
import {bikeCheck,goalStatus} from '../lib/bike';
import {Sheet,whole,digits,saveError} from './ui';
const run=async(f,done)=>{if(!navigator.onLine){alert('This needs a connection.');return;}try{await f();done&&done();}catch(e){saveError(e);}};
const LABEL={collecting:'Collecting',ready:'Ready',purchased:'Purchased',leased:'Leased',building:'Building',completed:'Completed'};

export function HousingStatus({hid,user,fund}){
  return <div className="row" style={{marginTop:6}}><span>Status</span><select aria-label="Housing status" style={{width:'auto'}} value={fund.status||'collecting'} onChange={e=>run(()=>setGoalStatus(hid,user,'housing',e.target.value))}>{['collecting','building','completed'].map(s=><option key={s} value={s}>{LABEL[s]}</option>)}</select></div>;
}
// F-74: nothing is committed until Buy or Lease is chosen.
export default function Bike({hid,user,startDay,today,fund,monthly,methods}){
  const [sheet,setSheet]=useState(null);
  const q=fund.check||{},bal=fund.balance||0,r=bikeCheck(q,bal,monthly),st=goalStatus(fund,q.price||fund.estimate||0),done=st==='purchased'||st==='leased';
  const wait=m=>m===null?'the Bike line is empty':`about ${m} month${m===1?'':'s'} to go`;
  return <div className="sub" style={{marginTop:6}}>
    <div className="row"><span>Status</span><b>{LABEL[st]}</b></div>
    {!done&&r.buy&&<div className="mu">Buy for {fmt(q.price)}: {r.buy.covers?'the balance covers it':wait(r.buy.months)}.</div>}
    {!done&&r.lease&&<div className="mu">Lease: advance {fmt(q.advance||0)} {r.lease.coversAdvance?'is covered':`not covered, ${wait(r.lease.months)}`}. Instalment {fmt(q.instalment)} × {q.term}, total payable {fmt(r.lease.totalPayable)}.
      {r.lease.shortfall>0&&<b style={{color:'var(--over)'}}> The Bike line is {fmt(r.lease.shortfall)} short each month.</b>}</div>}
    <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}>
      {!done&&<button className="ghost sm" onClick={()=>setSheet('check')}>Check a bike</button>}
      {!done&&r.buy?.covers&&<button className="sm" onClick={()=>confirm(`Buy for ${fmt(q.price)} from the Bike fund?`)&&run(()=>buyBike(hid,user,startDay,{amount:q.price,date:today,method:methods[0],bike:q.bike}),()=>alert('Recorded. In More › Plan you can keep, move or stop the monthly Bike amount.'))}>Buy</button>}
      {!done&&r.lease?.coversAdvance&&q.advance>0&&<button className="sm" onClick={()=>setSheet('lease')}>Lease</button>}
      {done&&<button className="ghost sm" onClick={()=>confirm('Start collecting again? Past records stay.')&&run(()=>setGoalStatus(hid,user,'bike','collecting'))}>Collect again</button>}</div>
    {sheet==='check'&&<Check q={q} onClose={()=>setSheet(null)} onSave={v=>run(()=>saveBikeCheck(hid,user,v),()=>setSheet(null))}/>}
    {sheet==='lease'&&<Lease q={q} today={today} onClose={()=>setSheet(null)} onSave={v=>run(()=>leaseBike(hid,user,startDay,{...v,date:today,method:methods[0]}),()=>setSheet(null))}/>}
  </div>;
}
function Check({q,onSave,onClose}){
  const [v,setV]=useState({bike:q.bike||'',...Object.fromEntries(['price','advance','instalment','term','fees'].map(k=>[k,String(q[k]||'')]))});
  return <Sheet title="Check a bike" onClose={onClose}>
    <input placeholder="Bike (optional)" value={v.bike} onChange={e=>setV({...v,bike:e.target.value})}/>
    {[['price','Cash price'],['advance','Lease advance'],['instalment','Monthly instalment'],['term','Term (months)'],['fees','Lease fees']].map(([k,l])=><label key={k} className="mu">{l}<input inputMode="numeric" value={v[k]} onChange={e=>setV({...v,[k]:digits(e.target.value)})}/></label>)}
    <button onClick={()=>onSave({bike:v.bike.trim(),price:whole(v.price),advance:whole(v.advance),instalment:whole(v.instalment),term:whole(v.term),fees:whole(v.fees)})}>Save and compare</button></Sheet>;
}
function Lease({q,today,onSave,onClose}){
  const [company,setC]=useState(''),[fin,setF]=useState(String(Math.max(0,(q.price||0)-(q.advance||0))||'')),[first,setD]=useState(addMonths(today,1));
  return <Sheet title="Start the lease" onClose={onClose}>
    <p className="mu">Only the advance {fmt(q.advance)} leaves the Bike fund. Instalments of {fmt(q.instalment)} count in the Bike line.</p>
    <input placeholder="Lease company" value={company} onChange={e=>setC(e.target.value)}/>
    <label className="mu">Amount financed (Rs.)<input inputMode="numeric" value={fin} onChange={e=>setF(digits(e.target.value))}/></label>
    <label className="mu">First instalment due<input type="date" value={first} onChange={e=>setD(e.target.value)}/></label>
    <button disabled={!company.trim()||!(whole(fin)>0)||!first||whole(fin)>q.instalment*q.term} onClick={()=>onSave({...q,company:company.trim(),financed:whole(fin),firstDue:first})}>Create lease</button>
    {whole(fin)>q.instalment*q.term&&<p className="mu" style={{color:'var(--over)'}}>The instalments add up to less than the amount financed.</p>}</Sheet>;
}
