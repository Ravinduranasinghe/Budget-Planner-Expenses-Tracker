import React,{useState} from 'react';
import {setReceiptImage,removeReceipt,attachReceipt} from '../data10';
import {loadExpense} from '../data';
import {toJpeg,fingerprint} from '../lib/ocr';
import {uploadReceipt} from '../lib/drive';
import {driveLink} from '../lib/vault';
import {searchReceipts} from '../phase5/receipts';
import {fmt} from '../lib/money';
import {conflictMsg,saveError} from './ui';

async function putImage(file,name){
  if(!navigator.onLine)throw new Error('This needs a connection.');
  const driveFileId=await uploadReceipt(await toJpeg(file),name); // upload first: the Google popup needs the tap
  return {driveFileId,fingerprint:await fingerprint(file)};
}
// F-37: attach a photo to an expense that is already recorded.
export function Attach({hid,user,expense}){
  const [busy,setBusy]=useState(false);
  const pick=async f=>{setBusy(true);try{const p=await putImage(f,`receipt-${expense.date}-${expense.amount}.jpg`);await attachReceipt(hid,user,expense,{id:crypto.randomUUID(),...p});}catch(e){saveError(e,conflictMsg(e));}setBusy(false);};
  return <label className="ghost sm">{busy?'Uploading…':'Attach receipt'}<input type="file" accept="image/*" hidden disabled={busy} onChange={e=>e.target.files[0]&&pick(e.target.files[0])}/></label>;
}
// F-195: search by store, date, amount, category or item; open the image and the linked expenses.
export default function Receipts({hid,receipts,catName,expenses=[],onScan,only=null,onAll}){
  const [q,setQ]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[linked,setLinked]=useState({});
  const rows=only?receipts.filter(r=>r.id===only&&!r.removed):searchReceipts(receipts,{q,from,to},catName,expenses);
  const show=async r=>{if(linked[r.id])return;try{const x=await Promise.all((r.expenseIds||[]).map(id=>loadExpense(hid,id)));setLinked(l=>({...l,[r.id]:x.filter(Boolean)}));}catch(e){console.error('linked expenses',e);}};
  return <>
    <button onClick={onScan}>Scan a bill</button>
    {only?<button className="ghost sm" onClick={onAll}>Show all receipts</button>:<>
      <input placeholder="Search store, amount, category, item or expense note" value={q} onChange={e=>setQ(e.target.value)}/>
      <div className="row"><input type="date" aria-label="From date" value={from} onChange={e=>setFrom(e.target.value)}/><input type="date" aria-label="To date" value={to} onChange={e=>setTo(e.target.value)}/></div></>}
    {rows.map(r=><div key={r.id} className="card">
      <div className="row"><b>{r.store||'No store name'}</b><b>{fmt(r.total)}</b></div>
      <div className="mu">{r.date} · {catName(r.categoryId)} · added by {r.byName||'—'}</div>
      <details onToggle={e=>e.target.open&&show(r)}><summary className="mu">Linked expenses{r.items?.length?` and ${r.items.length} lines read`:''}</summary>
        {(linked[r.id]||[]).map(x=><div key={x.id} className="row mu"><span>{x.date} · {catName(x.categoryId)}{x.note?` · ${x.note}`:''}{x.deleted?' (deleted)':''}</span><span>{fmt(x.amount)}</span></div>)}
        {r.items?.map((i,n)=><div key={n} className="row mu"><span>{i.name}</span><span>{fmt(i.lineTotal)}</span></div>)}</details>
      <div style={{display:'flex',gap:12,marginTop:6,alignItems:'center'}}>
        {r.driveFileId?<a href={driveLink(r.driveFileId)} target="_blank" rel="noreferrer">Open photo in Drive</a>
          :<label className="ghost sm">Add the photo<input type="file" accept="image/*" hidden onChange={async e=>{const f=e.target.files[0];if(!f)return;try{const p=await putImage(f,`receipt-${r.date}-${r.total}.jpg`);await setReceiptImage(hid,r.id,p.driveFileId,p.fingerprint);}catch(er){alert(er.message);}}}/></label>}
        <button className="ghost sm" onClick={()=>confirm('Remove from the library? The expense and the Drive photo stay.')&&removeReceipt(hid,r.id).catch(e=>saveError(e))}>Remove</button></div></div>)}
    {rows.length===0&&<p className="mu">No receipts found.</p>}
    <p className="mu">Photos are in the Drive of whoever saved them. Share the “Family Budget Receipts” folder so your partner can open them.</p>
  </>;
}
