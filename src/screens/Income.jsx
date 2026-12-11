import React,{useState} from 'react';
import {saveIncomeSource,markReceived,unmarkReceived,addOneOff} from '../data';
import {fmt} from '../lib/money';
import {Sheet,fire,whole,digits,cash,cleanAmount} from './ui';
const STATUS={received:['Received','ok'],late:['Late','over'],pending:['Expected','']};

// F-06 sources, F-07 mark received, F-08 expected vs received with shortfall, F-09 one-off income.
export default function Income({hid,user,period,summary:S,users,today}){
  const [sheet,setSheet]=useState(null);
  return <>
    <div className="card"><div className="row"><span>Expected this period</span><b>{fmt(S.expected)}</b></div>
      <div className="row"><span>Received</span><b>{fmt(S.received)}</b></div>
      {S.extra>0&&<div className="row mu"><span>of which one-off</span><span>{fmt(S.extra)}</span></div>}
      {S.shortSoFar>0&&<div className="warnbox overbox">Short by {fmt(S.shortSoFar)} against income that was due by today.</div>}
      {S.belowPlan&&<div className="warnbox">Everything is in, but received income is {fmt(S.belowBy)} below the amount allocated in your plan.</div>}
      {S.rows.length===0&&<p className="mu">No income sources yet. Add each source below; together they set the expected income for the plan.</p>}</div>
    {S.rows.map(({s,r,due,status})=><div key={s.id} className="card">
      <div className="row"><h2>{s.name}</h2><span className={`tag ${STATUS[status][1]}`} style={{color:status==='received'?'var(--ok)':status==='late'?'var(--over)':'var(--mu)'}}>{STATUS[status][0]}</span></div>
      <div className="mu">Paid to {s.receiver||'—'} · expected {fmt(s.expected)}{due?` on ${due}`:''}</div>
      {r&&<p>Received {fmt(r.amount)} on {r.date}{r.amount!==s.expected&&<span className="mu"> ({r.amount>s.expected?'+':'−'}{fmt(Math.abs(r.amount-s.expected))} vs expected)</span>}</p>}
      <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
        {r?<button className="ghost sm" onClick={()=>{const why=prompt('Why remove this received entry?');if(why)fire(unmarkReceived(hid,user,r,why));}}>Undo received</button>
          :<button className="sm" onClick={()=>setSheet({t:'recv',s})}>Mark received</button>}
        <button className="ghost sm" onClick={()=>setSheet({t:'src',s})}>Edit</button></div></div>)}
    <button onClick={()=>setSheet({t:'src'})}>+ Add income source</button>
    <div className="row" style={{marginTop:16}}><h2>One-off income</h2><button className="ghost sm" onClick={()=>setSheet({t:'one'})}>+ Add</button></div>
    {S.oneOffs.length===0&&<p className="mu">Bonus, gift or refund received this period.</p>}
    {S.oneOffs.map(r=><div key={r.id} className="card"><div className="row"><b>{fmt(r.amount)}</b><span className="mu">{r.date}</span></div><div className="mu">{r.label} · {r.byName||'—'}</div>
      <button className="ghost sm" onClick={()=>{const why=prompt('Why remove this entry?');if(why)fire(unmarkReceived(hid,user,r,why));}}>Remove</button></div>)}
    {sheet?.t==='recv'&&<Recv s={sheet.s} today={today} onClose={()=>setSheet(null)} onSave={(a,dt)=>{fire(markReceived(hid,user,period,sheet.s,a,dt));setSheet(null);}}/>}
    {sheet?.t==='src'&&<Source s={sheet.s} users={users} onClose={()=>setSheet(null)} onSave={(v,why)=>{fire(saveIncomeSource(hid,user,sheet.s,v,why));setSheet(null);}}/>}
    {sheet?.t==='one'&&<OneOff today={today} onClose={()=>setSheet(null)} onSave={v=>{fire(addOneOff(hid,user,period,v));setSheet(null);}}/>}
  </>;
}
function Recv({s,today,onSave,onClose}){
  const [a,setA]=useState(String(s.expected)),[dt,setDt]=useState(today);
  return <Sheet title={`${s.name}: mark received`} onClose={onClose}>
    <label className="mu">Actual amount (Rs.)<input inputMode="decimal" value={a} onChange={e=>setA(cleanAmount(e.target.value))}/></label>
    <label className="mu">Date received<input type="date" value={dt} onChange={e=>setDt(e.target.value)}/></label>
    <button disabled={!(+a>0)||!dt} onClick={()=>onSave(cash(a),dt)}>Save</button></Sheet>;
}
function Source({s,users,onSave,onClose}){
  const [name,setName]=useState(s?.name||''),[amt,setAmt]=useState(String(s?.expected??'')),[day,setDay]=useState(s?.expectedDay?String(s.expectedDay):''),[rec,setRec]=useState(s?.receiverUid||Object.keys(users)[0]||''),[why,setWhy]=useState('');
  const changed=s&&(whole(amt)!==s.expected||(whole(day)||null)!==(s.expectedDay||null)),d=whole(day),ok=name.trim()&&+amt>0&&(!day||(d>=1&&d<=31))&&(!changed||why.trim());
  const v=()=>({name:name.trim(),expected:whole(amt),expectedDay:d||null,receiverUid:rec||null,receiver:users[rec]||s?.receiver||''});
  return <Sheet title={s?`Edit ${s.name}`:'Add income source'} onClose={onClose}>
    <input placeholder="Name (e.g. Salary)" value={name} onChange={e=>setName(e.target.value)}/>
    <label className="mu">Paid to<select value={rec} onChange={e=>setRec(e.target.value)}>{Object.entries(users).map(([id,n])=><option key={id} value={id}>{n}</option>)}</select></label>
    <input inputMode="numeric" placeholder="Expected monthly amount (Rs.)" value={amt} onChange={e=>setAmt(digits(e.target.value))}/>
    <input inputMode="numeric" placeholder="Expected day of month (1 to 31)" value={day} onChange={e=>setDay(digits(e.target.value))}/>
    {changed&&<input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>}
    <button disabled={!ok} onClick={()=>onSave(v(),why.trim())}>Save</button>
    {s&&<button className="ghost" onClick={()=>{const r=prompt('Reason for archiving this source');if(r)onSave({...v(),archived:true},r);}}>Archive source</button>}</Sheet>;
}
function OneOff({today,onSave,onClose}){
  const [label,setLabel]=useState(''),[a,setA]=useState(''),[dt,setDt]=useState(today);
  return <Sheet title="One-off income" onClose={onClose}>
    <input placeholder="What is it? (bonus, gift, refund)" value={label} onChange={e=>setLabel(e.target.value)}/>
    <input inputMode="decimal" placeholder="Amount (Rs.)" value={a} onChange={e=>setA(cleanAmount(e.target.value))}/>
    <input type="date" value={dt} onChange={e=>setDt(e.target.value)}/>
    <button disabled={!label.trim()||!(+a>0)||!dt} onClick={()=>onSave({label:label.trim(),amount:cash(a),date:dt})}>Save</button></Sheet>;
}
