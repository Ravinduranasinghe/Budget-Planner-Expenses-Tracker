import React,{useState} from 'react';
import {fmt} from '../lib/money';
import {addMonths} from '../lib/dates';
import {Sheet,whole,digits} from './ui';
import {sinkingState} from '../phase4/sinking';

const width=p=>p===null?0:Math.min(100,Math.max(0,Math.round(p*100)));
const dueText=i=>i.days===null?'No due date':i.days<0?`${-i.days} day${i.days===-1?'':'s'} overdue`:i.days===0?'Due today':`${i.days} day${i.days===1?'':'s'} left`;

// F-79: annual and irregular items inside Savings (Annual & irregular), with target, due date, saved so far and set-aside.
export function SinkingPanel({fund={},today,methods=[],onSaveItem=()=>{},onAllocate=()=>{},onPay=()=>{}}){
  const [sheet,setSheet]=useState(null);
  const s=sinkingState(fund,today);
  return <div className="sub" style={{marginTop:6}}>
    <div className="row"><span>Annual & irregular items</span><b>{s.active.length}</b></div>
    <p className="mu">Annual & irregular holds {fmt(s.bucket)} · {fmt(s.unallocated)} not yet assigned to an item.</p>
    {!s.active.length&&<p className="mu">Add insurance, school items, Avurudu, festival gifts or vehicle service. Each item gets a target, a due date and a monthly set-aside.</p>}
    {s.active.map(i=><div key={i.id} className="sub" style={{marginTop:6,paddingTop:6,borderTop:'1px solid var(--line,#e5e7eb)'}}>
      <div className="row"><b>{i.name}</b><span className="mu">{dueText(i)}</span></div>
      <div className="bar"><i style={{width:width(i.progress)+'%'}}/></div>
      <div className="row mu"><span>{fmt(i.covered)} of {fmt(i.target)}</span><span>{i.target>0?`${Math.round((i.progress||0)*100)}%`:''}</span></div>
      <p className="mu">Saved {fmt(i.saved)} so far{i.paid>0?` · paid ${fmt(i.paid)}`:''} · set aside {i.monthly===null?'—':fmt(i.monthly)} a month{i.gap>0?'':', target covered'}.</p>
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:4}}>
        {i.gap>0&&s.unallocated>0&&<button className="ghost sm" onClick={()=>setSheet({t:'alloc',i,unallocated:s.unallocated})}>Set aside</button>}
        {i.saved>0&&<button className="ghost sm" onClick={()=>setSheet({t:'pay',i})}>Pay item</button>}
        <button className="ghost sm" onClick={()=>setSheet({t:'item',i})}>Edit</button>
      </div>
    </div>)}
    {s.done.length>0&&<details><summary className="mu">Completed items ({s.done.length})</summary>
      {s.done.map(i=><div key={i.id} className="row mu" style={{padding:'3px 0'}}><span>{i.name} · paid {fmt(i.paid)}{i.paidOn?` on ${i.paidOn}`:''}</span><span>{fmt(i.target)}</span></div>)}
    </details>}
    <button className="ghost sm" style={{marginTop:6}} onClick={()=>setSheet({t:'item'})}>Add item</button>
    {sheet?.t==='item'&&<ItemForm i={sheet.i} today={today} onClose={()=>setSheet(null)} onSave={v=>{onSaveItem(v);setSheet(null);}}/>}
    {sheet?.t==='alloc'&&<AllocateForm i={sheet.i} today={today} unallocated={sheet.unallocated} onClose={()=>setSheet(null)} onSave={v=>{onAllocate(sheet.i.id,v);setSheet(null);}}/>}
    {sheet?.t==='pay'&&<PayForm i={sheet.i} today={today} methods={methods} onClose={()=>setSheet(null)} onSave={v=>{onPay(sheet.i.id,v);setSheet(null);}}/>}
  </div>;
}

function ItemForm({i,today,onSave,onClose}){
  const [name,setName]=useState(i?.name||''),[target,setTarget]=useState(String(i?.target||'')),[due,setDue]=useState(i?.dueDate||addMonths(today,6)),[days,setDays]=useState(String(i?.reminderDays||30));
  return <Sheet title={i?'Edit a sinking-fund item':'Add a sinking-fund item'} onClose={onClose}>
    <p className="mu">The item lives inside Savings (Annual & irregular). The monthly set-aside is calculated from the gap and the months left.</p>
    <input placeholder="Name (insurance, school items, Avurudu…)" value={name} onChange={e=>setName(e.target.value)}/>
    <label className="mu">Target amount (Rs.)<input inputMode="numeric" value={target} onChange={e=>setTarget(digits(e.target.value))}/></label>
    <label className="mu">Due date<input type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>
    <label className="mu">Remind me<select value={days} onChange={e=>setDays(e.target.value)}>{[7,14,30,60,90].map(n=><option key={n} value={n}>{n} days before</option>)}</select></label>
    <button disabled={!name.trim()||!(whole(target)>0)||!due} onClick={()=>onSave({id:i?.id,name:name.trim(),target:whole(target),dueDate:due,reminderDays:whole(days)})}>Save item</button>
  </Sheet>;
}

function AllocateForm({i,today,unallocated,onClose,onSave}){
  const suggested=Math.min(i.gap,unallocated,i.monthly||i.gap);
  const [amount,setAmount]=useState(String(suggested>0?suggested:''));
  return <Sheet title={`Set aside for ${i.name}`} onClose={onClose}>
    <p className="mu">This earmarks part of the {fmt(unallocated)} unassigned in Annual & irregular. The Savings balance does not change.</p>
    <label className="mu">Amount (Rs.)<input inputMode="numeric" value={amount} onChange={e=>setAmount(digits(e.target.value))}/></label>
    <button disabled={!(whole(amount)>0)||whole(amount)>unallocated} onClick={()=>onSave({amount:whole(amount),date:today})}>Set aside</button>
  </Sheet>;
}

function PayForm({i,today,methods,onClose,onSave}){
  const [amount,setAmount]=useState(String(Math.min(i.saved,i.toPay))),[date,setDate]=useState(today),[method,setMethod]=useState(methods[0]||'Cash');
  return <Sheet title={`Pay ${i.name}`} onClose={onClose}>
    <p className="mu">This pays from the item&apos;s own earmark inside Annual & irregular and records a linked expense. Saved {fmt(i.saved)}, still to pay {fmt(i.toPay)}.</p>
    <label className="mu">Amount paid (Rs.)<input inputMode="numeric" value={amount} onChange={e=>setAmount(digits(e.target.value))}/></label>
    <label className="mu">Date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    {methods.length>0&&<select aria-label="Payment method" value={method} onChange={e=>setMethod(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>}
    <button disabled={!(whole(amount)>0)||whole(amount)>i.saved||whole(amount)>i.toPay||!date} onClick={()=>onSave({amount:whole(amount),date,method})}>Pay from the item</button>
  </Sheet>;
}
