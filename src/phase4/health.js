// Phase 4g pure household health check and weekly digest (Requirements v2.6, F-203, F-209).
// No Firebase and no DOM: App passes the records it already listens to, these helpers decide what is open.
import {diffDays} from '../lib/dates';
import {fmt} from '../lib/money';
import {latestEstimate,GOAL_FUNDS} from './goals';

const num=v=>Number.isFinite(v)?v:0;
const ms=t=>t?.toMillis?.()??(typeof t==='number'?t:0);
const day=864e5;
const GOAL_NAMES={bike:'Bike',housing:'Housing construction'};

function itemisedOf(c){
  const subs=(c?.subs||[]).filter(s=>!s.archived),sum=subs.reduce((s,x)=>s+num(x.planned),0);
  return {sum,count:subs.length,remainder:Math.max(0,num(c?.planned)-sum)};
}

// ISO week (Monday start) so "this week's digest" changes once every seven days, not every open.
export function weekKey(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||'')))return '';
  const d=new Date(`${date}T00:00:00Z`);
  const monday=(d.getUTCDay()+6)%7;
  d.setUTCDate(d.getUTCDate()-monday+3);
  const first=new Date(Date.UTC(d.getUTCFullYear(),0,4));
  const week=1+Math.round(((d-first)/day-3+((first.getUTCDay()+6)%7))/7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2,'0')}`;
}

// F-203: one list of open issues. Urgent items come first; every item points at the screen that fixes it.
export function healthIssues({cats=[],period=null,today,bills=[],contributions=[],funds={},accounts=[],recs=[],H={},pending=false,online=true,now=Date.now()}={}){
  const issues=[];
  const add=(id,level,title,detail,go='',goLabel='')=>issues.push({id,level,title,detail,go,goLabel});

  for(const c of (cats||[]).filter(c=>!c.archived&&c.type==='fixed'&&num(c.planned)>0)){
    const it=itemisedOf(c);
    if(it.count===0)add('fixed-'+c.id,'warn',`${c.name} has no itemised lines`,`${fmt(c.planned)} is a single lump. Split it into sub-categories with their own amounts and due days.`,'plan','Plan');
    else if(it.remainder>0)add('fixed-'+c.id,'warn',`${c.name} is not fully itemised`,`${fmt(it.remainder)} of ${fmt(c.planned)} is not yet itemised. Add the missing lines or raise the itemised amounts.`,'plan','Plan');
  }

  // Contributions are Pending until marked Transferred. They are due from the first day of the period.
  const age=period?.start?diffDays(today,period.start):null;
  if(age!==null&&age>7)for(const r of contributions||[]){
    if(r.status!=='pending'||!(num(r.planned)>0))continue;
    add('contrib-'+r.fundId,'warn',`Contribution still pending: ${r.name}`,`${fmt(r.planned)} has been pending since ${period.start} (${age} days). Mark it Transferred in Funds when the money moves.`,'funds','Funds');
  }

  for(const r of bills||[]){
    if(r.state!=='missed')continue;
    add('bill-'+r.key,'over',`Bill overdue: ${r.bill?.name||'Bill'}`,`${fmt(r.left)} was due ${r.due}. Unpaid bills stay outstanding; nothing is marked paid automatically.`,'bills','Bills');
  }

  for(const fid of GOAL_FUNDS){
    const est=latestEstimate(funds?.[fid]);
    if(!est?.date)continue;
    const days=diffDays(today,est.date);
    if(days<60)continue;
    add('goal-'+fid,'warn',`${GOAL_NAMES[fid]} estimate is ${days} days old`,`The latest estimate ${fmt(est.amount)} is from ${est.date}. Update it with a fresh quote.`,'funds','Funds');
  }

  const lastRec={};
  for(const r of recs||[]){
    const t=ms(r.at)||Date.parse(r.date)||0;
    if(!lastRec[r.accountId]||t>lastRec[r.accountId])lastRec[r.accountId]=t;
  }
  for(const a of (accounts||[]).filter(x=>!x.archived)){
    const t=ms(a.lastReconciledAt)||(a.lastReconciledDate?Date.parse(a.lastReconciledDate)||0:0)||lastRec[a.id]||0;
    if(!t){add('rec-'+a.id,'warn',`${a.name} has never been reconciled`,'Enter the real balance in Accounts so the app can find any difference.','accounts','Accounts');continue;}
    const days=Math.floor((now-t)/day);
    if(days>30)add('rec-'+a.id,'warn',`${a.name} was last reconciled ${days} days ago`,'Compare it with the real balance and save a reconciliation.','accounts','Accounts');
  }

  if(H?.lastBackupError)add('backup-failed','over','Last backup failed',String(H.lastBackupError.reason||H.lastBackupError),'backup','Backup');
  else if(!H?.lastVerifiedBackup)add('backup-none','warn','No verified backup yet','Open Backup and export and tap Back up now.','backup','Backup');
  else if(now-H.lastVerifiedBackup>day)add('backup-old','warn','The last verified backup is older than 24 hours','Back up again so both phones can restore the latest records.','backup','Backup');

  if(online===false)add('sync','warn','This phone is offline','New entries stay on this device until the connection returns.');
  else if(pending)add('sync','warn','Changes are waiting to sync','Saved on this device. Open the app online to finish syncing.','inbox','Alerts');
  return issues.sort((a,b)=>(a.level==='over'?0:1)-(b.level==='over'?0:1));
}

// F-209: the numbers Home needs for the once-a-week digest. Due rows cover today through the next 14 days.
export function buildDigest({period=null,cats=[],sums={},dueRows=[],pending=false,online=true,lastBackupError=null,lastVerifiedBackup=null,today,now=Date.now()}={}){
  const live=(cats||[]).filter(c=>!c.archived);
  const spent=live.reduce((s,c)=>s+num(sums[c.id]),0);
  const spending=live.filter(c=>c.type==='spending');
  const remaining=spending.reduce((s,c)=>s+num(c.planned)-num(sums[c.id]),0);
  const due=(dueRows||[]).filter(r=>r&&num(r.left)>0).map(r=>({
    key:r.key,name:r.bill?.name||r.name||'Bill',due:r.due,days:r.days,left:num(r.left),state:r.state,
  }));
  return {
    week:weekKey(today||period?.start||''),
    period:period?.label||period?.start||'',
    spent,remaining,overBy:Math.max(0,-remaining),
    due,dueCount:due.length,dueTotal:due.reduce((s,r)=>s+r.left,0),
    pending:!!pending,online:online!==false,
    backupError:lastBackupError||null,
    backupStale:!lastVerifiedBackup||now-lastVerifiedBackup>day,
  };
}
