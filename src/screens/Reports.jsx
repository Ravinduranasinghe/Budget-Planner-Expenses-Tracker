import React,{useEffect,useMemo,useState} from 'react';
import {fmt} from '../lib/money';
import {periodFor} from '../lib/period';
import {addDays} from '../lib/dates';
import {occurrences} from '../lib/bills';
import {contributionRows,pendingTotal} from '../lib/funds';
import {leaseDue} from '../lib/bike';
import {loadReportData} from '../data4';
import {saveFile} from '../lib/files';
import {monthlyComparison,spendingSeries,yearReport,medicalSpending,netWorth,freeCash,cashFlowForecast,shiftPeriodId,periodLabel} from '../phase4/reports';
import {compareClose,periodStatus,statusText} from '../phase4/periods';
import {monthlyReport,reportCsv,reportPdf} from '../phase4/export';

const signed=n=>`${n>0?'+':n<0?'-':''}${fmt(Math.abs(n))}`;
const pctText=p=>p===null?'n/a':`${p>0?'+':''}${p}%`;
const changeText=c=>c.amount===null?'n/a':`${c.change===0?'no change':signed(c.change)} (${pctText(c.pct)})`;
const amountText=a=>a===null?'n/a':fmt(a);

export default function Reports(props){
  const {hid,startDay=1,today,period,cats=[],contribs=[],debts=[],pawns=[]}=props;
  const currentId=period?.id||periodFor(today,startDay).id;
  const [year,setYear]=useState(String(currentId).slice(0,4));
  const [data,setData]=useState(null),[err,setErr]=useState(''),[reload,setReload]=useState(0);
  useEffect(()=>{
    let live=true;setErr('');
    loadReportData(hid,{periodId:currentId,startDay,year,pawns})
      .then(d=>{if(live)setData(d);})
      .catch(e=>{if(live)setErr(e.message);});
    return()=>{live=false;};
  },[hid,currentId,startDay,year,pawns,reload]);
  const pending=useMemo(()=>pendingTotal(contributionRows(cats,contribs,currentId,{bike:leaseDue(debts)})),[cats,contribs,currentId,debts]);
  if(err)return <div className="warnbox overbox" role="alert">Reports could not load: {err} <button className="ghost sm" onClick={()=>setReload(x=>x+1)}>Retry</button></div>;
  if(!data)return <p className="mu">Loading reports…</p>;
  return <ReportView {...props} currentId={currentId} data={data} year={year} setYear={setYear} pendingContrib={pending} onReload={()=>setReload(x=>x+1)}/>;
}

// Presentational half; exported so it can be rendered with fixtures in tests.
export function ReportView({startDay=1,today,period,cats=[],allCats=[],funds={},accounts=[],debts=[],pawns=[],bills=[],billMonths={},sources=[],data,year,setYear,pendingContrib=0,onReload=()=>{}}){
  const currentId=data?.currentId||period?.id||periodFor(today,startDay).id;
  const p=period||periodFor(today,startDay);
  const sumsByPeriod=data?.sumsByPeriod||{};
  const periods=data?.periods||[];
  const catName=id=>(allCats.length?allCats:cats).find(c=>c.id===id)?.name||id;
  const years=[...new Set([...periods.map(x=>String(x.id).slice(0,4)),String(currentId).slice(0,4),String(today).slice(0,4)])].sort().reverse();
  const cmp=useMemo(()=>monthlyComparison({periodId:currentId,startDay,sumsByPeriod}),[currentId,startDay,sumsByPeriod]);
  const trend=useMemo(()=>spendingSeries([0,-1,-2,-3,-4,-5].map(k=>shiftPeriodId(currentId,k,startDay)),sumsByPeriod),[currentId,startDay,sumsByPeriod]);
  const yearIds=periods.filter(x=>String(x.id).startsWith(`${year}-`)).map(x=>x.id);
  const fundIds=(allCats.length?allCats:cats).filter(c=>c.type==='fund').map(c=>c.id);
  const yr=useMemo(()=>yearReport({year,periodIds:yearIds,sumsByPeriod,receipts:data?.receipts||[],debtPays:data?.debtPays||[],renewals:data?.renewals||[],ledgers:data?.ledgers||[],funds,fundIds}),[year,yearIds.join(','),sumsByPeriod,data,funds,fundIds.join(',')]);
  const nw=useMemo(()=>netWorth({accounts,funds,debts,pawns}),[accounts,funds,debts,pawns]);
  const rows=useMemo(()=>occurrences(bills,billMonths,today,addDays(today,59).slice(0,7)),[bills,billMonths,today]);
  const periodBills=useMemo(()=>occurrences(bills,billMonths,today,p.end.slice(0,7)).filter(r=>r.due>=p.start&&r.due<=p.end),[bills,billMonths,today,p.start,p.end]);
  const medMonth=useMemo(()=>medicalSpending({expenses:data?.medical||[],periodId:currentId}),[data,currentId]);
  const medYear=useMemo(()=>medicalSpending({expenses:data?.medical||[],year}),[data,year]);
  const monthly=useMemo(()=>monthlyReport({medical:medMonth,period:{...p,id:currentId,label:p.label||currentId.slice(0,7)},cats:allCats.length?allCats:cats,used:sumsByPeriod[currentId]||{},receipts:data?.receipts||[],bills:periodBills,pendingContrib,generated:today}),[p,currentId,allCats,cats,sumsByPeriod,data,pendingContrib,today,periodBills,medMonth]);
  const exportMonthly=kind=>saveFile(`family-budget-monthly-${currentId}.${kind}`,kind==='csv'?reportCsv(monthly):reportPdf(monthly),kind==='csv'?'text/csv':'application/pdf');
  const cf=useMemo(()=>freeCash({accounts,funds,debts,pawns,rows,period:p,pendingContrib}),[accounts,funds,debts,pawns,rows,p,pendingContrib]);
  const forecast=useMemo(()=>cashFlowForecast({openingFreeCash:cf.free,today,days:60,period:p,sources,receipts:data?.receipts||[],bills,billMonths,debts,pawns,rows}),[cf.free,today,p,sources,data,bills,billMonths,debts,pawns,rows]);
  const activePeriod=periods.find(x=>x.id===currentId);
  const closeDrift=activePeriod?.close?compareClose(activePeriod.close,{plan:activePeriod.plan,sums:sumsByPeriod[currentId]||{}}):null;
  const maxTrend=Math.max(1,...trend.map(x=>x.total));
  const spendingRows=Object.entries(yr.spending).map(([id,amount])=>({id,amount})).filter(x=>x.amount!==0).sort((a,b)=>b.amount-a.amount);
  const negativeDays=forecast.days.filter(d=>d.negative);

  return <>
    <div className="card">
      <div className="row"><h2>Monthly comparison</h2><span style={{display:'flex',gap:6}}>
        <button className="ghost sm" onClick={()=>exportMonthly('csv')}>Export CSV</button>
        <button className="ghost sm" onClick={()=>exportMonthly('pdf')}>Export PDF</button>
        <button className="ghost sm" onClick={onReload}>Refresh</button>
      </span></div>
      <p className="mu">Export this period's report as CSV or PDF. It contains income, plan versus spent by category, bills and income receipts; nothing is changed or uploaded.</p>
      <p className="mu">{periodLabel(currentId)} against {cmp.previousId?periodLabel(cmp.previousId):'no previous period'}, the 3-period average and {cmp.lastYearId?periodLabel(cmp.lastYearId):'no same period last year'}.</p>
      {activePeriod&&<p className="mu">Period status: {statusText(activePeriod)}{periodStatus(activePeriod)!=='open'&&activePeriod.closedAt?` · closed ${activePeriod.closedAt.toDate?activePeriod.closedAt.toDate().toISOString().slice(0,10):''}`:''}.</p>}
      {closeDrift?.changed&&<div className="warnbox overbox" role="status">
        <b>{periodStatus(activePeriod)==='restated'?'Restated since close.':'Changed after close.'}</b> Spending or the plan changed after this period was closed, so these reports recalculate from the entries. Every correction is in the adjustment history.
      </div>}
      <div className="row"><b>All categories</b><b>{fmt(cmp.totals.current)}</b></div>
      <p className="mu">Previous {amountText(cmp.totals.previous.amount)} · {changeText(cmp.totals.previous)}</p>
      <p className="mu">3-period average {amountText(cmp.totals.rolling3.amount)} · {changeText(cmp.totals.rolling3)}</p>
      <p className="mu">Same period last year {amountText(cmp.totals.lastYear.amount)} · {changeText(cmp.totals.lastYear)}</p>
      {trend.length>0&&<div aria-label="Spending trend, last six periods" style={{marginTop:8}}>
        <p className="mu">Spending trend</p>
        {trend.map(x=><div key={x.periodId} className="row" style={{margin:'3px 0',fontSize:'.85rem'}}>
          <span style={{minWidth:70}}>{x.label}</span><span className="bar" style={{flex:1,margin:0}}><i style={{width:Math.max(2,Math.round(x.total/maxTrend*100))+'%'}}/></span><span style={{minWidth:90,textAlign:'right'}}>{fmt(x.total)}</span>
        </div>)}
      </div>}
      {cmp.rows.filter(r=>r.current||r.previous.amount||r.rolling3.amount||r.lastYear.amount).map(r=><div key={r.categoryId} className="card" style={{margin:'6px 0'}}>
        <div className="row"><b>{catName(r.categoryId)}</b><b>{fmt(r.current)}</b></div>
        <div className="mu">Previous {amountText(r.previous.amount)} · {changeText(r.previous)}</div>
        <div className="mu">3-period average {amountText(r.rolling3.amount)} · {changeText(r.rolling3)}</div>
        <div className="mu">Same period last year {amountText(r.lastYear.amount)} · {changeText(r.lastYear)}</div>
      </div>)}
      {cmp.rows.length===0&&<p className="mu">No spending recorded in this period or its comparison periods.</p>}
    </div>

    <div className="card">
      <h2>Medical and emergency spending</h2>
      <p className="mu">Paid from a fund, so it has no plan line. Shown with its tag and where the money came from.</p>
      <div className="row"><span>This period</span><b>{fmt(medMonth.total)}</b></div>
      {medMonth.rows.map(m=><div key={m.id} className="row" style={{fontSize:'.9rem'}}><span>{m.date} · {m.tag} · from {m.source}{m.reason?` · ${m.reason}`:''}</span><span>{fmt(m.amount)}</span></div>)}
      {medMonth.rows.length===0&&<p className="mu">Nothing this period.</p>}
      <div className="row"><span>{year} total</span><b>{fmt(medYear.total)}</b></div>
      <div className="row" style={{fontSize:'.9rem'}}><span>Medical {fmt(medYear.byTag.Medical)} · Emergency {fmt(medYear.byTag.Emergency)}</span><span>{medYear.rows.length} entr{medYear.rows.length===1?'y':'ies'}</span></div>
    </div>

    <div className="card">
      <div className="row"><h2>Yearly summary</h2><select aria-label="Report year" value={year} onChange={e=>setYear(e.target.value)} style={{width:'auto',minHeight:36}}>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></div>
      <div className="row"><span>Income received</span><b>{fmt(yr.income)}</b></div>
      <div className="row"><span>Consumption spending</span><b>{fmt(yr.consumption)}</b></div>
      <div className="row"><span>Fund contributions</span><b>{fmt(yr.fundSpending)}</b></div>
      <div className="row"><span>Income minus consumption</span><b style={{color:yr.income-yr.consumption<0?'var(--over)':undefined}}>{fmt(yr.income-yr.consumption)}</b></div>
      <div className="row"><span>Fund growth (ledger)</span><b>{signed(yr.fundGrowth)}</b></div>
      <div className="row"><span>Debt and pawn principal paid</span><b>{fmt(yr.debtPaid)}</b></div>
      <div className="row"><span>Pawn interest paid</span><b>{fmt(yr.pawnInterest)}</b></div>
      <div className="row"><span>Goal estimate rises</span><b>{yr.estimateRows.length?signed(yr.estimateRise):'Not recorded yet'}</b></div>
      {yr.estimateRows.map(r=><p key={r.fundId} className="mu">{r.fundId}: {fmt(r.from)} → {fmt(r.to)} ({signed(r.rise)})</p>)}
      {yr.months.length===0?<p className="mu">No budget periods recorded for {year} yet.</p>:<>
        <details style={{marginTop:8}}><summary><b>Spending by category</b></summary>
          {spendingRows.map(r=><div key={r.id} className="row" style={{fontSize:'.9rem'}}><span>{catName(r.id)}</span><span>{fmt(r.amount)}</span></div>)}
          {spendingRows.length===0&&<p className="mu">Nothing recorded.</p>}
        </details>
        <details><summary><b>Monthly figures</b></summary>
          {yr.months.map(m=><div key={m.periodId} className="row" style={{fontSize:'.9rem'}}><span>{m.label}</span><span>{fmt(m.income)} in · {fmt(Object.values(m.spending).reduce((s,v)=>s+v,0))} out</span></div>)}
        </details>
      </>}
      <p className="mu">Income is what was marked received. Debt and pawn figures use payments recorded in the app. The yearly total is the sum of the monthly reports, so the two agree (I.20).</p>
    </div>

    <div className="card">
      <h2>Net worth</h2>
      <div className="row"><span>Tracked assets</span><b>{fmt(nw.assets)}</b></div>
      {nw.accounts.map(a=><div key={a.id} className="row mu" style={{paddingLeft:10}}><span>{a.name}</span><span>{fmt(a.balance||0)}</span></div>)}
      <div className="row"><span>Fund allocations (inside assets, not added again)</span><b>{fmt(nw.allocated)}</b></div>
      {nw.fundAllocations.map(f=><div key={f.id} className="row mu" style={{paddingLeft:10}}><span>{f.name}</span><span>{fmt(f.balance)}</span></div>)}
      {nw.reserve>0&&<div className="row mu" style={{paddingLeft:10}}><span>Pawn renewal reserve</span><span>{fmt(nw.reserve)}</span></div>}
      <div className="row"><span>Liabilities</span><b>{fmt(nw.liabilities)}</b></div>
      {nw.debtRows.map(d=><div key={d.id} className="row mu" style={{paddingLeft:10}}><span>{d.name}</span><span>{fmt(d.remaining)}</span></div>)}
      {nw.pawnRows.map(d=><div key={d.id} className="row mu" style={{paddingLeft:10}}><span>{d.name} (pawn principal)</span><span>{fmt(d.principal)}</span></div>)}
      <div className="row" style={{borderTop:'1px solid var(--br)',paddingTop:8,marginTop:8}}><b>Net worth</b><b style={{color:nw.net<0?'var(--over)':undefined}}>{fmt(nw.net)}</b></div>
      {nw.unknownDebts>0&&<p className="mu">{nw.unknownDebts} open debt{nw.unknownDebts===1?' has':'s have'} no total entered, so not included.</p>}
      {nw.accounts.length===0&&<div className="warnbox">No tracked accounts. Add cash, bank or savings accounts to make net worth meaningful.</div>}
      {nw.estimates.length>0&&<details style={{marginTop:6}}><summary><b>Estimates (not included)</b></summary>
        {nw.estimates.map(e=><div key={e.id} className="row mu"><span>{e.label}</span><span>{fmt(e.amount)}</span></div>)}
      </details>}
      <div className="row" style={{marginTop:8}}><span>Free cash after allocations, unpaid bills and Pending contributions</span><b style={{color:cf.free<0?'var(--over)':undefined}}>{fmt(cf.free)}</b></div>
      <p className="mu">Unpaid bills {fmt(cf.unpaid)} · Pending contributions {fmt(cf.pending)}</p>
    </div>

    <div className="card">
      <h2>Next 60 days</h2>
      <div className="row"><span>Opening free cash</span><b>{fmt(cf.free)}</b></div>
      <div className="row"><span>First negative day</span><b style={{color:forecast.firstNegative?'var(--over)':undefined}}>{forecast.firstNegative||'None'}</b></div>
      <div className="row"><span>Lowest projected balance</span><b style={{color:forecast.lowest<0?'var(--over)':undefined}}>{fmt(forecast.lowest)}</b></div>
      {forecast.firstNegative&&<div className="warnbox overbox" role="alert">Projected free cash turns negative on {forecast.firstNegative}. {negativeDays.length} day{negativeDays.length===1?'':'s'} below zero in this window.</div>}
      {forecast.events.length===0?<p className="mu">No income, bills, lease instalments or pawn renewals fall in the next 60 days.</p>:<>
        <details open><summary><b>Events</b> ({forecast.events.length})</summary>
          {forecast.events.map((e,i)=><div key={`${e.date}-${i}`} className="row" style={{fontSize:'.9rem'}}><span>{e.date} · {e.label}</span><span style={{color:e.amount<0?'var(--over)':'var(--ok)'}}>{signed(e.amount)}</span></div>)}
        </details>
        <details><summary><b>All 60 days</b></summary>
          {forecast.days.map(d=><div key={d.date} className="row" style={{fontSize:'.8rem',color:d.negative?'var(--over)':undefined}}><span>{d.date}</span><span>{signed(d.delta)} · {fmt(d.balance)}</span></div>)}
        </details>
      </>}
      <p className="mu">Expected income is placed on each source's expected day. Bills, lease instalments and pawn renewal interest are reminders; they are not recorded spending, so nothing is counted twice. Overdue bills, lease instalments and pawn renewals are treated as due today. Debt repayments without a due date and sinking-fund transfers are not scheduled yet.</p>
    </div>
  </>;
}
