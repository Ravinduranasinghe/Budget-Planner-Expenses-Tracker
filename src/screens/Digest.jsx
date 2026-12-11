import React from 'react';
import {fmt} from '../lib/money';
// F-209: the weekly digest shown when the app opens. It is a summary only; the links open the real screens.
export default function DigestCard({digest,onGo,onHide,money=fmt}){
  if(!digest)return null;
  const {week,spent,remaining,overBy,due=[],dueTotal,pending,online,backupError,backupStale}=digest;
  return <div className="card digest">
    <div className="row"><h2>This week</h2><span className="mu">{week||'Weekly summary'}</span></div>
    <div className="row"><span>Spent so far this period</span><b>{money(spent)}</b></div>
    <div className="row"><span>Remaining for spending</span><b>{money(remaining)}</b></div>
    {overBy>0&&<p style={{color:'var(--over)'}}>Over the spending plan by {money(overBy)}.</p>}
    <div className="row"><span>Due in the next 14 days</span><b>{due.length}</b></div>
    {due.length>0&&<p className="mu">{due.slice(0,5).map(r=>`${r.name} ${money(r.left)} on ${r.due}`).join(' · ')}{due.length>5?` · +${due.length-5} more`:''}{dueTotal?` · ${money(dueTotal)} in total`:''}</p>}
    {online===false&&<p className="mu">This phone is offline. New entries stay on this device until the connection returns.</p>}
    {pending&&<p className="mu">Saved on this device, waiting to sync.</p>}
    {backupError&&<p className="mu">The last backup failed: {String(backupError.reason||backupError)}.</p>}
    {!backupError&&backupStale&&<p className="mu">The last verified backup is stale.</p>}
    <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
      {due.length>0&&<button className="ghost sm" onClick={()=>onGo('bills')}>Bills</button>}
      <button className="ghost sm" onClick={()=>onGo('health')}>Health check</button>
      <button className="ghost sm" onClick={onHide}>Hide for this week</button>
    </div>
  </div>;
}
