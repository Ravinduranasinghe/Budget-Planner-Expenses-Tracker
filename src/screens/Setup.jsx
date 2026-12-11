import React from 'react';
import {setupSummary} from '../lib/setup';

const STATE={done:'Done',skipped:'Skipped',todo:'Not started'};
const stateColor={done:'var(--ok)',skipped:'var(--over)',todo:'var(--mu)'};

// F-152: the compact dashboard card. It never hides a skipped step: skipped is still "to finish".
export function SetupCard({steps,onOpen,onSkip,onGo}){
  const summary=setupSummary(steps),open=(steps||[]).filter(s=>s.state!=='done');
  if(!open.length)return null;
  return <div className="infobox" role="status">
    <b>Setup: {summary.text}</b>
    <p className="mu">Every step can be skipped and finished later. Nothing here changes your money.</p>
    {open.slice(0,3).map(s=><div key={s.id} className="row" style={{alignItems:'flex-start',padding:'4px 0'}}>
      <span style={{flex:1}}><b>{s.label}</b><br/><span className="mu">{s.detail}</span></span>
      <span style={{display:'flex',gap:6,flexWrap:'wrap'}}>
        <button className="ghost sm" onClick={()=>onOpen(s)}>{s.state==='skipped'?'Finish':'Open'}</button>
        {s.state!=='skipped'&&<button className="ghost sm" onClick={()=>onSkip(s.id)}>Skip</button>}
      </span>
    </div>)}
    <button className="ghost sm" onClick={onGo}>View setup checklist</button>
  </div>;
}

// Full checklist: skip, finish or record a manual step as done.
export default function Setup({steps=[],onOpen,onSkip,onDone,onGo}){
  const summary=setupSummary(steps);
  return <>
    <div className="card">
      <div className="row"><h2>Setup checklist</h2><span className="tag">{summary.open?`${summary.open} open`:'Complete'}</span></div>
      <p className="mu">Skip any step and finish it later. The steps that need data (income, accounts, fund openings, partner) mark themselves done when that data exists.</p>
      {summary.open===0&&<p style={{color:'var(--ok)'}}>Everything is done or skipped. You can reopen a step at any time.</p>}
    </div>
    {steps.map(s=><div key={s.id} className="card">
      <div className="row"><b>{s.label}</b><span className="badge" style={{color:stateColor[s.state]}}>{STATE[s.state]}</span></div>
      <p className="mu">{s.detail}</p>
      <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
        <button className="ghost sm" onClick={()=>onOpen(s)}>{s.state==='skipped'?'Finish now':s.state==='done'?'Review':'Open'}</button>
        {s.state!=='done'&&s.state!=='skipped'&&<button className="ghost sm" onClick={()=>onSkip(s.id)}>Skip for now</button>}
        {s.state!=='done'&&<button className="ghost sm" onClick={()=>onDone(s.id)}>Mark done</button>}
      </div>
    </div>)}
    <button className="ghost" onClick={()=>onGo('home')}>Back to the budget</button>
  </>;
}
