// Phase 4c: dated goal estimates, price log, emergency target and savings projection (F-63 to F-66, F-68, F-78, F-193).
import {describe,it,expect} from 'vitest';
import {
  estimateHistory,latestEstimate,priceLog,priceLogRows,monthlyNetSeries,contributionsSince,
  goalState,livingCosts,emergencyState,goalReminders,
} from '../src/phase4/goals.js';

const cats=[
  {id:'fixed',type:'fixed',planned:15875},
  {id:'transport',type:'spending',planned:9000},
  {id:'essentials',type:'spending',planned:36000},
  {id:'food',type:'spending',planned:15000},
  {id:'misc',type:'spending',planned:4000},
  {id:'debt',type:'debt',planned:15000},
  {id:'savings',type:'fund',planned:12000},
  {id:'housing',type:'fund',planned:20000},
  {id:'bike',type:'fund',planned:25125},
];

describe('goal estimates and price log (F-63, F-65)',()=>{
  const fund={
    balance:100000,
    estimate:460000,
    estimateDate:'2026-12-01',
    estimates:[
      {date:'2026-12-01',amount:460000,balance:100000,source:'Dealer'},
      {date:'2026-09-01',amount:400000,balance:80000,source:'Dealer'},
    ],
    priceLog:[
      {date:'2026-09-01',amount:400000,label:'Goal estimate',kind:'estimate'},
      {date:'2026-10-01',amount:2000,label:'Cement 50kg',source:'Shop A'},
      {date:'2026-11-01',amount:2200,label:'cement 50kg',source:'Shop B'},
    ],
  };
  it('returns the dated estimate history oldest first',()=>{
    expect(estimateHistory(fund).map(e=>[e.date,e.amount])).toEqual([['2026-09-01',400000],['2026-12-01',460000]]);
    expect(latestEstimate(fund).amount).toBe(460000);
  });
  it('falls back to the Bike buy-or-lease price until an estimate is recorded',()=>{
    expect(latestEstimate({check:{price:350000}})).toMatchObject({amount:350000,source:'Buy-or-lease check'});
    expect(latestEstimate({})).toBe(null);
  });
  it('keeps the price log and compares each quote with the previous quote for the same item',()=>{
    expect(priceLog(fund)).toHaveLength(3);
    const rows=priceLogRows(fund);
    expect(rows.map(r=>[r.itemKey,r.amount,r.change])).toEqual([
      ['Goal estimate',400000,null],
      ['cement 50kg',2000,null],
      ['cement 50kg',2200,200],
    ]);
    expect(rows[2].pct).toBe(10);
  });
});

describe('monthly net saving and contributions (F-193, F-66)',()=>{
  const entries=[
    {date:'2026-01-01',amount:500000,type:'opening'},
    {date:'2026-11-05',amount:25000,type:'contribution',bucket:'s-emg'},
    {date:'2026-11-10',amount:-5000,type:'withdrawal',bucket:'s-emg'},
    {date:'2026-12-05',amount:30000,type:'contribution',bucket:'s-emg'},
  ];
  it('groups net movement by month and skips the opening position',()=>{
    expect(monthlyNetSeries(entries,{today:'2026-12-10'})).toEqual([20000,30000]);
    expect(monthlyNetSeries(entries,{today:'2026-12-10',months:1})).toEqual([30000]);
    expect(monthlyNetSeries(entries,{today:'2026-12-10',bucket:'s-emg'})).toEqual([20000,30000]);
    expect(monthlyNetSeries(entries,{today:'2026-12-10',bucket:'s-gen'})).toEqual([]);
  });
  it('sums contributions since the first estimate, including reversals',()=>{
    const e=[{date:'2026-09-01',amount:10000,type:'contribution'},{date:'2026-10-01',amount:-4000,type:'reversal',of:'contribution'},{date:'2026-09-15',amount:999,type:'withdrawal'}];
    expect(contributionsSince(e,'2026-09-01')).toBe(6000);
  });
});

describe('goal state (F-64, F-66, F-193)',()=>{
  const fund={
    balance:100000,
    estimates:[
      {date:'2026-09-01',amount:400000,balance:80000},
      {date:'2026-12-01',amount:460000,balance:100000},
    ],
  };
  const entries=[
    {date:'2026-09-05',amount:30000,type:'contribution'},
    {date:'2026-10-05',amount:30000,type:'contribution'},
    {date:'2026-11-05',amount:30000,type:'contribution'},
    {date:'2026-12-05',amount:30000,type:'contribution'},
  ];
  it('shows progress, months to goal and how the gap moved',()=>{
    const g=goalState({fund,monthlyContribution:25000,entries,today:'2026-12-10'});
    expect(g.progress).toMatchObject({status:'Collecting',progress:0.2174,monthsToGoal:14.4});
    expect(g.gapChange).toEqual({previousGap:320000,latestGap:360000,change:40000});
  });
  it('raises a price-gap alert when the estimate rises faster than the contributions',()=>{
    const g=goalState({fund,monthlyContribution:25000,entries:entries.slice(0,1),today:'2026-12-10'});
    expect(g.priceAlert).toMatchObject({alert:true,rise:60000,contributions:30000});
  });
  it('projects from actual net saving and gives a range',()=>{
    const g=goalState({fund,monthlyContribution:0,entries,today:'2026-12-10'});
    expect(g.projection.average).toBe(30000);
    expect(g.projection.months).toBe(12);
    expect(g.projection.range).toMatchObject({best:12,worst:12});
  });
});

describe('emergency target (F-78, section 6.1)',()=>{
  it('uses the planned living costs and the 3-month default',()=>{
    expect(livingCosts(cats)).toBe(79875);
    const e=emergencyState({fund:{balance:100000,buckets:{'s-emg':80000,'s-gen':20000}},cats,today:'2026-12-10'});
    expect(e).toMatchObject({mode:'months',months:3,living:79875,target:239625,saved:80000});
    expect(e.monthsToTarget).toBe(14); // 159,625 gap / 12,000 Savings plan
    expect(e.monthlySource).toBe('plan');
  });
  it('uses reserve contribution history when it exists and accepts a fixed target',()=>{
    const entries=[
      {date:'2026-11-05',amount:20000,type:'contribution',bucket:'s-emg'},
      {date:'2026-12-05',amount:20000,type:'contribution',bucket:'s-emg'},
    ];
    const e=emergencyState({fund:{balance:100000,buckets:{'s-emg':80000,'s-gen':20000}},cats,entries,today:'2026-12-10'});
    expect(e.monthly).toBe(20000);
    expect(e.monthlySource).toBe('history');
    expect(e.monthsToTarget).toBe(8);
    expect(emergencyState({fund:{emergency:{mode:'fixed',amount:300000}},cats}).target).toBe(300000);
  });
  it('falls back to the whole Savings balance when buckets were not entered',()=>{
    const e=emergencyState({fund:{balance:50000},cats});
    expect(e.saved).toBe(50000);
  });
});

describe('monthly goal reminder (F-68)',()=>{
  it('reminds only when an estimate is at least 30 days old',()=>{
    const funds={
      bike:{estimate:400000,estimateDate:'2026-11-01'},
      housing:{estimate:500000,estimateDate:'2026-12-01'},
    };
    const r=goalReminders(funds,'2026-12-10');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({id:'goal-bike',days:39,level:'warn'});
    expect(r[0].title).toContain('Bike');
  });
});
