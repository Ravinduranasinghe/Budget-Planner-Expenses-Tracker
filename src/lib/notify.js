// F-163: in-app notification list, built when the app opens (F-188: no server, so nothing is pushed).
export const DEFAULT_PREFS={warn:true,over:true,partner:true,allocation:true};
const ms=t=>t?.toMillis?.()??0;
export function buildNotes({cats,sums,planned,income,log,me,names,prefs,lastSeen,setup,pending,fmt,status}){
  const P={...DEFAULT_PREFS,...prefs},n=[],seen=ms(lastSeen);
  if(P.allocation&&planned>income)n.push({id:'alloc',kind:'alert',level:'over',title:'Allocated exceeds income',text:`Plan is ${fmt(planned-income)} above expected income.`});
  for(const c of cats){
    const s=status(sums[c.id]||0,c.planned);
    if(s.key==='over'&&P.over)n.push({id:'o-'+c.id,kind:'alert',level:'over',title:`${c.name} is over budget`,text:`${fmt(sums[c.id]||0)} used of ${fmt(c.planned)} (${s.pct}%).`});
    else if(s.key==='warn'&&P.warn)n.push({id:'w-'+c.id,kind:'alert',level:'warn',title:`${c.name} at ${s.pct}%`,text:`${fmt(c.planned-(sums[c.id]||0))} left of ${fmt(c.planned)}.`});
  }
  if(setup?.midMonth==='skipped')n.push({id:'setup-mid',kind:'setup',level:'warn',title:'Setup step skipped',text:'Amounts already spent this period have not been entered.'});
  if(pending)n.push({id:'sync',kind:'sync',level:'warn',title:'Saved on this device',text:'Waiting to sync. It will finish when you are online.'});
  if(P.partner)for(const l of log){
    if(l.by===me||!l.at)continue;
    n.push({id:'h-'+l.id,kind:'partner',level:'info',unread:ms(l.at)>seen,at:ms(l.at),title:`${names[l.by]||'Your partner'}: ${l.entity} ${l.action}`,text:l.detail||l.reason||''});
  }
  return n;
}
export const unreadCount=n=>n.filter(x=>x.kind==='partner'?x.unread:x.kind!=='info').length;
