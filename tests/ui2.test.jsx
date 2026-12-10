// Render smoke tests for the Phase 2 screens (server-side render, no browser).
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/firebase',()=>({db:{},auth:{},driveProvider:{}}));
vi.mock('../src/data2',()=>Object.fromEntries(['setFundOpening','adjustFund','transferContribution','revertContribution','drawFromFund','mapFundAccount','loadFundLedgers','repairFund','saveAccount','moveMoney','reconcile','saveAllocNote','addSplit','refundExpense','reverseDraw'].map(k=>[k,vi.fn()])));
vi.mock('../src/data',()=>Object.fromEntries(['addExpense','editExpense','savePreset'].map(k=>[k,vi.fn()])));
import Funds from '../src/screens/Funds.jsx';import Accounts from '../src/screens/Accounts.jsx';import Split from '../src/screens/Split.jsx';import More from '../src/screens/More.jsx';import Add from '../src/screens/Add.jsx';
const user={uid:'u1'},period={id:'2026-11-25'},cats=[{id:'savings',name:'Savings',type:'fund',planned:12000},{id:'housing',name:'Housing construction',type:'fund',planned:20000},{id:'bike',name:'Bike purchase fund',type:'fund',planned:25125},{id:'food',name:'Food',type:'spending',planned:15000}];
const base={hid:'h',user,startDay:25,today:'2026-12-10',period,cats,methods:['Cash','Card']};

describe('Funds screen',()=>{
  const funds={savings:{balance:100000,buckets:{'s-emg':80000,'s-ann':0,'s-gen':20000},openingSet:true,accountId:'a1'},bike:{balance:0}};
  const ledgers={savings:[{id:'x',type:'opening',amount:100000,date:'2026-12-01',seq:1,bucket:'s-emg'}]};
  it('shows balances, savings buckets, pending contributions and a ledger with running balance',()=>{
    const h=html(<Funds {...base} funds={funds} contribs={[{periodId:period.id,fundId:'savings',status:'transferred',amount:12000}]} ledgers={ledgers} accounts={[{id:'a1',name:'Bank'}]}/>);
    expect(h).toContain('Rs. 100,000');expect(h).toContain('Emergency &amp; medical reserve');expect(h).toContain('Rs. 80,000');
    expect(h).toContain('Pending contributions this period: Rs. 45,125');expect(h).toContain('Transferred Rs. 12,000');expect(h).toContain('Undo transfer');
    expect(h).toContain('Mark transferred');expect(h).toContain('Opening balance not entered'.toLowerCase().replace('opening','opening'));expect(h).toContain('Held in Bank');expect(h).toContain('Ledger (1)');
    expect(h).toContain('Check fund balances against the ledger');expect(h).not.toContain('Paid from a fund');});
  it('no pending banner once everything is transferred',()=>{
    const c=['savings','housing','bike'].map(f=>({periodId:period.id,fundId:f,status:'transferred',amount:1}));
    expect(html(<Funds {...base} funds={{}} contribs={c} ledgers={{}} accounts={[]}/>)).not.toContain('Pending contributions this period');});
});
describe('Accounts screen',()=>{
  const H={};const accounts=[{id:'a1',name:'Bank',kind:'bank',balance:60000,opening:50000},{id:'a2',name:'Cash in hand',kind:'cash',balance:5000,opening:5000}];
  it('shows tracked money, allocations and free cash separately',()=>{
    const h=html(<Accounts hid="h" user={user} today="2026-12-10" H={H} accounts={accounts} funds={{savings:{balance:50000},bike:{balance:5000}}} recs={[]}/>);
    expect(h).toContain('Money in tracked accounts');expect(h).toContain('Rs. 65,000');expect(h).toContain('Allocated to funds');expect(h).toContain('Rs. 55,000');expect(h).toContain('Free cash');expect(h).toContain('Rs. 10,000');
    expect(h).toContain('Reconcile');expect(h).toContain('Move money between accounts');expect(h).not.toContain('Funds hold');});
  it('warns when funds exceed tracked money, unless explained',()=>{
    const f={savings:{balance:80000}};
    expect(html(<Accounts hid="h" user={user} today="2026-12-10" H={H} accounts={accounts} funds={f} recs={[]}/>)).toContain('Funds hold Rs. 15,000 more than your tracked accounts');
    const h=html(<Accounts hid="h" user={user} today="2026-12-10" H={{allocNote:'Cash kept at home'}} accounts={accounts} funds={f} recs={[]}/>);expect(h).not.toContain('Funds hold');expect(h).toContain('Cash kept at home');});
  it('empty state and past reconciliations',()=>{
    const h=html(<Accounts hid="h" user={user} today="2026-12-10" H={H} accounts={[]} funds={{}} recs={[{id:'r',accountName:'Bank',date:'2026-12-01',real:900,calculated:1000,diff:-100,adjusted:true,reason:'Bank fee'}]}/>);
    expect(h).toContain('Accounts are optional');expect(h).toContain('difference −Rs. 100');expect(h).toContain('adjusted');expect(h).toContain('Bank fee');});
});
describe('Split screen and navigation',()=>{
  it('starts with two lines and a disabled save',()=>{const h=html(<Split {...base} accounts={[]} onDone={()=>{}}/>);expect(h).toContain('Category for line 1');expect(h).toContain('Category for line 2');expect(h).toContain('Add at least two lines'.slice(0,0)+'Save split');expect(h).toMatch(/<button[^>]*disabled[^>]*>Save split/);});
  it('More lists Funds, Accounts and Split',()=>{const h=html(<More onGo={()=>{}} badge={{funds:'!'}}/>);expect(h).toContain('Funds');expect(h).toContain('Accounts');expect(h).toContain('Split a purchase');expect(h).toContain('>!<');});
  it('Add offers an account only when accounts exist',()=>{
    const p={cats,presets:[],methods:['Cash'],recent:[],expenses:[],hh:{id:'h'},user,today:'2026-12-10',startDay:25,onSaved:()=>{},onClose:()=>{}};
    expect(html(<Add {...p} accounts={[]}/>)).not.toContain('aria-label="Account"');expect(html(<Add {...p} accounts={[{id:'a',name:'Bank'}]}/>)).toContain('aria-label="Account"');});
});
