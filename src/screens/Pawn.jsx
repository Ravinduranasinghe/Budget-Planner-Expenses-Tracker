import React,{useEffect,useState} from 'react';
import {collection,onSnapshot,orderBy,query} from 'firebase/firestore';
import {db} from '../firebase';
import {savePawn,renewPawn,redeemPawn} from '../data';
import {payDebt,saveQuote,setAside,saveValuation} from '../data3';
import {fmt} from '../lib/money';import {addMonths} from '../lib/dates';
import {pawnStatus,accruedInterest,unpaidInterest,liveQuote,redemptionAmount,reservePlan,expectedRenewalInterest,defaultNextRenewal,buildIcs,pawnEvents} from '../lib/pawn';
import {loanToValue} from '../lib/vault';
import {saveFile} from '../lib/files';
import {Sheet,Seg,fire,whole,digits,saveError} from './ui';

// F-113 record, F-115 renew (principal unchanged, new date, history), F-117 status, F-199 calendar file.
export default function Pawn({steps=[30,14,7,1],hid,user,startDay,today,pawns,methods,accounts=[]}){
  const [sheet,setSheet]=useState(null);
  const act=pawns.filter(p=>p.status!=='redeemed'),old=pawns.filter(p=>p.status==='redeemed');
  return <>
    <p className="mu">Reminders show on the Budget screen every time you open the app, from {Math.max(...steps)} days before the renewal date. For reminders while the app is closed, export the calendar file and open it on your phone.</p>
    {act.length>0&&<button className="ghost" onClick={()=>saveFile('family-budget-pawn-reminders.ics',buildIcs(pawnEvents(act),new Date(),steps),'text/calendar')}>Download calendar file (.ics)</button>}
    {act.length>0&&<p className="mu">Alarms are set {steps.join(', ')} day{steps.length===1&&steps[0]===1?'':'s'} before (change them in Settings). After you renew, download the file again and import it; the same event updates instead of duplicating.</p>}
    {act.length===0&&<div className="card"><p className="mu">No active pawn loans recorded.</p></div>}
    {act.map(p=><Card key={p.id} p={p} steps={steps} today={today} hid={hid} user={user} setSheet={setSheet}/>)}
    <button onClick={()=>setSheet({t:'edit'})}>+ Add pawn loan</button>
    {old.length>0&&<details className="card"><summary><b>Redeemed ({old.length})</b></summary>{old.map(p=><div key={p.id} className="row mu" style={{marginTop:6}}><span>{p.item} · {p.shop}</span><span>{p.redeemedOn||''}</span></div>)}</details>}
    {sheet?.t==='edit'&&<Edit p={sheet.p} today={today} onClose={()=>setSheet(null)} onSave={v=>{fire(savePawn(hid,user,sheet.p,v));setSheet(null);}}/>}
    {sheet?.t==='renew'&&<Renew p={sheet.p} today={today} methods={methods} accounts={accounts} onClose={()=>setSheet(null)} onSave={v=>{fire(renewPawn(hid,user,startDay,sheet.p,v));setSheet(null);}}/>}
    {sheet?.t==='value'&&<Value p={sheet.p} today={today} onClose={()=>setSheet(null)} onSave={v=>{fire(saveValuation(hid,user,sheet.p,v));setSheet(null);}}/>}
    {sheet?.t==='aside'&&<Aside p={sheet.p} today={today} methods={methods} onClose={()=>setSheet(null)}
      onSave={async v=>{if(!navigator.onLine)return alert('This needs a connection.');try{await setAside(hid,user,startDay,sheet.p,{...v,id:sheet.id});setSheet(null);}catch(e){saveError(e);}}}/>}
    {sheet?.t==='redeem'&&<Redeem p={sheet.p} today={today} methods={methods} accounts={accounts} onClose={()=>setSheet(null)}
      onMark={()=>{fire(redeemPawn(hid,user,sheet.p,today));setSheet(null);}}
      onSave={async v=>{if(!navigator.onLine)return alert('This needs a connection.');try{await payDebt(hid,user,startDay,{...v,id:sheet.id,kind:'pawn',targetId:sheet.p.id,redeem:true});setSheet(null);}catch(e){saveError(e);}}}/>}
  </>;
}
function Card({p,steps,today,hid,user,setSheet}){
  const s=pawnStatus(p,today,steps),[open,setOpen]=useState(false);
  const col=s.state==='overdue'?'var(--over)':s.state==='soon'?'var(--warn)':'var(--ok)';
  return <div className="card" style={{borderColor:s.state==='ok'?undefined:col}}>
    <div className="row"><h2>{p.item||'Pawned item'}</h2><span className="tag" style={{color:col}}>{s.state==='overdue'?`Overdue by ${-s.days} day${s.days===-1?'':'s'}`:s.days===0?'Renew today':`${s.days} days left`}</span></div>
    <div className="mu">{p.shop} · ticket {p.ticket||'—'}</div>
    <div className="row"><span>Principal</span><b>{fmt(p.principal)}</b></div>
    <div className="row"><span>Rate</span><span>{p.rate}% per {p.ratePeriod}</span></div>
    <div className="row"><span>Next renewal</span><b>{p.renewalDate}</b></div>
    <div className="row mu"><span>Interest to date (estimate)</span><span>{fmt(accruedInterest(p,today))}</span></div>
    <div className="row mu"><span>Expected at renewal (estimate)</span><span>{fmt(expectedRenewalInterest(p))}</span></div>
    <div className="row mu"><span>Unpaid interest today</span><span>{fmt(unpaidInterest(p,today))}</span></div>
    <div className="row"><span>To redeem today{liveQuote(p)?` (shop quote, ${p.quote.date})`:' (estimate)'}</span><b>{fmt(redemptionAmount(p,today))}</b></div>
    <div className="row"><span>Set aside for renewal</span><b>{fmt(reservePlan(p,today).saved)} of {fmt(reservePlan(p,today).target)}</b></div>
    <div className="row mu"><span>To set aside each month ({reservePlan(p,today).months} left)</span><span>{fmt(reservePlan(p,today).monthly)}</span></div>
    {p.valuation&&(()=>{const l=loanToValue(redemptionAmount(p,today),p.valuation.value);return <div className="mu" style={{color:l?.high?'var(--over)':undefined}}>Valued {fmt(p.valuation.value)} on {p.valuation.date}{p.valuation.weight?` · ${p.valuation.weight} g`:''}{p.valuation.purity?` · ${p.valuation.purity}`:''} · loan-to-value {l?.pct}%{l?.high?' ⚠ close to or above the item\'s value':''}</div>;})()}
    <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:8}}>
      <button className="ghost sm" onClick={()=>setSheet({t:'value',p})}>Valuation</button>
      <button className="ghost sm" onClick={()=>setSheet({t:'aside',p,id:crypto.randomUUID()})}>Set aside</button>
      <button className="ghost sm" onClick={()=>{const n=whole(prompt('Amount the pawn shop quotes to redeem (Rs.)'));if(n>0)fire(saveQuote(hid,user,p,n,today));}}>Shop quote</button>
      <button className="sm" onClick={()=>setSheet({t:'renew',p})}>Renew</button>
      <button className="ghost sm" onClick={()=>setSheet({t:'redeem',p,id:crypto.randomUUID()})}>Redeem</button>
      <button className="ghost sm" onClick={()=>setSheet({t:'edit',p})}>Edit</button>
      <button className="ghost sm" onClick={()=>setOpen(!open)}>{open?'Hide history':'History'}</button></div>
    {open&&<History hid={hid} p={p}/>}</div>;
}
function History({hid,p}){
  const [r,setR]=useState(null);
  useEffect(()=>onSnapshot(query(collection(db,'households',hid,'pawns',p.id,'renewals'),orderBy('at','desc')),s=>setR(s.docs.map(d=>({id:d.id,...d.data()})))),[hid,p.id]);
  return <div style={{marginTop:8}}>{r===null?<span className="mu">Loading…</span>:r.length===0?<span className="mu">No renewals yet.</span>:r.map(x=><div key={x.id} className="mu" style={{marginTop:4}}>{x.renewedOn}: interest {fmt(x.interestPaid)} · {x.oldDate} → {x.newDate} · {x.byName||'—'}{x.note?` · ${x.note}`:''}</div>)}</div>;
}
// F-119: pay principal plus interest, get the item back; one step records the expense and closes the loan.
function Redeem({p,today,methods,accounts,onSave,onMark,onClose}){
  const [int,setInt]=useState(String(Math.max(0,redemptionAmount(p,today)-(p.principal||0)))),[fee,setFee]=useState(''),[date,setDate]=useState(today),[m,setM]=useState(methods[0]),[acc,setAcc]=useState('');
  const principal=p.principal||0,interest=whole(int),fees=whole(fee),amount=principal+interest+fees;
  return <Sheet title={`Redeem ${p.item}`} onClose={onClose}>
    <div className="row"><span>Principal</span><b>{fmt(principal)}</b></div>
    {p.reserve>0&&<p className="mu">{fmt(p.reserve)} already set aside is used first, so it is not counted in the budget twice.</p>}
    <label className="mu">Interest (use the shop's figure)<input inputMode="numeric" value={int} onChange={e=>setInt(digits(e.target.value))}/></label>
    <label className="mu">Fees<input inputMode="numeric" value={fee} onChange={e=>setFee(digits(e.target.value))}/></label>
    <div className="row"><span>Total to pay</span><b>{fmt(amount)}</b></div>
    <input type="date" aria-label="Date" value={date} onChange={e=>setDate(e.target.value)}/>
    <select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>
    {accounts.length>0&&<select aria-label="Account" value={acc} onChange={e=>setAcc(e.target.value)}><option value="">Paid from account (optional)</option>{accounts.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    {amount>0?<button disabled={!date} onClick={()=>onSave({date,amount,principal,interest,fees,method:m,accountId:acc||null})}>Pay and redeem</button>
      :<button onClick={onMark}>Mark redeemed</button>}</Sheet>;
}
function Aside({p,today,methods,onSave,onClose}){
  const [a,setA]=useState(String(reservePlan(p,today).monthly||'')),[date,setDate]=useState(today);
  return <Sheet title={`Set aside for ${p.item}`} onClose={onClose}>
    <p className="mu">Counts in Debt repayment now. The money stays in your account until you pay the interest.</p>
    <label className="mu">Amount (Rs.)<input inputMode="numeric" value={a} onChange={e=>setA(digits(e.target.value))}/></label>
    <input type="date" aria-label="Date" value={date} onChange={e=>setDate(e.target.value)}/>
    <button disabled={!(whole(a)>0)||!date} onClick={()=>onSave({amount:whole(a),date,method:methods[0]})}>Save</button></Sheet>;
}
function Value({p,today,onSave,onClose}){
  const o=p.valuation||{},[value,setV]=useState(String(o.value||'')),[weight,setW]=useState(String(o.weight||'')),[purity,setP]=useState(o.purity||''),[date,setD]=useState(today);
  return <Sheet title={`Value of ${p.item}`} onClose={onClose}>
    <label className="mu">Estimated market value (Rs.)<input inputMode="numeric" value={value} onChange={e=>setV(digits(e.target.value))}/></label>
    <label className="mu">Weight in grams (optional)<input inputMode="decimal" value={weight} onChange={e=>setW(e.target.value.replace(/[^\d.]/g,''))}/></label>
    <input placeholder="Purity, for example 22K (optional)" value={purity} onChange={e=>setP(e.target.value)}/>
    <label className="mu">Valuation date<input type="date" value={date} onChange={e=>setD(e.target.value)}/></label>
    <button disabled={!(whole(value)>0)||!date} onClick={()=>onSave({value:whole(value),weight:+weight||0,purity:purity.trim(),date})}>Save</button></Sheet>;
}
function Edit({p,today,onSave,onClose}){
  const [shop,setShop]=useState(p?.shop||''),[ticket,setTicket]=useState(p?.ticket||''),[item,setItem]=useState(p?.item||''),[pr,setPr]=useState(String(p?.principal??'')),[rate,setRate]=useState(String(p?.rate??'')),[rp,setRp]=useState(p?.ratePeriod||'month'),
    [pd,setPd]=useState(p?.pawnDate||today),[term,setTerm]=useState(String(p?.termMonths??12)),[rd,setRd]=useState(p?.renewalDate||addMonths(today,12)),[touched,setTouched]=useState(!!p);
  const T=whole(term)||12,ok=item.trim()&&+pr>0&&+rate>=0&&rate!==''&&pd&&rd;
  const setDate=v=>{setPd(v);if(!touched&&v)setRd(addMonths(v,T));};
  return <Sheet title={p?'Edit pawn loan':'Add pawn loan'} onClose={onClose}>
    <input placeholder="Pawn shop" value={shop} onChange={e=>setShop(e.target.value)}/>
    <input placeholder="Ticket number" value={ticket} onChange={e=>setTicket(e.target.value)}/>
    <input placeholder="Item pawned (e.g. Gold chain)" value={item} onChange={e=>setItem(e.target.value)}/>
    <input inputMode="numeric" placeholder="Loan amount / principal (Rs.)" value={pr} onChange={e=>setPr(digits(e.target.value))}/>
    <div className="row"><input inputMode="decimal" placeholder="Interest rate %" aria-label="Interest rate percent" value={rate} onChange={e=>setRate(e.target.value.replace(/[^\d.]/g,''))}/><Seg value={rp} onChange={setRp} options={[['month','per month'],['year','per year']]}/></div>
    <label className="mu">Pawn date<input type="date" value={pd} onChange={e=>setDate(e.target.value)}/></label>
    <label className="mu">Term (months)<input inputMode="numeric" value={term} onChange={e=>{setTerm(digits(e.target.value));if(!touched&&pd)setRd(addMonths(pd,whole(e.target.value)||12));}}/></label>
    <label className="mu">Next renewal date<input type="date" value={rd} onChange={e=>{setRd(e.target.value);setTouched(true);}}/></label>
    <button disabled={!ok} onClick={()=>onSave({shop:shop.trim(),ticket:ticket.trim(),item:item.trim(),principal:whole(pr),rate:+rate,ratePeriod:rp,pawnDate:pd,termMonths:T,renewalDate:rd})}>Save</button></Sheet>;
}
function Renew({p,today,methods,accounts,onSave,onClose}){
  const [use,setUse]=useState(true),[acc,setAcc]=useState('');
  const [date,setDate]=useState(today),[int,setInt]=useState(String(expectedRenewalInterest(p))),[nd,setNd]=useState(defaultNextRenewal(p)),[rec,setRec]=useState(true),[m,setM]=useState(methods[0]),[note,setNote]=useState('');
  return <Sheet title={`Renew ${p.item}`} onClose={onClose}>
    <p className="mu">The principal stays {fmt(p.principal)}. The renewal date moves forward and a history entry is added. Use the amount your pawn shop quotes if it differs from the estimate.</p>
    <label className="mu">Renewed on<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="mu">Interest paid (Rs.)<input inputMode="numeric" value={int} onChange={e=>setInt(digits(e.target.value))}/></label>
    <label className="mu">New renewal date<input type="date" value={nd} onChange={e=>setNd(e.target.value)}/></label>
    <label className="row"><span>Also record the interest as an expense in Debt repayment</span><input type="checkbox" style={{width:28,minHeight:28}} checked={rec} onChange={e=>setRec(e.target.checked)}/></label>
    {rec&&<select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>}
    {p.reserve>0&&<label className="row"><span>Pay {fmt(Math.min(p.reserve,whole(int)))} from the money set aside</span><input type="checkbox" style={{width:28,minHeight:28}} checked={use} onChange={e=>setUse(e.target.checked)}/></label>}
    {accounts.length>0&&<select aria-label="Account" value={acc} onChange={e=>setAcc(e.target.value)}><option value="">Paid from account (optional)</option>{accounts.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    <input placeholder="Note (optional)" value={note} onChange={e=>setNote(e.target.value)}/>
    <button disabled={!date||!nd||nd<=p.renewalDate} onClick={()=>onSave({date,interest:whole(int),newDate:nd,note:note.trim(),record:rec,method:m,fromReserve:use?Math.min(p.reserve||0,whole(int)):0,accountId:acc||null})}>Renew</button>
    {nd<=p.renewalDate&&<p className="mu" style={{color:'var(--over)'}}>The new date must be after {p.renewalDate}.</p>}</Sheet>;
}
