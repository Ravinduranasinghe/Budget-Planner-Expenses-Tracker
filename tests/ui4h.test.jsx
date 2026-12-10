// Render smoke test for the Phase 4h export buttons on Reports (server-side render, no browser).
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/firebase',()=>({db:{},auth:{},provider:{}}));
vi.mock('../src/data4',()=>({loadReportData:vi.fn()}));
import {ReportView} from '../src/screens/Reports.jsx';

const currentId='2026-12-25';
const cats=[
  {id:'food',name:'Food',type:'spending',planned:30000},
  {id:'savings',name:'Savings',type:'fund',planned:12000},
];
const data={
  periods:[{id:currentId}],
  sumsByPeriod:{[currentId]:{food:12000,savings:12000}},
  receipts:[{periodId:currentId,date:'2026-12-25',label:'Salary',amount:152000,byName:'Me'}],
  debtPays:[],renewals:[],ledgers:[],
};
const base={
  startDay:25,today:'2026-12-30',
  period:{id:currentId,start:'2026-12-25',end:'2027-01-24',label:'2026-12'},
  cats,allCats:cats,funds:{},accounts:[],debts:[],pawns:[],
  bills:[{id:'b1',name:'Power',amount:3000,dueDay:5,start:'2026-01'}],billMonths:{},
  sources:[],data,year:'2026',setYear:()=>{},pendingContrib:12000,
};

describe('reports export (F-94)',()=>{
  it('offers a CSV and a PDF export for the open period',()=>{
    const h=html(<ReportView {...base}/>);
    expect(h).toContain('Export CSV');
    expect(h).toContain('Export PDF');
    expect(h).toContain('Export this period');
    expect(h).toContain('report as CSV or PDF');
    expect(h).toContain('nothing is changed or uploaded');
  });
});
