import {round2} from './money';
// F-57: the tag decides which budget line a ticked item reaches. Essentials -> Groceries; Food -> Food (eating out & snacks).
export const TAGS={essentials:{label:'Essentials',categoryId:'essentials',subId:'e-groc'},food:{label:'Food',categoryId:'food',subId:null}};
export const itemExpenseId=itemId=>`shop-${itemId}`;
// F-53: planned vs actual and the running total of ticked items.
export function listTotals(items){
  const live=items.filter(i=>!i.removed),done=live.filter(i=>i.done);
  return {count:live.length,done:done.length,planned:round2(live.reduce((t,i)=>t+round2((i.planned||0)*(i.qty||1)),0)),running:round2(done.reduce((t,i)=>t+(i.actual||0),0)),
    plannedDone:round2(done.reduce((t,i)=>t+round2((i.planned||0)*(i.qty||1)),0))};
}
export const listIdFor=pid=>`ess-${pid}`;
// F-54: a month's list is the master template with every item unticked and the last price carried in.
export const itemsFromTemplate=tpl=>tpl.map((t,i)=>({name:t.name,qty:t.qty||1,unit:t.unit||'',planned:t.lastPrice??t.price??0,actual:0,store:t.store||'',note:t.note||'',tag:t.tag||'essentials',sub:t.sub||'Other',done:false,templateId:t.id,order:i,lastPrice:t.lastPrice??t.price??0}));
// F-58: ticked items from earlier lists (oldest first) as quick-add records. `price` is per unit, like an item's planned price.
export const pastTicks=items=>items.filter(i=>i.done&&!i.removed).map(i=>({name:i.name,qty:i.qty||1,unit:i.unit||'',price:i.actual>0?round2(i.actual/(i.qty||1)):i.planned||0,tag:i.tag||'essentials',sub:i.sub||'Other'}));
export const quickItem=s=>({name:s.name,qty:s.qty,unit:s.unit,planned:s.price,lastPrice:s.price,tag:s.tag,sub:s.sub,store:'',note:''});
