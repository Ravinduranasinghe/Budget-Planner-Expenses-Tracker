import React from 'react';

// F-46: shown inside an overspent (or already covered) category card on Home. Nothing moves until a person taps and confirms the transfer.
export default function CoverageNote({row,money,names={},nameOf=id=>id,onMove,onFunds}){
  if(!row)return null;
  const day=t=>{const d=t?.toDate?.();return d?d.toLocaleDateString('en-GB'):'';};
  return <div className="coverage" data-testid={`coverage-${row.id}`}>
    {row.covered>0&&<p className="mu"><b>Covered {money(row.covered)}</b> of {money(row.shortfall)}:{' '}
      {row.coveredBy.map(c=>`${money(c.amount)} from ${nameOf(c.fromId)}${c.by&&names[c.by]?` · ${names[c.by]}`:''}${day(c.at)?` · ${day(c.at)}`:''}${c.reason?` · "${c.reason}"`:''}`).join('; ')}.</p>}
    {row.remaining>0&&<div className="warnbox overbox" role="status">
      <b>Over by {money(row.remaining)}.</b>{' '}
      {row.proposal.length>0
        ?<>Proposed cover, in order: {row.proposal.map((s,i)=><React.Fragment key={s.key}>{i>0&&', then '}{s.label} {money(s.amount)}</React.Fragment>)}.</>
        :<>No line has room to cover this.</>}
      {row.uncovered>0&&row.proposal.length>0&&<> {money(row.uncovered)} would still be uncovered.</>}
      {row.proposal.map(s=><div key={s.key}>{s.kind==='line'
        ?<button className="ghost sm" onClick={()=>onMove?.({from:s.id,to:row.id,amt:s.amount})}>Cover {money(s.amount)} from {s.label}</button>
        :<button className="ghost sm" onClick={()=>onFunds?.()}>{s.label} has {money(s.amount)}: open Funds to draw it</button>}</div>)}
    </div>}
  </div>;
}
