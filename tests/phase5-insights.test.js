import {describe,it,expect} from 'vitest';
import {median,safeDaily,checkIn,checkinNote,checkinDayOf,unusualExpense,unusualCategory,unusualNotes,priceHistory,priceRises,addPricePoint,itemSubTotals,frequentItems,whatIf} from '../src/phase5/insights.js';

const period={id:'2026-12',start:'2026-12-01',end:'2026-12-31'};
const cats=[{id:'food',name:'Food',type:'spending',planned:15000},{id:'transport',name:'Transport',type:'spending',planned:9000},{id:'misc',name:'Misc',type:'spending',planned:4000},{id:'fixed',name:'Fixed',type:'fixed',planned:15875},{id:'debt',name:'Debt',type:'debt',planned:15000},{id:'bike',name:'Bike',type:'fund',planned:25125}];

describe('check-in (F-141)',()=>{
  it('defaults to the 15th and accepts 1-28 only',()=>{expect(checkinDayOf({})).toBe(15);expect(checkinDayOf({checkinDay:10})).toBe(10);expect(checkinDayOf({checkinDay:40})).toBe(15);});
  it('safe daily spend counts spending categories only and never goes below zero per category',()=>{
    const s=safeDaily({cats,sums:{food:20000,transport:3000,misc:0,fixed:99999},period,today:'2026-12-16'});
    expect(s.room).toBe(6000+4000);expect(s.daysLeft).toBe(16);expect(s.perDay).toBe(625);
  });
  it('splits on track, spending fast and over',()=>{
    const ci=checkIn({cats,sums:{food:16000,transport:6000,misc:500},period,today:'2026-12-15',H:{}});
    expect(ci.due).toBe(true);expect(ci.over.map(r=>r.id)).toEqual(['food']);expect(ci.fast.map(r=>r.id)).toEqual(['transport']);expect(ci.onTrack.map(r=>r.id)).toEqual(['misc']);
  });
  it('is not due before the chosen day, and the note id is per period',()=>{
    const ci=checkIn({cats,sums:{},period,today:'2026-12-10',H:{}});expect(ci.due).toBe(false);expect(checkinNote(ci,period)).toBeNull();
    const ci2=checkIn({cats,sums:{},period,today:'2026-12-15',H:{}});expect(checkinNote(ci2,period).id).toBe('checkin-2026-12');
    expect(checkIn({cats,sums:{},period,today:'2026-12-10',H:{checkinDay:10}}).due).toBe(true);
  });
});

describe('unusual spending (F-194)',()=>{
  const hist=[400,450,500,500,550,600];
  it('flags an expense above 3 x median and ignores too little history',()=>{
    expect(median(hist)).toBe(500);
    expect(unusualExpense({amount:1600,history:hist}).multiple).toBe(3.2);
    expect(unusualExpense({amount:1500,history:hist})).toBeNull();
    expect(unusualExpense({amount:9000,history:[100,100]})).toBeNull();
  });
  it('thresholds are editable',()=>{expect(unusualExpense({amount:1100,history:hist,settings:{medianMultiple:2}})).not.toBeNull();});
  it('flags a category above 130% of the 3-period average',()=>{
    expect(unusualCategory({used:14000,previous:[10000,10000,10000,10000]}).pct).toBe(140);
    expect(unusualCategory({used:13000,previous:[10000,10000,10000]})).toBeNull();
    expect(unusualCategory({used:5000,previous:[]})).toBeNull();
  });
  it('builds one note per unusual category for this period',()=>{
    const n=unusualNotes({cats,sums:{food:14000},sumsByPeriod:{a:{food:10000},b:{food:10000},c:{food:10000},'2026-12':{food:14000}},periodIds:['a','b','c','2026-12'],currentId:'2026-12'});
    expect(n).toHaveLength(1);expect(n[0].id).toBe('unusual-2026-12-food');
  });
});

describe('price history (F-55, F-196, F-143)',()=>{
  it('first, latest and percentage change',()=>{
    const h=priceHistory([{date:'2026-12-01',price:260},{date:'2026-10-01',price:240},{date:'2026-11-01',price:250}]);
    expect(h.first.price).toBe(240);expect(h.latest.price).toBe(260);expect(h.changePct).toBe(8.33);expect(h.points).toHaveLength(3);
  });
  it('one record has no change; empty is safe',()=>{expect(priceHistory([{date:'2026-10-01',price:240}]).changePct).toBeNull();expect(priceHistory().latest).toBeNull();});
  it('ranks biggest rises first and skips single records',()=>{
    const r=priceRises([{id:'a',name:'Rice',priceLog:[{date:'2026-01-01',price:200},{date:'2026-06-01',price:260}]},{id:'b',name:'Oil',priceLog:[{date:'2026-01-01',price:100},{date:'2026-06-01',price:110}]},{id:'c',name:'Salt',priceLog:[{date:'2026-01-01',price:50}]}]);
    expect(r.map(x=>x.name)).toEqual(['Rice','Oil']);
  });
  it('a corrected tick on the same date replaces the earlier price',()=>{expect(addPricePoint([{date:'2026-12-01',price:250}],'2026-12-01',255)).toEqual([{date:'2026-12-01',price:255}]);});
});

describe('item sub-categories and quick add (F-56, F-58)',()=>{
  it('totals ticked items by sub-category',()=>{
    const t=itemSubTotals([{sub:'Grocery',done:true,actual:1000},{sub:'Grocery',done:true,actual:500},{sub:'Gas',done:true,actual:3000},{sub:'Gas',done:false,actual:9999},{sub:'??',done:true,actual:10},{sub:'Gas',done:true,actual:1,removed:true}]);
    expect(t.map(x=>[x.sub,x.total,x.count])).toEqual([['Gas',3000,1],['Grocery',1500,2],['Other',10,1]]);
  });
  it('suggests past items by frequency and skips what is already on the list',()=>{
    const f=frequentItems([{name:'Rice',price:250},{name:'rice',price:260},{name:'Milk',price:400},{name:'Salt',price:50},{name:'Rice',price:270}],{exclude:['Salt']});
    expect(f.map(x=>x.name)).toEqual(['Rice','Milk']);expect(f[0].count).toBe(3);expect(f[0].price).toBe(270);
  });
});

describe('what-if planner (F-204)',()=>{
  const debts=[{id:'d1',name:'Loan',total:60000,paid:0,openingPaid:0,monthly:5000}];
  const goals=[{id:'bike',name:'Bike',estimate:300000,balance:100000,monthly:25000}];
  it('changes nothing when the scenario is empty',()=>{const r=whatIf({cats,income:152000,debts,goals});expect(r.unallocated).toBe(r.unallocatedBefore);expect(r.rows).toEqual([]);});
  it('income drop creates a shortfall',()=>{const r=whatIf({cats,income:90000,scenario:{incomeDropPct:10}});expect(r.income).toBe(81000);expect(r.short).toBe(3000);expect(r.unallocated).toBe(-3000);});
  it('price rise raises one category',()=>{const r=whatIf({cats,income:152000,scenario:{priceRises:[{categoryId:'food',pct:10}]}});expect(r.rows).toEqual([{id:'food',name:'Food',before:15000,after:16500,change:1500}]);});
  it('extra debt payment shortens the clear date and costs budget',()=>{const r=whatIf({cats,income:152000,debts,scenario:{extraDebt:{debtId:'d1',amount:5000}}});expect(r.debtRows[0].monthsBefore).toBe(12);expect(r.debtRows[0].monthsAfter).toBe(6);expect(r.rows[0].after).toBe(20000);});
  it('a changed contribution moves the goal date',()=>{const r=whatIf({cats,income:152000,goals,scenario:{contribution:{fundId:'bike',monthly:50000}}});expect(r.goalRows[0].monthsBefore).toBe(8);expect(r.goalRows[0].monthsAfter).toBe(4);});
});

import {unusualExpense as oddOne,categoryHistory,debtMonthly,whatIf as plan,suggestBudgets,frequentItems as freq} from '../src/phase5/insights.js';
import {pastTicks,quickItem,itemsFromTemplate} from '../src/lib/shop.js';
describe('5a gap fixes',()=>{
  it('never flags an expense under Rs. 1,000',()=>{
    expect(oddOne({amount:900,history:[100,100,100,100,100]})).toBeNull();
    expect(oddOne({amount:1000,history:[100,100,100,100,100]})).not.toBeNull();
  });
  it('history leaves out deleted, opening, refunded, other categories and the entry being edited',()=>{
    const e=(id,x={})=>({id,categoryId:'food',amount:500,...x});
    expect(categoryHistory([e('1'),e('2',{deleted:true}),e('3',{opening:true}),e('4',{refunded:500}),e('5',{categoryId:'misc'}),e('6')],'food','6')).toEqual([500]);
  });
  it('finds a monthly payment from the debt, the lease or past payments',()=>{
    expect(debtMonthly({monthly:4000})).toEqual({amount:4000,source:'set'});
    expect(debtMonthly({instalment:12000,term:12,finance:24000})).toEqual({amount:10000,source:'instalment'});
    expect(debtMonthly({id:'d'},[{debtId:'d',principal:3000,date:'2026-11-10'}],'2026-12-10')).toEqual({amount:3000,source:'average'});
    expect(debtMonthly({id:'d'},[],'2026-12-10').source).toBeNull();
  });
  it('what-if gives months for a debt with only payment history, and skips closed debts',()=>{
    const w=plan({debts:[{id:'d',total:30000,paid:3000},{id:'z',total:5,status:'closed'}],payments:[{debtId:'d',principal:3000,date:'2026-11-10'}],today:'2026-12-10'});
    expect(w.debtRows).toHaveLength(1);expect(w.debtRows[0]).toMatchObject({monthsBefore:9,monthsAfter:9,source:'average'});
  });
  it('suggests only with 3 months and a difference above 10%',()=>{
    const cats=[{id:'food',name:'Food',type:'spending',planned:10000},{id:'misc',name:'Misc',type:'spending',planned:4000},{id:'bike',name:'Bike',type:'fund',planned:1}];
    expect(suggestBudgets({cats,history:[{}]}).ready).toBe(false);
    const r=suggestBudgets({cats,history:[{food:12000,misc:4100},{food:13000,misc:4200},{food:12500,misc:4000}]}).rows;
    expect(r.map(x=>x.suggested)).toEqual([12500,null]);
  });
  it('quick add keeps the per-unit price and item type',()=>{
    const s=freq(pastTicks([{done:true,name:'Soap',qty:3,actual:600,sub:'Toiletries'},{done:false,name:'Salt'}]));
    expect(s).toHaveLength(1);expect(quickItem(s[0])).toMatchObject({name:'Soap',qty:3,planned:200,sub:'Toiletries'});
    expect(itemsFromTemplate([{id:'a',name:'Gas',sub:'Gas'}])[0].sub).toBe('Gas');
  });
});
