import React,{useEffect,useMemo,useState} from 'react';
import {fmt} from '../lib/money';
import {FUND_IDS,BUCKETS} from '../lib/funds';
import {startPeriod} from '../data';
import {closePeriod,reopenPeriod,markPeriodRestated,recordLeftoverTransfer,changePeriodStartDay,loadPeriods} from '../data7';
import {buildCloseModel,compareClose,periodStatus,statusText,isClosed,planMap,safeStartDays} from '../phase4/periods';
import {Sheet,whole,digits} from './ui';
import {reportFailure,isWriteFailure} from '../lib/sync';

const online=()=>navigator.onLine;
const when=v=>{if(!v)return '';if(typeof v==='string')return v.slice(0,10);if(v.toDate)return v.toDate().toISOString().slice(0,10);if(v.seconds)return new Date(v.seconds*1000).toISOString().slice(0,10);return '';};
const COLORS={done:'var(--ok)',warn:'var(--over)',todo:'var(--mu)',info:'var(--mu)'};
const ICONS={done:'✓',warn:'!',todo:'•',info:'i'};

// F-178/F-210: month close, the guided checklist, reopen/restate and the leftover review.
export default function Period({hid,user,startDay,today,period,p,cats,allCats,sums,income,receipts,bills,billMonths,contribRows,funds,accounts,debts=[],pawns=[],draws=[],H,recs=[],onGo=()=>{}}){
  const [recent,setRecent]=useState(null),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[sheet,setSheet]=useState(null);
  const [reviewed,setReviewed]=useState(false),[note,setNote]=useState('');
  const load=()=>loadPeriods(hid).then(setRecent).catch(e=>setErr(e.message));
  useEffect(()=>{load();},[hid]);
  useEffect(()=>{setReviewed(false);setNote('');setErr('');},[p.id,period?.status]);
  const model=useMemo(()=>buildCloseModel({
    period,cats:allCats?.length?allCats:cats,sums,income,bills,billMonths,contribRows,accounts,
    reconciliations:recs,funds,debts,pawns,draws,lastVerifiedBackup:H.lastVerifiedBackup,backupError:H.lastBackupError,
    leftoversReviewed:reviewed,today,
  }),[period,allCats,cats,sums,income,bills,billMonths,contribRows,accounts,recs,funds,debts,pawns,draws,H.lastVerifiedBackup,H.lastBackupError,reviewed,today]);
  const drift=useMemo(()=>period?.close?compareClose(period.close,{plan:planMap(period),sums}):null,[period,sums]);
  const status=periodStatus(period),safeDays=isClosed(period)?safeStartDays(today,p):[];
  const act=async(fn,ok)=>{
    if(!online())return alert('This needs a connection.');
    setBusy(true);setErr('');
    try{const r=await fn();await load();if(ok)alert(ok(r));return r;}
    catch(e){
      if(isWriteFailure(e))reportFailure(globalThis.crypto?.randomUUID?.()||`period-${Date.now()}`,e);
      setErr(e.message);alert(e.message);
    }
    finally{setBusy(false);}
  };
  const doClose=()=>act(()=>closePeriod(hid,user,p.id,{note}),()=>`${p.label} is closed. Nothing was moved; review the leftovers below.`);
  const doStart=()=>act(()=>startPeriod(hid,user,p,cats,H.lastPeriod),()=>`${p.label} started with the last budget.`);
  const doReopen=(pid,reason)=>act(()=>reopenPeriod(hid,user,pid,{reason}),()=>'The period is open again; the reopen is logged.');
  const doRestate=async pid=>{const r=await act(()=>markPeriodRestated(hid,user,pid));if(r)alert(r.changed?`Marked restated: ${r.changes.map(c=>c.name).join(', ')}.`:'No later changes were found.');};
  const doLeftover=v=>act(()=>recordLeftoverTransfer(hid,user,{pid:p.id,...v}),()=>'Leftovers assigned to the fund and written to its ledger.');
  const doStartDay=(day,pid=p.id,days=safeDays)=>act(()=>changePeriodStartDay(hid,user,pid,day,today),()=>`The budget start day is now ${day}. Start the next period from the home screen.`);
  return <>
    <PeriodView p={p} period={period} model={model} status={status} drift={drift} recent={recent} safeDays={safeDays} today={today} lastPeriod={H.lastPeriod}
      reviewed={reviewed} onReviewed={setReviewed} note={note} onNote={setNote} busy={busy} err={err}
      onClose={doClose} onStart={doStart} onReopen={pid=>setSheet({t:'reopen',pid})} onRestate={doRestate}
      onLeftover={()=>setSheet({t:'left'})} onStartDay={(pid,days)=>setSheet({t:'day',pid,days:days||safeDays})} onGo={onGo}
      onCheck={pid=>doRestate(pid)}/>
    {sheet?.t==='reopen'&&<ReopenForm label={(recent||[]).find(r=>r.id===sheet.pid)?.label||sheet.pid} onClose={()=>setSheet(null)} onSave={v=>{doReopen(sheet.pid,v.reason);setSheet(null);}}/>}
    {sheet?.t==='left'&&<LeftoverForm p={p} period={period} cats={allCats?.length?allCats:cats} accounts={accounts} onClose={()=>setSheet(null)} onSave={v=>{doLeftover(v);setSheet(null);}}/>}
    {sheet?.t==='day'&&<StartDayForm days={sheet.days||[]} onClose={()=>setSheet(null)} onSave={v=>{doStartDay(v.day,sheet.pid,sheet.days);setSheet(null);}}/>}
  </>;
}

// Presentational half, exported so it can be rendered with fixtures in tests.
export function PeriodView({p,period,model,status,drift,recent,safeDays,reviewed,onReviewed,note,onNote,busy,err,onClose,onStart,onReopen,onRestate,onLeftover,onStartDay,onGo,onCheck,today,lastPeriod}){
  const closed=status!=='open',moved=(period?.leftoverTransfers||[]).reduce((s,x)=>s+(x.amount||0),0);
  const currentId=period?.id||p?.id;
  const recentCard=<div className="card">
    <h2>Recent periods</h2>
    <p className="mu">Status, close totals and reopen log. An open period that is not the current one can still be viewed in Reports.</p>
    {recent===null&&<p className="mu">Loading…</p>}
    {recent?.filter(r=>r.id!==currentId).length===0&&<p className="mu">No earlier periods yet.</p>}
    {(recent||[]).filter(r=>r.id!==currentId).map(r=>{
      const s=periodStatus(r),c=r.close,days=r.id===lastPeriod&&s!=='open'?safeStartDays(today,r):[];
      return <div key={r.id} className="row" style={{alignItems:'flex-start',padding:'6px 0',borderTop:'1px solid var(--line,#e5e7eb)'}}>
        <span><b>{r.label||r.id}</b><br/><span className="mu">{r.start} to {r.end} · {statusText(r)}{c?` · spent ${fmt(c.used)} · net leftover ${fmt(c.netLeftover)}`:''}{r.reopenLog?.length?` · reopened ${r.reopenLog.length}×`:''}</span></span>
        <span style={{whiteSpace:'nowrap'}}>
          {s!=='open'&&<><button className="ghost sm" disabled={busy} onClick={()=>onReopen(r.id)}>Reopen</button>{' '}<button className="ghost sm" onClick={()=>onCheck(r.id)}>Check reports</button></>}
          {days.length>0&&<> <button className="ghost sm" disabled={busy} onClick={()=>onStartDay(r.id,days)}>Start day</button></>}
        </span>
      </div>;
    })}
  </div>;
  if(!period)return <>
    <div className="card">
      <h2>{p?.label||'This period'} has not started</h2>
      <p className="mu">Start it with last month's budget, then month close will track its checklist and leftovers.</p>
      <button disabled={busy} onClick={onStart}>{busy?'Starting…':'Start with last month\'s budget'}</button>
      {err&&<p className="warnbox overbox" role="alert">{err}</p>}
    </div>
    {recentCard}
  </>;
  return <>
    <div className="card">
      <div className="row"><h2>{p.label} month close</h2><span className="tag" style={{color:closed?'var(--ok)':'var(--mu)'}}>{statusText(period)}</span></div>
      <p className="mu">{p.start} to {p.end}. Closing changes no entries and moves no money; it takes a snapshot so later corrections can be marked restated.</p>
      {model&&<>
        <div className="row"><span>Planned</span><b>{fmt(model.totals.planned)}</b></div>
        <div className="row"><span>Spent</span><b>{fmt(model.totals.used)}</b></div>
        <div className="row"><span>Spending leftover</span><b>{fmt(model.totals.leftover)}</b></div>
        {model.totals.overspend>0&&<div className="row"><span>Overspend</span><b style={{color:'var(--over)'}}>{fmt(model.totals.overspend)}</b></div>}
        <div className="row"><span><b>Net leftover</b></span><b>{fmt(model.totals.netLeftover)}</b></div>
        <div className="row mu"><span>Income received</span><span>{fmt(model.income.received)} of {fmt(model.income.expected)}</span></div>
        <div className="row mu"><span>Funds · accounts · debt</span><span>{fmt(model.fundTotal)} · {fmt(model.accountTotal)} · {fmt(model.debtOutstanding)}</span></div>
      </>}
      {closed&&<p className="mu">Closed {when(period.closedAt)}{period.closedByName?` by ${period.closedByName}`:''}{period.close?.note?` — ${period.close.note}`:''}.</p>}
      {status==='restated'&&<div className="warnbox"><b>Restated since close.</b> Entries or the plan changed after this period was closed. The reports show the new values; every change is in the adjustment history.</div>}
      {drift?.changed&&status!=='restated'&&<div className="warnbox overbox">
        <b>Changed after close.</b> {drift.changes.slice(0,4).map(c=>`${c.name||c.id}${c.usedDelta?` ${c.usedDelta>0?'+':''}${fmt(c.usedDelta)}`:''}${c.plannedDelta?` plan ${c.plannedDelta>0?'+':''}${fmt(c.plannedDelta)}`:''}`).join('; ')}{drift.changes.length>4?'…':''}
        <br/><button className="ghost sm" onClick={()=>onRestate(p.id)}>Mark restated</button>
      </div>}
      {err&&<p className="warnbox overbox" role="alert">{err}</p>}
    </div>

    <div className="card">
      <h2>Checklist before close</h2>
      <p className="mu">Guided steps from the requirements. A warning does not block close; it tells you what stays outstanding.</p>
      {(model?.checklist||[]).map(step=><div key={step.id} className="row" style={{alignItems:'flex-start',padding:'5px 0'}}>
        <span style={{color:COLORS[step.state],fontWeight:700,minWidth:18}}>{ICONS[step.state]}</span>
        <span style={{flex:1}}><b>{step.label}</b><br/><span className="mu">{step.detail}</span></span>
        {step.go&&step.state!=='done'&&onGo&&<button className="ghost sm" onClick={()=>onGo(step.go)}>Open</button>}
      </div>)}
      {model&&model.openSteps>0&&<p className="mu">{model.openSteps} step{model.openSteps===1?'':'s'} still need attention. You can close anyway after reviewing them.</p>}
    </div>

    {model?.repayable>0&&<div className="card">
      <h2>Fund draws marked to repay</h2>
      <p className="mu">{fmt(model.repayable)} is still owed back to a fund. {model.repaySuggestion>0
        ?`This close's net leftover can repay ${fmt(model.repaySuggestion)} of it. Nothing moves until you confirm it under Funds.`
        :'There is no net leftover this period; repay it under Funds when you can.'}</p>
      <button className="ghost" onClick={()=>onGo('funds')}>Open Funds to repay</button>
    </div>}
    <div className="card">
      <h2>Leftovers</h2>
      <p className="mu">Only Spending-type budget can leave a leftover. Overspending lowers the amount that is really available.</p>
      {model?.totals.leftovers?.length?model.totals.leftovers.map(r=><div key={r.id} className="row mu"><span>{r.name}</span><span>{fmt(r.leftover)}</span></div>):<p className="mu">No spending category is under its plan.</p>}
      {model?.totals.overspent?.length>0&&<details><summary className="mu">Overspent categories ({model.totals.overspent.length})</summary>
        {model.totals.overspent.map(r=><div key={r.id} className="row mu"><span>{r.name}</span><span style={{color:'var(--over)'}}>{fmt(r.over)}</span></div>)}</details>}
      {model&&<div className="row"><b>Net leftover</b><b>{fmt(model.totals.netLeftover)}</b></div>}
      {moved>0&&<p className="mu">Already assigned from this close: {fmt(moved)}.</p>}
      {model&&model.totals.netLeftover>0&&(closed
        ?<><p className="mu">Nothing moves automatically. Confirm that the money is really available, then record the transfer to Savings or another fund.</p>
          <button className="sm" disabled={busy||model.totals.netLeftover-moved<=0} onClick={onLeftover}>Move leftovers to a fund</button></>
        :<p className="mu">Close the period first, then you can assign the leftovers.</p>)}
    </div>

    <div className="card">
      {!closed?<>
        <h2>Confirm close</h2>
        <label className="row" style={{alignItems:'flex-start'}}><input type="checkbox" checked={!!reviewed} onChange={e=>onReviewed(e.target.checked)} style={{width:'auto',minHeight:0,marginTop:3}}/>
          <span>I reviewed the checklist and the totals. Unpaid bills stay outstanding and nothing is moved.</span></label>
        <input placeholder="Closing note (optional)" value={note||''} onChange={e=>onNote(e.target.value)}/>
        <button disabled={busy||!reviewed} onClick={onClose}>{busy?'Closing…':`Close ${p.label}`}</button>
      </>:<>
        <h2>Period actions</h2>
        <p className="mu">Reopen to correct entries. Every correction is logged and the reports are marked restated.</p>
        <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
          <button className="ghost" onClick={()=>onReopen(p.id)}>Reopen period</button>
          <button className="ghost" disabled={!safeDays.length} onClick={()=>onStartDay(p.id,safeDays)}>Change budget start day</button>
        </div>
        {!safeDays.length&&<p className="mu">The start day can change only when a new period can begin after {p.end}.</p>}
      </>}
    </div>

    {recentCard}
  </>;
}

function ReopenForm({label,onClose,onSave}){
  const [reason,setReason]=useState('');
  return <Sheet title={`Reopen ${label}`} onClose={onClose}>
    <p className="mu">Reopening is logged with your name and reason. Entries are never deleted.</p>
    <input placeholder="Reason (required)" value={reason} onChange={e=>setReason(e.target.value)}/>
    <button disabled={!reason.trim()} onClick={()=>onSave({reason:reason.trim()})}>Reopen period</button>
  </Sheet>;
}

function LeftoverForm({p,period,cats,accounts,onClose,onSave}){
  const moved=(period?.leftoverTransfers||[]).reduce((s,x)=>s+(x.amount||0),0);
  const left=Math.max(0,(period?.close?.netLeftover||0)-moved);
  const [fid,setFid]=useState('savings'),[bucket,setBucket]=useState('s-gen'),[amount,setAmount]=useState(String(left)),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[from,setFrom]=useState(''),[ok,setOk]=useState(false);
  const n=whole(amount),name=id=>cats.find(c=>c.id===id)?.name||id;
  return <Sheet title={`Move leftovers from ${p.label}`} onClose={onClose}>
    <p className="mu">{fmt(left)} is still unassigned from this close. This writes a fund ledger entry; it is not a budget expense.</p>
    <label className="mu">Amount (Rs.)<input inputMode="numeric" value={amount} onChange={e=>setAmount(digits(e.target.value))}/></label>
    <label className="mu">Fund<select value={fid} onChange={e=>setFid(e.target.value)}>{FUND_IDS.map(id=><option key={id} value={id}>{name(id)}</option>)}</select></label>
    {fid==='savings'&&<label className="mu">Part of Savings<select value={bucket} onChange={e=>setBucket(e.target.value)}>{BUCKETS.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
    {accounts.length>0&&<label className="mu">Money comes from (optional)<select value={from} onChange={e=>setFrom(e.target.value)}><option value="">Do not move an account balance</option>{accounts.filter(a=>!a.archived).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
    <label className="mu">Date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="row" style={{alignItems:'flex-start'}}><input type="checkbox" checked={ok} onChange={e=>setOk(e.target.checked)} style={{width:'auto',minHeight:0,marginTop:3}}/><span>I confirmed that this money is really available; it was not already spent.</span></label>
    <button disabled={!(n>0)||n>left||!date||!ok} onClick={()=>onSave({fid,bucket:fid==='savings'?bucket:null,amount:n,date,fromAccountId:from||null})}>Record the transfer</button>
  </Sheet>;
}

function StartDayForm({days,onClose,onSave}){
  const [day,setDay]=useState(String(days[0]||1));
  return <Sheet title="Change the budget start day" onClose={onClose}>
    <p className="mu">The change applies to the next period. The period you just closed keeps its stored start and end dates, so nothing overlaps.</p>
    <select aria-label="New start day" value={day} onChange={e=>setDay(e.target.value)}>{days.map(d=><option key={d} value={d}>Starts on day {d}</option>)}</select>
    <button disabled={!days.length} onClick={()=>onSave({day:+day})}>Save the start day</button>
  </Sheet>;
}
