// F-31 / F-171: a deleted expense can be restored for 30 days. Pure logic, no Firestore.
export const RESTORE_DAYS=30;
const DAY=864e5;
// deletedAt may be a Firestore Timestamp, a Date, a number, or a backup's {_t}. A write still waiting for the server has no time yet.
export const deletedMs=v=>{
  if(v==null)return null;
  if(typeof v.toMillis==='function')return v.toMillis();
  if(v instanceof Date)return v.getTime();
  if(typeof v==='number'&&Number.isFinite(v))return v;
  if(typeof v._t==='number')return v._t;
  return null;
};
// {can,daysLeft,until} while the window is open; {can:false,expired,reason} after it, or when nothing is deleted.
export function restoreState(x,now=Date.now(),days=RESTORE_DAYS){
  if(!x?.deleted)return {can:false,expired:false,reason:'This entry is not deleted'};
  const at=deletedMs(x.deletedAt);
  if(at==null)return {can:true,daysLeft:days,until:null}; // just deleted on this phone, server time not back yet
  const until=at+days*DAY;
  return until>now?{can:true,daysLeft:Math.max(1,Math.ceil((until-now)/DAY)),until}
    :{can:false,expired:true,until,reason:`Deleted more than ${days} days ago, so it can no longer be restored`};
}
