import React from 'react';
import {DEFAULT_PREFS} from '../lib/notify';
const LABELS=[['allocation','Allocated more than income'],['income','Income late or short'],['warn','Category reaches your alert share'],['over','Category goes over budget'],['partner','Changes made by your partner']];
// F-163: one list; preferences are per user and saved on the user's own record.
export default function Inbox({notes,prefs,onPrefs,onSeen}){
  const P={...DEFAULT_PREFS,...prefs};
  return <>
    <div className="row"><h2>Notifications</h2><button className="ghost sm" onClick={onSeen}>Mark all read</button></div>
    <div className="infobox"><b>Checked when you open the app</b>
      <p className="mu">The free plan cannot run in the background, so alerts and reminders are worked out each time the app opens; nothing is pushed to the phone while it is closed. For alarms you can rely on, open Calendar and download the calendar file (.ics).</p></div>
    {notes.length===0&&<p className="mu">Nothing needs your attention.</p>}
    {[...notes].sort((a,b)=>(b.at||0)-(a.at||0)).map(n=><div key={n.id} className={`card ${n.unread?'unread':''}`}>
      <div className="row"><b>{n.title}</b>{n.level!=='info'&&<span className="badge">{n.level==='over'?'Urgent':'Watch'}</span>}</div>
      {n.text&&<div className="mu">{n.text}</div>}{n.at?<div className="mu">{new Date(n.at).toLocaleString('en-GB')}</div>:null}</div>)}
    <div className="card"><h2>My preferences</h2><p className="mu">Only for you. Your partner keeps their own.</p>
      {LABELS.map(([k,l])=><label key={k} className="row" style={{marginTop:8}}><span>{l}</span><input type="checkbox" style={{width:28,minHeight:28}} checked={P[k]} onChange={e=>onPrefs({...P,[k]:e.target.checked})}/></label>)}</div>
  </>;
}
