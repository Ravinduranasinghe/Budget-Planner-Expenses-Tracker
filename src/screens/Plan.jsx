import React,{useState} from 'react';
import {addCategory,updateCategory,swapCategories,saveSubs} from '../data';
import {mergeCategories,moveSubcategory} from '../data8';
import {fmt} from '../lib/money';import {itemised,totalPlanned} from '../lib/calc';import {debtSubLines} from '../lib/debt';
import {Sheet,Seg,fire,whole,digits} from './ui';
const TYPES=[['spending','Spending'],['fixed','Fixed'],['debt','Debt'],['fund','Fund']];

// F-13 add/rename/reorder/archive categories, F-14 sub-categories (amount, due day, note), F-15 itemised vs remainder, F-16 buffers.
export default function Plan({hid,user,cats,allCats,income,pid,debts=[]}){
  const [sheet,setSheet]=useState(null);
  const planned=totalPlanned(cats),un=income-planned,nextOrder=Math.max(-1,...allCats.map(c=>c.order||0))+1;
  const archived=allCats.filter(c=>c.archived);
  return <>
    <div className="card"><div className="row"><span>Expected income</span><b>{fmt(income)}</b></div><div className="row"><span>Allocated</span><b>{fmt(planned)}</b></div>
      <div className="row"><span>Unallocated</span><b>{fmt(un)}</b></div>
      {un<0&&<div className="warnbox overbox">Allocated exceeds income by {fmt(-un)}</div>}</div>
    {cats.map((c,i)=>{const dl=c.id==='debt'?debtSubLines(debts):[],it=itemised(c,dl);return <div key={c.id} className="card">
      <div className="row"><h2>{c.name} <span className="badge">{c.type}</span></h2><b>{fmt(c.planned)}</b></div>
      {c.note&&<p className="mu">{c.note}</p>}
      {(it.count>0||c.type==='fixed')&&<p className="mu">{it.count} sub-categor{it.count===1?'y':'ies'} · Itemised {fmt(it.sum)} · Not yet itemised {fmt(it.remainder)}</p>}
      {it.over>0&&<div className="warnbox">Sub-categories add up to {fmt(it.sum)}, which is {fmt(it.over)} more than {c.name}.
        {' '}<button className="sm" onClick={()=>fire(updateCategory(hid,user,c,{planned:it.sum},'Raised to cover sub-categories',pid))}>Raise {c.name} to {fmt(it.sum)}</button> or reduce another line.</div>}
      {dl.map(d=><div key={d.id} className="sub"><div className="row"><span>{d.name} <span className="badge">debt</span></span><b>{fmt(d.planned)}</b></div>
        <div className="mu">{d.note?d.note+' · ':''}{d.planned>0?'Monthly amount comes from the debt':'No monthly amount set'} (change it in More › Debts)</div></div>)}
      {(c.subs||[]).filter(s=>!s.archived).map(s=><div key={s.id} className="sub"><div className="row"><span>{s.name}{s.buffer&&<> <span className="badge">buffer</span></>}</span><b>{fmt(s.planned||0)}</b></div>
        <div className="mu">{s.dueDay?`Due day ${s.dueDay}`:''}{s.dueDay&&s.note?' · ':''}{s.note||''}</div>
        <span style={{display:'flex',gap:6}}><button className="ghost sm" onClick={()=>setSheet({t:'sub',c,s})}>Edit</button>
          {['spending','fixed'].includes(c.type||'spending')&&<button className="ghost sm" onClick={()=>setSheet({t:'move',c,s})}>Move</button>}
          <button className="ghost sm" onClick={()=>{if(!confirm(`Archive "${s.name}"? Past entries keep it.`))return;fire(saveSubs(hid,user,c,c.subs.map(x=>x.id===s.id?{...x,archived:true}:x),`archived "${s.name}"`,'Archived',pid));}}>Archive</button></span></div>)}
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:8}}>
        <button className="ghost sm" onClick={()=>setSheet({t:'sub',c})}>+ Sub-category</button>
        <button className="ghost sm" onClick={()=>setSheet({t:'cat',c})}>Rename / amount / note</button>
        <button className="ghost sm" disabled={i===0} aria-label={`Move ${c.name} up`} onClick={()=>fire(swapCategories(hid,user,c,cats[i-1]))}>↑</button>
        <button className="ghost sm" disabled={i===cats.length-1} aria-label={`Move ${c.name} down`} onClick={()=>fire(swapCategories(hid,user,c,cats[i+1]))}>↓</button>
        <button className="ghost sm" onClick={()=>setSheet({t:'archive',c})}>Archive</button>
        {['spending','fixed'].includes(c.type||'spending')&&<button className="ghost sm" onClick={()=>setSheet({t:'merge',c})}>Merge…</button>}</div>
    </div>;})}
    <button onClick={()=>setSheet({t:'cat'})}>+ Add category</button>
    {archived.length>0&&<div className="card"><h2>Archived</h2>{archived.map(c=><div key={c.id} className="row" style={{marginTop:8}}><span>{c.name} <span className="mu">{fmt(c.planned)}</span></span>
      <button className="ghost sm" onClick={()=>fire(updateCategory(hid,user,c,{archived:false},'Restored',pid))}>Restore</button></div>)}</div>}
    {sheet?.t==='cat'&&<CatForm c={sheet.c} onClose={()=>setSheet(null)} onSave={(v,why)=>{sheet.c?fire(updateCategory(hid,user,sheet.c,{name:v.name,planned:v.planned,...(v.note!==(sheet.c.note||'')?{note:v.note}:{})},why,pid)):fire(addCategory(hid,user,v,nextOrder,why,pid));setSheet(null);}}/>}
    {sheet?.t==='sub'&&<SubForm c={sheet.c} s={sheet.s} onClose={()=>setSheet(null)} onSave={(v,why)=>{const subs=sheet.s?sheet.c.subs.map(x=>x.id===sheet.s.id?{...x,...v}:x):[...(sheet.c.subs||[]),{id:`s-${crypto.randomUUID().slice(0,8)}`,...v}];
      fire(saveSubs(hid,user,sheet.c,subs,sheet.s?`edited "${v.name}" (${fmt(v.planned)})`:`added "${v.name}" (${fmt(v.planned)})`,why,pid));setSheet(null);}}/>}
    {sheet?.t==='archive'&&<ArchiveForm c={sheet.c} used={0} onClose={()=>setSheet(null)} onSave={why=>{fire(updateCategory(hid,user,sheet.c,{archived:true},why,pid));setSheet(null);}}/>}
    {sheet?.t==='merge'&&<MergeForm c={sheet.c} cats={cats} onClose={()=>setSheet(null)} onSave={(target,why)=>{fire(mergeCategories(hid,user,sheet.c,target,{reason:why}));setSheet(null);}}/>}
    {sheet?.t==='move'&&<MoveSubForm c={sheet.c} s={sheet.s} cats={cats} onClose={()=>setSheet(null)} onSave={(target,why)=>{fire(moveSubcategory(hid,user,sheet.c,target,sheet.s,{reason:why}));setSheet(null);}}/>}
  </>;
}

function CatForm({c,onSave,onClose}){
  const [name,setName]=useState(c?.name||''),[type,setType]=useState(c?.type||'spending'),[amt,setAmt]=useState(String(c?.planned??'')),[why,setWhy]=useState(''),[note,setNote]=useState(c?.note||'');
  const changedAmt=c&&whole(amt)!==c.planned,ok=name.trim()&&(!changedAmt||why.trim());
  return <Sheet title={c?`Edit ${c.name}`:'Add category'} onClose={onClose}>
    <input placeholder="Name" value={name} onChange={e=>setName(e.target.value)}/>
    {!c&&<Seg value={type} onChange={setType} options={TYPES}/>}
    <input inputMode="numeric" placeholder="Planned amount (Rs.)" value={amt} onChange={e=>setAmt(digits(e.target.value))}/>
    <textarea placeholder="Note about this category (optional)" aria-label="Category note" maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/>
    <input placeholder={changedAmt?'Reason (required)':'Reason (optional)'} value={why} onChange={e=>setWhy(e.target.value)}/>
    <button disabled={!ok} onClick={()=>onSave({name:name.trim(),type,planned:whole(amt),note:note.trim()},why.trim())}>{c?'Save':'Add'}</button></Sheet>;
}
function SubForm({c,s,onSave,onClose}){
  const [name,setName]=useState(s?.name||''),[amt,setAmt]=useState(String(s?.planned??'')),[due,setDue]=useState(s?.dueDay?String(s.dueDay):''),[note,setNote]=useState(s?.note||''),[buf,setBuf]=useState(!!s?.buffer),[why,setWhy]=useState('');
  const changedAmt=s&&whole(amt)!==(s.planned||0),d=whole(due),ok=name.trim()&&(!due||(d>=1&&d<=31))&&(!changedAmt||why.trim());
  return <Sheet title={`${s?'Edit':'Add'} sub-category · ${c.name}`} onClose={onClose}>
    <input placeholder="Name (e.g. Electricity)" value={name} onChange={e=>setName(e.target.value)}/>
    <input inputMode="numeric" placeholder="Planned amount (Rs.)" value={amt} onChange={e=>setAmt(digits(e.target.value))}/>
    <input inputMode="numeric" placeholder="Due day of month (optional)" value={due} onChange={e=>setDue(digits(e.target.value))}/>
    <input placeholder="Note (optional)" value={note} onChange={e=>setNote(e.target.value)}/>
    {c.type!=='fixed'&&<label className="row"><span>This is a buffer line</span><input type="checkbox" style={{width:28,minHeight:28}} checked={buf} onChange={e=>setBuf(e.target.checked)}/></label>}
    {c.type==='fixed'&&<p className="mu">Fixed expenses carry no buffer.</p>}
    {changedAmt&&<input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>}
    <button disabled={!ok} onClick={()=>onSave({name:name.trim(),planned:whole(amt),dueDay:d||null,note:note.trim(),buffer:c.type!=='fixed'&&buf},why.trim())}>Save</button></Sheet>;
}
function ArchiveForm({c,onSave,onClose}){
  const [why,setWhy]=useState('');
  return <Sheet title={`Archive ${c.name}?`} onClose={onClose}>
    <p className="mu">{fmt(c.planned)} leaves the plan, so Unallocated rises by that amount. Past entries and history are kept and you can restore it.</p>
    <input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>
    <button disabled={!why.trim()} onClick={()=>onSave(why.trim())}>Archive</button></Sheet>;
}
export function MergeForm({c,cats,onSave,onClose}){
  const options=cats.filter(x=>x.id!==c.id&&!x.archived&&(x.type||'spending')===(c.type||'spending')&&['spending','fixed'].includes(x.type||'spending'));
  const [to,setTo]=useState(options[0]?.id||''),[why,setWhy]=useState('');
  const target=options.find(x=>x.id===to);
  return <Sheet title={`Merge ${c.name}`} onClose={onClose}>
    <p className="mu">Past entries move into the category you choose. {c.name} is archived, not deleted, so history still resolves. The planned amounts are added together.</p>
    {options.length===0?<p className="mu">There is no other {c.type||'spending'} category to merge into.</p>:<>
      <label className="row"><span>Move entries into</span><select value={to} onChange={e=>setTo(e.target.value)}>{options.map(x=><option key={x.id} value={x.id}>{x.name} · {fmt(x.planned)}</option>)}</select></label>
      <input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>
      <button disabled={!target||!why.trim()} onClick={()=>onSave(target,why.trim())}>Merge {c.name} into {target?.name||'…'}</button></>}
  </Sheet>;
}
export function MoveSubForm({c,s,cats,onSave,onClose}){
  const options=cats.filter(x=>x.id!==c.id&&!x.archived&&(x.type||'spending')===(c.type||'spending')&&['spending','fixed'].includes(x.type||'spending'));
  const [to,setTo]=useState(options[0]?.id||''),[why,setWhy]=useState('');
  const target=options.find(x=>x.id===to);
  return <Sheet title={`Move ${s.name}`} onClose={onClose}>
    <p className="mu">The sub-category and its past entries move to the new parent. The parent budgets do not change; only the itemised breakdown moves.</p>
    {options.length===0?<p className="mu">There is no other {c.type||'spending'} category to move it to.</p>:<>
      <label className="row"><span>New parent</span><select value={to} onChange={e=>setTo(e.target.value)}>{options.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>
      <button disabled={!target||!why.trim()} onClick={()=>onSave(target,why.trim())}>Move to {target?.name||'…'}</button></>}
  </Sheet>;
}
