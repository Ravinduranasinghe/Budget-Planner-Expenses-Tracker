import React,{useEffect,useState} from 'react';
import {collection,onSnapshot,orderBy,query} from 'firebase/firestore';
import {db} from '../firebase';
import {savePawn,renewPawn,redeemPawn} from '../data';
import {fmt} from '../lib/money';import {addMonths} from '../lib/dates';
import {pawnStatus,accruedInterest,expectedRenewalInterest,defaultNextRenewal,buildIcs,pawnEvents} from '../lib/pawn';
import {saveFile} from '../lib/files';
import {Sheet,Seg,fire,whole,digits} from './ui';

// F-113 record, F-115 renew (principal unchanged, new date, history), F-117 status, F-199 calendar file.
export default function Pawn({hid,user,startDay,today,pawns,methods}){
  const [sheet,setSheet]=useState(null);
  const act=pawns.filter(p=>p.status!=='redeemed'),old=pawns.filter(p=>p.status==='redeemed');
  return <>
    <p className="mu">Reminders show on the Budget screen every time you open the app, from 30 days before the renewal date. For reminders while the app is closed, export the calendar file and open it on your phone.</p>
    {act.length>0&&<button className="ghost" onClick={()=>saveFile('family-budget-pawn-reminders.ics',buildIcs(pawnEvents(act)),'text/calendar')}>Download calendar file (.ics)</button>}
    {act.length>0&&<p className="mu">Alarms are set 30, 14, 7 and 1 days before. After you renew, download the file again and import it; the same event updates instead of duplicating.</p>}
    {act.length===0&&<div className="card"><p className="mu">No active pawn loans recorded.</p></div>}
    {act.map(p=><Card key={p.id} p={p} today={today} hid={hid} setSheet={setSheet}/>)}
    <button onClick={()=>setSheet({t:'edit'})}>+ Add pawn loan</button>
    {old.length>0&&<details className="card"><summary><b>Redeemed ({old.length})</b></summary>{old.map(p=><div key={p.id} className="row mu" style={{marginTop:6}}><span>{p.item} · {p.shop}</span><span>{p.redeemedOn||''}</span></div>)}</details>}
    {sheet?.t==='edit'&&<Edit p={sheet.p} today={today} onClose={()=>setSheet(null)} onSave={v=>{fire(savePawn(hid,user,sheet.p,v));setSheet(null);}}/>}
    {sheet?.t==='renew'&&<Renew p={sheet.p} today={today} methods={methods} onClose={()=>setSheet(null)} onSave={v=>{fire(renewPawn(hid,user,startDay,sheet.p,v));setSheet(null);}}/>}
    {sheet?.t==='redeem'&&<Sheet title={`Redeem ${sheet.p.item}`} onClose={()=>setSheet(null)}><p className="mu">Marks the loan as paid off and the item returned. Its history stays visible. Record the payment itself as an expense in Debt repayment.</p>
      <button onClick={()=>{fire(redeemPawn(hid,user,sheet.p,today));setSheet(null);}}>Mark redeemed</button></Sheet>}
  </>;
}
function Card({p,today,hid,setSheet}){
  const s=pawnStatus(p,today),[open,setOpen]=useState(false);
  const col=s.state==='overdue'?'var(--over)':s.state==='soon'?'var(--warn)':'var(--ok)';
  return <div className="card" style={{borderColor:s.state==='ok'?undefined:col}}>
    <div className="row"><h2>{p.item||'Pawned item'}</h2><span className="tag" style={{color:col}}>{s.state==='overdue'?`Overdue by ${-s.days} day${s.days===-1?'':'s'}`:s.days===0?'Renew today':`${s.days} days left`}</span></div>
    <div className="mu">{p.shop} · ticket {p.ticket||'—'}</div>
    <div className="row"><span>Principal</span><b>{fmt(p.principal)}</b></div>
    <div className="row"><span>Rate</span><span>{p.rate}% per {p.ratePeriod}</span></div>
    <div className="row"><span>Next renewal</span><b>{p.renewalDate}</b></div>
    <div className="row mu"><span>Interest to date (estimate)</span><span>{fmt(accruedInterest(p,today))}</span></div>
    <div className="row mu"><span>Expected at renewal (estimate)</span><span>{fmt(expectedRenewalInterest(p))}</span></div>
    <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:8}}>
      <button className="sm" onClick={()=>setSheet({t:'renew',p})}>Renew</button>
      <button className="ghost sm" onClick={()=>setSheet({t:'redeem',p})}>Redeem</button>
      <button className="ghost sm" onClick={()=>setSheet({t:'edit',p})}>Edit</button>
      <button className="ghost sm" onClick={()=>setOpen(!open)}>{open?'Hide history':'History'}</button></div>
    {open&&<History hid={hid} p={p}/>}</div>;
}
function History({hid,p}){
  const [r,setR]=useState(null);
  useEffect(()=>onSnapshot(query(collection(db,'households',hid,'pawns',p.id,'renewals'),orderBy('at','desc')),s=>setR(s.docs.map(d=>({id:d.id,...d.data()})))),[hid,p.id]);
  return <div style={{marginTop:8}}>{r===null?<span className="mu">Loading…</span>:r.length===0?<span className="mu">No renewals yet.</span>:r.map(x=><div key={x.id} className="mu" style={{marginTop:4}}>{x.renewedOn}: interest {fmt(x.interestPaid)} · {x.oldDate} → {x.newDate} · {x.byName||'—'}{x.note?` · ${x.note}`:''}</div>)}</div>;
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
function Renew({p,today,methods,onSave,onClose}){
  const [date,setDate]=useState(today),[int,setInt]=useState(String(expectedRenewalInterest(p))),[nd,setNd]=useState(defaultNextRenewal(p)),[rec,setRec]=useState(true),[m,setM]=useState(methods[0]),[note,setNote]=useState('');
  return <Sheet title={`Renew ${p.item}`} onClose={onClose}>
    <p className="mu">The principal stays {fmt(p.principal)}. The renewal date moves forward and a history entry is added. Use the amount your pawn shop quotes if it differs from the estimate.</p>
    <label className="mu">Renewed on<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="mu">Interest paid (Rs.)<input inputMode="numeric" value={int} onChange={e=>setInt(digits(e.target.value))}/></label>
    <label className="mu">New renewal date<input type="date" value={nd} onChange={e=>setNd(e.target.value)}/></label>
    <label className="row"><span>Also record the interest as an expense in Debt repayment</span><input type="checkbox" style={{width:28,minHeight:28}} checked={rec} onChange={e=>setRec(e.target.checked)}/></label>
    {rec&&<select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>}
    <input placeholder="Note (optional)" value={note} onChange={e=>setNote(e.target.value)}/>
    <button disabled={!date||!nd||nd<=p.renewalDate} onClick={()=>onSave({date,interest:whole(int),newDate:nd,note:note.trim(),record:rec,method:m})}>Renew</button>
    {nd<=p.renewalDate&&<p className="mu" style={{color:'var(--over)'}}>The new date must be after {p.renewalDate}.</p>}</Sheet>;
}
