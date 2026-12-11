import React,{useState} from 'react';
import {existingIds,importExpenses} from '../data11';
import {readImport,unknownCategories,planImport} from '../phase6/csv';
import {fmt} from '../lib/money';

// F-95: choose a file, check the preview, then confirm. Nothing is written before the last button.
export default function Import({hid,user,startDay,today,period,cats,methods,initial=null}){
  const [file,setFile]=useState(initial),[map,setMap]=useState({}),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const pick=async f=>{
    setMsg('');setFile(null);setMap({});
    if(!navigator.onLine)return setMsg('Import needs a connection.');
    try{const read=readImport(await f.text(),{today});
      if(read.error)return setMsg(read.error);
      setFile({...read,existing:await existingIds(hid,startDay,read.rows.map(r=>r.date))});
    }catch(e){setMsg(e.message);}
  };
  const unknown=file?unknownCategories(file.rows,cats):[],plan=file?planImport(file.rows,{cats,map,existing:file.existing,method:methods[0]}):null;
  const go=async()=>{
    if(!confirm(`Add ${plan.ready.length} expenses totalling ${fmt(plan.total)}?`))return;
    setBusy(true);
    try{const n=await importExpenses(hid,user,startDay,plan.ready,period.id);setFile(null);setMsg(`Imported ${n} expenses.`);}
    catch(e){setMsg(`Import stopped: ${e.message}. Choose the same file again to add the rest.`);setFile(null);}
    setBusy(false);
  };
  return <>
    <div className="card"><h2>Import expenses from CSV</h2>
      <p className="mu">The first line must name the columns. Needed: date, amount, category. Optional: note, merchant, method, sub_category. Dates as 2026-12-31 or 31/12/2026.</p>
      <p className="mu">Imported entries count in budgets and reports. They do not change account balances.</p>
      <input type="file" accept=".csv,text/csv" aria-label="CSV file" disabled={busy} onChange={e=>{const f=e.target.files[0];e.target.value='';if(f)pick(f);}}/>
      {msg&&<p role="status">{msg}</p>}</div>
    {file&&<>
      {unknown.length>0&&<div className="card"><h2>Categories to match</h2>{unknown.map(n=><label key={n} className="mu">{n}<select value={map[n]||''} onChange={e=>setMap({...map,[n]:e.target.value})}><option value="">Leave these rows out</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>)}</div>}
      <div className="card"><h2>Preview</h2>
        <div className="row"><span>Will be added</span><b>{plan.ready.length} · {fmt(plan.total)}</b></div>
        {plan.already>0&&<div className="mu">{plan.already} already in the app, left out.</div>}
        {plan.unmapped>0&&<div className="mu">{plan.unmapped} left out for lack of a category.</div>}
        {file.skipped>0&&<div className="mu">{file.skipped} deleted or opening rows left out.</div>}
        {plan.ready.some(r=>r.date<period.start)&&<div className="warnbox">Some rows are in earlier months. A closed month will show as changed after close.</div>}
        {file.bad.length>0&&<details><summary className="mu">{file.bad.length} rows could not be read</summary>{file.bad.slice(0,50).map(b=><div key={b.line} className="mu">Line {b.line}: {b.why}</div>)}</details>}
        {plan.ready.slice(0,8).map(r=><div key={r.id} className="row mu"><span>{r.date} · {cats.find(c=>c.id===r.categoryId)?.name}{r.note?` · ${r.note}`:''}</span><span>{fmt(r.amount)}</span></div>)}
        {plan.ready.length>8&&<div className="mu">…and {plan.ready.length-8} more.</div>}</div>
      <button className="savebar" disabled={busy||!plan.ready.length} onClick={go}>{busy?'Importing…':`Import ${plan.ready.length} expenses`}</button></>}
  </>;
}
