// Render smoke tests for the Phase 1b screens (server-side render, no browser).
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/firebase',()=>({db:{},auth:{},driveProvider:{}}));
vi.mock('../src/data',()=>Object.fromEntries(['saveIncomeSource','markReceived','unmarkReceived','addOneOff','createMonthList','saveItem','removeItem','saveTemplateItem','removeTemplateItem','tickItem','untickItem','loadExpense','savePawn','renewPawn','redeemPawn','collectAll','recordBackup','restoreHousehold','setActiveHousehold'].map(k=>[k,vi.fn()])));
import {incomeSummary} from '../src/lib/income.js';import {periodFor} from '../src/lib/period.js';import {dueSoon} from '../src/lib/pawn.js';import {buildNotes,unreadCount} from '../src/lib/notify.js';import {status} from '../src/lib/calc.js';import {fmt} from '../src/lib/money.js';
import Income from '../src/screens/Income.jsx';import Shop from '../src/screens/Shop.jsx';import Pawn from '../src/screens/Pawn.jsx';import Backup from '../src/screens/Backup.jsx';import More from '../src/screens/More.jsx';
const user={uid:'u1'},p=periodFor('2026-12-09',25),today='2026-12-09',methods=['Cash','Card'];

describe('Income screen',()=>{
  const sources=[{id:'a',name:'Salary',receiver:'Me',expected:100000,expectedDay:25},{id:'b',name:'Side',receiver:'Me',expected:52000,expectedDay:5}];
  it('shows expected, received, late source and shortfall',()=>{
    const S=incomeSummary({sources,receipts:[{id:'r',periodId:p.id,sourceId:'a',amount:100000,date:'2026-11-25'}],period:p,today,fallback:0,planned:152000});
    const h=html(<Income hid="h" user={user} period={p} summary={S} users={{u1:'Me'}} today={today}/>);
    expect(h).toContain('Rs. 152,000');expect(h).toContain('Received');expect(h).toContain('Late');expect(h).toContain('Short by Rs. 52,000');expect(h).toContain('Undo received');expect(h).toContain('Mark received');});
  it('empty state invites adding sources',()=>{const S=incomeSummary({sources:[],receipts:[],period:p,today,fallback:152000,planned:152000});expect(html(<Income hid="h" user={user} period={p} summary={S} users={{}} today={today}/>)).toContain('No income sources yet');});
});
describe('Shop screen',()=>{
  const cats=[{id:'essentials',name:'Monthly essentials',planned:36000},{id:'food',name:'Food',planned:15000}],tpl=[{id:'t1',name:'Rice',price:250}];
  const base={hid:'h',user,startDay:25,today,period:p,template:tpl,expMap:{},sums:{essentials:1000},cats,methods};
  it('offers to create the month list from the template when none exists',()=>{const h=html(<Shop {...base} list={null} items={[]}/>);expect(h).toContain('Create this month&#x27;s list');expect(h).toContain('All 1 item');});
  it('shows remaining budget, running total and derives unticked when the linked expense was deleted',()=>{
    const items=[{id:'t-t1',name:'Rice',qty:5,unit:'kg',planned:250,done:true,actual:1300,tag:'essentials'},{id:'i2',name:'Biscuits',planned:100,done:true,actual:90,tag:'food'},{id:'i3',name:'Soap',planned:200,done:false,tag:'essentials'}];
    const expMap={'shop-i2':{id:'shop-i2',deleted:true,amount:90}};
    const h=html(<Shop {...base} list={{id:'ess-x'}} items={items} expMap={expMap}/>);
    expect(h).toContain('Essentials left');expect(h).toContain('Rs. 35,000');expect(h).toContain('Ticked so far (1 of 3)');expect(h).toContain('Rs. 1,300');expect(h).toContain('aria-label="Tick Biscuits"');expect(h).toContain('aria-label="Untick Rice"');});
});
describe('Pawn screen',()=>{
  const pawn={id:'p1',shop:'City Pawn',ticket:'T-9',item:'Gold chain',principal:100000,rate:2,ratePeriod:'month',pawnDate:'2026-01-10',termStart:'2026-01-10',renewalDate:'2026-12-20',termMonths:12,status:'active'};
  it('shows status, principal, estimates and the calendar export',()=>{const h=html(<Pawn hid="h" user={user} startDay={25} today={today} pawns={[pawn]} methods={methods}/>);
    expect(h).toContain('11 days left');expect(h).toContain('Rs. 100,000');expect(h).toContain('2026-12-20');expect(h).toContain('Renew');expect(h).toContain('Download calendar file');expect(h).toContain('Redeem');});
  it('overdue is labelled',()=>{expect(html(<Pawn hid="h" user={user} startDay={25} today="2026-12-22" pawns={[pawn]} methods={methods}/>)).toContain('Overdue by 2 days');});
  it('redeemed loans move to a closed list',()=>{const h=html(<Pawn hid="h" user={user} startDay={25} today={today} pawns={[{...pawn,status:'redeemed',redeemedOn:'2026-12-01'}]} methods={methods}/>);expect(h).toContain('Redeemed (1)');expect(h).toContain('No active pawn loans');});
});
describe('Backup and More screens',()=>{
  it('warns when there is no verified backup and offers all three actions',()=>{const h=html(<Backup hid="h" user={user} H={{}} households={[]} onSwitched={()=>{}}/>);
    expect(h).toContain('No verified backup yet');expect(h).toContain('Back up now');expect(h).toContain('Choose a backup from Drive');expect(h).toContain('Download export');});
  it('shows the last verified time and a failure reason',()=>{const h=html(<Backup hid="h" user={user} H={{lastVerifiedBackup:Date.now()-36e5,lastBackupError:{at:Date.now(),reason:'Checksum does not match'}}} households={[]} onSwitched={()=>{}}/>);
    expect(h).not.toContain('older than 24 hours');expect(h).toContain('Checksum does not match');});
  it('lists households to switch between',()=>{const h=html(<Backup hid="h1" user={user} H={{}} households={[{id:'h1',name:'Ours'},{id:'h2',name:'Restored',restoredFrom:'x'}]} onSwitched={()=>{}}/>);expect(h).toContain('Households on this account');expect(h).toContain('Switch');expect(h).toContain('restored');});
  it('More lists every destination',()=>{const h=html(<More onGo={()=>{}} badge={{pawn:2}}/>);for(const t of ['Pawn loans','Plan','Adjustment history','Backup and export','Settings'])expect(h).toContain(t);});
});
describe('notifications for 1b',()=>{
  const base={cats:[],sums:{},planned:0,income:0,log:[],me:'u1',names:{},prefs:{},setup:{},pending:false,fmt,status,now:1e12};
  it('pawn reminders ignore preferences; overdue is urgent',()=>{
    const pawns=dueSoon([{id:'a',item:'Chain',shop:'S',renewalDate:'2026-12-12',status:'active'},{id:'b',item:'Ring',shop:'S',renewalDate:'2026-12-01',status:'active'}],today);
    const n=buildNotes({...base,prefs:{warn:false,over:false,partner:false,allocation:false,income:false},pawns,lastVerifiedBackup:1e12-1000}).filter(x=>x.id.startsWith('pawn-'));
    expect(n.map(x=>[x.id,x.level])).toEqual([['pawn-b','over'],['pawn-a','warn']]);expect(n[1].title).toBe('Pawn renewal in 3 days: Chain');});
  it('backup failure and staleness warn both users',()=>{
    expect(buildNotes({...base}).map(x=>x.id)).toContain('bk-old');
    expect(buildNotes({...base,lastVerifiedBackup:1e12-1000}).map(x=>x.id)).not.toContain('bk-old');
    expect(buildNotes({...base,lastVerifiedBackup:1e12-25*36e5}).map(x=>x.id)).toContain('bk-old');
    expect(buildNotes({...base,lastVerifiedBackup:1e12,backupError:{reason:'x'}}).map(x=>x.id)).toContain('bk-err');});
  it('late income can be switched off',()=>{const late=[{s:{id:'a',name:'Salary',expected:100000},due:'2026-12-05'}];
    expect(buildNotes({...base,lastVerifiedBackup:1e12,late}).map(x=>x.id)).toContain('inc-a');expect(buildNotes({...base,lastVerifiedBackup:1e12,late,prefs:{income:false}}).map(x=>x.id)).not.toContain('inc-a');expect(unreadCount(buildNotes({...base,late}))).toBeGreaterThan(0);});
});
