import React,{useState} from 'react';
import {saveDocument,removeDocument} from '../data3';
import {uploadDocument} from '../lib/drive';
import {DOC_KINDS,MAX_FILE,driveLink} from '../lib/vault';
import {saveError} from './ui';

export default function Vault({hid,user,today,vault,pawns,debts}){
  const [kind,setKind]=useState('ticket'),[name,setName]=useState(''),[link,setLink]=useState(''),[expiry,setExpiry]=useState(''),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[key,setKey]=useState(0);
  const records=[...pawns.map(p=>[p.id,`Pawn: ${p.item}`]),...debts.map(d=>[d.id,d.name])],label=id=>records.find(r=>r[0]===id)?.[1];
  const save=async()=>{
    if(!navigator.onLine)return alert('This needs a connection.');
    if(file.size>MAX_FILE)return alert('Choose a file under 5 MB.');
    setBusy(true);
    try{const driveFileId=await uploadDocument(file);
      await saveDocument(hid,user,{kind,name:name.trim()||file.name,linkId:link||null,expiry:expiry||null,driveFileId});
      setName('');setLink('');setExpiry('');setFile(null);setKey(k=>k+1);
    }catch(e){saveError(e);}
    setBusy(false);
  };
  return <>
    {vault.filter(d=>!d.removed).map(d=><div key={d.id} className="card">
      <div className="row"><b>{d.name}</b><span className="tag">{DOC_KINDS.find(k=>k[0]===d.kind)?.[1]}</span></div>
      <div className="mu">{label(d.linkId)?`${label(d.linkId)} · `:''}added by {d.byName||'—'}{d.expiry?` · ${d.expiry<today?'expired':'expires'} ${d.expiry}`:''}</div>
      <div style={{display:'flex',gap:12,marginTop:6,alignItems:'center'}}><a href={driveLink(d.driveFileId)} target="_blank" rel="noreferrer">Open in Drive</a>
        <button className="ghost sm" onClick={()=>confirm('Remove from this list? The file stays in Google Drive.')&&removeDocument(hid,user,d).catch(e=>saveError(e))}>Remove</button></div></div>)}
    <div className="card"><h2>Add a document</h2>
      <p className="mu">Saved in your own Google Drive. To let your partner open it, share the “Family Budget Documents” folder with them in Drive.</p>
      <select aria-label="Kind" value={kind} onChange={e=>setKind(e.target.value)}>{DOC_KINDS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
      <input placeholder="Name (optional)" value={name} onChange={e=>setName(e.target.value)}/>
      {records.length>0&&<select aria-label="Related record" value={link} onChange={e=>setLink(e.target.value)}><option value="">Related record (optional)</option>{records.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>}
      <label className="mu">Expiry date (optional)<input type="date" value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>
      <input key={key} type="file" accept="image/*,application/pdf" aria-label="Photo or PDF" onChange={e=>setFile(e.target.files[0]||null)}/>
      <button disabled={!file||busy} onClick={save}>{busy?'Uploading…':'Upload'}</button></div>
  </>;
}
