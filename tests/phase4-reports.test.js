// Phase 4b: report aggregation on top of the 4a calculators (F-44, F-142, F-191, F-192, F-201).
import {describe,it,expect} from 'vitest';
import {
  shiftPeriodId,monthlyComparison,spendingSeries,yearReport,netWorth,freeCash,unpaidBills,
  forecastEvents,cashFlowForecast,periodLabel,totalOf,
} from '../src/phase4/reports.js';

describe('period arithmetic',()=>{
  it('shifts a period by months and respects a start day of 31',()=>{
    expect(shiftPeriodId('2026-03-31',-1,31)).toBe('2026-02-28');
    expect(shiftPeriodId('2026-02-28',-1,31)).toBe('2026-01-31');
    expect(shiftPeriodId('2026-03-31',-12,31)).toBe('2025-03-31');
    expect(shiftPeriodId('2026-02-28',-12,31)).toBe('2025-02-28');
    expect(shiftPeriodId('2026-12-25',1,25)).toBe('2027-01-25');
  });
  it('labels a period with its start month and totals a summary map',()=>{
    expect(periodLabel('2026-11-25')).toBe('2026-11');
    expect(totalOf({food:100,fuel:50,empty:0})).toBe(150);
  });
});

describe('monthly comparison (F-44/F-191)',()=>{
  const sums={
    '2026-12-25':{food:30000,fuel:5000},
    '2026-11-25':{food:25000},
    '2026-10-25':{food:26000},
    '2026-09-25':{food:24000},
    '2026-08-25':{food:25000},
    '2025-12-25':{food:20000,fuel:0},
  };
  const cmp=monthlyComparison({periodId:'2026-12-25',startDay:25,sumsByPeriod:sums});
  const food=cmp.rows.find(r=>r.categoryId==='food');
  it('compares each category with the previous period, 3-period average and last year',()=>{
    expect(food.current).toBe(30000);
    expect(food.previous).toEqual({amount:25000,change:5000,pct:20});
    expect(food.rolling3).toEqual({amount:25000,change:5000,pct:20});
    expect(food.lastYear).toEqual({amount:20000,change:10000,pct:50});
  });
  it('shows n/a when the base is missing or zero',()=>{
    const fuel=cmp.rows.find(r=>r.categoryId==='fuel');
    expect(fuel.previous.amount).toBe(0);
    expect(fuel.previous.pct).toBe(null);
    expect(fuel.lastYear.pct).toBe(null);
    const missing=monthlyComparison({periodId:'2026-12-25',startDay:25,sumsByPeriod:{'2026-12-25':{food:1}}});
    expect(missing.rows[0].previous.amount).toBe(null);
    expect(missing.rows[0].rolling3.amount).toBe(null);
  });
  it('adds up all categories for the headline comparison',()=>{
    expect(cmp.totals.current).toBe(35000);
    expect(cmp.totals.previous).toEqual({amount:25000,change:10000,pct:40});
    expect(cmp.totals.rolling3.amount).toBe(25000);
    expect(cmp.totals.lastYear).toEqual({amount:20000,change:15000,pct:75});
  });
  it('marks a real empty previous period as zero, not missing',()=>{
    const c=monthlyComparison({periodId:'2026-12-25',startDay:25,sumsByPeriod:{'2026-12-25':{food:10},'2026-11-25':{}}});
    expect(c.rows[0].previous.amount).toBe(0);
    expect(c.rows[0].previous.pct).toBe(null);
  });
});

describe('trend series (F-44)',()=>{
  it('returns existing periods oldest first and skips missing ones',()=>{
    const sums={'2026-12-25':{a:300},'2026-11-25':{a:200},'2026-09-25':{a:100}};
    const ids=['2026-12-25','2026-11-25','2026-10-25','2026-09-25'];
    expect(spendingSeries(ids,sums)).toEqual([
      {periodId:'2026-09-25',label:'2026-09',total:100},
      {periodId:'2026-11-25',label:'2026-11',total:200},
      {periodId:'2026-12-25',label:'2026-12',total:300},
    ]);
  });
});

describe('yearly summary (F-142)',()=>{
  const report=yearReport({
    year:'2026',
    periodIds:['2026-01-25','2026-02-25','2026-03-25'],
    sumsByPeriod:{'2026-01-25':{food:10000},'2026-02-25':{food:20000},'2026-03-25':{food:30000}},
    receipts:[
      {periodId:'2026-01-25',amount:150000},
      {periodId:'2026-02-25',amount:150000,deleted:true},
      {periodId:'2026-03-25',amount:160000},
      {periodId:'2025-12-25',amount:999999},
    ],
    debtPays:[
      {periodId:'2026-01-25',principal:5000,interest:0,kind:'debt'},
      {periodId:'2026-02-25',principal:9999,voided:true,kind:'debt'},
      {periodId:'2026-03-25',principal:7000,interest:100,renewal:50,kind:'pawn'},
    ],
    renewals:[{renewedOn:'2026-04-01',interestPaid:300},{renewedOn:'2025-04-01',interestPaid:999}],
    ledgers:[{date:'2026-01-05',amount:10000},{date:'2025-12-31',amount:999},{date:'2026-02-05',amount:-2000},{type:'opening',date:'2026-01-01',amount:100000}],
    funds:{bike:{estimates:[{date:'2026-01-01',amount:400000},{date:'2026-02-01',amount:450000}]}},
  });
  it('sums income and spending so the year equals the monthly reports',()=>{
    expect(report.income).toBe(310000);
    expect(report.totalSpending).toBe(60000);
    expect(report.consumption).toBe(60000);
    expect(report.fundSpending).toBe(0);
    expect(report.months.map(m=>m.income)).toEqual([150000,0,160000]);
    expect(report.months.reduce((s,m)=>s+Object.values(m.spending).reduce((a,v)=>a+v,0),0)).toBe(report.totalSpending);
  });
  it('includes fund growth, debt principal, pawn interest and goal estimate rises',()=>{
    expect(report.fundGrowth).toBe(8000);
    expect(report.debtPaid).toBe(12000);
    expect(report.pawnInterest).toBe(450); // 150 from a debt payment + 300 from a pawn renewal

    expect(report.estimateRise).toBe(50000);
    expect(report.estimateRows).toHaveLength(1);
  });
  it('separates fund contributions from consumption spending',()=>{
    const r=yearReport({year:'2026',periodIds:['2026-01-25'],sumsByPeriod:{'2026-01-25':{food:10000,savings:12000}},receipts:[],debtPays:[],ledgers:[],fundIds:['savings']});
    expect(r.totalSpending).toBe(22000);
    expect(r.fundSpending).toBe(12000);
    expect(r.consumption).toBe(10000);
  });
  it('does not invent a yearly summary when no periods exist',()=>{
    const empty=yearReport({year:'2024',periodIds:[],sumsByPeriod:{},receipts:[],debtPays:[],ledgers:[]});
    expect(empty.months).toEqual([]);
    expect(empty.income).toBe(0);
    expect(empty.totalSpending).toBe(0);
  });
});

describe('net worth and free cash (F-192, F-177)',()=>{
  const accounts=[{id:'a1',name:'Bank',balance:60000},{id:'a2',name:'Old',balance:5000,archived:true}];
  const funds={savings:{balance:50000},bike:{balance:5000,estimate:400000}};
  const debts=[
    {id:'d1',name:'Loan',total:100000,openingPaid:0,paid:20000,status:'open'},
    {id:'d2',name:'Bike lease',type:'lease',total:300000,paid:50000,status:'open',finance:20000,fees:1000},
    {id:'d3',name:'Closed',total:1,status:'closed'},
    {id:'d4',name:'No total',status:'open'},
  ];
  const pawns=[{id:'p1',item:'Gold',principal:30000,status:'active',reserve:5000},{id:'p2',principal:1,status:'redeemed'}];
  const nw=netWorth({accounts,funds,debts,pawns});
  it('counts tracked assets once and keeps fund allocations inside them',()=>{
    expect(nw.assets).toBe(60000);
    expect(nw.allocated).toBe(60000); // 50,000 + 5,000 funds + 5,000 pawn reserve
    expect(nw.fundAllocations.map(f=>f.name)).toContain('Savings');
    expect(nw.reserve).toBe(5000);
  });
  it('subtracts known debt and pawn principal, and labels the rest',()=>{
    expect(nw.liabilities).toBe(80000+250000+30000);
    expect(nw.net).toBe(60000-360000);
    expect(nw.unknownDebts).toBe(1);
    expect(nw.estimates.find(e=>e.label.includes('finance charges')).amount).toBe(21000);
    expect(nw.estimates.find(e=>e.label.includes('goal estimate')).amount).toBe(400000);
  });
  it('free cash also removes unpaid bills and Pending contributions',()=>{
    const rows=[
      {due:'2026-12-20',left:1000,state:'upcoming'},
      {due:'2026-12-21',left:2000,state:'skipped'},
      {due:'2026-12-22',left:0,state:'paid'},
    ];
    const cf=freeCash({accounts,funds,debts,pawns,rows,period:{end:'2026-12-24'},pendingContrib:4000});
    expect(unpaidBills(rows,{end:'2026-12-24'})).toHaveLength(1);
    expect(cf.free).toBe(60000-60000-1000-4000);
  });
});

describe('cash-flow forecast events (F-201)',()=>{
  const today='2026-12-10';
  const sources=[
    {id:'s1',name:'Salary',expected:150000,expectedDay:25},
    {id:'s2',name:'Rent',expected:50000,expectedDay:5},
    {id:'s3',name:'Old',expected:1,expectedDay:1,archived:true},
  ];
  const receipts=[{sourceId:'s1',periodId:'2026-11-25',date:'2026-11-25',amount:150000}];
  const bills=[{id:'b1',name:'Electricity',amount:5000,dueDay:15,start:'2026-01'}];
  const debts=[{id:'l1',name:'Bike lease',type:'lease',status:'open',instalments:0,term:2,firstDue:'2026-12-01',instalment:25000}];
  const pawns=[{status:'active',item:'Gold',renewalDate:'2026-12-20',principal:50000,rate:12,ratePeriod:'year',termStart:'2026-06-20'}];
  const events=forecastEvents({today,days:60,period:{id:'2026-11-25'},sources,receipts,billRows:[],debts,pawns});

  it('places expected income on the right day and skips a month already received',()=>{
    expect(events.find(e=>e.date==='2026-12-25'&&e.label.includes('Salary'))).toBeTruthy();
    expect(events.find(e=>e.date==='2027-01-25'&&e.label.includes('Salary'))).toBeTruthy();
    expect(events.find(e=>e.date==='2026-12-05')).toBeUndefined(); // already past on 10 December
    expect(events.find(e=>e.date==='2027-01-05'&&e.label.includes('Rent'))).toBeTruthy();
    expect(events.find(e=>e.label.includes('Old'))).toBeUndefined(); // archived source
  });
  it('moves an overdue lease instalment to today and keeps later instalments dated',()=>{
    const lease=events.filter(e=>e.label.includes('Lease'));
    expect(lease[0]).toMatchObject({date:'2026-12-10',amount:-25000});
    expect(lease[1]).toMatchObject({date:'2027-01-01',amount:-25000});
  });
  it('includes pawn renewal interest but not pawn principal',()=>{
    const pawn=events.find(e=>e.label.includes('Pawn'));
    expect(pawn.date).toBe('2026-12-20');
    expect(pawn.amount).toBeLessThan(0);
    expect(events.some(e=>e.amount===-50000)).toBe(false);
  });
  it('turns a bill into a negative event on its due date, or today when overdue',()=>{
    const rows=[
      {bill:{name:'Water'},due:'2026-12-18',left:3000,state:'upcoming'},
      {bill:{name:'Gas'},due:'2026-12-01',left:2000,state:'missed'},
      {bill:{name:'Paid'},due:'2026-12-12',left:0,state:'paid'},
    ];
    const e=forecastEvents({today,days:60,period:{id:'2026-11-25'},sources:[],receipts:[],billRows:rows,debts:[],pawns:[]});
    expect(e.find(x=>x.label==='Water')).toMatchObject({date:'2026-12-18',amount:-3000});
    expect(e.find(x=>x.label==='Gas (overdue)')).toMatchObject({date:'2026-12-10',amount:-2000});
    expect(e.some(x=>x.label==='Paid')).toBe(false);
  });
  it('runs the 60-day forecast and flags the first negative day',()=>{
    const rows=[{bill:{name:'Water'},due:'2026-12-18',left:30000,state:'upcoming'}];
    const f=cashFlowForecast({openingFreeCash:10000,today,days:60,period:{id:'2026-11-25'},sources:[],receipts:[],rows,debts:[],pawns:[]});
    expect(f.days).toHaveLength(60);
    expect(f.firstNegative).toBe('2026-12-18');
    expect(f.days.find(d=>d.date==='2026-12-18').balance).toBe(-20000);
  });
});
