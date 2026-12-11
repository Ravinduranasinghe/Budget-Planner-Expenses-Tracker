import React from 'react';
import {hasFilter} from '../lib/calc';
import {digits} from './ui';
// F-36 / F-33: filters for the expense list (this period), including tags.
export default function Filters({f,setF,cats,methods,users,shown,total,tags=[]}){
  const set=k=>e=>setF({...f,[k]:e.target.value}),num=k=>e=>setF({...f,[k]:digits(e.target.value)});
  const on=hasFilter(f);
  return <details className="card" open={on}><summary><b>Filters{on?` · ${shown} of ${total}`:''}</b></summary>
    <div style={{display:'grid',gap:8,marginTop:8}}>
      <select aria-label="Category" value={f.cat} onChange={set('cat')}><option value="">All categories</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="Payment method" value={f.method} onChange={set('method')}><option value="">All methods</option>{methods.map(m=><option key={m}>{m}</option>)}</select>
      <select aria-label="Person" value={f.by} onChange={set('by')}><option value="">Everyone</option>{Object.entries(users).map(([id,n])=><option key={id} value={id}>{n}</option>)}</select>
      {tags.length>0&&<select aria-label="Tag" value={f.tag||''} onChange={set('tag')}><option value="">All tags</option>{tags.map(t=><option key={t.tag} value={t.tag}>#{t.tag} ({t.count})</option>)}</select>}
      <div className="row"><input type="date" aria-label="From date" value={f.from} onChange={set('from')}/><input type="date" aria-label="To date" value={f.to} onChange={set('to')}/></div>
      <div className="row"><input inputMode="numeric" placeholder="Min Rs." aria-label="Minimum amount" value={f.min} onChange={num('min')}/><input inputMode="numeric" placeholder="Max Rs." aria-label="Maximum amount" value={f.max} onChange={num('max')}/></div>
      {on&&<button className="ghost" onClick={()=>setF(EMPTY)}>Clear filters</button>}</div></details>;
}
export const EMPTY={cat:'',method:'',by:'',from:'',to:'',min:'',max:'',tag:''};
