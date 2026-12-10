// F-57: the tag decides which budget line a ticked item reaches. Essentials -> Groceries; Food -> Food (eating out & snacks).
export const TAGS={essentials:{label:'Essentials',categoryId:'essentials',subId:'e-groc'},food:{label:'Food',categoryId:'food',subId:null}};
export const itemExpenseId=itemId=>`shop-${itemId}`;
// F-53: planned vs actual and the running total of ticked items.
export function listTotals(items){
  const live=items.filter(i=>!i.removed),done=live.filter(i=>i.done);
  return {count:live.length,done:done.length,planned:live.reduce((t,i)=>t+Math.round((i.planned||0)*(i.qty||1)),0),running:done.reduce((t,i)=>t+(i.actual||0),0),
    plannedDone:done.reduce((t,i)=>t+Math.round((i.planned||0)*(i.qty||1)),0)};
}
export const listIdFor=pid=>`ess-${pid}`;
// F-54: a month's list is the master template with every item unticked and the last price carried in.
export const itemsFromTemplate=tpl=>tpl.map((t,i)=>({name:t.name,qty:t.qty||1,unit:t.unit||'',planned:t.lastPrice??t.price??0,actual:0,store:t.store||'',note:t.note||'',tag:t.tag||'essentials',done:false,templateId:t.id,order:i,lastPrice:t.lastPrice??t.price??0}));
