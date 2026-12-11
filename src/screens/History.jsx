import React,{useState} from 'react';
import {filterHistory,historyEntities,hasHistoryFilter,historyCsv} from '../lib/history';
import {saveFile} from '../lib/files';
// F-73: adjustment history with filters (person, type, fund, date) and CSV export. Covers the latest entries loaded on the phone.
export default function History({log,users,name,fmt,onMore,more=false,end=false}){
  const [f,setF]=useState({by:'',entity:'',fund:'',from:'',to:''}),set=k=>e=>setF({...f,[k]:e.target.value});
  const shown=filterHistory(log,f),on=hasHistoryFilter(f);
  return <>
    <details className="card" open={on}><summary><b>Filters{on?` · ${shown.length} of ${log.length}`:''}</b></summary>
      <div className="grid2" style={{display:'grid',gap:8,marginTop:8}}>
        <select aria-label="Person" value={f.by} onChange={set('by')}><option value="">Everyone</option>{Object.entries(users).map(([id,n])=><option key={id} value={id}>{n}</option>)}</select>
        <select aria-label="Type" value={f.entity} onChange={set('entity')}><option value="">All types</option>{historyEntities(log).map(x=><option key={x}>{x}</option>)}</select>
        <select aria-label="Fund" value={f.fund} onChange={set('fund')}><option value="">All funds</option><option value="savings">Savings</option><option value="housing">Housing</option><option value="bike">Bike</option></select>
        <label className="row"><span>From</span><input aria-label="From date" type="date" value={f.from} onChange={set('from')}/></label>
        <label className="row"><span>To</span><input aria-label="To date" type="date" value={f.to} onChange={set('to')}/></label>
        {on&&<button className="ghost sm" onClick={()=>setF({by:'',entity:'',fund:'',from:'',to:''})}>Clear filters</button>}</div></details>
    <div className="row" style={{margin:'8px 0',gap:8,flexWrap:'wrap'}}><span className="mu">Showing {log.length} loaded change{log.length===1?'':'s'} on this phone{on?`, ${shown.length} match`:''}</span>
      <button className="ghost sm" disabled={!shown.length} onClick={()=>saveFile('adjustment-history.csv',historyCsv(shown,users),'text/csv')}>Export CSV</button>
      {onMore&&!end&&<button className="ghost sm" disabled={more} onClick={onMore}>{more?'Loading older.':'Load older'}</button>}</div>
    {end&&<p className="mu">No older changes were found.</p>}
    {shown.map(l=><div key={l.id} className="card"><div className="row"><b>{l.entity} · {l.action}</b><span className="mu">{l.at?.toDate?.().toLocaleString('en-GB')||'…'}</span></div>
      <div className="mu">By {users[l.origBy||l.by]||'?'}{l.reason?` · ${l.reason}`:''}</div>
      {l.detail?<div>{l.detail}</div>:<>
        {l.field==='planned'&&<div>{name(l.entityId)}: {fmt(l.old)} → {fmt(l.new)}</div>}
        {l.action==='edit'&&l.old?.amount!=null&&<div className="mu">{fmt(l.old.amount)} {name(l.old.categoryId)} → {fmt(l.new.amount)} {name(l.new.categoryId)}</div>}
        {l.action==='transfer'&&<div>{fmt(l.new.amount)}: {l.old.fromLabel||name(l.old.from)} → {l.old.toLabel||name(l.old.to)}</div>}
        {l.action==='delete'&&<div className="mu">Was {fmt(l.old.amount)} · {name(l.old.categoryId)} · {l.old.date}</div>}</>}
    </div>)}{shown.length===0&&<p className="mu">{on?'No changes match these filters.':'No changes yet.'}</p>}</>;
}
