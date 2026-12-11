// F-180: sync status. Four entry states, a last-successful-sync time and a recovery action.
// Pure helpers plus a tiny failure reporter (data.js reports a write the server refused; the app listens).
export const STUCK_MS=60000; // online, still waiting after this long: needs attention
export const STATES={
  device:{key:'device',label:'Saved on this device'},
  syncing:{key:'syncing',label:'Syncing…'},
  synced:{key:'synced',label:'Synced'},
  attention:{key:'attention',label:'Needs attention'},
};
// x.pending comes from Firestore's hasPendingWrites. `since` is when this phone first saw it pending.
export function entryState(x,{online=true,now=Date.now(),since,failed=false}={}){
  if(failed)return STATES.attention;
  if(!x?.pending)return STATES.synced;
  if(!online)return STATES.device;
  return since!=null&&now-since>STUCK_MS?STATES.attention:STATES.syncing;
}
export function ago(ms,now=Date.now()){
  if(!ms)return 'not yet on this phone';
  const s=Math.max(0,Math.round((now-ms)/1000));
  return s<45?'just now':s<3600?`${Math.max(1,Math.round(s/60))} min ago`:s<86400?`${Math.round(s/3600)} h ago`:`${Math.round(s/86400)} d ago`;
}
// Overall line + the action to offer. rows: entries with {id,pending}. failed: [{id,message,retry}].
export function syncSummary({rows=[],failed=[],online=true,now=Date.now(),lastSyncAt=null,since={}}={}){
  const waiting=rows.filter(r=>r.pending),stuck=online&&waiting.filter(r=>since[r.id]!=null&&now-since[r.id]>STUCK_MS);
  const lastText=`Last synced ${ago(lastSyncAt,now)}`;
  if(failed.length)return {state:'attention',text:`${failed.length} change${failed.length>1?'s':''} could not be saved`,detail:lastText,action:'retry'};
  if(stuck.length)return {state:'attention',text:`${stuck.length} change${stuck.length>1?'s are':' is'} taking too long to sync`,detail:`${lastText}. Keep the app open with a connection.`,action:'check'};
  if(waiting.length&&!online)return {state:'device',text:`Saved on this device, ${waiting.length} waiting for a connection`,detail:lastText,action:null};
  if(waiting.length)return {state:'syncing',text:`Syncing ${waiting.length} change${waiting.length>1?'s':''}…`,detail:lastText,action:null};
  return {state:'synced',text:'Synced',detail:lastText,action:null};
}
// A rejected write from Firestore carries a code such as permission-denied or unavailable. Business
// validation errors are plain Errors, so they must not be shown as a failed sync.
export const isWriteFailure=e=>!!e?.code&&!String(e.code).startsWith('auth/')&&!String(e.code).startsWith('storage/');
// Failure reporter. Writes that the server refuses call reportFailure; the app subscribes and shows a retry.
const subs=new Set();
export const onSyncFailure=fn=>{subs.add(fn);return()=>subs.delete(fn);};
export const reportFailure=(id,error,retry)=>{const message=String(error?.message||error||'The change was refused');for(const fn of subs)fn({id,message,retry});};
