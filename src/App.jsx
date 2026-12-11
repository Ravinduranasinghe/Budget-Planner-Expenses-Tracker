import React,{useEffect,useMemo,useRef,useState} from 'react';
import {onAuthStateChanged,signInWithPopup,signOut} from 'firebase/auth';
import {collection,doc,onSnapshot,query,orderBy,limit,where,startAfter,getDocs,waitForPendingWrites} from 'firebase/firestore';import {entryState,syncSummary,onSyncFailure,reportFailure,isWriteFailure} from './lib/sync';
import {auth,db,provider} from './firebase';
import {createHousehold,createInvite,joinHousehold,findHousehold,findHouseholds,addExpense,editExpense,deleteExpense,restoreExpense,setPlanned,transferBudget,savePreset,startPeriod,savePrefs,markSeen,touchDevice,setSetupStep} from './data';import SchemaGate from './screens/SchemaGate';import {restoreState,RESTORE_DAYS} from './lib/restore';import CoverageNote from './screens/Coverage';import {overspendCoverage} from './lib/coverage';
import {fmt} from './lib/money';import {periodFor,daysLeft,todayColombo} from './lib/period';
import {debtSubLines} from './lib/debt';
import History from './screens/History';import {mergeHistory,historyCursor} from './lib/history';import SetupScreen,{SetupCard} from './screens/Setup';import {setupRows} from './lib/setup';import {tagCounts} from './lib/tags';import {reminderDaysOf,billLeadOf,reminderWindow} from './lib/reminders';import {canMakePreset,presetFromExpense,suggestPresetName,findSamePreset} from './lib/presets';import {status,thresholdsOf,monthSummary,totalPlanned,active,itemised,filterExpenses,recentCategories,transferDeltas} from './lib/calc';import {METHODS,INCOME_EXPECTED} from './lib/seed';
import {incomeSummary} from './lib/income';import {dueSoon} from './lib/pawn';import {listIdFor} from './lib/shop';import {isOlderThan} from './lib/backup';
import {buildNotes,unreadCount} from './lib/notify';import {deviceInfo,resetDevice} from './lib/device';import {hasPin,clearPin} from './lib/pin';
import {isLiveLease,nextDue,leaseDue} from './lib/bike';import {diffDays,addDays} from './lib/dates';import {occurrences,needsAction,oldestMonth} from './lib/bills';import Bills from './screens/Bills';import Calendar from './screens/Calendar';import Vault from './screens/Vault';import {expiring} from './lib/vault';import {undoBillPayment,undoSetAside} from './data3';import {refundExpense,reverseDraw} from './data2';import {contributionRows,pendingTotal,isFundLinked,FUNDED,FUND_IDS} from './lib/funds';import Debts from './screens/Debts';import Funds from './screens/Funds';import Accounts from './screens/Accounts';import Split from './screens/Split';import Reports from './screens/Reports';import {goalReminders} from './phase4/goals';import {sinkingReminders} from './phase4/sinking';import {healthIssues,buildDigest,weekKey} from './phase4/health';import Health from './screens/Health';import Insights from './screens/Insights';import {saveInsightSettings} from './data9';import {checkIn,checkinNote,unusualNotes,unusualSettings} from './phase5/insights';import {loadExpenseHistory,loadPeriodSums,loadPastItems} from './data9';import {shiftPeriodId} from './phase4/reports';import Scan from './screens/Scan';import Import from './screens/Import';import {getPrivacy,moneyFor} from './lib/privacy';import {dueItems,dueNote} from './phase6/shopping';import Receipts,{Attach} from './screens/Receipts';import DigestCard from './screens/Digest';import Period from './screens/Period';
import Add from './screens/Add';import Filters,{EMPTY} from './screens/Filters';import {conflictMsg,fire} from './screens/ui';import Income from './screens/Income';import Shop from './screens/Shop';import Pawn from './screens/Pawn';import Backup from './screens/Backup';import More from './screens/More';import Plan from './screens/Plan';import Inbox from './screens/Inbox';import Settings from './screens/Settings';import Lock from './screens/Lock';import Opening from './screens/Opening';

export default function App(){
  const [user,setUser]=useState(undefined),[hh,setHh]=useState(undefined),[err,setErr]=useState(''),[locked,setLocked]=useState(()=>hasPin());
  useEffect(()=>onAuthStateChanged(auth,async u=>{setUser(u);setHh(u?await findHousehold(u.uid).catch(e=>(setErr(e.message),null)):null);}),[]);
  // F-04: lock again after a minute in the background.
  useEffect(()=>{let away=0;const f=()=>{if(document.visibilityState==='hidden')away=Date.now();else if(hasPin()&&away&&Date.now()-away>60000)setLocked(true);};document.addEventListener('visibilitychange',f);return()=>document.removeEventListener('visibilitychange',f);},[]);
  const out=()=>signOut(auth);
  if(user===undefined||(user&&hh===undefined))return <main><p>Loading…</p></main>;
  if(!user)return <main><h1>Family Budget</h1><div className="card"><p>Sign in with Google to continue.</p><button onClick={()=>signInWithPopup(auth,provider).catch(e=>setErr(e.message))}>Sign in with Google</button><p className="mu">{err}</p></div></main>;
  return <>{locked&&hasPin()&&<Lock onUnlock={()=>setLocked(false)} onForgot={()=>{clearPin();setLocked(false);out();}}/>}
    {!hh?<Setup user={user} onDone={async()=>setHh(await findHousehold(user.uid))}/>:<SchemaGate key={hh.id} hh={hh} onSignOut={out}><Home user={user} hh={hh} onSignOut={out} onSwitched={async()=>setHh(await findHousehold(user.uid))}/></SchemaGate>}</>;
}

function Setup({user,onDone}){
  const [code,setCode]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
  const run=f=>async()=>{setBusy(true);setErr('');try{await f();await onDone();}catch(e){if(isWriteFailure(e))reportFailure(globalThis.crypto?.randomUUID?.()||`setup-${Date.now()}`,e);setErr(e.message);}setBusy(false);};
  return <main><h1>Set up your household</h1>
    <div className="card"><h2>Start a new household</h2><p className="mu">Seeds the Rs. 152,000 plan.</p><button disabled={busy} onClick={run(()=>createHousehold(user))}>Create household</button></div>
    <div className="card"><h2>Join with an invite code</h2><input placeholder="Invite code" value={code} onChange={e=>setCode(e.target.value)}/><br/><br/><button className="ghost" disabled={busy||!code} onClick={run(()=>joinHousehold(user,code))}>Join</button></div>
    <p className="mu">{err}</p></main>;
}

const TITLES={vault:'Documents',calendar:'Calendar',bills:'Bills',home:'Budget',shop:'Shop',income:'Income',more:'More',plan:'Plan',setup:'Setup checklist',inbox:'Alerts',history:'Adjustment history',import:'Import from CSV',scan:'Scan a bill',receipts:'Receipts',settings:'Settings',pawn:'Pawn loans',backup:'Backup and export',debts:'Debts',funds:'Funds and goals',accounts:'Accounts',split:'Split a purchase',reports:'Reports',period:'Month close',health:'Health check',insights:'Insights'};
const TAB={vault:'more',calendar:'more',bills:'more',debts:'more',funds:'more',accounts:'more',split:'more',plan:'more',setup:'more',history:'more',settings:'more',pawn:'more',backup:'more',reports:'more',period:'more',health:'more',insights:'more',scan:'more',receipts:'more',import:'more'};

function Home({user,hh,onSignOut,onSwitched}){
  const [allCats,setCats]=useState([]),[sums,setSums]=useState({}),[subs,setSubs]=useState({}),[exps,setExps]=useState([]),[usersRaw,setUsersRaw]=useState({}),[presets,setPresets]=useState([]),[log,setLog]=useState([]),[devices,setDevices]=useState([]),[sources,setSources]=useState([]),[receipts,setReceipts]=useState([]),[tpl,setTpl]=useState([]),[pawns,setPawns]=useState([]),[lists,setLists]=useState([]),[itemsByList,setItemsByList]=useState({}),[listId,setListId]=useState(null),[past,setPast]=useState([]),[prevSums,setPrevSums]=useState([]),[expHistory,setExpHistory]=useState([]),[scans,setScans]=useState([]),[oneScan,setOneScan]=useState(null),[revealed,setRevealed]=useState(false),[households,setHouseholds]=useState([]);
  const [debts,setDebts]=useState([]),[debtPays,setDebtPays]=useState([]),[funds,setFunds]=useState({}),[transfers,setTransfers]=useState([]),[contribs,setContribs]=useState([]),[ledgers,setLedgers]=useState({}),[accounts,setAccounts]=useState([]),[recs,setRecs]=useState([]);
  const [bills,setBills]=useState([]),[billMonths,setBillMonths]=useState({});
  const [vault,setVault]=useState([]);
  const [H,setH]=useState(hh),[hReady,setHReady]=useState(false),[period,setPeriod]=useState(undefined);
  const [modal,setModal]=useState(null),[f,setF]=useState(EMPTY),[view,setView]=useState('home'),[invite,setInvite]=useState(hh.inviteCode||''),[pending,setPending]=useState(false),[undo,setUndo]=useState(null),[q,setQ]=useState('');
  // F-73: the live listener carries the newest 50; older pages are loaded on demand into this state.
  const [olderLog,setOlderLog]=useState([]),[moreBusy,setMoreBusy]=useState(false),[noMoreLog,setNoMoreLog]=useState(false);
  // F-180: when this phone last heard from the server, writes the server refused, and when each entry first showed as waiting.
  const [lastSyncAt,setLastSync]=useState(()=>{try{return +localStorage.getItem('last-sync-'+hh.id)||null}catch{return null}}),[failed,setFailed]=useState([]),[tick,setTick]=useState(0),[chk,setChk]=useState(''),since=useRef({});
  const markSynced=()=>{const t=Date.now();setLastSync(t);try{localStorage.setItem('last-sync-'+hh.id,String(t))}catch{}};
  useEffect(()=>{const bump=()=>setTick(t=>t+1),iv=setInterval(bump,30000);window.addEventListener('online',bump);window.addEventListener('offline',bump);
    const off=onSyncFailure(f=>setFailed(l=>[...l.filter(x=>x.id!==f.id),f]));return()=>{clearInterval(iv);window.removeEventListener('online',bump);window.removeEventListener('offline',bump);off();};},[]);
  const startDay=H.startDay||1,today=todayColombo(),p=useMemo(()=>periodFor(today,startDay),[today,startDay]);
  const week=weekKey(today);
  const [digestHidden,setDigestHidden]=useState(()=>{try{return localStorage.getItem(`digest-week-${hh.id}`)===week}catch{return false}});
  useEffect(()=>{try{setDigestHidden(localStorage.getItem(`digest-week-${hh.id}`)===week)}catch{}},[week,hh.id]);
  const hideDigest=()=>{try{localStorage.setItem(`digest-week-${hh.id}`,week)}catch{};setDigestHidden(true)};
  const dev=useMemo(deviceInfo,[]),started=useRef('');
  useEffect(()=>{
    const base=['households',hh.id];
    const u=[
      onSnapshot(doc(db,...base),s=>{if(s.exists())setH({id:s.id,...s.data()});setHReady(true);}),
      onSnapshot(doc(db,...base,'periods',p.id),s=>setPeriod(s.exists()?s.data():null)),
      onSnapshot(query(collection(db,...base,'categories'),orderBy('order')),s=>setCats(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'periods',p.id,'summaries'),{includeMetadataChanges:true},s=>{setSums(Object.fromEntries(s.docs.map(d=>[d.id,d.data().used||0])));setSubs(Object.fromEntries(s.docs.map(d=>[d.id,d.data().subs||{}])));setPending(s.metadata.hasPendingWrites);}),
      onSnapshot(query(collection(db,...base,'expenses'),where('periodId','==',p.id),orderBy('date','desc'),limit(100)),{includeMetadataChanges:true},s=>{
        const now=Date.now(),seen=since.current,live=new Set();
        setExps(s.docs.map(d=>{const pend=d.metadata.hasPendingWrites;if(pend){live.add(d.id);if(seen[d.id]==null)seen[d.id]=now;}return {id:d.id,pending:pend,...d.data()};}));
        for(const k of Object.keys(seen))if(!live.has(k))delete seen[k];
        if(!s.metadata.hasPendingWrites&&!s.metadata.fromCache)markSynced();}),
      onSnapshot(collection(db,...base,'users'),s=>setUsersRaw(Object.fromEntries(s.docs.map(d=>[d.id,d.data()])))),
      onSnapshot(collection(db,...base,'presets'),s=>setPresets(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(query(collection(db,...base,'history'),orderBy('at','desc'),limit(50)),s=>setLog(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'devices'),s=>setDevices(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'incomeSources'),s=>setSources(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(query(collection(db,...base,'incomeReceipts'),where('periodId','==',p.id)),s=>setReceipts(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'templateItems'),s=>setTpl(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'pawns'),s=>setPawns(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'debts'),s=>setDebts(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'bills'),s=>setBills(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(query(collection(db,...base,'billMonths'),where('month','>=',oldestMonth(todayColombo()))),s=>setBillMonths(Object.fromEntries(s.docs.map(d=>[d.id,d.data()])))),
      onSnapshot(collection(db,...base,'documents'),s=>setVault(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'funds'),s=>setFunds(Object.fromEntries(s.docs.map(d=>[d.id,d.data()])))),
      onSnapshot(query(collection(db,...base,'transfers'),where('periodId','==',p.id)),s=>setTransfers(s.docs.map(d=>({id:d.id,...d.data()}))),e=>console.error('transfers',e)),
      onSnapshot(query(collection(db,...base,'contributions'),where('periodId','==',p.id)),s=>setContribs(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(collection(db,...base,'accounts'),s=>setAccounts(s.docs.map(d=>({id:d.id,...d.data()})))),
      onSnapshot(query(collection(db,...base,'lists'),where('periodId','==',p.id)),s=>setLists(s.docs.map(d=>({id:d.id,...d.data()})))),
    ];
    return()=>u.forEach(f=>f());
  },[hh.id,p.id]);
  // F-56/F-59: items of every list in this period.
  const listKey=lists.map(l=>l.id).sort().join(',');
  useEffect(()=>{
    setItemsByList({});
    const u=listKey.split(',').filter(Boolean).map(lid=>onSnapshot(collection(db,'households',hh.id,'lists',lid,'items'),s=>setItemsByList(m=>({...m,[lid]:s.docs.map(d=>({id:d.id,...d.data()}))}))));
    return()=>u.forEach(f=>f());
  },[hh.id,listKey]);
  // F-140/F-194: summaries of the 3 earlier periods, read once. Periods without records are left out.
  useEffect(()=>{let on=true;loadPeriodSums(hh.id,[-3,-2,-1].map(k=>shiftPeriodId(p.id,k,startDay))).then(x=>on&&setPrevSums(x)).catch(e=>console.error('period sums',e));return()=>{on=false;};},[hh.id,p.id,startDay]);
  // F-194: past-period expense history is read only when the Add sheet opens, once per period and cached on the phone (F-189). The current period comes from the live list.
  const adding=modal?.t==='add'||modal?.t==='edit';
  useEffect(()=>{if(!adding)return;let on=true;loadExpenseHistory(hh.id,[-5,-4,-3,-2,-1].map(k=>shiftPeriodId(p.id,k,startDay))).then(x=>on&&setExpHistory(x)).catch(e=>console.error('expense history',e));return()=>{on=false;};},[adding,hh.id,p.id,startDay]);
  // F-195: receipt records are only listened to while they are needed.
  useEffect(()=>{if(view!=='scan'&&view!=='receipts')return;return onSnapshot(collection(db,'households',hh.id,'receipts'),s=>setScans(s.docs.map(d=>({id:d.id,...d.data()}))),e=>console.error('receipts',e));},[view,hh.id]);
  // F-39: home-screen shortcuts open the app with ?action=add or ?action=scan.
  useEffect(()=>{
    const a=new URLSearchParams(window.location.search).get('action');
    if(!a)return;
    window.history.replaceState(null,'',window.location.pathname);
    if(a==='add')setModal({t:'add'});else if(a==='scan')setView('scan');
  },[]);
  // F-208: hide again whenever the app goes to the background.
  useEffect(()=>{const f=()=>document.visibilityState==='hidden'&&setRevealed(false);document.addEventListener('visibilitychange',f);return()=>document.removeEventListener('visibilitychange',f);},[]);
  // F-58: past ticks are read only when the Shop screen opens.
  useEffect(()=>{if(view!=='shop')return;let on=true;loadPastItems(hh.id,p.id).then(x=>on&&setPast(x)).catch(e=>console.error('past items',e));return()=>{on=false;};},[view,hh.id,p.id]);
  // F-61: ledgers are only listened to while the Funds screen is open (quota-safe, F-189).
  useEffect(()=>{
    if(view!=='funds'&&view!=='period')return;
    const u=FUND_IDS.map(fid=>onSnapshot(query(collection(db,'households',hh.id,'funds',fid,'ledger'),orderBy('seq','desc'),limit(60)),s=>setLedgers(l=>({...l,[fid]:s.docs.map(d=>({id:d.id,...d.data()}))}))));
    return()=>u.forEach(f=>f());
  },[view,hh.id]);
  useEffect(()=>{if(view!=='debts'&&view!=='insights')return;return onSnapshot(query(collection(db,'households',hh.id,'debtPayments'),orderBy('at','desc'),limit(60)),s=>setDebtPays(s.docs.map(d=>({id:d.id,...d.data()}))));},[view,hh.id]);
  useEffect(()=>{if(view!=='accounts'&&view!=='period'&&view!=='health')return;return onSnapshot(query(collection(db,'households',hh.id,'reconciliations'),orderBy('at','desc'),limit(10)),s=>setRecs(s.docs.map(d=>({id:d.id,...d.data()}))));},[view,hh.id]);
  // F-161: register this device (at most every 10 minutes while visible) and honour a sign-out from the other phone.
  useEffect(()=>{const t=()=>touchDevice(hh.id,user.uid,dev).catch(()=>{});t();const i=setInterval(()=>document.visibilityState==='visible'&&t(),6e5);return()=>clearInterval(i);},[]);
  useEffect(()=>{if(devices.find(d=>d.id===dev.id)?.revoked){resetDevice();clearPin();onSignOut();}},[devices]);

  const cats=useMemo(()=>active(allCats),[allCats]),users=useMemo(()=>Object.fromEntries(Object.entries(usersRaw).map(([k,v])=>[k,v.name||'?'])),[usersRaw]);
  const allLog=useMemo(()=>mergeHistory(log,olderLog),[log,olderLog]);
  // F-152: every setup step has the same done/skipped/resume state; auto-detection finishes steps as the data arrives.
  const setup=useMemo(()=>setupRows({setup:H.setup,members:H.members||hh.members||[],sources,accounts,funds}),[H.setup,H.members,hh.members,sources,accounts,funds]);
  const setupOpen=useMemo(()=>setup.filter(s=>s.state!=='done'),[setup]);
  const openSetupStep=s=>{if(s.modal)setModal({t:s.modal});else if(s.go)setView(s.go);};
  // F-19: the first period starts by itself; later ones ask once, then keep a snapshot of the plan.
  useEffect(()=>{
    if(!hReady||period!==null||!cats.length||started.current===p.id)return;
    if(H.lastPeriod&&H.lastPeriod!==p.id)return;
    started.current=p.id;startPeriod(H.id,user,p,cats,null).catch(()=>{started.current='';});
  },[hReady,period,H.lastPeriod,p.id,cats.length]);
  const newPeriod=hReady&&period===null&&H.lastPeriod&&H.lastPeriod!==p.id;

  const planned=totalPlanned(cats),inc=useMemo(()=>incomeSummary({sources,receipts,period:p,today,fallback:INCOME_EXPECTED,planned}),[sources,receipts,p,today,planned]),income=inc.expected;
  const left=daysLeft(today,p),sum=monthSummary(cats,sums,left),un=income-planned,rSteps=useMemo(()=>reminderDaysOf(H),[H.reminderDays]),billLead=billLeadOf(H),soon=useMemo(()=>dueSoon(pawns,today,rSteps),[pawns,today,rSteps]);
  const backupStale=isOlderThan(H.lastVerifiedBackup,24)||!!H.lastBackupError;
  useEffect(()=>{if(view==='backup')findHouseholds(user.uid).then(setHouseholds).catch(()=>{});},[view]);
  const me=usersRaw[user.uid]||{};
  const billRows=useMemo(()=>occurrences(bills,billMonths,today,undefined,billLead),[bills,billMonths,today,billLead]),billDue=useMemo(()=>needsAction(billRows),[billRows]);
  const insightNotes=useMemo(()=>{
    const n=checkinNote(checkIn({cats,sums,period:p,today,H}),p),byId=Object.fromEntries(prevSums.map(x=>[x.id,x.sums]));
    return [...(n?[n]:[]),...unusualNotes({cats:cats.filter(c=>c.type==='spending'||c.type==='fixed'),sums,sumsByPeriod:byId,periodIds:prevSums.map(x=>x.id),currentId:p.id,settings:unusualSettings(H)})];
  },[cats,sums,p,today,H,prevSums]);
  const runOut=useMemo(()=>{const n=dueNote(dueItems(tpl,today,Object.values(itemsByList).flat()));return n?[n]:[];},[tpl,today,itemsByList]);
  const goalNotes=useMemo(()=>goalReminders(funds,today),[funds,today]);
  const sinkNotes=useMemo(()=>sinkingReminders(funds,today),[funds,today]);
  const notes=useMemo(()=>buildNotes({cats,sums,planned,income,log,me:user.uid,names:users,prefs:me.prefs,lastSeen:me.lastSeen,setupOpen,pending,fmt,status,thresholds:thresholdsOf(H),pawns:soon,lastVerifiedBackup:H.lastVerifiedBackup,backupError:H.lastBackupError,late:inc.late,bills:billDue,docs:expiring(vault,today,reminderWindow(rSteps)),goals:[...goalNotes,...insightNotes,...runOut],sinking:sinkNotes}),[runOut,insightNotes,vault,rSteps,billDue,cats,sums,planned,income,log,users,me.prefs,me.lastSeen,setupOpen,H.thresholds,pending,soon,H.lastVerifiedBackup,H.lastBackupError,inc,goalNotes,sinkNotes]);
  const alerts=unreadCount(notes);
  const cover=useMemo(()=>Object.fromEntries(overspendCoverage({cats,sums,subs,funds,transfers}).map(r=>[r.id,r])),[cats,sums,subs,funds,transfers]);
  const name=id=>id===FUNDED?'Paid from a fund':allCats.find(c=>c.id===id)?.name||id;
  const contribRows=useMemo(()=>contributionRows(cats,contribs,p.id,{bike:leaseDue(debts)}).filter(r=>FUND_IDS.includes(r.fundId)),[cats,contribs,p.id,debts]),pendC=pendingTotal(contribRows);
  const online=typeof navigator==='undefined'||navigator.onLine!==false;
  const sync=useMemo(()=>syncSummary({rows:[...exps,...(pending&&!exps.some(e=>e.pending)?[{id:'_summary',pending:true}]:[])],failed,online,lastSyncAt,since:since.current}),[exps,pending,failed,online,lastSyncAt,tick]);
  const retryFailed=()=>{const list=failed;setFailed([]);const retries=list.filter(f=>f.retry);if(retries.length)retries.forEach(f=>f.retry());else checkSync();},
    checkSync=async()=>{setChk('Checking…');const ok=await Promise.race([waitForPendingWrites(db).then(()=>true,()=>false),new Promise(r=>setTimeout(()=>r(false),8000))]);
      if(ok){markSynced();since.current={};setChk('');setTick(t=>t+1);}else setChk('Still waiting. Check your connection and keep the app open; it will finish by itself.');};
  // F-73: one quota-safe page at a time. The listener stays at 50; "Load older" appends the next page.
  const loadMoreHistory=async()=>{
    if(moreBusy||noMoreLog)return;
    const at=historyCursor(allLog);
    if(!at){setNoMoreLog(true);return;}
    setMoreBusy(true);
    try{
      const snap=await getDocs(query(collection(db,'households',hh.id,'history'),orderBy('at','desc'),startAfter(at),limit(50)));
      const rows=snap.docs.map(d=>({id:d.id,...d.data()}));
      setOlderLog(x=>mergeHistory(x,rows));
      if(snap.size<50)setNoMoreLog(true);
    }catch(e){alert('Could not load older changes: '+e.message);}
    finally{setMoreBusy(false);}
  };
  const health=useMemo(()=>healthIssues({cats,period,today,bills:billDue,contributions:contribRows,funds,accounts,recs,H,pending,online}),[cats,period,today,billDue,contribRows,funds,accounts,recs,H,pending,online]);
  const billSoon=useMemo(()=>occurrences(bills,billMonths,today,addDays(today,14).slice(0,7),billLead).filter(r=>r.days>=0&&r.days<=14&&r.left>0&&r.state!=='paid'&&r.state!=='skipped'),[bills,billMonths,today,billLead]);
  const digest=useMemo(()=>buildDigest({period,cats,sums,dueRows:billSoon,pending,online,lastBackupError:H.lastBackupError,lastVerifiedBackup:H.lastVerifiedBackup,today}),[period,cats,sums,billSoon,pending,online,H.lastBackupError,H.lastVerifiedBackup,today]);
  const subName=(cid,sid)=>allCats.find(c=>c.id===cid)?.subs?.find(s=>s.id===sid)?.name||debts.find(d=>d.id===sid)?.name||pawns.find(w=>w.id===sid)?.item||sid;
  const methods=H.methods?.length?H.methods:METHODS,recent=useMemo(()=>recentCategories(exps),[exps]);
  const shown=filterExpenses(exps,f).filter(x=>!q||`${x.note} ${x.merchant} ${name(x.categoryId)} ${x.method} ${x.amount}`.toLowerCase().includes(q.toLowerCase()));
  const liveEdit=modal?.t==='edit'?exps.find(e=>e.id===modal.x.id):null,changed=!!liveEdit&&(liveEdit.rev||0)!==(modal.x.rev||0);
  const fail=(e,retry)=>{if(isWriteFailure(e))reportFailure(globalThis.crypto?.randomUUID?.()||`app-${Date.now()}`,e,retry);alert(conflictMsg(e));};
  const doUndo=x=>{deleteExpense(hh.id,user,x,'undo').catch(e=>fail(e));setUndo(null);};
  const onSaved=x=>{setUndo(x);setTimeout(()=>setUndo(u=>u?.id===x.id?null:u),10000);};
  const tab=TAB[view]||view;
  const go=v=>{setOneScan(null);setView(v);};
  const nav=<div className="nav" role="navigation">{[['home','Budget'],['shop','Shop'],['income','Income'],['inbox','Alerts'],['more','More']].map(([v,l])=>
    <button key={v} className={tab===v?'sm':'ghost sm'} aria-current={tab===v?'page':undefined} onClick={()=>setView(v)}>{l}{v==='inbox'&&alerts>0&&<span className="dot">{alerts}</span>}</button>)}</div>;
  const head=<><h1>{view==='home'?p.label:TITLES[view]}</h1>{nav}{TAB[view]&&<button className="ghost sm" onClick={()=>setView('more')}>‹ More</button>}</>;

  // A list just created may not be in the snapshot yet; fall back to the monthly one.
  const list=lists.find(l=>l.id===listId)||lists.find(l=>l.id===listIdFor(p.id))||null;
  const expMap=Object.fromEntries(exps.map(e=>[e.id,e]));
  if(view==='more')return <main>{head}<More onGo={go} badge={{bills:billDue.length,backup:backupStale?'!':0,pawn:soon.length,funds:pendC>0?'!':0,health:health.length,setup:setupOpen.length||0}}/></main>;
  if(view==='setup')return <main>{head}<SetupScreen steps={setup} onOpen={openSetupStep} onSkip={k=>fire(setSetupStep(hh.id,user,k,'skipped'))} onDone={k=>fire(setSetupStep(hh.id,user,k,'done'))} onGo={go}/></main>;
  if(view==='debts')return <main>{head}<Debts steps={rSteps} hid={hh.id} user={user} startDay={startDay} today={today} debts={debts} pawns={pawns} payments={debtPays} methods={methods} accounts={accounts.filter(a=>!a.archived)}/></main>;
  if(view==='bills')return <main>{head}<Bills hid={hh.id} user={user} startDay={startDay} today={today} bills={bills} rows={billRows} cats={cats} accounts={accounts.filter(a=>!a.archived)} methods={methods}/></main>;
  if(view==='calendar')return <main>{head}<Calendar steps={rSteps} today={today} bills={bills} billMonths={billMonths} pawns={pawns} debts={debts} vault={vault} funds={funds} onGo={setView}/></main>;
  if(view==='vault')return <main>{head}<Vault hid={hh.id} user={user} today={today} vault={vault} pawns={pawns} debts={debts}/></main>;
  if(view==='funds')return <main>{head}<Funds hid={hh.id} user={user} startDay={startDay} today={today} period={p} cats={cats} funds={funds} contribs={contribs} ledgers={ledgers} accounts={accounts} methods={methods} debts={debts}/></main>;
  if(view==='accounts')return <main>{head}<Accounts hid={hh.id} user={user} today={today} H={H} accounts={accounts} funds={{...funds,pawnReserves:{balance:pawns.reduce((s,w)=>s+(w.reserve||0),0)}}} recs={recs}/></main>;
  if(view==='reports')return <main>{head}<Reports hid={hh.id} startDay={startDay} today={today} period={p} cats={cats} allCats={allCats} funds={funds} accounts={accounts} debts={debts} pawns={pawns} bills={bills} billMonths={billMonths} sources={sources} contribs={contribs}/></main>;
  if(view==='receipts')return <main>{head}<Receipts hid={hh.id} expenses={exps} receipts={scans} catName={name} only={oneScan} onAll={()=>setOneScan(null)} onScan={()=>setView('scan')}/></main>;
  if(view==='scan')return <main>{head}<Scan hid={hh.id} user={user} startDay={startDay} today={today} period={p} cats={cats} methods={methods} accounts={accounts.filter(a=>!a.archived)} receipts={scans} expenses={exps} template={tpl}
    listItems={Object.entries(itemsByList).flatMap(([listId,l])=>l.map(i=>({...i,listId})))} onDone={()=>setView('home')}/></main>;
  if(view==='import')return <main>{head}<Import hid={hh.id} user={user} startDay={startDay} today={today} period={p} cats={cats} methods={methods}/></main>;
  if(view==='insights')return <main>{head}<Insights cats={cats} sums={sums} period={p} today={today} H={H} tpl={tpl} items={Object.values(itemsByList).flat()} debts={debts} funds={funds} income={income} payments={debtPays} history={prevSums.map(x=>x.sums)} onSuggest={r=>{const c=cats.find(x=>x.id===r.id);if(c&&confirm(`Change ${c.name} from ${fmt(c.planned)} to ${fmt(r.suggested)}?`))setPlanned(hh.id,user,c,r.suggested,'Suggested from the 3-month average',p.id).catch(e=>fail(e));}} onSettings={x=>saveInsightSettings(hh.id,x).catch(e=>console.error('insight settings',e))}/></main>;
  if(view==='health')return <main>{head}<Health issues={health} today={today} period={period} onGo={setView}/></main>;
  if(view==='period')return <main>{head}<Period hid={hh.id} user={user} startDay={startDay} today={today} period={period} p={p} cats={cats} allCats={allCats} sums={sums} income={inc} receipts={receipts} bills={bills} billMonths={billMonths} contribRows={contribRows} funds={funds} accounts={accounts} debts={debts} pawns={pawns} draws={Object.values(ledgers).flat()} H={H} recs={recs} onGo={setView}/></main>;
  if(view==='split')return <main>{head}<Split hid={hh.id} user={user} startDay={startDay} today={today} cats={cats} methods={methods} accounts={accounts.filter(a=>!a.archived)} onDone={()=>setView('home')}/></main>;
  if(view==='income')return <main>{head}<Income hid={hh.id} user={user} period={p} summary={inc} users={users} today={today}/></main>;
  if(view==='shop')return <main>{head}<Shop hid={hh.id} user={user} startDay={startDay} today={today} period={p} list={list} lists={lists} onList={setListId} past={past} items={itemsByList[list?.id]||[]} template={tpl} allItems={Object.values(itemsByList).flat()} expMap={expMap} sums={sums} cats={allCats} methods={methods}/></main>;
  if(view==='pawn')return <main>{head}<Pawn steps={rSteps} hid={hh.id} user={user} startDay={startDay} today={today} pawns={pawns} methods={methods} accounts={accounts.filter(a=>!a.archived)}/></main>;
  if(view==='backup')return <main>{head}<Backup hid={hh.id} user={user} H={H} households={households} onSwitched={onSwitched}/></main>;
  if(view==='plan')return <main>{head}<Plan hid={hh.id} user={user} cats={cats} allCats={allCats} income={income} pid={p.id} debts={debts}/></main>;
  if(view==='inbox')return <main>{head}<Inbox notes={notes} prefs={me.prefs} onPrefs={pr=>savePrefs(hh.id,user.uid,pr)} onSeen={()=>markSeen(hh.id,user.uid)}/></main>;
  if(view==='settings')return <main>{head}<Settings hid={hh.id} user={user} H={H} devices={devices} dev={dev} methods={methods} p={p} catName={name} onSignOut={onSignOut}/></main>;
  if(view==='history')return <main>{head}<History log={allLog} users={users} name={name} fmt={fmt} onMore={loadMoreHistory} more={moreBusy} end={noMoreLog}/></main>;

  const privacy=getPrivacy(),hidden=privacy&&!revealed,money=moneyFor(hidden);
  return <main>
    {head}
    {privacy&&<button className="ghost sm" onClick={()=>setRevealed(r=>!r)}>{hidden?'Show amounts':'Hide amounts'}</button>}
    <p className="mu">{p.start} → {p.end} · {left} days left · <span role="status" aria-label="Sync status">{sync.text}</span></p>
    {sync.state!=='synced'&&<p className="mu" style={{marginTop:-8}}>{sync.detail}</p>}
    {sync.action&&<div className="warnbox overbox" role="alert"><b>Needs attention</b><p className="mu">{sync.text}.{failed[0]?` ${failed[0].message}`:''}</p>
      <div className="row" style={{gap:8}}>{sync.action==='retry'?<><button className="ghost sm" onClick={retryFailed}>Try again</button><button className="ghost sm" onClick={()=>setFailed([])}>Dismiss</button></>:<button className="ghost sm" onClick={checkSync}>Check now</button>}</div>{chk&&<p className="mu">{chk}</p>}</div>}
    {period&&!digestHidden&&<DigestCard money={money} digest={digest} onGo={setView} onHide={hideDigest}/>}
    {soon.map(x=><div key={x.p.id} className={`warnbox ${x.state==='overdue'?'overbox':''}`} role="alert"><b>{x.state==='overdue'?`Pawn loan OVERDUE by ${-x.days} day${x.days===-1?'':'s'}`:x.days===0?'Pawn renewal is TODAY':`Pawn renewal in ${x.days} day${x.days===1?'':'s'}`}</b>: {x.p.item||x.p.ticket} at {x.p.shop||'pawn shop'}, {x.p.renewalDate}. <button className="ghost sm" onClick={()=>setView('pawn')}>Open</button></div>)}
    {debts.filter(d=>isLiveLease(d)&&nextDue(d)&&diffDays(nextDue(d),today)<=7).map(d=><div key={d.id} className={`warnbox ${nextDue(d)<today?'overbox':''}`} role="alert">Lease instalment {money(d.instalment)} {nextDue(d)<today?'was':'is'} due {nextDue(d)}. <button className="ghost sm" onClick={()=>setView('debts')}>Open</button></div>)}
    {billDue.length>0&&<div className={`warnbox ${billDue.some(r=>r.state==='missed')?'overbox':''}`} role="alert">Bills to pay: {billDue.map(r=>`${r.bill.name} (${r.state==='missed'?'missed ':''}${r.due})`).join(', ')}. <button className="ghost sm" onClick={()=>setView('bills')}>Open</button></div>}
    {pendC>0&&<div className="warnbox">Pending contributions: {money(pendC)} ({contribRows.filter(r=>r.status==='pending').map(r=>r.name).join(', ')}). <button className="ghost sm" onClick={()=>setView('funds')}>Open funds</button></div>}
    {backupStale&&<div className="warnbox">{H.lastBackupError?'The last backup failed.':H.lastVerifiedBackup?'The last verified backup is older than 24 hours.':'No verified backup yet.'} <button className="ghost sm" onClick={()=>setView('backup')}>Back up now</button></div>}
    {inc.late.length>0&&<div className="warnbox">Income not received yet: {inc.late.map(r=>`${r.s.name} (due ${r.due})`).join(', ')}. <button className="ghost sm" onClick={()=>setView('income')}>Open</button></div>}
    {newPeriod&&<div className="infobox"><b>New period: {p.label}</b><p className="mu">Start it with last month's budget: {money(planned)} across {cats.length} categories. You can adjust anything and every change is logged.</p>
      <div style={{display:'flex',gap:6}}><button onClick={()=>startPeriod(H.id,user,p,cats,H.lastPeriod).catch(e=>fail(e))}>Start with last month's budget</button><button className="ghost" onClick={()=>setView('plan')}>Review plan first</button></div></div>}
    {setupOpen.length>0&&<SetupCard steps={setup} onOpen={openSetupStep} onSkip={k=>fire(setSetupStep(hh.id,user,k,'skipped'))} onGo={()=>setView('setup')}/>}
    <div className="card"><div className="row"><span>Expected income</span><b>{money(income)}</b></div><div className="row"><span>Received</span><b>{money(inc.received)}</b></div><div className="row"><span>Allocated</span><b>{money(planned)}</b></div><div className="row"><span>Unallocated</span><b>{money(un)}</b></div>
      {un<0&&<p style={{color:'var(--over)'}}>⚠ Allocated exceeds income by {money(-un)}</p>}
      <div className="row"><span>Safe daily spend</span><b>{money(sum.safeDaily)}</b></div>{sum.overBy>0&&<p style={{color:'var(--over)'}}>Over by {money(sum.overBy)}</p>}
      <button className="ghost sm" onClick={()=>setModal({t:'move'})}>Move money between categories</button></div>
    {cats.map(c=>{const used=sums[c.id]||0,s=status(used,c.planned,thresholdsOf(H)),it=itemised(c,c.id==='debt'?debtSubLines(debts):[]);return <div key={c.id} className={`card ${s.key}`}>
      <div className="row"><h2>{c.name}</h2><span className="tag">{s.label}</span></div>
      {c.note&&<p className="mu">{c.note}</p>}
      <div className="bar"><i style={{width:Math.min(100,s.pct)+'%'}}/></div>
      <div className="row mu"><span>Used {money(used)} · {s.pct}%</span><span>Left {money(c.planned-used)} of {money(c.planned)}</span></div>
      {(it.sum>0||c.type==='fixed')&&<p className="mu">Itemised {money(it.sum)} · Not yet itemised {money(it.remainder)}{it.over>0&&<b style={{color:'var(--over)'}}> · sub-categories exceed {c.name} by {money(it.over)}</b>}</p>}
      {c.id==='debt'&&debtSubLines(debts).map(d=>{const su=subs[c.id]?.[d.id]||0;return <div key={d.id} className="row mu" style={{paddingLeft:10}}><span>{d.name}</span><span>{money(su)}{d.planned>0?` / ${money(d.planned)}`:''}</span></div>;})}
      {c.subs?.filter(sb=>!sb.archived).map(sb=>{const su=subs[c.id]?.[sb.id]||0;return <div key={sb.id} className="row mu" style={{paddingLeft:10}}><span>{sb.name}{sb.dueDay?` (due ${sb.dueDay})`:''}</span><span>{money(su)}{sb.planned>0?` / ${money(sb.planned)}`:''}</span></div>;})}
      <CoverageNote row={cover[c.id]} money={money} names={users} nameOf={name} onMove={x=>setModal({t:'move',...x})} onFunds={()=>setView('funds')}/>
      <button className="ghost sm" onClick={()=>{const v=prompt('New planned amount (Rs.)',c.planned);if(v===null)return;const n=Math.round(+v);if(!(n>=0))return;const r=prompt('Reason for change');if(!r)return;setPlanned(hh.id,user,c,n,r,p.id);}}>Adjust</button>
    </div>;})}
    <div className="row"><h2>Expenses this period</h2></div>
    <input placeholder="Search note, category, method, amount" value={q} onChange={e=>setQ(e.target.value)}/>
    <Filters f={f} setF={setF} cats={allCats} methods={methods} users={users} shown={shown.length} total={exps.length} tags={tagCounts(exps)}/>
    {shown.map(x=><div key={x.id} className="card" style={{opacity:x.deleted?.5:1}}>
      <div className="row"><b>{money(x.amount)}{x.opening&&<> <span className="badge">opening</span></>}{x.fundId&&<> <span className="badge">from {name(x.fundId)}{x.tag?` · ${x.tag}`:''}</span></>}{x.contribution&&<> <span className="badge">contribution</span></>}{x.refunded>0&&<> <span className="badge">refunded {money(x.refunded)}</span></>}{x.splitGroup&&<> <span className="badge">split</span></>}{(x.tags||[]).map(t=><React.Fragment key={t}> <span className="badge">#{t}</span></React.Fragment>)}</b><span className="mu">{x.date}{x.pending?' · Saved on this device':''}</span></div>
      <div className="mu">{name(x.categoryId)}{x.subId?` › ${subName(x.categoryId,x.subId)}`:''} · {x.method} · {x.paidByName||'—'}{x.note?` · ${x.note}`:''}</div>
      {(()=>{const st=entryState(x,{online,since:since.current[x.id]});return <div className="mu" data-sync={st.key} style={{fontSize:'.75rem'}}>{st.key==='synced'?'✓ ':''}{st.label}</div>;})()}
      {x.receiptId?<button className="ghost sm" onClick={()=>{setOneScan(x.receiptId);setView('receipts');}}>Receipt</button>:!x.deleted&&!x.opening&&<Attach hid={hh.id} user={user} expense={x}/>}
      {x.billKey?(!x.deleted&&<button className="ghost sm" onClick={()=>confirm('Undo this bill payment?')&&undoBillPayment(hh.id,user,x).catch(e=>fail(e))}>Undo bill payment</button>)
      :x.reserve?(!x.deleted&&<button className="ghost sm" onClick={()=>confirm('Undo this set-aside?')&&undoSetAside(hh.id,user,x).catch(e=>fail(e))}>Undo set-aside</button>)
      :isFundLinked(x)?(x.fundId&&!x.deleted?<span style={{display:'flex',gap:6}}><button className="ghost sm" onClick={()=>{const a=prompt('Refund amount (Rs.)');const n=Math.round(+a);if(!(n>0))return;const r=prompt('Reason');refundExpense(hh.id,user,x,{amount:n,date:today,reason:r||''}).catch(e=>fail(e));}}>Refund</button><button className="ghost sm" onClick={()=>{const r=prompt('Why reverse this draw? The money goes back to the fund.');if(r)reverseDraw(hh.id,user,x,r).catch(e=>fail(e));}}>Reverse draw</button></span>:x.contribution&&!x.deleted?<button className="ghost sm" onClick={()=>setView('funds')}>Undo in Funds</button>:x.debtPayment&&!x.deleted?<button className="ghost sm" onClick={()=>setView('debts')}>Void in Debts</button>:null)
      :x.deleted?(()=>{const rs=restoreState(x);return rs.can?<button className="ghost sm" onClick={()=>restoreExpense(hh.id,user,x).catch(e=>fail(e))}>Restore{rs.until?` (${rs.daysLeft} d left)`:''}</button>:<span className="mu">Restore window ended</span>;})()
        :<span style={{display:'flex',gap:6}}>{!x.refunded&&<button className="ghost sm" onClick={()=>setModal({t:'edit',x})}>Edit</button>}
          <button className="ghost sm" onClick={()=>{const a=prompt('Refund amount (Rs.), up to '+(x.amount-(x.refunded||0)));const n=Math.round(+a);if(!(n>0))return;const r=prompt('Reason');refundExpense(hh.id,user,x,{amount:n,date:today,reason:r||''}).catch(e=>fail(e));}}>Refund</button>
          {canMakePreset(x)&&<button className="ghost sm" onClick={()=>{const r=presetFromExpense(x,prompt('Preset name (e.g. Bus fare)',suggestPresetName(x,name(x.categoryId))));if(!r.ok)return r.error!=='Give the preset a name'&&alert(r.error);const dup=findSamePreset(presets,r.preset);if(dup)return alert(`"${dup.name}" is already a preset with the same amount, category and method.`);savePreset(hh.id,r.preset).catch(e=>fail(e));}}>★ Preset</button>}
          <button className="ghost sm" onClick={()=>confirm(`Delete this expense? You can restore it for ${RESTORE_DAYS} days.`)&&deleteExpense(hh.id,user,x).catch(e=>fail(e))}>Delete</button></span>}
    </div>)}
    <div className="card"><h2>Invite your wife</h2>
      {invite?<><p style={{wordBreak:'break-all'}}><b>{invite}</b></p>
        <button className="ghost sm" onClick={()=>navigator.clipboard?.writeText(invite)}>Copy</button>{' '}
        <button className="ghost sm" onClick={async()=>confirm('Replace the code? The old one stops working.')&&setInvite(await createInvite(hh.id,user,invite))}>Replace code</button>
        <p className="mu">Never expires. Works once; the household holds two people.</p></>
      :<button className="ghost" onClick={async()=>setInvite(await createInvite(hh.id,user))}>Create lifetime invite code</button>}</div>
    {undo&&<div className="card" style={{position:'fixed',left:12,right:12,bottom:80,maxWidth:616,margin:'auto'}}><div className="row"><span>Saved {money(undo.amount)}</span><button className="sm" onClick={()=>doUndo(undo)}>Undo</button></div></div>}
    <button className="fab" onClick={()=>setModal({t:'add'})}>+ Add</button>
    {(modal?.t==='add'||modal?.t==='edit')&&<Add accounts={accounts.filter(a=>!a.archived)} cats={cats} presets={presets} methods={methods} recent={recent} expenses={exps} history={[...expHistory,...exps]} unusual={unusualSettings(H)} onScan={()=>{setModal(null);setView('scan');}} changed={changed} hh={hh} user={user} today={today} startDay={startDay} edit={modal.x} onSaved={onSaved} onClose={()=>setModal(null)}/>}
    {modal?.t==='move'&&<Move cats={cats} hh={hh} user={user} pid={p.id} pre={modal} onClose={()=>setModal(null)}/>}
    {modal?.t==='open'&&<Opening hid={hh.id} user={user} cats={cats} p={p} today={today} onClose={()=>setModal(null)}/>}
  </main>;
}

function Move({cats,hh,user,pid,pre={},onClose}){
  const [from,setFrom]=useState(pre.from||''),[to,setTo]=useState(pre.to||''),[amt,setAmt]=useState(pre.amt?String(pre.amt):''),[why,setWhy]=useState(''),[err,setErr]=useState('');
  const ok=from&&to&&from!==to&&+amt>0&&why.trim()&&Object.keys(transferDeltas(from,to,+amt)).length>0;
  const go=async()=>{if(!navigator.onLine)return setErr('Needs a connection.');try{await transferBudget(hh.id,user,pid,from,to,Math.round(+amt),why.trim(),{from:label(from),to:label(to)});onClose();}catch(e){if(isWriteFailure(e))reportFailure(globalThis.crypto?.randomUUID?.()||`move-${Date.now()}`,e);setErr(e.message);}};
  // F-20: whole categories, and under each one its sub-categories ("Food › Vegetables").
  const lines=cats.flatMap(c=>[{value:c.id,label:c.name},...(c.subs||[]).filter(x=>!x.archived).map(x=>({value:`${c.id}/${x.id}`,label:`${c.name} › ${x.name}`}))]);
  const label=v=>lines.find(l=>l.value===v)?.label||v;
  const Sel=({v,set,ph})=><select value={v} onChange={e=>set(e.target.value)}><option value="">{ph}</option>{lines.map(l=><option key={l.value} value={l.value}>{l.value.includes('/')?`   ${l.label}`:l.label}</option>)}</select>;
  return <div className="sheet" onClick={onClose}><div onClick={e=>e.stopPropagation()}><h2>Move money</h2>
    <Sel v={from} set={setFrom} ph="From (covers it)"/><Sel v={to} set={setTo} ph="To (gets room)"/>
    <input inputMode="numeric" placeholder="Amount" value={amt} onChange={e=>setAmt(e.target.value.replace(/\D/g,''))}/>
    <input placeholder="Reason (required)" value={why} onChange={e=>setWhy(e.target.value)}/>
    <button disabled={!ok} onClick={go}>Move</button><p className="mu">{err}</p></div></div>;
}
