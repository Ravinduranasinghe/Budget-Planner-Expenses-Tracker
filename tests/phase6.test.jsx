// Phase 6: quick entry, CSV import, run-out reminders, sharing and privacy.
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/firebase',()=>({db:{},auth:{},provider:{}}));
import {parseQuickEntry} from '../src/phase6/entry.js';
import {readImport,planImport,unknownCategories,toDate} from '../src/phase6/csv.js';
import {shareText,dueItems} from '../src/phase6/shopping.js';
import {csvFiles} from '../src/lib/backup.js';
import DigestCard from '../src/screens/Digest.jsx';
import Import from '../src/screens/Import.jsx';
import {moneyFor} from '../src/lib/privacy.js';

const cats=[{id:'transport',name:'Transport',subs:[{id:'t-reg',name:'Regular public transport'}]},{id:'food',name:'Food (eating out & snacks)',subs:[]},{id:'misc',name:'Miscellaneous',subs:[]}];
describe('quick entry (F-38)',()=>{
  it('reads "500 bus fare"',()=>{expect(parseQuickEntry('500 bus fare',cats)).toEqual({amount:500,note:'bus fare',categoryId:'transport',subId:''});});
  it('handles rupee wording and thousands',()=>{
    expect(parseQuickEntry('Rs. 1,250 for lunch',cats)).toMatchObject({amount:1250,note:'lunch',categoryId:'food'});
    expect(parseQuickEntry('lunch 450 rupees',cats)).toMatchObject({amount:450,note:'lunch'});
  });
  it('prefers what you chose before and leaves unknowns blank',()=>{
    expect(parseQuickEntry('300 bus fare',cats,[{note:'Bus fare',categoryId:'misc'}]).categoryId).toBe('misc');
    expect(parseQuickEntry('something odd',cats)).toMatchObject({amount:null,categoryId:''});
  });
});
describe('CSV import (F-95)',()=>{
  const text='date,amount,category,note\n2026-11-02,500,Transport,"bus, return"\n02/11/2026,500,Transport,"bus, return"\n2026-11-03,x,Transport,\n2026-11-04,900,Eating,\n';
  const r=readImport(text,{today:'2026-12-11'});
  it('reads rows, both date styles and quoted commas, and reports bad ones',()=>{
    expect(r.rows).toHaveLength(3);expect(r.bad).toEqual([{line:4,why:'amount must be above 0'}]);expect(r.rows[0].note).toBe('bus, return');expect(toDate('31/02/2026')).toBeNull();
  });
  it('gives identical rows separate stable ids and never adds one twice',()=>{
    const ids=r.rows.map(x=>x.id);expect(new Set(ids).size).toBe(3);expect(readImport(text,{today:'2026-12-11'}).rows.map(x=>x.id)).toEqual(ids);
    expect(planImport(r.rows,{cats,existing:new Set(ids)}).ready).toHaveLength(0);
  });
  it('asks for unknown categories and leaves them out until matched',()=>{
    expect(unknownCategories(r.rows,cats)).toEqual(['Eating']);
    expect(planImport(r.rows,{cats})).toMatchObject({unmapped:1,total:1000});
    expect(planImport(r.rows,{cats,map:{Eating:'food'}}).total).toBe(1900);
  });
  it('reads the app\'s own export and skips deleted and already stored entries',()=>{
    const out=csvFiles({categories:cats,expenses:[{id:'a',date:'2026-12-01',amount:100,categoryId:'transport',subId:'t-reg',method:'Cash',note:'=x'},{id:'b',date:'2026-12-02',amount:200,categoryId:'food',deleted:true}]})['expenses.csv'];
    const x=readImport(out,{today:'2026-12-11'});
    expect(x.skipped).toBe(1);expect(x.rows[0]).toMatchObject({note:'=x',sourceId:'a'});
    expect(planImport(x.rows,{cats,existing:new Set(['a'])}).already).toBe(1);
    expect(planImport(x.rows,{cats}).ready[0]).toMatchObject({categoryId:'transport',subId:'t-reg'});
  });
  it('rejects a file without the needed columns and shows a preview otherwise',()=>{
    expect(readImport('a,b\n1,2').error).toContain('date');
    const h=html(<Import hid="h" user={{}} startDay={1} today="2026-12-11" period={{id:'2026-12-01',start:'2026-12-01'}} cats={cats} methods={['Cash']} initial={{...r,existing:new Set()}}/>);
    expect(h).toContain('Import 2 expenses');expect(h).toContain('Categories to match');
  });
});
describe('shopping and privacy (F-207, F-208)',()=>{
  const tpl=[{id:'g',name:'Gas',every:30,priceLog:[{date:'2026-11-01',price:1}]},{id:'t',name:'Tea',every:60,priceLog:[{date:'2026-11-01',price:1}]},{id:'n',name:'New',every:5}];
  it('suggests only items that are due and not already waiting',()=>{
    expect(dueItems(tpl,'2026-12-11').map(d=>d.t.name)).toEqual(['Gas']);
    expect(dueItems(tpl,'2026-12-11',[{name:'gas'}])).toEqual([]);
  });
  it('shares only unticked items',()=>{expect(shareText('Pharmacy',[{name:'Soap',qty:2},{name:'Done',done:true}])).toBe('Pharmacy (1 to buy)\n- Soap 2');});
  it('masks amounts in the weekly digest while hidden',()=>{
    const h=html(<DigestCard digest={{spent:12345,remaining:6789,due:[]}} money={moneyFor(true)}/>);
    expect(h).not.toContain('12,345');expect(h).toContain('•••');
  });
});
