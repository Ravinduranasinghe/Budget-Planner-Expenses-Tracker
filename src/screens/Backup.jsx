import React,{useState} from 'react';
import {collectAll,recordBackup,restoreHousehold,setActiveHousehold} from '../data';
import {driveToken,backupToDrive,listBackups,loadBackup} from '../lib/drive';
import {makeBackup,csvFiles,isOlderThan} from '../lib/backup';import {migrateBackup,schemaOf} from '../lib/migrate';
import {makeZip} from '../lib/zip';import {saveFile} from '../lib/files';
import {Sheet,fire} from './ui';

const README=`Family Budget export
====================
backup.json   Everything in one file: {app, schema, createdAt, counts, data}. data holds one list per collection
              (categories, expenses, transfers, presets, history, users, incomeSources, incomeReceipts, templateItems,
              pawns, renewals, lists, listItems, periods, summaries) plus the household settings.
              Timestamps are written as {"_t": milliseconds since 1970}. Amounts are whole Sri Lankan rupees.
CSV files     expenses.csv, income.csv, categories.csv, history.csv, pawns.csv. Open in any spreadsheet.
              Text that starts with = + - or @ is prefixed with an apostrophe so it is never run as a formula.
Receipt images are not part of this version.
`;
const when=ms=>ms?new Date(ms).toLocaleString('en-GB'):'never';

// F-92 backup, F-93 restore preview, F-162 recovery into a new household, F-182 verification, F-184 local export, F-198 portable export.
export default function Backup({hid,user,H,households,onSwitched}){
  const [busy,setBusy]=useState(''),[msg,setMsg]=useState(null),[files,setFiles]=useState(null),[prev,setPrev]=useState(null);
  const stale=isOlderThan(H.lastVerifiedBackup,24);
  const run=async()=>{
    setMsg(null);setBusy('Waiting for Google');
    try{await driveToken();setBusy('Reading your data');const data=await collectAll(hid),res=await backupToDrive(data,setBusy);
      await recordBackup(hid,user,res.verified?res:{verified:false,error:res.error,driveFileId:res.driveFileId||null});
      setMsg(res.verified?{ok:true,t:`Backup verified: ${res.counts.expenses||0} expenses, ${res.counts.history||0} history entries.${res.csvOk?'':' CSV copies could not be saved.'}`}:{t:`Backup failed verification: ${res.error}. Your data is safe and the last good backup is unchanged.`});}
    catch(e){fire(recordBackup(hid,user,{verified:false,error:e.message}));setMsg({t:`Backup did not finish: ${e.message}. Your data is safe and the last good backup is unchanged.`});}
    setBusy('');
  };
  const local=async()=>{
    setMsg(null);setBusy('Reading your data');
    try{const data=await collectAll(hid),b=await makeBackup(data),d=new Date().toISOString().slice(0,10);
      const z=makeZip([{name:'backup.json',data:b.body},...Object.entries(csvFiles(data)).map(([name,data])=>({name,data})),{name:'README.txt',data:README}]);
      saveFile(`family-budget-export-${d}.zip`,z,'application/zip');setMsg({ok:true,t:'Downloaded. Keep it somewhere safe; it contains all your household data.'});}
    catch(e){setMsg({t:`Could not export: ${e.message}`});}
    setBusy('');
  };
  const choose=async()=>{setMsg(null);setBusy('Waiting for Google');try{const t=await driveToken();setBusy('Finding backups');setFiles(await listBackups(t));}catch(e){setMsg({t:e.message});}setBusy('');};
  const open=async f=>{setBusy('Checking the backup');try{const r=await loadBackup(f);if(!r.ok)setMsg({t:`This backup failed its integrity check (${r.reason}). It was not used.`});else{const m=migrateBackup(r.parsed);if(m.ok)setPrev({f,p:m.parsed,from:m.from,applied:m.applied});else if(m.newer)setPrev({f,p:r.parsed,from:m.from,newer:true});else setMsg({t:m.reason});}}catch(e){setMsg({t:e.message});}setBusy('');};
  const restore=async()=>{
    setBusy('Restoring 0%');
    try{const nid=await restoreHousehold(user,prev.p.data,(i,n)=>setBusy(`Restoring ${Math.round(i/n*100)}%`));setActiveHousehold(nid);setPrev(null);setFiles(null);onSwitched();}
    catch(e){setMsg({t:`Restore did not finish: ${e.message}. Nothing was changed in your current household.`});}
    setBusy('');
  };
  const c=prev?.p.counts||{};
  return <>
    <div className="card"><h2>Backup to Google Drive</h2>
      <p>Last verified backup: <b style={{color:stale?'var(--over)':'var(--ok)'}}>{when(H.lastVerifiedBackup)}</b></p>
      {stale&&<div className="warnbox overbox">{H.lastVerifiedBackup?'The last verified backup is older than 24 hours.':'No verified backup yet.'} Tap the button to back up.</div>}
      {H.lastBackupError&&<div className="warnbox overbox">Last attempt failed ({when(H.lastBackupError.at)}): {H.lastBackupError.reason}</div>}
      <button disabled={!!busy} onClick={run}>{busy&&!prev?busy+'…':'Back up now'}</button>
      <p className="mu">Saves one JSON file and CSV copies in a Drive folder called "Family Budget Backups". A backup only counts after it is downloaded again and its checksum and record counts match. Older backups are never deleted. The app cannot run in the background on the free plan, so open it and tap this when the banner asks.</p>
      {msg&&<p style={{color:msg.ok?'var(--ok)':'var(--over)'}} role="status">{msg.t}</p>}</div>
    <div className="card"><h2>Restore</h2>
      <p className="mu">Restores a verified backup into a NEW household and switches this phone to it. Your current household is not changed or replaced. Afterwards, create a new invite code for your wife.</p>
      <button className="ghost" disabled={!!busy} onClick={choose}>Choose a backup from Drive</button></div>
    <div className="card"><h2>Download a copy</h2>
      <p className="mu">One .zip with the full JSON and CSV files. It needs no Google Drive, so it works even if Drive access is lost. Losing Drive access or signing out never deletes your live data.</p>
      <button className="ghost" disabled={!!busy} onClick={local}>Download export (.zip)</button></div>
    {households.length>1&&<div className="card"><h2>Households on this account</h2>{households.map(h=><div key={h.id} className="row" style={{marginTop:8}}><span>{h.name||'Household'}{h.restoredFrom&&<span className="badge"> restored</span>}<br/><span className="mu">{h.createdAt?.toDate?.().toLocaleDateString('en-GB')||''}{h.id===hid?' · current':''}</span></span>
      {h.id!==hid&&<button className="ghost sm" onClick={()=>{setActiveHousehold(h.id);onSwitched();}}>Switch</button>}</div>)}</div>}
    {files&&!prev&&<Sheet title="Choose a backup" onClose={()=>setFiles(null)}>
      {files.length===0&&<p className="mu">No backups found in Drive.</p>}
      {files.map(f=><button key={f.id} className="ghost" disabled={!!busy} onClick={()=>open(f)}>{new Date(f.createdTime).toLocaleString('en-GB')}</button>)}
      {busy&&<p className="mu">{busy}…</p>}{msg&&<p style={{color:'var(--over)'}}>{msg.t}</p>}</Sheet>}
    {prev&&<Sheet title="Restore preview" onClose={()=>!busy&&setPrev(null)}>
      <p>Backup made <b>{new Date(prev.p.createdAt).toLocaleString('en-GB')}</b> · schema {schemaOf(prev.from)}</p>
      {prev.applied?.length>0&&<p className="mu">This backup is from an older version. It will be upgraded to schema {prev.p.schema} while it is restored ({prev.applied.join(', ')}). The backup file itself is not changed.</p>}
      <p className="mu">Integrity check passed (checksum and record counts). Contains {c.expenses||0} expenses, {c.categories||0} categories, {c.history||0} history entries, {c.incomeReceipts||0} income entries, {c.pawns||0} pawn loans, {c.listItems||0} shopping items. Receipt images: none in this version.</p>
      {prev.newer&&<div className="warnbox overbox">This backup was made by a newer version of the app and cannot be restored here.</div>}
      <button disabled={!!busy||prev.newer} onClick={restore}>{busy||'Restore into a new household'}</button>
      <button className="ghost" disabled={!!busy} onClick={()=>setPrev(null)}>Cancel</button>
      {msg&&<p style={{color:'var(--over)'}}>{msg.t}</p>}</Sheet>}
  </>;
}
