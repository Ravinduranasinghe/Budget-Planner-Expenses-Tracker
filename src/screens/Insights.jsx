import React,{useMemo,useState} from 'react';
import {fmt} from '../lib/money';
import {checkIn,priceRises,whatIf,unusualSettings,itemSubTotals,suggestBudgets,DEFAULT_UNUSUAL} from '../phase5/insights';
// Phase 5a: check-in, price rises, item totals and the what-if planner. Read-only: nothing here writes to the ledger (F-204).
const Num=({v,on,...r})=><input type="number" inputMode="numeric" value={v} onChange={e=>on(e.target.value)} {...r}/>;
// F-55: one bar per recorded price, newest 12.
const PriceChart=({points})=>{const last=points.slice(-12),max=Math.max(...last.map(p=>p.price));
  return <div>{last.map(p=><div key={p.date} className="row mu"><span style={{width:90}}>{p.date}</span><span style={{flex:1}}><span style={{display:'block',height:8,borderRadius:4,background:'var(--ok)',width:`${Math.round(p.price/max*100)}%`}}/></span><span>{fmt(p.price)}</span></div>)}</div>;};
const SOURCE={set:'your monthly payment',instalment:'lease instalment',average:'your average so far'};
const debtLine=d=>{
  if(d.remaining===null)return 'no total set, so there is no clear date. Add a total on Debts.';
  if(d.remaining===0)return 'already cleared.';
  if(!d.source)return d.extra>0?`no usual payment recorded; ${fmt(d.extra)} a month alone clears it in ${d.monthsAfter} months.`:'add a usual monthly payment on Debts to see months.';
  return `clears in ${d.monthsAfter} months (was ${d.monthsBefore}), using ${SOURCE[d.source]} of ${fmt(d.monthly)}.`;
};
export function InsightsView({cats=[],sums={},period,today,H={},tpl=[],items=[],debts=[],funds={},income=0,payments=[],history=[],onSettings,onSuggest}){
  const ci=useMemo(()=>checkIn({cats,sums,period,today,H}),[cats,sums,period,today,H]);
  const rises=useMemo(()=>priceRises(tpl),[tpl]),subs=useMemo(()=>itemSubTotals(items),[items]);
  const [drop,setDrop]=useState(''),[rc,setRc]=useState(''),[rp,setRp]=useState(''),[dd,setDd]=useState(''),[da,setDa]=useState(''),[fc,setFc]=useState(''),[fm,setFm]=useState('');
  const goals=['bike','housing'].filter(id=>funds[id]).map(id=>({id,name:cats.find(c=>c.id===id)?.name||id,estimate:funds[id].estimate||0,balance:funds[id].balance||0,monthly:cats.find(c=>c.id===id)?.planned||0}));
  const sc={incomeDropPct:+drop||0,priceRises:rc&&+rp?[{categoryId:rc,pct:+rp}]:[],extraDebt:dd&&+da?{debtId:dd,amount:+da}:null,contribution:fc&&fm!==''?{fundId:fc,monthly:+fm}:null};
  const w=useMemo(()=>whatIf({cats,income,debts,goals,scenario:sc,payments,today}),[cats,income,debts,funds,payments,today,drop,rc,rp,dd,da,fc,fm]);
  const sug=useMemo(()=>suggestBudgets({cats,history}),[cats,history]);
  const [cd,setCd]=useState(H.checkinDay||15),u=unusualSettings(H),[mm,setMm]=useState(u.medianMultiple),[ap,setAp]=useState(u.averagePct);
  return <>
    <div className="card"><div className="row"><h2>Mid-month check-in</h2><span className="badge">{ci.due?'Due':`Day ${ci.day}`}</span></div>
      <p className="mu">{ci.gone}% of the period is gone. Safe to spend about <b>{fmt(ci.safe.perDay)}</b> a day for {ci.safe.daysLeft} days ({fmt(ci.safe.room)} left in spending lines).</p>
      {[['On track',ci.onTrack],['Spending fast',ci.fast],['Over budget',ci.over]].map(([t,l])=><div key={t}><b>{t} ({l.length})</b>{l.map(r=><div key={r.id} className="mu">{r.name}: {fmt(r.used)} of {fmt(r.planned)} ({r.pct}%)</div>)}</div>)}
      <p className="mu">Check-in day <Num v={cd} on={setCd} min="1" max="28" style={{width:70}}/> <button className="ghost sm" onClick={()=>onSettings?.({checkinDay:+cd})}>Save</button></p></div>
    <div className="card"><h2>Suggested budget</h2>
      {!sug.ready?<p className="mu">Needs 3 earlier months of records; {sug.have} so far.</p>:<><p className="mu">Average of the last 3 months beside the plan. Nothing changes until you confirm.</p>
        {sug.rows.map(r=><div key={r.id} className="row"><span>{r.name}<span className="mu"> plan {fmt(r.planned)} · average {fmt(r.average)}</span></span>
          {r.suggested!==null&&r.suggested!==r.planned&&<button className="ghost sm" onClick={()=>onSuggest?.(r)}>Use {fmt(r.suggested)}</button>}</div>)}</>}</div>
    <div className="card"><h2>Unusual-spending alerts</h2><p className="mu">Alerts never block saving. An expense is flagged above this many times the category median; a category above this percent of its 3-period average.</p>
      <p>× median <Num v={mm} on={setMm} step="0.5" style={{width:70}}/> · % of average <Num v={ap} on={setAp} style={{width:80}}/> <button className="ghost sm" onClick={()=>onSettings?.({unusual:{medianMultiple:+mm||DEFAULT_UNUSUAL.medianMultiple,averagePct:+ap||DEFAULT_UNUSUAL.averagePct}})}>Save</button></p></div>
    <div className="card"><h2>Price rises since first record</h2>
      {rises.length===0?<p className="mu">Needs at least two recorded prices for an item. Prices are recorded each time you tick a template item.</p>:rises.slice(0,10).map(r=><details key={r.id}><summary className="row"><span>{r.name}<span className="mu"> {fmt(r.first.price)} → {fmt(r.latest.price)}</span></span><b>{r.changePct>0?'+':''}{r.changePct}%</b></summary><PriceChart points={r.points}/></details>)}</div>
    {subs.length>0&&<div className="card"><h2>This month by item type</h2>{subs.map(s=><div key={s.sub} className="row"><span>{s.sub} <span className="mu">({s.count})</span></span><b>{fmt(s.total)}</b></div>)}</div>}
    <div className="card"><h2>What-if planner</h2><p className="mu">Try a change and see the effect. Nothing is saved.</p>
      <label>Income drop % <Num v={drop} on={setDrop} placeholder="0"/></label>
      <label>Price rise in <select value={rc} onChange={e=>setRc(e.target.value)}><option value="">none</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select> by % <Num v={rp} on={setRp} placeholder="0"/></label>
      <label>Extra payment on <select value={dd} onChange={e=>setDd(e.target.value)}><option value="">none</option>{debts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select> Rs. <Num v={da} on={setDa} placeholder="0"/></label>
      <label>New monthly contribution to <select value={fc} onChange={e=>setFc(e.target.value)}><option value="">none</option>{goals.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select> Rs. <Num v={fm} on={setFm} placeholder="0"/></label>
      <p><b>Income {fmt(w.income)}</b> · planned {fmt(w.planned)} · {w.unallocated<0?<b>short by {fmt(-w.unallocated)}</b>:`unallocated ${fmt(w.unallocated)}`}</p>
      {w.rows.map(r=><div key={r.id} className="mu">{r.name}: {fmt(r.before)} → {fmt(r.after)}</div>)}
      {w.debtRows.map(d=><div key={d.id} className="mu">{d.name}: {debtLine(d)}</div>)}
      {w.goalRows.map(g=><div key={g.id} className="mu">{g.name}: {g.monthsAfter??'n/a'} months to goal (was {g.monthsBefore??'n/a'})</div>)}</div>
  </>;
}
export default function Insights(p){return <InsightsView {...p}/>;}
