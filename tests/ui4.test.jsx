// Render smoke test for the Phase 4b Reports screen (server-side render, no browser).
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/firebase',()=>({db:{},auth:{},provider:{}}));
vi.mock('../src/data4',()=>({loadReportData:vi.fn()}));
import {ReportView} from '../src/screens/Reports.jsx';

const currentId='2026-12-25';
const cats=[
  {id:'food',name:'Food',type:'spending',planned:30000},
  {id:'fuel',name:'Transport fuel',type:'spending',planned:10000},
  {id:'savings',name:'Savings',type:'fund',planned:12000},
];
const data={
  periods:[{id:'2026-12-25'},{id:'2026-11-25'},{id:'2026-01-25'}],
  sumsByPeriod:{
    '2026-12-25':{food:30000,fuel:5000},
    '2026-11-25':{food:25000},
    '2026-10-25':{food:26000},
    '2026-09-25':{food:24000},
    '2025-12-25':{food:20000},
    '2026-01-25':{food:10000},
    '2026-03-25':{food:30000},
  },
  receipts:[{periodId:'2026-01-25',date:'2026-01-25',amount:150000}],
  debtPays:[{periodId:'2026-03-25',principal:7000,interest:100,renewal:50,kind:'pawn'}],
  ledgers:[{date:'2026-02-01',amount:10000}],
};
const base={
  startDay:25,today:'2026-12-10',
  period:{id:currentId,start:'2026-12-25',end:'2027-01-24',label:'2026-12'},
  cats,allCats:cats,
  funds:{savings:{balance:50000},bike:{balance:5000,estimate:400000}},
  accounts:[{id:'a1',name:'Bank',balance:60000}],
  debts:[
    {id:'d1',name:'Loan',total:100000,paid:20000,status:'open'},
    {id:'l1',name:'Bike lease',type:'lease',status:'open',total:300000,paid:50000,finance:20000,fees:1000,instalments:0,term:2,firstDue:'2026-12-01',instalment:25000},
  ],
  pawns:[{id:'p1',item:'Gold',principal:30000,status:'active',reserve:5000,renewalDate:'2026-12-20',rate:12,ratePeriod:'year',termStart:'2026-06-20'}],
  bills:[{id:'b1',name:'Electricity',amount:5000,dueDay:15,start:'2026-01'}],
  billMonths:{},
  sources:[{id:'s1',name:'Salary',expected:150000,expectedDay:25}],
  data,year:'2026',setYear:()=>{},pendingContrib:12000,
};

describe('Reports screen',()=>{
  const h=html(<ReportView {...base}/>);
  it('shows the monthly comparison and percentage changes',()=>{
    expect(h).toContain('Monthly comparison');
    expect(h).toContain('All categories');
    expect(h).toContain('Rs. 35,000');
    expect(h).toContain('+Rs. 5,000 (+20%)');
    expect(h).toContain('Same period last year');
    expect(h).toContain('Spending trend');
    expect(h).toContain('Food');
  });
  it('shows the yearly summary, net worth and the 60-day forecast',()=>{
    expect(h).toContain('Yearly summary');
    expect(h).toContain('Income received');
    expect(h).toContain('Fund growth (ledger)');
    expect(h).toContain('Debt and pawn principal paid');
    expect(h).toContain('Pawn interest paid');
    expect(h).toContain('Net worth');
    expect(h).toContain('Fund allocations (inside assets, not added again)');
    expect(h).toContain('Next 60 days');
    expect(h).toContain('First negative day');
    expect(h).toContain('All 60 days');
    expect(h).toContain('Projected free cash turns negative');
    expect(h).toContain('Expected income is placed on each source');
  });
  it('puts forecast events on the page',()=>{
    expect(h).toContain('Income: Salary');
    expect(h).toContain('Bike lease');
    expect(h).toContain('Electricity');
    expect(h).toContain('Pawn renewal interest: Gold');
  });
});
