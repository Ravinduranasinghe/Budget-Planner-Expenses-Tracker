import React,{useEffect,useState} from 'react';
import {migrateHousehold} from '../data';
import {planMigration} from '../lib/migrate';

// F-183: a household written by an older build is upgraded before the app opens; one written by a newer build is never opened (this older code could damage it).
export default function SchemaGate({hh,onSignOut,children}){
  const plan=planMigration(hh.schema);
  const [st,setSt]=useState(plan.newer?'newer':plan.steps.length?'check':'ok'),[err,setErr]=useState('');
  const run=async()=>{setSt('busy');setErr('');const r=await migrateHousehold(hh.id,hh);if(r.ok)setSt('ok');else{setErr(r.reason);setSt(r.newer?'newer':'failed');}};
  useEffect(()=>{if(st==='check')run();},[]);
  if(st==='ok')return children;
  if(st==='newer')return <main><h1>Update needed</h1><div className="card"><p>{err||plan.reason}</p><p className="mu">Your data has not been changed. Reload the page (or reinstall the app from the home screen) to get the latest version.</p><button onClick={()=>location.reload()}>Reload</button> <button className="ghost" onClick={onSignOut}>Sign out</button></div></main>;
  if(st==='failed')return <main><h1>Upgrading your data</h1><div className="card"><p style={{color:'var(--over)'}} role="alert">{err}</p><button onClick={run}>Try again</button> <button className="ghost" onClick={onSignOut}>Sign out</button></div></main>;
  return <main><p>Upgrading your data…</p></main>;
}
