import React,{useEffect,useState} from 'react';
import {addExpense,editExpense,savePreset} from '../data';import {findSamePreset,NAME_MAX} from '../lib/presets';
import {fmt,round2,hasCents,keypadPress} from '../lib/money';import {findDuplicate} from '../lib/calc';
import {conflictMsg} from './ui';
import {unusualExpense,categoryHistory} from '../phase5/insights';
import {parseQuickEntry} from '../phase6/entry';import {parseTags,tagsText,tagCounts,MAX_TAGS} from '../lib/tags';
const KEYS=['1','2','3','4','5','6','7','8','9','0','00','⌫'];

// F-32: big keypad, presets and recent categories; F-173: duplicate warning; F-181: stale-copy guard.
export default function Add({accounts=[],cats,presets,methods,recent,expenses,hh,user,today,startDay,edit,changed,onSaved,onClose,history=[],unusual,onScan}){
  const [amt,setAmt]=useState(edit?String(edit.amount):''),[cat,setCat]=useState(edit?.categoryId||''),[sub,setSub]=useState(edit?.subId||''),[date,setDate]=useState(edit?.date||today),[note,setNote]=useState(edit?.note||''),[method,setMethod]=useState(edit?.method||methods[0]),[acc,setAcc]=useState(edit?.accountId||''),[tagText,setTagText]=useState(tagsText(edit?.tags));
  // F-101: cents are allowed on plain expenses. Account balances stay whole rupees, so cents and an account cannot be combined.
  const blocked=hasCents(+amt)&&!!acc;
  const c=cats.find(x=>x.id===cat),ok=+amt>0&&cat&&!changed&&!blocked;
  // F-194: a note only; saving is never blocked.
  const odd=cat?unusualExpense({amount:+amt,history:categoryHistory(history,cat,edit?.id),settings:unusual}):null;
  const press=k=>setAmt(a=>keypadPress(a,k));
  useEffect(()=>{ // physical keyboard on a computer
    const f=e=>{if(/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))return;if(/^[\d.]$/.test(e.key))press(e.key);else if(e.key==='Backspace')press('⌫');};
    window.addEventListener('keydown',f);return()=>window.removeEventListener('keydown',f);
  },[]);
  const save=()=>{
    const e={amount:round2(+amt),categoryId:cat,subId:sub,date,note,method,accountId:acc||null,tags:parseTags(tagText)};
    if(edit){editExpense(hh.id,user,startDay,edit,e,'edited').catch(er=>alert(conflictMsg(er)));onClose();return;}
    const dup=findDuplicate(expenses,e);
    if(dup&&!confirm(`This looks like a duplicate: ${fmt(dup.amount)} on ${dup.date}${dup.note?` (${dup.note})`:''}, ${dup.method}. Save it anyway?`))return;
    onSaved(addExpense(hh.id,user,startDay,{...e,id:crypto.randomUUID()}));onClose();
  };
  // F-38: spoken or typed text only fills the form; you check it and press Save.
  const [quick,setQuick]=useState(''),[hearing,setHearing]=useState(false);
  const Speech=typeof window!=='undefined'?window.SpeechRecognition||window.webkitSpeechRecognition:null;
  const fill=text=>{const d=parseQuickEntry(text,cats,expenses);if(d.amount)setAmt(String(d.amount));if(d.categoryId){setCat(d.categoryId);setSub(d.subId);}if(d.note)setNote(d.note);};
  const listen=()=>{
    const r=new Speech();r.lang='en-IN';r.interimResults=false;
    r.onresult=e=>{const t=e.results[0][0].transcript;setQuick(t);fill(t);};
    r.onerror=e=>alert(e.error==='not-allowed'?'Microphone access is blocked for this app.':'Could not hear that. Type it instead.');
    r.onend=()=>setHearing(false);setHearing(true);r.start();
  };
  const usePreset=x=>{setAmt(String(x.amount));setCat(x.categoryId);setSub(x.subId||'');setMethod(x.method);setNote(x.name);};
  const recents=(recent||[]).map(id=>cats.find(x=>x.id===id)).filter(Boolean);
  return <div className="sheet" onClick={onClose}><div onClick={e=>e.stopPropagation()}>
    {changed&&<div className="warnbox overbox">This entry was changed on the other phone. Close and reopen it to edit the latest version.</div>}
    {!edit&&presets.length>0&&<div className="chips">{presets.map(x=><button key={x.id} onClick={()=>usePreset(x)}>★ {x.name} {fmt(x.amount)}</button>)}</div>}
    {!edit&&onScan&&<button className="ghost sm" onClick={onScan}>Scan a bill</button>}
    {!edit&&<div className="row"><input placeholder="Quick entry: 500 bus fare" aria-label="Quick entry" value={quick} onChange={e=>setQuick(e.target.value)} onKeyDown={e=>e.key==='Enter'&&fill(quick)}/>
      <button className="ghost sm" disabled={!quick.trim()} onClick={()=>fill(quick)}>Fill</button>{Speech&&<button className="ghost sm" aria-label="Speak the expense" disabled={hearing} onClick={listen}>{hearing?'Listening…':'🎤'}</button>}</div>}
    <div className="amt" role="status" aria-label="Amount">{fmt(+amt||0)}</div>
    <div className="keys">{KEYS.map(k=><button key={k} className="key" aria-label={k==='⌫'?'Backspace':k} onClick={()=>press(k)}>{k}</button>)}<button className="key dot" aria-label="Decimal point" onClick={()=>press('.')}>.</button></div>
    {!edit&&recents.length>0&&<><span className="mu">Recent</span><div className="chips">{recents.map(x=><button key={x.id} className={cat===x.id?'on':''} onClick={()=>{setCat(x.id);setSub('');}}>{x.name}</button>)}</div></>}
    <span className="mu">Category</span>
    <div className="chips">{cats.map(x=><button key={x.id} className={cat===x.id?'on':''} onClick={()=>{setCat(x.id);setSub('');}}>{x.name}</button>)}</div>
    {c?.subs?.some(s=>!s.archived)&&<div className="chips">{c.subs.filter(s=>!s.archived).map(s=><button key={s.id} className={sub===s.id?'on':''} onClick={()=>setSub(s.id)}>{s.name}</button>)}</div>}
    <input type="date" aria-label="Date" value={date} onChange={e=>setDate(e.target.value)}/>
    <input placeholder="Merchant or note" value={note} onChange={e=>setNote(e.target.value)}/>
    <input aria-label="Tags" placeholder={`Tags (optional, up to ${MAX_TAGS}, e.g. school, trip)`} value={tagText} onChange={e=>setTagText(e.target.value)}/>
    {(()=>{const cur=parseTags(tagText),sug=tagCounts(expenses).filter(t=>!cur.includes(t.tag)).slice(0,6);
      return sug.length>0&&cur.length<MAX_TAGS&&<div className="chips" aria-label="Tags in use">{sug.map(t=><button key={t.tag} type="button" onClick={()=>setTagText(tagsText([...cur,t.tag]))}>#{t.tag}</button>)}</div>;})()}
    <select aria-label="Payment method" value={method} onChange={e=>setMethod(e.target.value)}>{[...methods,...(edit&&!methods.includes(edit.method)?[edit.method]:[])].map(m=><option key={m}>{m}</option>)}</select>
    {accounts.length>0&&<select aria-label="Account" value={acc} onChange={e=>setAcc(e.target.value)}><option value="">Account (optional)</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}
    {!edit&&<button className="ghost" disabled={!ok} onClick={()=>{const n=prompt('Preset name (e.g. Bus fare)');if(!n)return;const p={name:n.trim().slice(0,NAME_MAX),amount:round2(+amt),categoryId:cat,subId:sub||null,method},dup=findSamePreset(presets,p);if(dup)return alert(`"${dup.name}" is already a preset with the same amount, category and method.`);savePreset(hh.id,p).catch(er=>alert(er.message));}}>Save as preset</button>}
    {blocked&&<div className="warnbox" role="alert">Amounts with cents cannot be linked to an account yet. Choose no account, or use whole rupees.</div>}
    {odd&&<div className="warnbox" role="status">Unusual amount: {odd.text} You can still save it.</div>}
    <button className="savebar" disabled={!ok} onClick={save}>{edit?'Save changes':'Save'}</button></div></div>;
}
