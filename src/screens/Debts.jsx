import React,{useState} from 'react';
import {saveDebt,setDebtStatus,payDebt,voidDebtPayment} from '../data3';
import {fmt} from '../lib/money';
import {DEBT_TYPES,allocationCheck,paidOf,remainingOf,progressOf,pace,monthsToClear,interestSaved,overview,priority} from '../lib/debt';
import {nextDue} from '../lib/bike';
import {pawnStatus} from '../lib/pawn';
import {Sheet,whole,digits,saveError} from './ui';
const run=async(p,done)=>{if(!navigator.onLine){alert('This needs a connection.');return;}try{await p;done&&done();}catch(e){saveError(e);}};
const Bar=({v})=>v===null?null:<div role="progressbar" aria-valuenow={Math.round(v*100)} style={{height:8,borderRadius:4,background:'var(--line,#ddd)',overflow:'hidden',margin:'6px 0'}}><div style={{width:`${v*100}%`,height:'100%',background:'var(--ok)'}}/></div>;

// F-110 to F-114 debts and payments, F-120 overview, F-121 projection and priority suggestion. Pawn renewals stay on the Pawn screen.
export default function Debts({steps=[30,14,7,1],hid,user,startDay,today,debts,pawns,payments,methods,accounts=[]}){
  const [sheet,setSheet]=useState(null),ov=overview(debts,pawns),live=debts.filter(d=>d.status!=='closed'),closed=debts.filter(d=>d.status==='closed');
  const pr=priority(pawns);
  return <>
    <div className="card"><div className="row"><span>Total outstanding</span><b>{fmt(ov.outstanding)}</b></div>
      {ov.unknownTotals>0&&<p className="mu">{ov.unknownTotals} debt{ov.unknownTotals>1?'s have':' has'} no total set, so it is not counted here.</p>}
      <div className="row"><span>Paid since start</span><b>{fmt(ov.paidSinceStart)}</b></div>
      <div className="row"><span>Pawn interest paid</span><b>{fmt(ov.pawnInterest)}</b></div>
      {ov.nextRenewals.map(r=><div key={r.id} className="row mu"><span>Next renewal: {r.item}</span><span>{r.date}</span></div>)}
      {pr.length>1&&<p className="mu">Suggestion only: put spare money towards {pr[0].item} first, it has the highest interest rate.</p>}</div>
    {pawns.filter(p=>p.status!=='redeemed').map(p=><div key={p.id} className="card"><div className="row"><h2>Pawn: {p.item}</h2><b>{fmt(p.principal||0)}</b></div>
      <div className="mu">{p.shop} · renewal {p.renewalDate} · {pawnStatus(p,today,steps).state}</div>
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}><button className="sm" onClick={()=>setSheet({t:'pay',kind:'pawn',target:p})}>Pay principal or fees</button><button className="ghost sm" onClick={()=>setSheet({t:'sim',kind:'pawn',target:p})}>Pay early?</button></div></div>)}
    {live.map(d=>{const rem=remainingOf(d),pc=pace(d,payments,today);return <div key={d.id} className="card">
      <div className="row"><h2>{d.name}</h2><b>{rem!==null?fmt(rem):fmt(paidOf(d))}</b></div>
      <div className="mu">{d.type==='lease'?'Bike lease':DEBT_TYPES.find(t=>t[0]===d.type)?.[1]}{d.creditor?` · ${d.creditor}`:''} · paid so far {fmt(paidOf(d))}{rem!==null?` of ${fmt(d.total)}`:''}</div>
      <Bar v={progressOf(d)}/>
      {d.type==='lease'&&<div className="mu">Instalment {fmt(d.instalment)} · {Math.max(0,d.term-(d.instalments||0))} of {d.term} left · {nextDue(d)?`next due ${nextDue(d)}`:'all paid'} · total payable {fmt(d.totalPayable)} (advance {fmt(d.advance)})</div>}
      {pc.avg>0&&<div className="mu">Average {fmt(pc.avg)} a month{pc.clear?` · clear around ${pc.clear.slice(0,7)} at this pace`:''}</div>}
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}><button className="sm" onClick={()=>setSheet({t:'pay',kind:'debt',target:d})}>Pay</button>{rem!==null&&<button className="ghost sm" onClick={()=>setSheet({t:'sim',kind:'debt',target:d})}>Months to clear</button>}
        {d.type!=='lease'&&<button className="ghost sm" onClick={()=>setSheet({t:'edit',d})}>Edit</button>}<button className="ghost sm" onClick={()=>run(setDebtStatus(hid,user,d,'closed'))}>Close</button></div></div>;})}
    {live.length===0&&pawns.length===0&&<div className="card"><p className="mu">No debts recorded.</p></div>}
    <button onClick={()=>setSheet({t:'edit'})}>+ Add debt</button>
    {payments.length>0&&<details className="card"><summary><b>Payment history ({payments.length})</b></summary>{payments.slice(0,40).map(p=><div key={p.id} className="row mu" style={{marginTop:6,opacity:p.voided?.5:1}}>
      <span>{p.date} · {fmt(p.amount)} (principal {fmt(p.principal)}, interest {fmt(p.interest+p.renewal)}, fees {fmt(p.fees)}){p.voided?` · voided: ${p.voidReason}`:''}</span>
      {!p.voided&&<button className="ghost sm" onClick={()=>{const r=prompt('Why void this payment? The balance and expense are reversed.');if(r)run(voidDebtPayment(hid,user,p,r));}}>Void</button>}</div>)}</details>}
    {closed.length>0&&<details className="card"><summary><b>Closed ({closed.length})</b></summary>{closed.map(d=><div key={d.id} className="row mu" style={{marginTop:6}}><span>{d.name} · paid {fmt(paidOf(d))}</span><button className="ghost sm" onClick={()=>run(setDebtStatus(hid,user,d,'open'))}>Reopen</button></div>)}</details>}
    {sheet?.t==='edit'&&<Edit d={sheet.d} today={today} onClose={()=>setSheet(null)} onSave={v=>run(saveDebt(hid,user,sheet.d,v),()=>setSheet(null))}/>}
    {sheet?.t==='pay'&&<Pay kind={sheet.kind} t={sheet.target} today={today} methods={methods} accounts={accounts} onClose={()=>setSheet(null)} onSave={v=>run(payDebt(hid,user,startDay,{id:crypto.randomUUID(),kind:sheet.kind,targetId:sheet.target.id,...v}),()=>setSheet(null))}/>}
    {sheet?.t==='sim'&&<Sim kind={sheet.kind} t={sheet.target} today={today} onClose={()=>setSheet(null)}/>}
  </>;
}
function Edit({d,today,onSave,onClose}){
  const [n,setN]=useState(d?.name||''),[c,setC]=useState(d?.creditor||''),[ty,setTy]=useState(d?.type||'open'),[t,setT]=useState(d?.total?String(d.total):''),[o,setO]=useState(d?.openingPaid?String(d.openingPaid):''),[nt,setNt]=useState(d?.note||''),[mo,setMo]=useState(d?.monthly?String(d.monthly):'');
  return <Sheet title={d?'Edit debt':'Add debt'} onClose={onClose}>
    <input placeholder="Name (for example Loan from uncle)" value={n} onChange={e=>setN(e.target.value)}/><input placeholder="Lender (optional)" value={c} onChange={e=>setC(e.target.value)}/>
    <select aria-label="Type" value={ty} onChange={e=>setTy(e.target.value)}>{DEBT_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
    <label className="mu">Original total (optional, Rs.)<input inputMode="numeric" value={t} onChange={e=>setT(digits(e.target.value))}/></label>
    <label className="mu">Already paid before using the app (Rs.)<input inputMode="numeric" value={o} onChange={e=>setO(digits(e.target.value))}/></label>
    <label className="mu">Usual monthly payment (optional, Rs.)<input inputMode="numeric" value={mo} onChange={e=>setMo(digits(e.target.value))}/></label>
    <input placeholder="Note (optional)" value={nt} onChange={e=>setNt(e.target.value)}/>
    <button disabled={!n.trim()} onClick={()=>onSave({name:n.trim(),creditor:c.trim(),type:ty,total:whole(t),openingPaid:whole(o),monthly:whole(mo),note:nt,startDate:today})}>Save</button></Sheet>;
}
function Pay({kind,t,today,methods,accounts,onSave,onClose}){
  const [acc,setAcc]=useState('');
  const ls=t.type==='lease',li=ls?Math.round(t.finance/t.term):0;
  const [a,setA]=useState(ls?String(t.instalment):''),[p,setP]=useState(ls?String(Math.min(remainingOf(t),t.instalment-li)):''),[i,setI]=useState(ls?String(li):''),[r,setR]=useState(''),[f,setF]=useState(''),[m,setM]=useState(methods[0]),[d,setD]=useState(today);
  const amt=whole(a),parts={principal:whole(p),interest:whole(i),renewal:whole(r),fees:whole(f)},chk=allocationCheck(amt,parts),rem=kind==='pawn'?(t.principal||0):remainingOf(t);
  const over=rem!==null&&parts.principal>rem;
  const F=(l,v,s)=><label className="mu">{l}<input inputMode="numeric" value={v} onChange={e=>s(digits(e.target.value))}/></label>;
  return <Sheet title={`Pay ${kind==='pawn'?t.item:t.name}`} onClose={onClose}>
    <p className="mu">Split the payment. Only the principal part lowers what you owe. This also records the expense in {ls?'the Bike line':'Debt repayment'}.</p>
    {F('Total paid (Rs.)',a,setA)}{F('Principal',p,setP)}{F(ls?'Finance charge':'Interest',i,setI)}{!ls&&F('Renewal interest',r,setR)}{F('Fees',f,setF)}
    <select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select><input type="date" aria-label="Date" value={d} onChange={e=>setD(e.target.value)}/>
    {accounts.length>0&&<select aria-label="Account" value={acc} onChange={e=>setAcc(e.target.value)}><option value="">Paid from account (optional)</option>{accounts.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    {a!==''&&!chk.ok&&<p className="warnbox" role="status">{chk.msg.replace(/^(\d+)/,n=>fmt(+n)).replace(/by (\d+)/,(_,n)=>`by ${fmt(+n)}`)}</p>}
    {over&&<p className="warnbox overbox" role="alert">Only {fmt(rem)} principal is left.</p>}
    <button disabled={!chk.ok||over||!d} onClick={()=>onSave({date:d,amount:amt,...parts,method:m,accountId:acc||null})}>Save payment</button></Sheet>;
}
function Sim({kind,t,today,onClose}){
  const [v,setV]=useState('');const n=whole(v);
  return <Sheet title={kind==='pawn'?'Pay principal early':'Months to clear'} onClose={onClose}>
    <input inputMode="numeric" placeholder={kind==='pawn'?'Extra principal now (Rs.)':'Monthly payment (Rs.)'} value={v} onChange={e=>setV(digits(e.target.value))}/>
    {n>0&&kind==='pawn'&&<p>Paying {fmt(Math.min(n,t.principal||0))} now saves about {fmt(interestSaved(t,n,today))} in interest until the next renewal. This is an estimate; use the shop's figure to decide.</p>}
    {n>0&&kind==='debt'&&<p>At {fmt(n)} a month it takes about {monthsToClear(remainingOf(t),n)} months to clear {fmt(remainingOf(t))}.</p>}</Sheet>;
}
