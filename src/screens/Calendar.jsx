import React from 'react';
import {fmt} from '../lib/money';import {buildIcs} from '../lib/pawn';import {saveFile} from '../lib/files';
import {calendarEvents,dueWithin} from '../lib/calendar';
import {sinkingItems} from '../phase4/sinking';
const month=d=>new Date(`${d.slice(0,7)}-01T00:00:00Z`).toLocaleString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});

export default function Calendar({steps=[30,14,7,1],today,bills,billMonths,pawns,debts,vault=[],funds={},onGo}){
  const ev=calendarEvents({bills,billMonths,pawns,debts,vault,sinking:sinkingItems(funds.savings)},today);
  const file=()=>saveFile('family-budget-calendar.ics',buildIcs(ev.map(e=>({...e,desc:`${e.desc?e.desc+' ':''}${e.amount>0?`Amount Rs. ${e.amount}.`:''}`})),new Date(),steps),'text/calendar');
  return <>
    <div className="card"><div className="row"><span>Due in the next 30 days (including overdue)</span><b>{fmt(dueWithin(ev,today,30))}</b></div>
      <p className="mu">Bills and lease instalments for 3 months ahead, every pawn renewal (with estimated interest), and sinking-fund targets for the next 12 months.</p>
      {ev.length>0&&<button className="ghost sm" onClick={file}>Download calendar file (.ics)</button>}</div>
    {ev.length===0&&<p className="mu">Nothing scheduled. Add bills or pawn loans and they appear here.</p>}
    {ev.map((e,i)=><React.Fragment key={e.uid}>
      {(i===0||ev[i-1].date.slice(0,7)!==e.date.slice(0,7))&&<h2 style={{marginTop:12}}>{month(e.date)}</h2>}
      <button className="ghost" style={{display:'block',width:'100%',textAlign:'left',margin:'6px 0',borderColor:e.date<today?'var(--over)':undefined}} onClick={()=>onGo(e.go)}>
        <div className="row"><b>{e.date.slice(8)} · {e.title}</b><span>{e.amount>0?fmt(e.amount):''}</span></div>
        {(e.date<today||e.note)&&<div className="mu">{e.date<today?'Overdue':''}{e.date<today&&e.note?' · ':''}{e.note}</div>}</button>
    </React.Fragment>)}
  </>;
}
