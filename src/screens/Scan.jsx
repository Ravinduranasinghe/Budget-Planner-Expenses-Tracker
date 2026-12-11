import React,{useEffect,useState} from 'react';
import {saveScan} from '../data10';
import {loadExpense} from '../data';
import {readText,fingerprint,toJpeg} from '../lib/ocr';
import {uploadReceipt} from '../lib/drive';
import {parseReceipt,suggestCategory,matchItems,splitScan,duplicates} from '../phase5/receipts';
import {itemExpenseId} from '../lib/shop';
import {periodFor} from '../lib/period';
import {fmt} from '../lib/money';
import {digits,whole,conflictMsg,saveError} from './ui';

// F-80 to F-86: photo -> read on the phone -> review -> save. Nothing is written or uploaded before the Save tap (I.29).
export default function Scan({hid,user,startDay,today,period,cats,methods,accounts=[],receipts=[],expenses=[],listItems=[],template=[],onDone,initial=null}){
  const [file,setFile]=useState(null),[sinhala,setSinhala]=useState(false),[busy,setBusy]=useState(''),[err,setErr]=useState(''),[draft,setDraft]=useState(initial);
  const read=async f=>{
    setFile(f);setErr('');setBusy('Reading the bill… 0%');
    const base={fingerprint:null,store:'',date:today,total:null,tax:null,items:[],confidence:null,text:''};
    try{
      base.fingerprint=await fingerprint(f);
      const r=await readText(f,{sinhala,onProgress:p=>setBusy(`Reading the bill… ${p}%`)}),got=parseReceipt(r.text,{confidence:r.confidence,today});
      setDraft({...base,...got,date:got.date||today,dateRead:!!got.date,text:r.text});
    }catch(e){setErr(`Could not read the photo (${e?.message||e}). You can still type the details.`);setDraft(base);}
    setBusy('');
  };
  if(!draft)return <div className="card"><h2>Scan a bill</h2>
    <p className="mu">The photo is read on this phone. It is not sent to any other service. Nothing is saved until you confirm.</p>
    <label className="row"><span>Bill has Sinhala text (slower, less accurate)</span><input type="checkbox" style={{width:28,minHeight:28}} checked={sinhala} onChange={e=>setSinhala(e.target.checked)}/></label>
    {busy?<p role="status">{busy}</p>:<>
      <label className="mu">Take a photo<input type="file" accept="image/*" capture="environment" onChange={e=>e.target.files[0]&&read(e.target.files[0])}/></label>
      <label className="mu">Or choose from the gallery<input type="file" accept="image/*" onChange={e=>e.target.files[0]&&read(e.target.files[0])}/></label></>}
  </div>;
  return <Review {...{hid,user,startDay,today,period,cats,methods,accounts,receipts,expenses,listItems,template,draft,file,err,onDone}} onAgain={()=>{setDraft(null);setFile(null);setErr('');}}/>;
}

function Review({hid,user,startDay,today,period,cats,methods,accounts,receipts,expenses,listItems,template,draft,file,err,onDone,onAgain}){
  const [store,setStore]=useState(draft.store),[date,setDate]=useState(draft.date),[total,setTotal]=useState(draft.total?String(draft.total):'');
  const guess=suggestCategory(draft,receipts,cats);
  const [cat,setCat]=useState(guess.categoryId),[chosen,setChosen]=useState(false),[method,setMethod]=useState(methods[0]),[acc,setAcc]=useState(''),[saving,setSaving]=useState(false);
  // The learned suggestion can arrive after the screen opens; it never replaces your own choice.
  useEffect(()=>{if(!chosen&&guess.categoryId)setCat(guess.categoryId);},[guess.categoryId,chosen]);
  const [off,setOff]=useState({}),[prices,setPrices]=useState({});
  // Shopping items can only be ticked for a bill dated in the current period.
  const inPeriod=!!date&&periodFor(date,startDay).id===period.id;
  const found=inPeriod?matchItems(draft.items,listItems):[];
  const matches=found.filter(m=>!off[m.itemId]).map(m=>({...m,price:prices[m.itemId]!==undefined?whole(prices[m.itemId]):m.price,item:listItems.find(i=>i.id===m.itemId)}));
  const amt=whole(total),sp=splitScan(amt,matches),dup=duplicates({fingerprint:draft.fingerprint,total:amt,date,store},receipts,expenses);
  const ok=sp.ok&&date&&date<=today&&(sp.remainder===0||cat)&&!saving;
  const save=async()=>{
    if(dup.length&&!confirm(`Possible duplicate: ${dup[0].text} Save it anyway?`))return;
    setSaving(true);
    try{
      let driveFileId=null;
      if(file){
        try{if(!navigator.onLine)throw new Error('You are offline');driveFileId=await uploadReceipt(await toJpeg(file),`receipt-${date}-${amt}.jpg`);}
        catch(e){if(!confirm(`The photo could not be saved to Drive (${e.message}). Save the expense without it? You can add the photo later under Receipts.`)){setSaving(false);return;}}
      }
      const withExp=await Promise.all(matches.map(async m=>({listId:m.item.listId,item:m.item,price:m.price,template:template.find(t=>t.id===m.item.templateId),exp:m.item.doneAt||m.item.actual>0?await loadExpense(hid,itemExpenseId(m.item.id)):null})));
      const done=saveScan(hid,user,startDay,{id:crypto.randomUUID(),categoryId:cat,method,accountId:acc||null,remainder:sp.remainder,matches:withExp,
        receipt:{store:store.trim(),date,total:amt,tax:draft.tax,items:draft.items,confidence:draft.confidence,fingerprint:draft.fingerprint,driveFileId}});
      // Offline, the write is queued and its promise only settles after sync, so do not wait for it.
      done.catch(e=>saveError(e,conflictMsg(e)));onDone();
    }catch(e){saveError(e);setSaving(false);}
  };
  return <>
    {err&&<p className="warnbox">{err}</p>}
    <div className="card"><h2>Check before saving</h2>
      {draft.confidence!==null&&<p className="mu">Reading confidence {draft.confidence}%. Check every value against the bill.</p>}
      <label className="mu">Store<input value={store} onChange={e=>setStore(e.target.value)}/></label>
      <label className="mu">Date{draft.dateRead===false?' (not found on the bill, set to today)':''}<input type="date" value={date} max={today} onChange={e=>setDate(e.target.value)}/></label>
      <label className="mu">Total (Rs.){draft.total?'':' (not found, type it)'}<input className="amt" inputMode="numeric" value={total} onChange={e=>setTotal(digits(e.target.value))}/></label>
      <label className="mu">Category<select value={cat} onChange={e=>{setCat(e.target.value);setChosen(true);}}><option value="">Choose</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {!chosen&&guess.why&&cat===guess.categoryId&&<p className="mu">Suggested: {guess.why}.</p>}
      <select aria-label="Payment method" value={method} onChange={e=>setMethod(e.target.value)}>{methods.map(m=><option key={m}>{m}</option>)}</select>
      {accounts.length>0&&<select aria-label="Account" value={acc} onChange={e=>setAcc(e.target.value)}><option value="">Account (optional)</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}</div>
    {found.length>0&&<div className="card"><h2>On your shopping list</h2><p className="mu">Ticked items become their own expenses, so they are taken out of the total above.</p>
      {found.map(m=>{const it=listItems.find(i=>i.id===m.itemId);return <div key={m.itemId} className="row"><input type="checkbox" aria-label={`Tick ${it.name}`} style={{width:28,minHeight:28}} checked={!off[m.itemId]} onChange={e=>setOff({...off,[m.itemId]:!e.target.checked})}/>
        <span style={{flex:1}}>{it.name}<span className="mu"> ← {draft.items[m.line].name}</span></span>
        <input inputMode="numeric" aria-label={`Price of ${it.name}`} style={{width:90}} value={prices[m.itemId]??String(m.price)} onChange={e=>setPrices({...prices,[m.itemId]:digits(e.target.value)})}/></div>;})}
      <p className="mu">Items {fmt(sp.items)} · rest of the bill {fmt(Math.max(0,sp.remainder))}</p></div>}
    {amt>0&&sp.items>amt&&<p className="warnbox overbox" role="alert">The ticked items add up to more than the total.</p>}
    {dup.map((d,i)=><p key={i} className="warnbox" role="status">Possible duplicate. {d.text}</p>)}
    {draft.items.length>0&&<details className="card"><summary><b>Lines read ({draft.items.length})</b></summary>{draft.items.map((i,n)=><div key={n} className="row mu"><span>{i.name}{i.qty!==1?` × ${i.qty}`:''}</span><span>{fmt(i.lineTotal)}</span></div>)}</details>}
    {draft.text&&<details className="card"><summary><b>Text read from the photo</b></summary><pre style={{whiteSpace:'pre-wrap',fontSize:12}}>{draft.text}</pre></details>}
    <button className="savebar" disabled={!ok} onClick={save}>{saving?'Saving…':'Confirm and save'}</button>
    <button className="ghost" onClick={onAgain}>Discard and scan again</button>
  </>;
}
