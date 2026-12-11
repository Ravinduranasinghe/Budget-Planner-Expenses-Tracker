import React,{useState} from 'react';
import {saveBill,payBill,skipBill} from '../data3';
import {fmt} from '../lib/money';
import {Sheet,whole,digits,saveError} from './ui';
const run=async(f,done)=>{if(!navigator.onLine){alert('This needs a connection.');return;}try{await f();done&&done();}catch(e){saveError(e);}};
const LABEL={missed:'Missed',due:'Due now',upcoming:'Upcoming',paid:'Paid',skipped:'Skipped'};

export default function Bills({hid,user,startDay,today,bills,rows,cats,accounts,methods}){
  const [sheet,setSheet]=useState(null);
  const open=rows.filter(r=>r.state!=='paid'&&r.state!=='skipped'),done=rows.filter(r=>r.state==='paid'||r.state==='skipped').filter(r=>r.month>=today.slice(0,7));
  const row=r=><div key={r.key} className="card" style={{borderColor:r.state==='missed'?'var(--over)':r.state==='due'?'var(--warn)':undefined}}>
    <div className="row"><h2>{r.bill.name}</h2><span className="tag">{LABEL[r.state]}{r.paid>0&&r.left>0?' · part paid':''}</span></div>
    <div className="row mu"><span>Due {r.due}</span><span>{r.state==='paid'?`Paid ${fmt(r.paid)}`:r.paid>0?`${fmt(r.left)} left of ${fmt(r.amount)}`:fmt(r.amount)}</span></div>
    <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}>
      {r.state!=='paid'&&r.state!=='skipped'&&<button className="sm" onClick={()=>setSheet({t:'pay',r,id:crypto.randomUUID()})}>Pay</button>}
      {r.state!=='paid'&&r.state!=='skipped'&&<button className="ghost sm" onClick={()=>{const why=prompt(`Skip ${r.bill.name} for ${r.month}? Reason:`);if(why)run(()=>skipBill(hid,user,r,true,why));}}>Skip</button>}
      {r.state==='skipped'&&<button className="ghost sm" onClick={()=>run(()=>skipBill(hid,user,r,false,''))}>Unskip</button>}</div></div>;
  return <>
    {open.map(row)}
    {open.length===0&&<div className="card"><p className="mu">Nothing waiting to be paid.</p></div>}
    {done.length>0&&<details><summary><b>Paid or skipped ({done.length})</b></summary>{done.map(row)}</details>}
    <h2 style={{marginTop:16}}>My bills</h2>
    {bills.map(b=><div key={b.id} className="row" style={{opacity:b.archived?.5:1,margin:'6px 0'}}><span>{b.name} · {fmt(b.amount)} on day {b.dueDay}{b.archived?' · stopped':''}</span><button className="ghost sm" onClick={()=>setSheet({t:'edit',b})}>Edit</button></div>)}
    <button onClick={()=>setSheet({t:'edit'})}>+ Add bill</button>
    {sheet?.t==='edit'&&<Edit b={sheet.b} today={today} cats={cats} onClose={()=>setSheet(null)} onSave={v=>run(()=>saveBill(hid,user,sheet.b,v),()=>setSheet(null))}/>}
    {sheet?.t==='pay'&&<Pay r={sheet.r} today={today} accounts={accounts} methods={methods} onClose={()=>setSheet(null)} onSave={v=>run(()=>payBill(hid,user,startDay,sheet.r,{...v,id:sheet.id}),()=>setSheet(null))}/>}
  </>;
}
function Edit({b,today,cats,onSave,onClose}){
  const [n,setN]=useState(b?.name||''),[a,setA]=useState(String(b?.amount||'')),[d,setD]=useState(String(b?.dueDay||'')),[c,setC]=useState(b?.categoryId||'fixed'),[s,setS]=useState(b?.subId||''),[start,setStart]=useState(b?.start||today.slice(0,7)),[stop,setStop]=useState(!!b?.archived);
  const subs=(cats.find(x=>x.id===c)?.subs||[]).filter(x=>!x.archived&&!x.debtId);
  const pick=id=>{setS(id);const x=subs.find(y=>y.id===id);if(x){if(!n)setN(x.name);if(!a&&x.planned)setA(String(x.planned));if(!d&&x.dueDay)setD(String(x.dueDay));}};
  const ok=n.trim()&&whole(a)>0&&whole(d)>=1&&whole(d)<=31&&start;
  return <Sheet title={b?'Edit bill':'Add bill'} onClose={onClose}>
    <select aria-label="Category" value={c} onChange={e=>{setC(e.target.value);setS('');}}>{cats.filter(x=>x.type!=='fund').map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
    {subs.length>0&&<select aria-label="Sub-category" value={s} onChange={e=>pick(e.target.value)}><option value="">Sub-category (optional)</option>{subs.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    <input placeholder="Bill name (for example Electricity)" value={n} onChange={e=>setN(e.target.value)}/>
    <label className="mu">Usual amount (Rs.)<input inputMode="numeric" value={a} onChange={e=>setA(digits(e.target.value))}/></label>
    <label className="mu">Due day of the month (1 to 31)<input inputMode="numeric" value={d} onChange={e=>setD(digits(e.target.value))}/></label>
    <label className="mu">First month<input type="month" value={start} onChange={e=>setStart(e.target.value)}/></label>
    {b&&<label className="mu"><input type="checkbox" style={{width:'auto',minHeight:0}} checked={stop} onChange={e=>setStop(e.target.checked)}/> Stop this bill</label>}
    <button disabled={!ok} onClick={()=>onSave({name:n.trim(),amount:whole(a),dueDay:whole(d),categoryId:c,subId:s||null,start,archived:stop})}>Save</button></Sheet>;
}
function Pay({r,today,accounts,methods,onSave,onClose}){
  const [a,setA]=useState(String(r.left)),[settle,setSettle]=useState(false),[date,setDate]=useState(today),[m,setM]=useState(methods[0]),[acc,setAcc]=useState('');
  const n=whole(a),over=n>r.left&&!settle;
  return <Sheet title={`Pay ${r.bill.name} (${r.month})`} onClose={onClose}>
    <label className="mu">Amount (Rs.)<input inputMode="numeric" value={a} onChange={e=>setA(digits(e.target.value))}/></label>
    {n!==r.left&&<label className="row"><span>This settles the bill (the amount was different this month)</span><input type="checkbox" style={{width:28,minHeight:28}} checked={settle} onChange={e=>setSettle(e.target.checked)}/></label>}
    <input type="date" aria-label="Date" value={date} onChange={e=>setDate(e.target.value)}/>
    <select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>
    {accounts.length>0&&<select aria-label="Account" value={acc} onChange={e=>setAcc(e.target.value)}><option value="">Paid from account (optional)</option>{accounts.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    {over&&<p className="warnbox">More than the {fmt(r.left)} left. Tick "settles the bill" if this month's bill was higher.</p>}
    <button disabled={!(n>0)||over||!date} onClick={()=>onSave({amount:n,settle,date,method:m,accountId:acc||null})}>Save payment</button></Sheet>;
}
