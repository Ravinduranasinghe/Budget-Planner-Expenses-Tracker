import React,{useState} from 'react';
import {fmt} from '../lib/money';
import {Sheet,Seg,whole,digits} from './ui';
import {goalState,priceLogRows,estimateHistory,emergencyState} from '../phase4/goals';
import {emergencyTarget} from '../phase4/calc';

const signed=n=>`${n>0?'+':n<0?'-':''}${fmt(Math.abs(n))}`;
const pctText=p=>p===null?'n/a':`${p>0?'+':''}${p}%`;
const monthText=n=>n===null?'—':n===0?'Target met':`${n} month${n===1?'':'s'}`;
const progressWidth=p=>p===null?0:Math.min(100,Math.max(0,Math.round(p*100)));

function ProjectionText({p,label='target'}){
  if(!p)return null;
  if(p.average===null)return <p className="mu">{p.assumptions}.</p>;
  const range=p.range&&p.range.best!==null&&p.range.worst!==null
    ?` Range ${p.range.best===p.range.worst?`${p.range.best}`:`${p.range.best}–${p.range.worst}`} months.`:'';
  return <p className="mu">At the recent net saving of {fmt(p.average)} a month, {p.months===null?`the ${label} is not reached at this rate`:`about ${monthText(p.months)} to go`}.{range}</p>;
}

// F-63 to F-66/F-68/F-193: the goal half of a Bike or Housing fund card.
export function GoalPanel({fid,name,fund={},monthly=0,entries=[],today,onSaveEstimate=()=>{},onSaveQuote=()=>{}}){
  const [sheet,setSheet]=useState(null);
  const g=goalState({fund,monthlyContribution:monthly,entries,today});
  const est=g.estimate,pr=g.progress,log=priceLogRows(fund);
  const chart=g.estimates.slice(-6),max=Math.max(1,...chart.map(e=>e.amount));
  return <div className="sub" style={{marginTop:6}}>
    <div className="row"><span>Current estimate</span><b>{est?fmt(est.amount):'Not set'}</b></div>
    {!est?<p className="mu">No estimate yet. The fund just collects; add a model or quote when you are ready and progress starts from that figure.</p>:<>
      <div className="bar"><i style={{width:progressWidth(pr.progress)+'%'}}/></div>
      <div className="row mu">
        <span>{fmt(fund.balance||0)} of {fmt(est.amount)} · {pr.progress===null?0:Math.round(pr.progress*100)}%</span>
        <span>{pr.ready?'Ready':pr.monthsToGoal===null?'No monthly saving':`${monthText(pr.monthsToGoal)} to go`}</span>
      </div>
      <p className="mu">Updated {est.date||'date not recorded'}{est.source?` · ${est.source}`:''}{g.stale?` · ${g.daysSinceEstimate} days old, refresh it monthly`:''}.</p>
      {g.gapChange&&<p className="mu">Gap since the previous estimate: {signed(g.gapChange.change)} (from {fmt(g.gapChange.previousGap)} to {fmt(g.gapChange.latestGap)}).</p>}
      {g.priceAlert.alert&&<div className="warnbox" role="alert">The estimate rose {fmt(g.priceAlert.rise)} since {g.estimates[0].date}, more than the {fmt(g.priceAlert.contributions)} added to this fund in that time. The goal is moving away; raise the contribution or revisit the plan.</div>}
      {pr.ready&&<p className="mu" style={{color:'var(--ok)'}}>The balance covers the latest estimate. Use the buy-or-lease check below (Bike) or start the work (Housing) when you are ready.</p>}
      <ProjectionText p={g.projection} label="estimate"/>
    </>}
    <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}>
      <button className="ghost sm" onClick={()=>setSheet('estimate')}>Update estimate</button>
      <button className="ghost sm" onClick={()=>setSheet('quote')}>Add price quote</button>
    </div>
    {chart.length>1&&<div aria-label={`${name} estimate history`} style={{marginTop:6}}>
      <p className="mu">Estimate history</p>
      {chart.map(e=><div key={e.id} className="row" style={{margin:'3px 0',fontSize:'.8rem'}}>
        <span style={{minWidth:76}}>{e.date||'—'}</span>
        <span className="bar" style={{flex:1,margin:0}}><i style={{width:Math.max(2,Math.round(e.amount/max*100))+'%'}}/></span>
        <span style={{minWidth:86,textAlign:'right'}}>{fmt(e.amount)}</span>
      </div>)}
    </div>}
    {log.length>0&&<details><summary className="mu">Price log ({log.length})</summary>
      {[...log].reverse().slice(0,20).map(e=><div key={e.id} className="row mu" style={{padding:'3px 0'}}>
        <span>{e.date} · {e.label}{e.source?` · ${e.source}`:''}{e.note?` · ${e.note}`:''}</span>
        <span>{fmt(e.amount)}{e.change!==null&&<> <span style={{color:e.change>0?'var(--over)':'var(--ok)'}}>{signed(e.change)} ({pctText(e.pct)})</span></>}</span>
      </div>)}
    </details>}
    {sheet==='estimate'&&<EstimateForm fund={fund} today={today} onClose={()=>setSheet(null)} onSave={v=>{onSaveEstimate(v);setSheet(null);}}/>}
    {sheet==='quote'&&<QuoteForm fid={fid} today={today} onClose={()=>setSheet(null)} onSave={v=>{onSaveQuote(v);setSheet(null);}}/>}
  </div>;
}

function EstimateForm({fund,today,onSave,onClose}){
  const last=estimateHistory(fund).slice(-1)[0];
  const [a,setA]=useState(String(last?.amount||fund?.estimate||fund?.check?.price||''));
  const [d,setD]=useState(today);
  const [src,setSrc]=useState(last?.source||'');
  const [note,setNote]=useState('');
  return <Sheet title="Update the goal estimate" onClose={onClose}>
    <p className="mu">The old figure stays in the dated history. Progress, months to goal and the price-gap check recalculate immediately.</p>
    <label className="mu">Current estimate (Rs.)<input inputMode="numeric" value={a} onChange={e=>setA(digits(e.target.value))}/></label>
    <label className="mu">Date<input type="date" value={d} onChange={e=>setD(e.target.value)}/></label>
    <input placeholder="Source (dealer, quote, market)" value={src} onChange={e=>setSrc(e.target.value)}/>
    <input placeholder="Note (optional)" value={note} onChange={e=>setNote(e.target.value)}/>
    <button disabled={!(whole(a)>0)||!d} onClick={()=>onSave({amount:whole(a),date:d,source:src.trim(),note:note.trim()})}>Save estimate</button>
  </Sheet>;
}

function QuoteForm({fid,today,onSave,onClose}){
  const [label,setLabel]=useState('');
  const [a,setA]=useState('');
  const [d,setD]=useState(today);
  const [src,setSrc]=useState('');
  const [note,setNote]=useState('');
  const hint=fid==='housing'?'Cement, steel, labour, finishing':'Bike model, dealer quote';
  return <Sheet title="Add a price quote" onClose={onClose}>
    <p className="mu">A dated quote with its source. The price log keeps each item separate, so cement is not compared with labour.</p>
    <input placeholder={`Item (${hint})`} value={label} onChange={e=>setLabel(e.target.value)}/>
    <label className="mu">Quoted price (Rs.)<input inputMode="numeric" value={a} onChange={e=>setA(digits(e.target.value))}/></label>
    <label className="mu">Date<input type="date" value={d} onChange={e=>setD(e.target.value)}/></label>
    <input placeholder="Source (shop, supplier, website)" value={src} onChange={e=>setSrc(e.target.value)}/>
    <input placeholder="Note (optional)" value={note} onChange={e=>setNote(e.target.value)}/>
    <button disabled={!label.trim()||!(whole(a)>0)||!d} onClick={()=>onSave({label:label.trim(),amount:whole(a),date:d,source:src.trim(),note:note.trim()})}>Save quote</button>
  </Sheet>;
}

// F-78/F-193: the emergency reserve target and its projection inside the Savings card.
export function EmergencyPanel({fund={},cats=[],entries=[],today,onSaveTarget=()=>{}}){
  const [sheet,setSheet]=useState(false);
  const e=emergencyState({fund,cats,entries,today});
  return <div className="sub" style={{marginTop:6}}>
    <div className="row"><span>Emergency & medical target</span><b>{fmt(e.target)}</b></div>
    <div className="bar"><i style={{width:progressWidth(e.progress)+'%'}}/></div>
    <div className="row mu">
      <span>{fmt(e.saved)} saved · {e.progress===null?0:Math.round(e.progress*100)}%</span>
      <span>{monthText(e.monthsToTarget)}</span>
    </div>
    <p className="mu">
      {e.mode==='fixed'?`Fixed target`:e.months===3&&!e.configured?`Default: 3 months of living costs`:`${e.months} months of living costs`}
      {' · '}living costs {fmt(e.living)} a month
      {e.monthlySource==='plan'?` · using the Savings plan of ${fmt(e.monthly)} until there is contribution history`:e.monthly>0?` · recent reserve saving ${fmt(e.monthly)} a month`:''}.
    </p>
    {e.target>0&&e.progress!==null&&e.progress>=1&&<p className="mu" style={{color:'var(--ok)'}}>The reserve covers the target.</p>}
    <ProjectionText p={e.projection} label="emergency target"/>
    <button className="ghost sm" style={{marginTop:6}} onClick={()=>setSheet(true)}>Change target</button>
    {sheet&&<TargetForm e={e} onClose={()=>setSheet(false)} onSave={v=>{onSaveTarget(v);setSheet(false);}}/>}
  </div>;
}

function TargetForm({e,onSave,onClose}){
  const [mode,setMode]=useState(e.mode);
  const [months,setMonths]=useState(String(e.months));
  const [amount,setAmount]=useState(String(e.mode==='fixed'?e.target:''));
  const preview=mode==='fixed'?whole(amount):emergencyTarget(whole(months),e.living);
  return <Sheet title="Emergency & medical target" onClose={onClose}>
    <p className="mu">The reserve is the Emergency & medical part of Savings. Living costs are the planned Fixed, Transport, Essentials, Food and Miscellaneous lines.</p>
    <Seg value={mode} onChange={setMode} options={[['months','Months of living costs'],['fixed','Fixed amount']]}/>
    {mode==='months'
      ?<label className="mu">How many months?<select value={months} onChange={e=>setMonths(e.target.value)}>{[1,2,3,4,5,6].map(n=><option key={n} value={n}>{n} month{n===1?'':'s'}</option>)}</select></label>
      :<label className="mu">Fixed target (Rs.)<input inputMode="numeric" value={amount} onChange={e=>setAmount(digits(e.target.value))}/></label>}
    <p className="mu">Target {fmt(preview)}{mode==='months'?` = ${months} × ${fmt(e.living)} living costs`:''}.</p>
    <button disabled={!(preview>0)} onClick={()=>onSave({mode,months:whole(months),amount:whole(amount)})}>Save target</button>
  </Sheet>;
}
