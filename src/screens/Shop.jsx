import React,{useState} from 'react';
import {createMonthList,saveItem,removeItem,saveTemplateItem,removeTemplateItem,tickItem,untickItem,loadExpense} from '../data';
import {fmt} from '../lib/money';import {TAGS,listTotals,itemExpenseId} from '../lib/shop';
import {Sheet,Seg,fire,whole,digits,conflictMsg} from './ui';

// F-50..F-54, F-57. Ticking asks for the price, then creates exactly one expense (fixed id), so a retry or a second phone cannot double count.
export default function Shop({hid,user,startDay,today,period,list,items,template,expMap,sums,cats,methods}){
  const [sheet,setSheet]=useState(null),[busy,setBusy]=useState(false);
  const view=items.filter(i=>!i.removed).map(i=>{const e=expMap[itemExpenseId(i.id)],live=e&&!e.deleted;return {...i,done:!!i.done&&(!e||live),actual:live?e.amount:i.actual};}).sort((a,b)=>(a.done-b.done)||((a.order||0)-(b.order||0)));
  const T=listTotals(view),room=id=>{const c=cats.find(x=>x.id===id);return c?c.planned-(sums[id]||0):0;};
  const toggle=async it=>{
    if(busy)return;
    if(!it.done){setSheet({t:'tick',it});return;}
    if(!confirm(`Untick "${it.name}"? Its ${fmt(it.actual)} expense will be removed (you can restore it from the expense list).`))return;
    setBusy(true);try{const e=expMap[itemExpenseId(it.id)]||await loadExpense(hid,itemExpenseId(it.id));await untickItem(hid,user,list.id,it,e);}catch(er){alert(conflictMsg(er));}setBusy(false);
  };
  const doTick=async(it,v)=>{
    setBusy(true);
    try{const eid=itemExpenseId(it.id),e=expMap[eid]||(it.doneAt||it.actual>0?await loadExpense(hid,eid):null);
      fire(tickItem(hid,user,startDay,list.id,it,e,{...v,date:today,template:template.find(t=>t.id===it.templateId)}));setSheet(null);}
    catch(er){alert('Needs a connection to tick this item again: '+er.message);}
    setBusy(false);
  };
  if(!list)return <>
    <div className="card"><h2>No list for {period.label}</h2><p className="mu">Create it from your master template. All {template.length} item{template.length===1?'':'s'} start unticked, with last month's prices.</p>
      <button onClick={()=>fire(createMonthList(hid,user,period,template))}>Create this month's list</button></div>
    <Template hid={hid} template={template} setSheet={setSheet}/>{sheet&&<Forms {...{sheet,setSheet,hid,user,list,template,methods,view,doTick}}/>}</>;
  return <>
    <div className="card"><div className="row"><span>Essentials left</span><b style={{color:room('essentials')<0?'var(--over)':undefined}}>{fmt(room('essentials'))}</b></div>
      <div className="row"><span>Food left</span><b style={{color:room('food')<0?'var(--over)':undefined}}>{fmt(room('food'))}</b></div>
      <div className="row"><span>List planned</span><b>{fmt(T.planned)}</b></div>
      <div className="row"><span>Ticked so far ({T.done} of {T.count})</span><b>{fmt(T.running)}</b></div>
      {T.done>0&&<div className="mu">{T.running>T.plannedDone?`${fmt(T.running-T.plannedDone)} above`:`${fmt(T.plannedDone-T.running)} below`} the planned price of ticked items</div>}</div>
    {view.map(it=><div key={it.id} className="card" style={{opacity:it.done?.7:1}}>
      <div className="row"><button className={it.done?'sm':'ghost sm'} style={{minWidth:44}} aria-pressed={it.done} aria-label={`${it.done?'Untick':'Tick'} ${it.name}`} disabled={busy} onClick={()=>toggle(it)}>{it.done?'✓':'○'}</button>
        <div style={{flex:1}}><b style={{textDecoration:it.done?'line-through':'none'}}>{it.name}</b> <span className="badge">{TAGS[it.tag||'essentials'].label}</span>
          <div className="mu">{it.qty||1} {it.unit||''} · planned {fmt(it.planned||0)}{it.done?` · paid ${fmt(it.actual)}`:''}{it.store?` · ${it.store}`:''}{it.note?` · ${it.note}`:''}</div></div>
        {!it.done&&<button className="ghost sm" onClick={()=>setSheet({t:'item',it})}>Edit</button>}</div></div>)}
    {view.length===0&&<p className="mu">The list is empty. Add items below.</p>}
    <button onClick={()=>setSheet({t:'item'})}>+ Add item</button>
    <Template hid={hid} template={template} setSheet={setSheet}/>
    {sheet&&<Forms {...{sheet,setSheet,hid,user,list,template,methods,view,doTick}}/>}</>;
}
function Template({hid,template,setSheet}){
  return <details className="card"><summary><b>Master template ({template.length})</b></summary>
    <p className="mu">Next month's list is built from this, all unticked, with the last price you paid.</p>
    {template.map(t=><div key={t.id} className="row" style={{marginTop:8}}><span>{t.name} <span className="mu">{t.qty||1} {t.unit||''} · {fmt(t.lastPrice??t.price??0)}</span></span>
      <span style={{display:'flex',gap:6}}><button className="ghost sm" onClick={()=>setSheet({t:'tpl',it:t})}>Edit</button><button className="ghost sm" onClick={()=>confirm(`Remove "${t.name}" from the template?`)&&fire(removeTemplateItem(hid,t.id))}>Remove</button></span></div>)}
    <button className="ghost" style={{marginTop:8}} onClick={()=>setSheet({t:'tpl'})}>+ Add template item</button></details>;
}
function Forms({sheet,setSheet,hid,user,list,template,methods,doTick}){
  const close=()=>setSheet(null);
  if(sheet.t==='tick')return <Tick it={sheet.it} methods={methods} onClose={close} onSave={v=>doTick(sheet.it,v)}/>;
  if(sheet.t==='item')return <ItemForm it={sheet.it} onClose={close} onSave={(v,toTpl)=>{
    fire(saveItem(hid,list.id,sheet.it?.id,v));if(toTpl)fire(saveTemplateItem(hid,null,{name:v.name,qty:v.qty,unit:v.unit,price:v.planned,lastPrice:v.planned,tag:v.tag,store:v.store}));close();}} onRemove={sheet.it&&(()=>{fire(removeItem(hid,list.id,sheet.it.id));close();})}/>;
  if(sheet.t==='tpl')return <ItemForm tpl it={sheet.it&&{...sheet.it,planned:sheet.it.lastPrice??sheet.it.price}} onClose={close} onSave={v=>{fire(saveTemplateItem(hid,sheet.it?.id,{name:v.name,qty:v.qty,unit:v.unit,price:v.planned,lastPrice:v.planned,tag:v.tag,store:v.store,note:v.note}));close();}}/>;
  return null;
}
function Tick({it,methods,onSave,onClose}){
  const [p,setP]=useState(String(it.lastPrice||it.planned||'')),[m,setM]=useState(methods[0]),[store,setStore]=useState(it.store||'');
  const t=TAGS[it.tag||'essentials'];
  return <Sheet title={`Bought ${it.name}`} onClose={onClose}>
    <label className="mu">Actual price paid (Rs.)<input className="amt" inputMode="numeric" autoFocus value={p} onChange={e=>setP(digits(e.target.value))}/></label>
    <p className="mu">Last price {fmt(it.lastPrice||0)} · planned {fmt(it.planned||0)}. Creates one expense in {t.label==='Food'?'Food':'Monthly essentials'}.</p>
    <input placeholder="Store (optional)" value={store} onChange={e=>setStore(e.target.value)}/>
    <select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>
    <button disabled={!(+p>0)} onClick={()=>onSave({price:whole(p),method:m,store:store.trim()})}>Save and tick</button></Sheet>;
}
function ItemForm({it,tpl,onSave,onRemove,onClose}){
  const [name,setName]=useState(it?.name||''),[qty,setQty]=useState(String(it?.qty??1)),[unit,setUnit]=useState(it?.unit||''),[pl,setPl]=useState(String(it?.planned??'')),[store,setStore]=useState(it?.store||''),[note,setNote]=useState(it?.note||''),[tag,setTag]=useState(it?.tag||'essentials'),[toTpl,setToTpl]=useState(false);
  const v=()=>({name:name.trim(),qty:+qty>0?+qty:1,unit:unit.trim(),planned:whole(pl),store:store.trim(),note:note.trim(),tag});
  return <Sheet title={`${it?'Edit':'Add'} ${tpl?'template item':'item'}`} onClose={onClose}>
    <input placeholder="Item (e.g. Rice)" value={name} onChange={e=>setName(e.target.value)}/>
    <Seg value={tag} onChange={setTag} options={[['essentials','Essentials'],['food','Food (snacks, ready meals)']]}/>
    <div className="row"><input inputMode="decimal" placeholder="Qty" aria-label="Quantity" value={qty} onChange={e=>setQty(e.target.value.replace(/[^\d.]/g,''))}/><input placeholder="Unit (kg, pack)" aria-label="Unit" value={unit} onChange={e=>setUnit(e.target.value)}/></div>
    <input inputMode="numeric" placeholder="Planned price each (Rs.)" value={pl} onChange={e=>setPl(digits(e.target.value))}/>
    <input placeholder="Store (optional)" value={store} onChange={e=>setStore(e.target.value)}/>
    <input placeholder="Note (optional)" value={note} onChange={e=>setNote(e.target.value)}/>
    {!tpl&&!it&&<label className="row"><span>Also add to the master template</span><input type="checkbox" style={{width:28,minHeight:28}} checked={toTpl} onChange={e=>setToTpl(e.target.checked)}/></label>}
    <button disabled={!name.trim()} onClick={()=>onSave(v(),toTpl)}>Save</button>
    {onRemove&&<button className="ghost" onClick={()=>confirm('Remove this item from the list?')&&onRemove()}>Remove from list</button>}</Sheet>;
}
