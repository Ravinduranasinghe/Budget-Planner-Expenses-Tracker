// Render smoke test for the Phase 4e Month close screen (server-side render, no browser).
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/firebase',()=>({db:{},auth:{},provider:{}}));
import {PeriodView} from '../src/screens/Period.jsx';

const p={id:'2026-12-01',label:'2026-12',start:'2026-12-01',end:'2026-12-31'};
const model={
  totals:{
    planned:52000,used:44000,spendingPlanned:40000,spendingUsed:32000,
    leftover:10000,overspend:2000,netLeftover:8000,
    leftovers:[{id:'food',name:'Food',leftover:10000}],
    overspent:[{id:'transport',name:'Transport',over:2000}],
  },
  income:{expected:150000,received:140000,late:[],shortSoFar:0},
  fundTotal:70000,accountTotal:60000,debtOutstanding:80000,
  checklist:[
    {id:'income',label:'Income recorded',state:'done',detail:'Received Rs. 140,000 of Rs. 150,000.'},
    {id:'bills',label:'Bills paid or carried forward',state:'warn',detail:'1 bill is still outstanding: Power Rs. 5,000. Unpaid bills stay outstanding; nothing is marked paid.',go:'bills'},
    {id:'leftovers',label:'Leftovers reviewed',state:'todo',detail:'Rs. 8,000 net leftover is ready to review.'},
  ],
  openSteps:2,doneSteps:1,
};
const base={p,period:{id:p.id,status:'open',plan:{}},model,status:'open',drift:null,recent:null,safeDays:[],reviewed:false,note:'',busy:false,err:''};

describe('month close screen',()=>{
  it('shows the status, totals and the checklist before close',()=>{
    const h=html(<PeriodView {...base}/>);
    expect(h).toContain('2026-12 month close');
    expect(h).toContain('Open');
    expect(h).toContain('Rs. 52,000');
    expect(h).toContain('Rs. 8,000');
    expect(h).toContain('Checklist before close');
    expect(h).toContain('Bills paid or carried forward');
    expect(h).toContain('Unpaid bills stay outstanding');
    expect(h).toContain('2 steps still need attention');
    expect(h).toContain('Close 2026-12');
  });
  it('requires the review checkbox before it enables close',()=>{
    expect(html(<PeriodView {...base}/>)).toContain('disabled');
    const checked=html(<PeriodView {...base} reviewed={true}/>);
    expect(checked).toContain('I reviewed the checklist and the totals');
    expect(checked).not.toMatch(/<button disabled[^>]*>Close 2026-12/);
  });
  it('offers reopen and the start-day change only after close',()=>{
    const h=html(<PeriodView {...base} period={{id:p.id,status:'closed',close:{netLeftover:8000},leftoverTransfers:[]}} status="closed" safeDays={[1,2,3]}/>);
    expect(h).toContain('Closed');
    expect(h).toContain('Reopen period');
    expect(h).toContain('Change budget start day');
    expect(h).toContain('Move leftovers to a fund');
    expect(h).toContain('Nothing moves automatically');
  });
  it('warns when entries changed after close',()=>{
    const drift={changed:true,changes:[{id:'food',name:'Food',usedDelta:5000,plannedDelta:0}]};
    const h=html(<PeriodView {...base} period={{id:p.id,status:'closed',close:{netLeftover:8000},leftoverTransfers:[]}} status="closed" drift={drift} safeDays={[]}/>);
    expect(h).toContain('Changed after close');
    expect(h).toContain('Mark restated');
  });
  it('prompts to start a period that has not begun',()=>{
    const h=html(<PeriodView {...base} period={null}/>);
    expect(h).toContain('has not started');
    expect(h).toContain('Start with last month');
  });
  it('offers the start-day change for the latest closed period before the next one starts',()=>{
    const recent=[{id:'old',label:'2026-12',start:'2026-12-01',end:'2026-12-31',status:'closed',close:{used:44000,netLeftover:8000}}];
    const h=html(<PeriodView {...base} p={{id:'2027-01-01',label:'2027-01',start:'2027-01-01',end:'2027-01-31'}} period={null} recent={recent} today="2027-01-05" lastPeriod="old"/>);
    expect(h).toContain('2027-01 has not started');
    expect(h).toContain('Start day');
    expect(h).toContain('Reopen');
  });
});
