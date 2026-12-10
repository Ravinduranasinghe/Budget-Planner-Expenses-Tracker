import React,{useState} from 'react';
import {fmt} from '../lib/money';
import {Sheet,whole,digits} from './ui';
import {housingPhases,phaseTotals,housingTotals,materialRows} from '../phase4/housing';

const width=p=>p===null?0:Math.min(100,Math.max(0,Math.round(p*100)));
const signed=n=>`${n>0?'+':n<0?'-':''}${fmt(Math.abs(n))}`;

// F-67/F-77: user-defined Housing phases with an item-wise purchase log and a remaining-cost estimate.
export function HousingPhases({fund={},today,methods=[],onSavePhase=()=>{},onRemovePhase=()=>{},onAddPurchase=()=>{},onRemovePurchase=()=>{}}){
  const [sheet,setSheet]=useState(null);
  const sum=housingTotals(fund),phases=housingPhases(fund);
  return <div className="sub" style={{marginTop:6}}>
    <div className="row"><span>Housing phases</span><b>{sum.remaining===null?'No estimate':`${fmt(sum.remaining)} remaining`}</b></div>
    {sum.estimate>0&&<><div className="bar"><i style={{width:width(sum.progress)+'%'}}/></div>
      <div className="row mu"><span>Spent {fmt(sum.spent)} of {fmt(sum.estimate)}</span><span>{Math.round((sum.progress||0)*100)}%</span></div></>}
    {sum.over>0&&<p className="mu" style={{color:'var(--over)'}}>Spent {fmt(sum.over)} above the phase estimates. Update a phase or add a quote.</p>}
    {!phases.length&&<p className="mu">Add the phases you control (foundation, walls, roof, finishing). Each material purchase withdraws from the Housing fund automatically, so the phase log and the fund never disagree.</p>}
    {phases.map(p=>{
      const t=phaseTotals(p),rows=materialRows(p,fund.priceLog);
      return <div key={p.id} className="sub" style={{marginTop:6,paddingTop:6,borderTop:'1px solid var(--line,#e5e7eb)'}}>
        <div className="row"><b>{p.name}</b><span className="mu">{t.estimate>0?`${fmt(t.spent)} of ${fmt(t.estimate)}`:`Spent ${fmt(t.spent)}`}</span></div>
        {t.estimate>0&&<div className="bar"><i style={{width:width(t.progress)+'%'}}/></div>}
        <div className="row mu"><span>{t.remaining===null?'No cost estimate':`${fmt(t.remaining)} remaining`}</span><span>{p.items.length} purchase{p.items.length===1?'':'s'}</span></div>
        {rows.map(m=><div key={m.id} className="row mu" style={{padding:'3px 0',alignItems:'flex-start'}}>
          <span>{m.date} · {m.item}{m.quantity?` ${m.quantity}${m.unit?` ${m.unit}`:''}`:''} · {fmt(m.unitPrice)}{m.supplier?` · ${m.supplier}`:''}
            {m.latest&&<><br/><span style={{opacity:.8}}>Latest quote {fmt(m.latest.amount)} on {m.latest.date}{m.quoteChange?` (${signed(m.quoteChange)})`:''}</span></>}</span>
          <span style={{whiteSpace:'nowrap'}}>{fmt(m.amount)}{onRemovePurchase&&<button className="ghost sm" style={{marginLeft:6}} onClick={()=>onRemovePurchase(m.id)}>Undo</button>}</span>
        </div>)}
        <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:4}}>
          <button className="ghost sm" onClick={()=>setSheet({t:'material',p})}>Add purchase</button>
          <button className="ghost sm" onClick={()=>setSheet({t:'phase',p})}>Edit phase</button>
          {!p.items.length&&onRemovePhase&&<button className="ghost sm" onClick={()=>onRemovePhase(p.id)}>Remove phase</button>}
        </div>
      </div>;
    })}
    <button className="ghost sm" style={{marginTop:6}} onClick={()=>setSheet({t:'phase'})}>Add phase</button>
    {sheet?.t==='phase'&&<PhaseForm p={sheet.p} onClose={()=>setSheet(null)} onSave={v=>{onSavePhase(v);setSheet(null);}}/>}
    {sheet?.t==='material'&&<MaterialForm p={sheet.p} fund={fund} today={today} methods={methods} onClose={()=>setSheet(null)} onSave={v=>{onAddPurchase(v);setSheet(null);}}/>}
  </div>;
}

function PhaseForm({p,onSave,onClose}){
  const [name,setName]=useState(p?.name||''),[est,setEst]=useState(String(p?.estimate||''));
  return <Sheet title={p?'Edit a Housing phase':'Add a Housing phase'} onClose={onClose}>
    <p className="mu">The estimate is the expected cost of this phase. The remaining amount falls as material purchases are logged.</p>
    <input placeholder="Phase name (foundation, walls, roof…)" value={name} onChange={e=>setName(e.target.value)}/>
    <label className="mu">Estimated cost (Rs.)<input inputMode="numeric" value={est} onChange={e=>setEst(digits(e.target.value))}/></label>
    <button disabled={!name.trim()||!(whole(est)>0)} onClick={()=>onSave({id:p?.id,name:name.trim(),estimate:whole(est)})}>Save phase</button>
  </Sheet>;
}

function MaterialForm({p,fund,today,methods,onSave,onClose}){
  const [item,setItem]=useState(''),[qty,setQty]=useState(''),[unit,setUnit]=useState(''),[price,setPrice]=useState(''),[supplier,setSupplier]=useState(''),[date,setDate]=useState(today),[method,setMethod]=useState(methods[0]||'Cash');
  const amount=Math.round((+qty||0)*whole(price)),after=(fund.balance||0)-amount;
  return <Sheet title={`Add a purchase to ${p.name}`} onClose={onClose}>
    <p className="mu">This records the material in the phase and withdraws the same amount from the Housing fund in one step.</p>
    <input placeholder="Item (cement, steel, labour…)" value={item} onChange={e=>setItem(e.target.value)}/>
    <div style={{display:'flex',gap:6}}>
      <label className="mu" style={{flex:1}}>Quantity<input inputMode="decimal" value={qty} onChange={e=>setQty(e.target.value.replace(/[^\d.]/g,''))}/></label>
      <label className="mu" style={{flex:1}}>Unit<input placeholder="bag, ton, day" value={unit} onChange={e=>setUnit(e.target.value)}/></label>
    </div>
    <label className="mu">Unit price (Rs.)<input inputMode="numeric" value={price} onChange={e=>setPrice(digits(e.target.value))}/></label>
    <input placeholder="Supplier (optional)" value={supplier} onChange={e=>setSupplier(e.target.value)}/>
    <label className="mu">Date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    {methods.length>0&&<select aria-label="Payment method" value={method} onChange={e=>setMethod(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>}
    <p className="mu">Total {fmt(amount)} · Housing fund {fmt(fund.balance||0)} → {after<0?<b style={{color:'var(--over)'}}>not enough, {fmt(-after)} short</b>:fmt(after)}.</p>
    <button disabled={!item.trim()||!(+qty>0)||!(whole(price)>0)||!date||after<0} onClick={()=>onSave({phaseId:p.id,item:item.trim(),quantity:+qty,unit:unit.trim(),unitPrice:whole(price),supplier:supplier.trim(),date,method})}>Save purchase</button>
  </Sheet>;
}
