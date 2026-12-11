import React,{useEffect,useState} from 'react';
import {checkPin,lockoutSeconds,loadFails,saveFails} from '../lib/pin';import {hasBiometric,unlockWithBiometric} from '../lib/biometric';
export default function Lock({onUnlock,onForgot}){
  const [pin,setPin]=useState(''),[err,setErr]=useState(''),[left,setLeft]=useState(()=>Math.max(0,Math.ceil((loadFails().until-Date.now())/1000)));
  useEffect(()=>{if(left<=0)return;const t=setTimeout(()=>setLeft(x=>x-1),1000);return()=>clearTimeout(t);},[left]);
  const bio=hasBiometric();
  const finger=async()=>{setErr('');if(await unlockWithBiometric()){saveFails({n:0,until:0});onUnlock();}else setErr('Fingerprint not recognised. Use your PIN.');};
  // Ask for the fingerprint once when the lock appears; if it is cancelled the PIN pad is right there.
  useEffect(()=>{if(bio)finger();},[]);// eslint-disable-line
  const go=async()=>{
    if(left>0||pin.length<4)return;
    if(await checkPin(pin)){saveFails({n:0,until:0});onUnlock();return;}
    const n=loadFails().n+1,w=lockoutSeconds(n);saveFails({n,until:w?Date.now()+w*1000:0});setLeft(w);setPin('');setErr('Wrong PIN');
  };
  return <div className="lock" role="dialog" aria-label="App locked"><h1>Family Budget is locked</h1>
    <input type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={6} aria-label="PIN" value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,''))} onKeyDown={e=>e.key==='Enter'&&go()}/>
    <button style={{maxWidth:220}} disabled={left>0||pin.length<4} onClick={go}>{left>0?`Wait ${left}s`:'Unlock'}</button>
    {bio&&<button className="ghost" style={{maxWidth:220}} onClick={finger}>Use fingerprint</button>}
    <p className="mu" role="status">{err}</p>
    <button className="ghost sm" onClick={()=>confirm('Sign out and remove the PIN on this phone? Your data stays safe in the household.')&&onForgot()}>Forgot PIN? Sign out</button></div>;
}
