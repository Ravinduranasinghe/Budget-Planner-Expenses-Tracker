import React from 'react';
const BADGE={over:'Urgent',warn:'Watch',info:'Info'};
// F-203: one screen listing open issues. It only reads records; nothing is changed from here.
export function HealthView({issues=[],today,period,onGo}){
  const urgent=issues.filter(x=>x.level==='over'),watch=issues.filter(x=>x.level!=='over');
  return <>
    <div className="card"><div className="row"><h2>Household health</h2><span className="badge">{issues.length} open</span></div>
      <p className="mu">Checks run when you open this screen. Nothing here changes your plan or records.</p>
      {period?<p className="mu">Current period {period.label||period.start} · checked {today}</p>:<p className="mu">No period is open yet.</p>}</div>
    {issues.length===0&&<div className="card"><b>Everything looks good.</b><p className="mu">No open issues.</p></div>}
    {[['Urgent',urgent],['Watch',watch]].map(([title,list])=>list.length>0&&<div key={title}>
      <h2 style={{marginTop:16}}>{title} ({list.length})</h2>
      {list.map(x=><div key={x.id} className="card">
        <div className="row"><b>{x.title}</b><span className="badge">{BADGE[x.level]||'Watch'}</span></div>
        <div className="mu">{x.detail}</div>
        {x.go&&<button className="ghost sm" onClick={()=>onGo(x.go)}>Open {x.goLabel||x.go}</button>}
      </div>)}
    </div>)}
  </>;
}
export default function Health(props){return <HealthView {...props}/>;}
