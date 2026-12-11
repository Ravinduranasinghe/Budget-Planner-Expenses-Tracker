// F-207: share a list as text, and suggest items whose usual purchase interval has passed. Pure logic.
import {diffDays} from '../lib/dates';
import {fmt,round2} from '../lib/money';
export function shareText(name,items){
  const open=items.filter(i=>!i.removed&&!i.done);
  return [`${name} (${open.length} to buy)`,...open.map(i=>`- ${i.name}${i.qty&&(i.qty!==1||i.unit)?` ${i.qty}${i.unit?` ${i.unit}`:''}`:''}${i.note?` (${i.note})`:''}`),
    ...(open.some(i=>i.planned>0)?[`About ${fmt(round2(open.reduce((t,i)=>t+round2((i.planned||0)*(i.qty||1)),0)))}`]:[])].join('\n');
}
// Due when `every` days have passed since the last recorded purchase and it is not already waiting on a list.
export function dueItems(template=[],today,listItems=[]){
  const waiting=new Set(listItems.filter(i=>!i.done&&!i.removed).map(i=>i.name.trim().toLowerCase()));
  return template.map(t=>{const last=(t.priceLog||[]).map(p=>p.date).sort().pop();return {t,last,days:last?diffDays(today,last):null};})
    .filter(x=>x.t.every>0&&x.days!==null&&x.days>=x.t.every&&!waiting.has(x.t.name.trim().toLowerCase()))
    .sort((a,b)=>(b.days-b.t.every)-(a.days-a.t.every));
}
export const dueNote=due=>due.length?{id:`runout-${due.map(d=>d.t.id).sort().join('.')}`,kind:'alert',level:'info',title:'Shopping: time to buy again',text:due.map(d=>`${d.t.name} (last ${d.days} days ago)`).join(', ')}:null;
