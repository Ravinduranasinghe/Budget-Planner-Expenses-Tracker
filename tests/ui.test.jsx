// Render smoke tests (server-side render, no browser): catches crashes and missing props in the new screens.
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/data',()=>({addCategory:vi.fn(),updateCategory:vi.fn(),swapCategories:vi.fn(),saveSubs:vi.fn(),recordOpening:vi.fn(),skipSetup:vi.fn(),setStartDay:vi.fn(),hasExpenses:vi.fn(()=>Promise.resolve(false)),revokeDevice:vi.fn(),saveMethods:vi.fn(),loadLedger:vi.fn(),applyRebuild:vi.fn(),addExpense:vi.fn(),editExpense:vi.fn(),savePreset:vi.fn()}));
vi.mock('../src/data8',()=>({mergeCategories:vi.fn(),moveSubcategory:vi.fn()}));
import {SEED} from '../src/lib/seed.js';
import Add from '../src/screens/Add.jsx';import Filters,{EMPTY} from '../src/screens/Filters.jsx';import Plan from '../src/screens/Plan.jsx';import Inbox from '../src/screens/Inbox.jsx';import Opening from '../src/screens/Opening.jsx';import Settings from '../src/screens/Settings.jsx';import Lock from '../src/screens/Lock.jsx';
const cats=SEED.map((c,i)=>({...c,order:i,archived:false})),user={uid:'u1',email:'a@b.c'};
describe('screens render',()=>{
  it('Plan shows totals, itemised line and no warning at the seed',()=>{const h=html(<Plan hid="h" user={user} cats={cats} allCats={cats} income={152000} pid="2026-12-01"/>);
    expect(h).toContain('Rs. 152,000');expect(h).toContain('Itemised Rs. 9,000');expect(h).not.toContain('exceeds income');expect(h).toContain('+ Add category');});
  it('Plan warns when over income and when subs exceed parent',()=>{
    const c2=cats.map(c=>c.id==='transport'?{...c,subs:[...c.subs,{id:'x',name:'Extra',planned:2000}]}:c);
    const h=html(<Plan hid="h" user={user} cats={c2} allCats={c2} income={150000} pid="p"/>);
    expect(h).toContain('Allocated exceeds income by Rs. 2,000');expect(h).toContain('Raise Transport to Rs. 11,000');});
  it('Plan lists archived categories separately',()=>{const c2=cats.map(c=>c.id==='bike'?{...c,archived:true}:c);const h=html(<Plan hid="h" user={user} cats={c2.filter(c=>!c.archived)} allCats={c2} income={152000} pid="p"/>);expect(h).toContain('Archived');expect(h).toContain('Restore');});
  it('Inbox renders empty and with notes',()=>{expect(html(<Inbox notes={[]} prefs={{}} onPrefs={()=>{}} onSeen={()=>{}}/>)).toContain('Nothing needs your attention');
    expect(html(<Inbox notes={[{id:'1',title:'Food at 80%',level:'warn',kind:'alert'}]} prefs={{warn:false}} onPrefs={()=>{}} onSeen={()=>{}}/>)).toContain('Food at 80%');});
  it('Opening lists every active category with a total',()=>{const h=html(<Opening hid="h" user={user} cats={cats} p={{label:'2026-12',start:'2026-12-01',end:'2026-12-31'}} today="2026-12-09" onClose={()=>{}}/>);expect(h).toContain('Already spent on Transport');expect(h).toContain('not income');});
  it('Settings renders devices and marks this phone',()=>{globalThis.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
    const h=html(<Settings hid="h" user={user} H={{startDay:25}} methods={['Cash','Card']} p={{label:'2026-12',id:'2026-12-01'}} catName={x=>x} devices={[{id:'d1',name:'Android · Chrome'},{id:'d2',name:'iPhone · Safari'},{id:'d3',name:'Old',revoked:true}]} dev={{id:'d1'}} onSignOut={()=>{}}/>);
    expect(h).toContain('this phone');expect(h).toContain('iPhone · Safari');expect(h).not.toContain('Old');expect(h).toContain('Starts on day 25');});
  it('Lock renders',()=>{globalThis.localStorage={getItem:()=>null,setItem(){},removeItem(){}};expect(html(<Lock onUnlock={()=>{}} onForgot={()=>{}}/>)).toContain('locked');});
  it('Settings shows payment methods and the data check',()=>{globalThis.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
    const h=html(<Settings hid="h" user={user} H={{}} methods={['Cash','Card']} p={{label:'2026-12',id:'x'}} catName={x=>x} devices={[]} dev={{id:'d'}} onSignOut={()=>{}}/>);expect(h).toContain('Payment methods');expect(h).toContain('Run check');expect(h).toContain('Cash');});
  it('Add shows the keypad, recent categories and presets',()=>{
    const h=html(<Add cats={cats} presets={[{id:'p',name:'Bus fare',amount:50,categoryId:'transport',method:'Cash'}]} methods={['Cash','Card']} recent={['food','transport']} expenses={[]} hh={{id:'h'}} user={user} today="2026-12-09" startDay={1} onSaved={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('aria-label="Backspace"');expect(h).toContain('>00<');expect(h).toContain('Recent');expect(h).toContain('Bus fare');expect(h).toContain('Rs. 0');});
  it('Add in edit mode warns and disables Save when the entry changed elsewhere',()=>{
    const x={id:'e',amount:100,categoryId:'food',date:'2026-12-09',method:'Cash',note:''};
    const h=html(<Add cats={cats} presets={[]} methods={['Cash']} recent={[]} expenses={[]} hh={{id:'h'}} user={user} today="2026-12-09" startDay={1} edit={x} changed onSaved={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('changed on the other phone');expect(h).toMatch(/<button class="savebar" disabled/);});
  it('Filters render collapsed with no filter and show the count when active',()=>{
    const p={cats,methods:['Cash'],users:{u1:'Me'},setF:()=>{}};
    expect(html(<Filters f={EMPTY} shown={3} total={3} {...p}/>)).not.toContain(' of ');
    expect(html(<Filters f={{...EMPTY,cat:'food'}} shown={1} total={3} {...p}/>)).toContain('1 of 3');});
});
