// F-74, F-75, F-122: bike buy-or-lease figures. Pure logic.
import {addMonths} from './dates';
export function bikeCheck({price=0,advance=0,instalment=0,term=0,fees=0},balance,monthly){
  const months=need=>need<=balance?0:monthly>0?Math.ceil((need-balance)/monthly):null;
  const lease=instalment>0&&term>0,financed=Math.max(0,price-advance);
  return {buy:price>0?{covers:balance>=price,months:months(price)}:null,
    lease:lease?{coversAdvance:balance>=advance,months:months(advance),shortfall:Math.max(0,instalment-monthly),financed,finance:Math.max(0,instalment*term-financed),totalPayable:advance+instalment*term+fees}:null};
}
export const goalStatus=(fund,price)=>fund?.status||(price>0&&(fund?.balance||0)>=price?'ready':'collecting');
export const isLiveLease=d=>d.type==='lease'&&d.status!=='closed';
export const nextDue=d=>(d.instalments||0)<d.term?addMonths(d.firstDue,d.instalments||0):null;
// The Bike line pays the instalment first; only the surplus is still to be saved.
export const leaseDue=debts=>debts.filter(d=>isLiveLease(d)&&nextDue(d)).reduce((s,d)=>s+d.instalment,0);
