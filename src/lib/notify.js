// F-163: in-app notification list, built when the app opens (F-188: no server, so nothing is pushed).
export const DEFAULT_PREFS={warn:true,over:true,partner:true,allocation:true,income:true};
const ms=t=>t?.toMillis?.()??0;
export function buildNotes({cats,sums,planned,income,log,me,names,prefs,lastSeen,setupOpen=[],pending,fmt,status,thresholds,pawns=[],lastVerifiedBackup,backupError,late=[],bills=[],docs=[],goals=[],sinking=[],now=Date.now()}){
  const P={...DEFAULT_PREFS,...prefs},n=[],seen=ms(lastSeen);
  if(P.allocation&&planned>income)n.push({id:'alloc',kind:'alert',level:'over',title:'Allocated exceeds income',text:`Plan is ${fmt(planned-income)} above expected income.`});
  for(const c of cats){
    const s=status(sums[c.id]||0,c.planned,thresholds?{warn:thresholds.alert,over:thresholds.over}:undefined);
    if(s.key==='over'&&P.over)n.push({id:'o-'+c.id,kind:'alert',level:'over',title:`${c.name} is over budget`,text:`${fmt(sums[c.id]||0)} used of ${fmt(c.planned)} (${s.pct}%).`});
    else if(s.key==='warn'&&P.warn)n.push({id:'w-'+c.id,kind:'alert',level:'warn',title:`${c.name} at ${s.pct}%`,text:`${fmt(c.planned-(sums[c.id]||0))} left of ${fmt(c.planned)}.`});
  }
  // F-152: one reminder covers every unfinished or skipped setup step, not just the mid-month amounts.
  if(setupOpen.length){
    const names=setupOpen.map(s=>s.label||s.id),shown=names.slice(0,4).join(', ')+(names.length>4?` and ${names.length-4} more`:'');
    n.push({id:'setup',kind:'setup',level:'warn',title:`Setup: ${setupOpen.length} step${setupOpen.length===1?'':'s'} still to finish`,text:`${shown}. Open the setup checklist to finish or skip them.`});
  }
  // F-117/F-197: pawn reminders are critical, so they ignore preferences and appear every time the app opens.
  for(const x of pawns)n.push({id:'pawn-'+x.p.id,kind:'alert',level:x.state==='overdue'?'over':'warn',title:x.state==='overdue'?`Pawn loan overdue: ${x.p.item||x.p.ticket}`:`Pawn renewal ${x.days===0?'today':`in ${x.days} day${x.days===1?'':'s'}`}: ${x.p.item||x.p.ticket}`,text:`${x.p.shop||'Pawn shop'}, renewal date ${x.p.renewalDate}. Renew or redeem it.`});
  for(const r of bills)n.push({id:'bill-'+r.key,kind:'alert',level:r.state==='missed'?'over':'warn',title:`${r.state==='missed'?'Bill missed':'Bill due'}: ${r.bill.name}`,text:`${fmt(r.left)} due ${r.due}.`});
  for(const d of docs)n.push({id:'doc-'+d.id,kind:'alert',level:'warn',title:`Document expiry: ${d.name}`,text:`Expiry date ${d.expiry}.`});
  // F-68: a monthly nudge to refresh Bike and Housing estimates.
  for(const g of goals)n.push({id:g.id,kind:g.kind||'alert',level:g.level||'warn',title:g.title,text:g.text});
  // F-79: sinking-fund items due soon or overdue.
  for(const s of sinking)n.push({id:s.id,kind:s.kind||'alert',level:s.level||'warn',title:s.title,text:s.text});
  // F-182: both users are told when a backup failed or is older than 24 hours.
  if(backupError)n.push({id:'bk-err',kind:'alert',level:'over',title:'Last backup failed',text:backupError.reason});
  if(!lastVerifiedBackup||now-lastVerifiedBackup>864e5)n.push({id:'bk-old',kind:'alert',level:'warn',title:lastVerifiedBackup?'Backup is older than 24 hours':'No verified backup yet',text:'Open More, Backup and export, and tap Back up now.'});
  if(P.income)for(const r of late)n.push({id:'inc-'+r.s.id,kind:'alert',level:'warn',title:`Income not received: ${r.s.name}`,text:`${fmt(r.s.expected)} was expected on ${r.due}.`});
  if(pending)n.push({id:'sync',kind:'sync',level:'warn',title:'Saved on this device',text:'Waiting to sync. It will finish when you are online.'});
  if(P.partner)for(const l of log){
    if(l.by===me||!l.at)continue;
    n.push({id:'h-'+l.id,kind:'partner',level:'info',unread:ms(l.at)>seen,at:ms(l.at),title:`${names[l.by]||'Your partner'}: ${l.entity} ${l.action}`,text:l.detail||l.reason||''});
  }
  return n;
}
export const unreadCount=n=>n.filter(x=>x.kind==='partner'?x.unread:x.kind!=='info').length;
