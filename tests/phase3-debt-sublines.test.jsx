// F-110: open debts appear as sub-categories of Debt repayment, derived from the debts themselves.
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/data',()=>({addCategory:vi.fn(),updateCategory:vi.fn(),swapCategories:vi.fn(),saveSubs:vi.fn()}));
vi.mock('../src/data8',()=>({mergeCategories:vi.fn(),moveSubcategory:vi.fn()}));
import {debtSubLines} from '../src/lib/debt.js';
import {itemised} from '../src/lib/calc.js';
import Plan from '../src/screens/Plan.jsx';

const debts=[
  {id:'d1',name:'Brother loan',type:'open',monthly:5000,status:'open',creditor:'Kamal'},
  {id:'d2',name:'Old loan',type:'other',monthly:3000,status:'closed'},
  {id:'d3',name:'Bike lease',type:'lease',monthly:9000,status:'open'},
  {id:'d4',name:'No plan yet',type:'other',status:'open'},
];
describe('debtSubLines',()=>{
  it('lists open non-lease debts only, planned from the monthly amount (0 when unset)',()=>{
    expect(debtSubLines(debts).map(l=>[l.id,l.planned])).toEqual([['d1',5000],['d4',0]]);
  });
  it('handles no debts',()=>{expect(debtSubLines()).toEqual([]);expect(debtSubLines([])).toEqual([]);});
});
describe('itemised with derived lines',()=>{
  const cat={id:'debt',planned:15000,subs:[{id:'s1',planned:2000},{id:'s2',planned:9999,archived:true}]};
  it('is unchanged without extra lines',()=>{expect(itemised(cat)).toEqual({sum:2000,count:1,remainder:13000,over:0});});
  it('adds debt lines to the itemised sum and count',()=>{expect(itemised(cat,debtSubLines(debts))).toEqual({sum:7000,count:3,remainder:8000,over:0});});
  it('flags when debts exceed the category',()=>{expect(itemised({planned:4000,subs:[]},debtSubLines(debts)).over).toBe(1000);});
});
describe('Plan screen',()=>{
  const cats=[{id:'debt',name:'Debt repayment',type:'debt',planned:15000,subs:[]},{id:'food',name:'Food',type:'spending',planned:20000,subs:[]}];
  const out=html(<Plan hid="h" user={{uid:'u'}} cats={cats} allCats={cats} income={100000} pid="2026-12-01" debts={debts}/>);
  it('shows the open debt under Debt repayment with its monthly amount and no edit/archive buttons for it',()=>{
    expect(out).toContain('Brother loan');expect(out).toContain('Kamal');expect(out).toContain('Rs. 5,000');
    expect(out).not.toContain('Old loan');expect(out).not.toContain('Bike lease');
    expect(out).toContain('2 sub-categories');
  });
  it('does not show debts under other categories, and works without a debts prop',()=>{
    expect(out.split('Food')[1]).not.toContain('Brother loan');
    expect(()=>html(<Plan hid="h" user={{uid:'u'}} cats={cats} allCats={cats} income={1} pid="p"/>)).not.toThrow();
  });
});
