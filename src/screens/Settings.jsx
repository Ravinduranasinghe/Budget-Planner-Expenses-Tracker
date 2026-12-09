import React,{useEffect,useState} from 'react';
import {setStartDay,hasExpenses,revokeDevice} from '../data';
import {getTheme,setTheme} from '../lib/theme';
import {hasPin,setPin,clearPin,validPin,checkPin} from '../lib/pin';
import {Seg,fire,digits} from './ui';
const ago=t=>{const m=t?.toDate?Math.round((Date.now()-t.toDate())/60000):null;return m==null?'just now':m<2?'just now':m<60?`${m} min ago`:m<1440?`${Math.round(m/60)} h ago`:`${Math.round(m/1440)} d ago`;};

export default function Settings({hid,user,H,devices,dev,onSignOut}){
  const [theme,setT]=useState(getTheme),[locked,setLocked]=useState(hasPin()),[locks,setLocks]=useState(null),[free,setFree]=useState(null);
  useEffect(()=>{hasExpenses(hid).then(x=>setFree(!x)).catch(()=>setFree(false));},[hid]);
  const live=devices.filter(d=>!d.revoked).sort((a,b)=>(b.lastActive?.toMillis?.()||0)-(a.lastActive?.toMillis?.()||0));
  return <>
    <div className="card"><h2>Appearance</h2><p className="mu">Saved on this phone only.</p>
      <Seg value={theme} onChange={t=>{setTheme(t);setT(t);}} options={[['system','Follow system'],['light','Light'],['dark','Dark']]}/></div>
    <div className="card"><h2>Budget period</h2>
      <p className="mu">Periods run from day {H.startDay||1} to the day before the next one, in Sri Lanka time (UTC+5:30). Example: salary on the 25th gives the 25th to the 24th.</p>
      <select aria-label="Period start day" disabled={!free} value={H.startDay||1} onChange={e=>fire(setStartDay(hid,user,+e.target.value))}>{Array.from({length:28},(_,i)=><option key={i+1} value={i+1}>Starts on day {i+1}</option>)}</select>
      {free===false&&<p className="mu">Locked because entries already exist. Changing it mid-use would split or overlap periods; it will be possible with month close (Phase 4).</p>}</div>
    <div className="card"><h2>App lock</h2><p className="mu">A PIN asks for itself when you open the app or come back after a minute away. It is stored only on this phone.</p>
      {!locked&&<button onClick={()=>setLocks('set')}>Set a PIN</button>}
      {locked&&<div style={{display:'flex',gap:6}}><button className="ghost" onClick={()=>setLocks('change')}>Change PIN</button><button className="ghost" onClick={()=>setLocks('remove')}>Remove PIN</button></div>}
      {locks&&<PinForm mode={locks} onDone={()=>{setLocks(null);setLocked(hasPin());}}/>}</div>
    <div className="card"><h2>Signed-in devices</h2>
      {live.map(d=><div key={d.id} className="row" style={{marginTop:8}}><span>{d.name}{d.id===dev.id&&<> <span className="badge">this phone</span></>}<br/><span className="mu">Last active {ago(d.lastActive)}</span></span>
        {d.id!==dev.id&&<button className="ghost sm" onClick={()=>confirm(`Sign out ${d.name}?`)&&fire(revokeDevice(hid,d.id))}>Sign out</button>}</div>)}
      <p className="mu">Signing out another phone takes effect the next time that phone opens the app or is online. If a phone is lost, also remove its access in your Google Account security page.</p></div>
    <div className="card"><h2>Account</h2><p className="mu">{user.email}</p><button className="ghost" onClick={onSignOut}>Sign out on this phone</button></div>
  </>;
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
