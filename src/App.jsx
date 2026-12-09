import React,{useEffect,useMemo,useRef,useState} from 'react';
import {onAuthStateChanged,signInWithPopup,signOut} from 'firebase/auth';
import {collection,doc,onSnapshot,query,orderBy,limit,where} from 'firebase/firestore';
import {auth,db,provider} from './firebase';
import {createHousehold,createInvite,joinHousehold,findHousehold,addExpense,editExpense,deleteExpense,restoreExpense,setPlanned,transferBudget,savePreset,startPeriod,savePrefs,markSeen,touchDevice,skipSetup} from './data';
import {fmt} from './lib/money';import {periodFor,daysLeft,todayColombo} from './lib/period';
import {status,monthSummary,totalPlanned,active,itemised} from './lib/calc';import {METHODS,INCOME_EXPECTED} from './lib/seed';
import {buildNotes,unreadCount} from './lib/notify';import {deviceInfo,resetDevice} from './lib/device';import {hasPin,clearPin} from './lib/pin';
import Plan from './screens/Plan';import Inbox from './screens/Inbox';import Settings from './screens/Settings';import Lock from './screens/Lock';import Opening from './screens/Opening';

export default function App(){
  const [user,setUser]=useState(undefined),[hh,setHh]=useState(undefined),[err,setErr]=useState(''),[locked,setLocked]=useState(()=>hasPin());
  useEffect(()=>onAuthStateChanged(auth,async u=>{setUser(u);setHh(u?await findHousehold(u.uid).catch(e=>(setErr(e.message),null)):null);}),[]);
  // F-04: lock again after a minute in the background.
  useEffect(()=>{let away=0;const f=()=>{if(document.visibilityState==='hidden')away=Date.now();else if(hasPin()&&away&&Date.now()-away>60000)setLocked(true);};document.addEventListener('visibilitychange',f);return()=>document.removeEventListener('visibilitychange',f);},[]);
  const out=()=>signOut(auth);
  if(user===undefined||(user&&hh===undefined))return <main><p>Loading…</p></main>;
  if(!user)return <main><h1>Family Budget</h1><div className="card"><p>Sign in with Google to continue.</p><button onClick={()=>signInWithPopup(auth,provider).catch(e=>setErr(e.message))}>Sign in with Google</button><p className="mu">{err}</p></div></main>;
  return <>{locked&&hasPin()&&<Lock onUnlock={()=>setLocked(false)} onForgot={()=>{clearPin();setLocked(false);out();}}/>}
    {!hh?<Setup user={user} onDone={async()=>setHh(await findHousehold(user.uid))}/>:<Home user={user} hh={hh} onSignOut={out}/>}</>;
}

function Setup({user,onDone}){
  const [code,setCode]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
  const run=f=>async()=>{setBusy(true);setErr('');try{await f();await onDone();}catch(e){setErr(e.message);}setBusy(false);};
  return <main><h1>Set up your household</h1>
    <div className="card"><h2>Start a new household</h2><p className="mu">Seeds the Rs. 152,000 plan.</p><button disabled={busy} onClick={run(()=>createHousehold(user))}>Create household</button></div>
    <div className="card"><h2>Join with an invite code</h2><input placeholder="Invite code" value={code} onChange={e=>setCode(e.target.value)}/><br/><br/><button className="ghost" disabled={busy||!code} onClick={run(()=>joinHousehold(user,code))}>Join</button></div>
    <p className="mu">{err}</p></main>;
}

const TITLES={home:'Budget',plan:'Plan',inbox:'Alerts',history:'Adjustment history',settings:'More'};

function Home({user,hh,onSignOut}){
  const [allCats,setCats]=useState([]),[sums,setSums]=useState({}),[subs,setSubs]=useState({}),[exps,setExps]=useState([]),[usersRaw,setUsersRaw]=useState({}),[presets,setPresets]=useState([]),[log,setLog]=useState([]),[devices,setDevices]=useState([]);
  const [H,setH]=useState(hh),[hReady,setHReady]=useState(false),[period,setPeriod]=useState(undefined);
  const [modal,setModal]=useState(null),[view,setView]=useState('home'),[invite,setInvite]=useState(hh.inviteCode||''),[pending,setPending]=useState(false),[undo,setUndo]=useState(null),[q,setQ]=useState('');
  const startDay=H.startDay||1,today=todayColombo(),p=useMemo(()=>periodFor(today,startDay),[today,startDay]);
  const dev=useMemo(deviceInfo,[]),started=useRef('');
  useEffect(()=>{
    const base=['households',hh.id];
    const u=[
      onSnapshot(doc(db,...base),s=>{if(s.exists())setH({id:s.id,...s.data()});setHReady(true);}),
      onSnapshot(doc(db,...base,'periods',p.id),s=>setPeriod(s.exists()?s.data():null)),
      onSnapshot(query(collection(db,...base,'categories'),orderBy('order')),s=>setCats(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'periods',p.id,'summaries'),s=>{setSums(Object.fromEntries(s.docs.map(d=>[d.id,d.data().used||0])));setSubs(Object.fromEntries(s.docs.map(d=>[d.id,d.data().subs||{}])));setPending(s.metadata.hasPendingWrites);}),
      onSnapshot(query(collection(db,...base,'expenses'),where('periodId','==',p.id),orderBy('date','desc'),limit(100)),s=>setExps(s.docs.map(d=>({id:d.id,pending:d.metadata.hasPendingWrites,...d.data()})))),
      onSnapshot(collection(db,...base,'users'),s=>setUsersRaw(Object.fromEntries(s.docs.map(d=>[d.id,d.data()])))),
      onSnapshot(collection(db,...base,'presets'),s=>setPresets(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(query(collection(db,...base,'history'),orderBy('at','desc'),limit(50)),s=>setLog(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'devices'),s=>setDevices(s.docs.map(d=>({id:d.id,...d.data()})))),
    ];
    return()=>u.forEach(f=>f());
  },[hh.id,p.id]);
  // F-161: register this device (at most every 10 minutes while visible) and honour a sign-out from the other phone.
  useEffect(()=>{const t=()=>touchDevice(hh.id,user.uid,dev).catch(()=>{});t();const i=setInterval(()=>document.visibilityState==='visible'&&t(),6e5);return()=>clearInterval(i);},[]);
  useEffect(()=>{if(devices.find(d=>d.id===dev.id)?.revoked){resetDevice();clearPin();onSignOut();}},[devices]);

  const cats=useMemo(()=>active(allCats),[allCats]),users=useMemo(()=>Object.fromEntries(Object.entries(usersRaw).map(([k,v])=>[k,v.name||'?'])),[usersRaw]);
  // F-19: the first period starts by itself; later ones ask once, then keep a snapshot of the plan.
  useEffect(()=>{
    if(!hReady||period!==null||!cats.length||started.current===p.id)return;
    if(H.lastPeriod&&H.lastPeriod!==p.id)return;
    started.current=p.id;startPeriod(H.id,user,p,cats,null).catch(()=>{started.current='';});
  },[hReady,period,H.lastPeriod,p.id,cats.length]);
  const newPeriod=hReady&&period===null&&H.lastPeriod&&H.lastPeriod!==p.id;

  const left=daysLeft(today,p),sum=monthSummary(cats,sums,left),planned=totalPlanned(cats),un=INCOME_EXPECTED-planned;
  const me=usersRaw[user.uid]||{};
  const notes=useMemo(()=>buildNotes({cats,sums,planned,income:INCOME_EXPECTED,log,me:user.uid,names:users,prefs:me.prefs,lastSeen:me.lastSeen,setup:H.setup,pending,fmt,status}),[cats,sums,planned,log,users,me.prefs,me.lastSeen,H.setup,pending]);
  const alerts=unreadCount(notes);
  const name=id=>allCats.find(c=>c.id===id)?.name||id;
  const subName=(cid,sid)=>allCats.find(c=>c.id===cid)?.subs?.find(s=>s.id===sid)?.name||sid;
  const shown=exps.filter(x=>!q||`${x.note} ${x.merchant} ${name(x.categoryId)} ${x.method} ${x.amount}`.toLowerCase().includes(q.toLowerCase()));
  const doUndo=x=>{deleteExpense(hh.id,user,x,'undo');setUndo(null);};
  const onSaved=x=>{setUndo(x);setTimeout(()=>setUndo(u=>u?.id===x.id?null:u),10000);};
  const nav=<div className="nav" role="navigation">{[['home','Budget'],['plan','Plan'],['inbox','Alerts'],['history','History'],['settings','More']].map(([v,l])=>
    <button key={v} className={view===v?'sm':'ghost sm'} aria-current={view===v?'page':undefined} onClick={()=>setView(v)}>{l}{v==='inbox'&&alerts>0&&<span className="dot">{alerts}</span>}</button>)}</div>;
  const head=<><h1>{view==='home'?p.label:TITLES[view]}</h1>{nav}</>;

  if(view==='plan')return <main>{head}<Plan hid={hh.id} user={user} cats={cats} allCats={allCats} income={INCOME_EXPECTED} pid={p.id}/></main>;
  if(view==='inbox')return <main>{head}<Inbox notes={notes} prefs={me.prefs} onPrefs={pr=>savePrefs(hh.id,user.uid,pr)} onSeen={()=>markSeen(hh.id,user.uid)}/></main>;
  if(view==='settings')return <main>{head}<Settings hid={hh.id} user={user} H={H} devices={devices} dev={dev} onSignOut={onSignOut}/></main>;
  if(view==='history')return <main>{head}
    {log.map(l=><div key={l.id} className="card"><div className="row"><b>{l.entity} · {l.action}</b><span className="mu">{l.at?.toDate?.().toLocaleString('en-GB')||'…'}</span></div>
      <div className="mu">By {users[l.by]||'?'}{l.reason?` · ${l.reason}`:''}</div>
      {l.detail?<div>{l.detail}</div>:<>
        {l.field==='planned'&&<div>{name(l.entityId)}: {fmt(l.old)} → {fmt(l.new)}</div>}
        {l.action==='edit'&&l.old?.amount!=null&&<div className="mu">{fmt(l.old.amount)} {name(l.old.categoryId)} → {fmt(l.new.amount)} {name(l.new.categoryId)}</div>}
        {l.action==='transfer'&&<div>{fmt(l.new.amount)}: {name(l.old.from)} → {name(l.old.to)}</div>}
        {l.action==='delete'&&<div className="mu">Was {fmt(l.old.amount)} · {name(l.old.categoryId)} · {l.old.date}</div>}</>}
    </div>)}{log.length===0&&<p className="mu">No changes yet.</p>}</main>;

  return <main>
    {head}
    <p className="mu">{p.start} → {p.end} · {left} days left · {pending?'Saved on this device, syncing…':'Synced'}</p>
    {newPeriod&&<div className="infobox"><b>New period: {p.label}</b><p className="mu">Start it with last month's budget: {fmt(planned)} across {cats.length} categories. You can adjust anything and every change is logged.</p>
      <div style={{display:'flex',gap:6}}><button onClick={()=>startPeriod(H.id,user,p,cats,H.lastPeriod).catch(e=>alert(e.message))}>Start with last month's budget</button><button className="ghost" onClick={()=>setView('plan')}>Review plan first</button></div></div>}
    {H.setup?.midMonth===undefined&&<div className="infobox"><b>Starting mid-month?</b><p className="mu">Enter what you have already spent this period so Remaining is right. The budget stays full.</p>
      <div style={{display:'flex',gap:6}}><button onClick={()=>setModal({t:'open'})}>Enter amounts</button><button className="ghost" onClick={()=>skipSetup(hh.id,'midMonth').catch(e=>alert(e.message))}>Skip for now</button></div></div>}
    {H.setup?.midMonth==='skipped'&&<p className="mu">Setup: already-spent amounts not entered. <button className="ghost sm" onClick={()=>setModal({t:'open'})}>Finish</button></p>}
    <div className="card"><div className="row"><span>Allocated</span><b>{fmt(planned)}</b></div><div className="row"><span>Unallocated</span><b>{fmt(un)}</b></div>
      {un<0&&<p style={{color:'var(--over)'}}>⚠ Allocated exceeds income by {fmt(-un)}</p>}
      <div className="row"><span>Safe daily spend</span><b>{fmt(sum.safeDaily)}</b></div>{sum.overBy>0&&<p style={{color:'var(--over)'}}>Over by {fmt(sum.overBy)}</p>}
      <button className="ghost sm" onClick={()=>setModal({t:'move'})}>Move money between categories</button></div>
    {cats.map(c=>{const used=sums[c.id]||0,s=status(used,c.planned),it=itemised(c);return <div key={c.id} className={`card ${s.key}`}>
      <div className="row"><h2>{c.name}</h2><span className="tag">{s.label}</span></div>
      <div className="bar"><i style={{width:Math.min(100,s.pct)+'%'}}/></div>
      <div className="row mu"><span>Used {fmt(used)} · {s.pct}%</span><span>Left {fmt(c.planned-used)} of {fmt(c.planned)}</span></div>
      {(it.sum>0||c.type==='fixed')&&<p className="mu">Itemised {fmt(it.sum)} · Not yet itemised {fmt(it.remainder)}{it.over>0&&<b style={{color:'var(--over)'}}> · sub-categories exceed {c.name} by {fmt(it.over)}</b>}</p>}
      {c.subs?.filter(sb=>!sb.archived).map(sb=>{const su=subs[c.id]?.[sb.id]||0;return <div key={sb.id} className="row mu" style={{paddingLeft:10}}><span>{sb.name}{sb.dueDay?` (due ${sb.dueDay})`:''}</span><span>{fmt(su)}{sb.planned>0?` / ${fmt(sb.planned)}`:''}</span></div>;})}
      <button className="ghost sm" onClick={()=>{const v=prompt('New planned amount (Rs.)',c.planned);if(v===null)return;const n=Math.round(+v);if(!(n>=0))return;const r=prompt('Reason for change');if(!r)return;setPlanned(hh.id,user,c,n,r,p.id);}}>Adjust</button>
    </div>;})}
    <div className="row"><h2>Expenses this period</h2></div>
    <input placeholder="Search note, category, method, amount" value={q} onChange={e=>setQ(e.target.value)}/>
    {shown.map(x=><div key={x.id} className="card" style={{opacity:x.deleted?.5:1}}>
      <div className="row"><b>{fmt(x.amount)}{x.opening&&<> <span className="badge">opening</span></>}</b><span className="mu">{x.date}{x.pending?' · Saved on this device':''}</span></div>
      <div className="mu">{name(x.categoryId)}{x.subId?` › ${subName(x.categoryId,x.subId)}`:''} · {x.method} · {x.paidByName||'—'}{x.note?` · ${x.note}`:''}</div>
      {x.deleted?<button className="ghost sm" onClick={()=>restoreExpense(hh.id,user,x)}>Restore</button>
        :<span style={{display:'flex',gap:6}}><button className="ghost sm" onClick={()=>setModal({t:'edit',x})}>Edit</button>
          <button className="ghost sm" onClick={()=>confirm('Delete this expense? You can restore it for 30 days.')&&deleteExpense(hh.id,user,x)}>Delete</button></span>}
    </div>)}
    <div className="card"><h2>Invite your wife</h2>
      {invite?<><p style={{wordBreak:'break-all'}}><b>{invite}</b></p>
        <button className="ghost sm" onClick={()=>navigator.clipboard?.writeText(invite)}>Copy</button>{' '}
        <button className="ghost sm" onClick={async()=>confirm('Replace the code? The old one stops working.')&&setInvite(await createInvite(hh.id,user,invite))}>Replace code</button>
        <p className="mu">Never expires. Works once; the household holds two people.</p></>
      :<button className="ghost" onClick={async()=>setInvite(await createInvite(hh.id,user))}>Create lifetime invite code</button>}</div>
    {undo&&<div className="card" style={{position:'fixed',left:12,right:12,bottom:80,maxWidth:616,margin:'auto'}}><div className="row"><span>Saved {fmt(undo.amount)}</span><button className="sm" onClick={()=>doUndo(undo)}>Undo</button></div></div>}
    <button className="fab" onClick={()=>setModal({t:'add'})}>+ Add</button>
    {(modal?.t==='add'||modal?.t==='edit')&&<Add cats={cats} presets={presets} hh={hh} user={user} today={today} startDay={startDay} edit={modal.x} onSaved={onSaved} onClose={()=>setModal(null)}/>}
    {modal?.t==='move'&&<Move cats={cats} hh={hh} user={user} pid={p.id} onClose={()=>setModal(null)}/>}
    {modal?.t==='open'&&<Opening hid={hh.id} user={user} cats={cats} p={p} today={today} onClose={()=>setModal(null)}/>}
  </main>;
}

function Move({cats,hh,user,pid,onClose}){
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[amt,setAmt]=useState(''),[why,setWhy]=useState(''),[err,setErr]=useState('');
  const ok=from&&to&&from!==to&&+amt>0&&why.trim();
  const go=async()=>{if(!navigator.onLine)return setErr('Needs a connection.');try{await transferBudget(hh.id,user,pid,from,to,Math.round(+amt),why.trim());onClose();}catch(e){setErr(e.message);}};
  const Sel=({v,set,ph})=><select value={v} onChange={e=>set(e.target.value)}><option value="">{ph}</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>;
  return <div className="sheet" onClick={onClose}><div onClick={e=>e.stopPropagation()}><h2>Move money</h2>
    <Sel v={from} set={setFrom} ph="From (covers it)"/><Sel v={to} set={setTo} ph="To (gets room)"/>
    <input inputMode="numeric" placeholder="Amount" value={amt} onChange={e=>setAmt(e.target.value.replace(/\D/g,''))}/>
    <input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>
    <button disabled={!ok} onClick={go}>Move</button><p className="mu">{err}</p></div></div>;
}

function Add({cats,presets,hh,user,today,startDay,edit,onSaved,onClose}){
  const [amt,setAmt]=useState(edit?String(edit.amount):''),[cat,setCat]=useState(edit?.categoryId||''),[sub,setSub]=useState(edit?.subId||''),[date,setDate]=useState(edit?.date||today),[note,setNote]=useState(edit?.note||''),[method,setMethod]=useState(edit?.method||'Cash');
  const c=cats.find(x=>x.id===cat),ok=+amt>0&&cat;
  const save=()=>{const e={amount:Math.round(+amt),categoryId:cat,subId:sub,date,note,method};
    if(edit)editExpense(hh.id,user,startDay,edit,e,'edited');
    else onSaved(addExpense(hh.id,user,startDay,{...e,id:crypto.randomUUID()}));
    onClose();};
  const usePreset=x=>{setAmt(String(x.amount));setCat(x.categoryId);setSub(x.subId||'');setMethod(x.method);setNote(x.name);};
  return <div className="sheet" onClick={onClose}><div onClick={e=>e.stopPropagation()}>
    {!edit&&presets.length>0&&<div className="chips">{presets.map(x=><button key={x.id} onClick={()=>usePreset(x)}>★ {x.name} {fmt(x.amount)}</button>)}</div>}
    <input className="amt" inputMode="numeric" autoFocus placeholder="0" value={amt} onChange={e=>setAmt(e.target.value.replace(/\D/g,''))}/>
    <div className="chips">{cats.map(x=><button key={x.id} className={cat===x.id?'on':''} onClick={()=>{setCat(x.id);setSub('');}}>{x.name}</button>)}</div>
    {c?.subs?.some(s=>!s.archived)&&<div className="chips">{c.subs.filter(s=>!s.archived).map(s=><button key={s.id} className={sub===s.id?'on':''} onClick={()=>setSub(s.id)}>{s.name}</button>)}</div>}
    <input type="date" value={date} onChange={e=>setDate(e.target.value)}/>
    <input placeholder="Merchant or note" value={note} onChange={e=>setNote(e.target.value)}/>
    <select value={method} onChange={e=>setMethod(e.target.value)}>{[...METHODS,...(edit&&!METHODS.includes(edit.method)?[edit.method]:[])].map(m=><option key={m}>{m}</option>)}</select>
    <button disabled={!ok} onClick={save}>{edit?'Save changes':'Save'}</button>
    {!edit&&<button className="ghost" disabled={!ok} onClick={()=>{const n=prompt('Preset name (e.g. Bus fare)');if(n)savePreset(hh.id,{name:n,amount:Math.round(+amt),categoryId:cat,subId:sub||null,method});}}>Save as preset</button>}</div></div>;
}
