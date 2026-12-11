import React,{useEffect,useState} from 'react';
import {setStartDay,hasExpenses,revokeDevice,saveMethods,loadLedger,applyRebuild,saveThresholds,saveReminders} from '../data';import {parseReminderDays,validBillLead,reminderDaysOf,billLeadOf,DEFAULT_REMINDER_DAYS,DEFAULT_BILL_LEAD,MAX_BILL_LEAD,MAX_STEPS,MAX_DAY} from '../lib/reminders';
import {rebuild,diffSummaries,thresholdsOf,validThresholds,DEFAULT_THRESHOLDS} from '../lib/calc';
import {fmt} from '../lib/money';
import {getTheme,setTheme} from '../lib/theme';
import {getPrivacy,setPrivacy} from '../lib/privacy';
import {hasPin,setPin,clearPin,validPin,checkPin} from '../lib/pin';import {biometricSupported,hasBiometric,enableBiometric,clearBiometric} from '../lib/biometric';
import {Seg,fire,digits} from './ui';
const ago=t=>{const m=t?.toDate?Math.round((Date.now()-t.toDate())/60000):null;return m==null?'just now':m<2?'just now':m<60?`${m} min ago`:m<1440?`${Math.round(m/60)} h ago`:`${Math.round(m/1440)} d ago`;};

export default function Settings({hid,user,H,devices,dev,methods,p,catName,onSignOut}){
  const [remText,setRemText]=useState(()=>reminderDaysOf(H).join(', ')),[bill,setBill]=useState(()=>billLeadOf(H)),[remMsg,setRemMsg]=useState(''),[thr,setThr]=useState(()=>thresholdsOf(H)),[thrMsg,setThrMsg]=useState(''),[newM,setNewM]=useState(''),[chk,setChk]=useState(null),[theme,setT]=useState(getTheme),[locked,setLocked]=useState(hasPin()),[locks,setLocks]=useState(null),[free,setFree]=useState(null),[priv,setPriv]=useState(getPrivacy);
  useEffect(()=>{hasExpenses(hid).then(x=>setFree(!x)).catch(()=>setFree(false));},[hid]);
  const live=devices.filter(d=>!d.revoked).sort((a,b)=>(b.lastActive?.toMillis?.()||0)-(a.lastActive?.toMillis?.()||0));
  return <>
    <div className="card"><h2>Appearance</h2><p className="mu">Saved on this phone only.</p>
      <Seg value={theme} onChange={t=>{setTheme(t);setT(t);}} options={[['system','Follow system'],['light','Light'],['dark','Dark']]}/></div>
    <div className="card"><h2>Privacy</h2><label className="row"><span>Hide amounts on the dashboard until tapped</span><input type="checkbox" style={{width:28,minHeight:28}} checked={priv} onChange={e=>{setPrivacy(e.target.checked);setPriv(e.target.checked);}}/></label><p className="mu">Saved on this phone only. Other screens still show amounts.</p></div>
    <div className="card"><h2>Budget period</h2>
      <p className="mu">Periods run from day {H.startDay||1} to the day before the next one, in Sri Lanka time (UTC+5:30). Example: salary on the 25th gives the 25th to the 24th.</p>
      <select aria-label="Period start day" disabled={!free} value={H.startDay||1} onChange={e=>fire(setStartDay(hid,user,+e.target.value))}>{Array.from({length:28},(_,i)=><option key={i+1} value={i+1}>Starts on day {i+1}</option>)}</select>
      {free===false&&<p className="mu">Locked because entries already exist. Close the latest period under More › Month close; the change is offered there once the next period can start without overlapping.</p>}</div>
    <div className="card"><h2>Status colours</h2>
      <p className="mu">A category turns amber and red at these shares of its budget. The alert is when the Alerts list warns you (default 80%). Both phones use the same values.</p>
      {[['warn','Amber from'],['over','Red from'],['alert','Alert at']].map(([k,l])=><label key={k} className="row" style={{marginTop:8}}><span>{l} (%)</span>
        <input aria-label={l} inputMode="numeric" style={{width:90}} value={thr[k]} onChange={e=>{setThr({...thr,[k]:digits(e.target.value)===''?'':+digits(e.target.value)});setThrMsg('');}}/></label>)}
      {thrMsg&&<p className="mu" role="status">{thrMsg}</p>}
      <div className="row" style={{marginTop:8,gap:8}}>
        <button disabled={!!validThresholds(thr)} onClick={()=>fire(saveThresholds(hid,user,thr).then(()=>setThrMsg('Saved.')).catch(e=>setThrMsg(e.message)))}>Save</button>
        <button className="ghost" onClick={()=>{setThr({...DEFAULT_THRESHOLDS});setThrMsg('');}}>Use defaults</button></div>
      {validThresholds(thr)&&<p className="mu">{validThresholds(thr)}</p>}</div>
    <div className="card"><h2>Reminder intervals</h2>
      <p className="mu">Pawn renewals, document expiry and the calendar-file alarms remind you this many days before. Enter up to {MAX_STEPS} numbers from 1 to {MAX_DAY}. Pawn and bill reminders always show inside the app every time you open it.</p>
      <label className="row" style={{marginTop:8}}><span>Days before</span>
        <input aria-label="Reminder days" inputMode="numeric" style={{width:150}} value={remText} onChange={e=>{setRemText(e.target.value.replace(/[^\d,\s]/g,''));setRemMsg('');}}/></label>
      <label className="row" style={{marginTop:8}}><span>Bills show as due (days before)</span>
        <input aria-label="Bill reminder days" inputMode="numeric" style={{width:90}} value={bill} onChange={e=>{const d=e.target.value.replace(/\D/g,'');setBill(d===''?'':+d);setRemMsg('');}}/></label>
      {remMsg&&<p className="mu" role="status">{remMsg}</p>}
      {(()=>{const r=parseReminderDays(remText);return !r.ok?<p className="mu">{r.error}</p>:!validBillLead(bill)?<p className="mu">Bills: enter 0 to {MAX_BILL_LEAD} days.</p>:null;})()}
      <div className="row" style={{marginTop:8,gap:8}}>
        <button disabled={!parseReminderDays(remText).ok||!validBillLead(bill)} onClick={()=>fire(saveReminders(hid,user,{days:remText,billLead:bill}).then(()=>{setRemText(parseReminderDays(remText).days.join(', '));setRemMsg('Saved. Download the calendar file again to update phone alarms.');}).catch(e=>setRemMsg(e.message)))}>Save</button>
        <button className="ghost" onClick={()=>{setRemText(DEFAULT_REMINDER_DAYS.join(', '));setBill(DEFAULT_BILL_LEAD);setRemMsg('');}}>Use defaults</button></div></div>
    <div className="card"><h2>Payment methods</h2><p className="mu">Used on every expense and in filters. Removing one keeps it on old entries.</p>
      {methods.map(m=><div key={m} className="row" style={{marginTop:8}}><span>{m}</span>
        <button className="ghost sm" disabled={methods.length<2} onClick={()=>confirm(`Remove "${m}" from the list?`)&&fire(saveMethods(hid,user,methods.filter(x=>x!==m),`Removed payment method "${m}"`))}>Remove</button></div>)}
      <div className="row" style={{marginTop:8}}><input placeholder="New method (e.g. Wallet)" value={newM} onChange={e=>setNewM(e.target.value)}/>
        <button className="sm" disabled={!newM.trim()||methods.some(x=>x.toLowerCase()===newM.trim().toLowerCase())} onClick={()=>{fire(saveMethods(hid,user,[...methods,newM.trim()],`Added payment method "${newM.trim()}"`));setNewM('');}}>Add</button></div></div>
    <div className="card"><h2>Data check</h2><p className="mu">Rebuilds {p.label} totals from the individual entries and compares them with the stored totals. Needs a connection.</p>
      <button className="ghost" disabled={chk?.busy} onClick={async()=>{setChk({busy:true});try{const L=await loadLedger(hid,p.id),rb=rebuild(L.expenses,L.transfers,L.refunds);setChk({rb,diffs:diffSummaries(L.summaries,rb),n:L.expenses.filter(x=>!x.deleted).length});}catch(e){setChk({err:e.message});}}}>{chk?.busy?'Checking…':'Run check'}</button>
      {chk?.err&&<p className="mu">Could not check: {chk.err}</p>}
      {chk?.diffs&&(chk.diffs.length===0?<p style={{color:'var(--ok)'}}>No differences. {chk.n} entries checked.</p>
        :<><div className="warnbox overbox">{chk.diffs.length} categor{chk.diffs.length===1?'y differs':'ies differ'}:{chk.diffs.map(d=><div key={d.id}>{catName(d.id)}: stored {fmt(d.stored.used)} ({d.stored.count}) · ledger {fmt(d.ledger.used)} ({d.ledger.count}){d.subs.length?' · sub-categories differ':''}</div>)}</div>
          <button onClick={()=>{fire(applyRebuild(hid,user,p.id,chk.rb,chk.diffs));setChk(null);}}>Fix totals from the entries</button></>)}</div>
    <div className="card"><h2>App lock</h2><p className="mu">A PIN asks for itself when you open the app or come back after a minute away. It is stored only on this phone.</p>
      {!locked&&<button onClick={()=>setLocks('set')}>Set a PIN</button>}
      {locked&&<div style={{display:'flex',gap:6}}><button className="ghost" onClick={()=>setLocks('change')}>Change PIN</button><button className="ghost" onClick={()=>setLocks('remove')}>Remove PIN</button></div>}
      {locks&&<PinForm mode={locks} onDone={()=>{setLocks(null);setLocked(hasPin());}}/>}
      {locked&&!locks&&<BioRow/>}</div>
    <div className="card"><h2>Signed-in devices</h2>
      {live.map(d=><div key={d.id} className="row" style={{marginTop:8}}><span>{d.name}{d.id===dev.id&&<> <span className="badge">this phone</span></>}<br/><span className="mu">Last active {ago(d.lastActive)}</span></span>
        {d.id!==dev.id&&<button className="ghost sm" onClick={()=>confirm(`Sign out ${d.name}?`)&&fire(revokeDevice(hid,d.id))}>Sign out</button>}</div>)}
      <p className="mu">Signing out another phone takes effect the next time that phone opens the app or is online. If a phone is lost, also remove its access in your Google Account security page.</p></div>
    <div className="card"><h2>Account</h2><p className="mu">{user.email}</p><button className="ghost" onClick={onSignOut}>Sign out on this phone</button></div>
  </>;
}

// F-04: fingerprint unlock. Needs the PIN to switch on; the PIN always still works.
function BioRow(){
  const [ok,setOk]=useState(null),[on,setOn]=useState(hasBiometric()),[ask,setAsk]=useState(false),[pin,setP]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{biometricSupported().then(setOk);},[]);
  if(ok===null)return null;
  if(!ok)return <p className="mu">Fingerprint unlock is not available on this phone or browser. The PIN still works.</p>;
  const turnOn=async()=>{setMsg('');setBusy(true);try{if(!(await checkPin(pin)))throw new Error('PIN is wrong');await enableBiometric();setOn(true);setAsk(false);setP('');}catch(e){setMsg(e.name==='NotAllowedError'?'Cancelled. Fingerprint unlock was not turned on.':e.message);}setBusy(false);};
  return <div style={{marginTop:10}}><div className="row"><span>Fingerprint unlock {on&&<span className="badge">on</span>}</span>
    {on?<button className="ghost sm" onClick={()=>{clearBiometric();setOn(false);}}>Turn off</button>:<button className="ghost sm" onClick={()=>setAsk(true)}>Turn on</button>}</div>
    <p className="mu">Uses this phone's own fingerprint or face unlock. Any fingerprint saved on the phone will open the app, so keep the PIN private. Nothing is sent anywhere.</p>
    {ask&&!on&&<div><input type="password" inputMode="numeric" autoComplete="off" maxLength={6} aria-label="Current PIN" placeholder="Enter your PIN to confirm" value={pin} onChange={e=>setP(e.target.value.replace(/\D/g,''))}/>
      <button disabled={busy||pin.length<4} onClick={turnOn}>{busy?'Waiting…':'Turn on fingerprint unlock'}</button></div>}
    <p className="mu" role="status">{msg}</p></div>;
}
function PinForm({mode,onDone}){
  const [cur,setCur]=useState(''),[a,setA]=useState(''),[b,setB]=useState(''),[err,setErr]=useState('');
  const needCur=mode!=='set',needNew=mode!=='remove';
  const go=async()=>{
    try{
      if(needCur&&!(await checkPin(cur)))return setErr('Current PIN is wrong');
      if(needNew){if(!validPin(a))return setErr('Use 4 to 6 digits');if(a!==b)return setErr('The two PINs differ');await setPin(a);}else clearPin();
      onDone();
    }catch(e){setErr(e.message);}
  };
  const f=(v,s,ph)=><input type="password" inputMode="numeric" maxLength={6} autoComplete="off" placeholder={ph} aria-label={ph} value={v} onChange={e=>s(digits(e.target.value))}/>;
  return <div style={{display:'grid',gap:8,marginTop:8}}>
    {needCur&&f(cur,setCur,'Current PIN')}{needNew&&<>{f(a,setA,'New PIN (4 to 6 digits)')}{f(b,setB,'Repeat new PIN')}</>}
    <button onClick={go}>{mode==='remove'?'Remove PIN':'Save PIN'}</button><p className="mu" role="status">{err}</p></div>;
}
