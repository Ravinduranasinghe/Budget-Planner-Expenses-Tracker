import React,{useState} from 'react';
import {recordOpening,setSetupStep} from '../data';
import {fmt} from '../lib/money';
import {Sheet,fire,digits} from './ui';
// F-150: enter what was already spent this period before first use. The budget stays full; these are flagged "opening".
export default function Opening({hid,user,cats,p,today,onClose}){
  const [vals,setVals]=useState({}),[date,setDate]=useState(today);
  const amounts=Object.fromEntries(Object.entries(vals).map(([k,v])=>[k,+v||0])),total=Object.values(amounts).reduce((s,x)=>s+x,0);
  return <Sheet title="Already spent this period" onClose={onClose}>
    <p className="mu">Enter what you spent in {p.label} before you started using the app. Used goes up so Remaining is right. These amounts are not income and not new spending, and the budget stays full.</p>
    <label className="mu">First day of use<input type="date" value={date} min={p.start} max={p.end} onChange={e=>setDate(e.target.value)}/></label>
    {cats.map(c=><div key={c.id} className="row"><span>{c.name}</span><input style={{maxWidth:140}} inputMode="numeric" placeholder="0" aria-label={`Already spent on ${c.name}`} value={vals[c.id]||''} onChange={e=>setVals({...vals,[c.id]:digits(e.target.value)})}/></div>)}
    <div className="row"><b>Total</b><b>{fmt(total)}</b></div>
    <button disabled={!date} onClick={()=>{fire(recordOpening(hid,user,p,date,amounts));onClose();}}>{total>0?'Save':'Save with nothing spent yet'}</button>
    <button className="ghost" onClick={()=>{fire(setSetupStep(hid,user,'midMonth','skipped'));onClose();}}>Skip for now</button></Sheet>;
}
