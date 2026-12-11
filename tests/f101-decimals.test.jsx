// F-101: whole rupees, optional cents. Cents are allowed on plain expenses, income and shopping;
// account, fund, debt, bill and pawn amounts stay whole rupees.
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/data',()=>({addExpense:vi.fn(),editExpense:vi.fn(),savePreset:vi.fn()}));
import {round2,hasCents,fmt,cleanAmount,keypadPress} from '../src/lib/money.js';
import {rebuild,diffSummaries} from '../src/lib/calc.js';
import {parseAmount} from '../src/phase6/entry.js';
import {readImport} from '../src/phase6/csv.js';
import {listTotals,pastTicks} from '../src/lib/shop.js';
import {SEED} from '../src/lib/seed.js';
import Add from '../src/screens/Add.jsx';

const typed=keys=>keys.reduce((a,k)=>keypadPress(a,k),'');
const user={uid:'u1',email:'a@b.c'};
const addProps={cats:SEED,presets:[],methods:['Cash'],recent:[],expenses:[],hh:{id:'h'},user,today:'2026-12-11',startDay:1};

describe('F-101 round2',()=>{
  it('rounds the way people count money',()=>{
    expect(round2(1.005)).toBe(1.01);expect(round2(2.675)).toBe(2.68);expect(round2(-2.675)).toBe(-2.68);
    expect(round2(0.1+0.2)).toBe(0.3);expect(round2(1234)).toBe(1234);expect(round2('12.345')).toBe(12.35);
  });
  it('never returns NaN or -0',()=>{
    expect(round2(NaN)).toBe(0);expect(round2(undefined)).toBe(0);expect(round2('x')).toBe(0);
    expect(Object.is(round2(-0.001),0)).toBe(true);expect(Object.is(round2(-0),0)).toBe(true);
  });
  it('handles very small and very large numbers without breaking',()=>{
    expect(round2(1e-9)).toBe(0);expect(round2(5e21)).toBe(5e21);expect(round2(123456789.126)).toBe(123456789.13);
  });
  it('hasCents is true only when cents remain after rounding',()=>{
    expect(hasCents(12)).toBe(false);expect(hasCents(12.5)).toBe(true);expect(hasCents(12.001)).toBe(false);expect(hasCents(0.1+0.2)).toBe(true);
  });
});

describe('F-101 fmt',()=>{
  it('keeps whole rupees exactly as before',()=>{
    expect(fmt(0)).toBe('Rs. 0');expect(fmt(1234)).toBe('Rs. 1,234');expect(fmt(152000)).toBe('Rs. 152,000');expect(fmt(-500)).toBe('Rs. -500');
  });
  it('shows two decimals only when there are cents',()=>{
    expect(fmt(1234.5)).toBe('Rs. 1,234.50');expect(fmt(1234.567)).toBe('Rs. 1,234.57');expect(fmt(0.1+0.2)).toBe('Rs. 0.30');expect(fmt(-12.5)).toBe('Rs. -12.50');
  });
  it('shows a value that rounds to a whole rupee as whole, and never shows -0',()=>{
    expect(fmt(99.999)).toBe('Rs. 100');expect(fmt(-0.004)).toBe('Rs. 0');expect(fmt(NaN)).toBe('Rs. 0');
  });
});

describe('F-101 typing amounts',()=>{
  it('keypad still builds whole amounts, with 00 and backspace',()=>{
    expect(typed(['1','2','0'])).toBe('120');expect(typed(['5','00'])).toBe('500');expect(typed(['0','0','7'])).toBe('7');expect(typed(['1','2','⌫'])).toBe('1');
  });
  it('keypad accepts one point and at most two decimals',()=>{
    expect(typed(['1','2','.','5'])).toBe('12.5');expect(typed(['1','2','.','5','0'])).toBe('12.50');
    expect(typed(['1','2','.','5','0','9'])).toBe('12.50');expect(typed(['1','.','2','.','3'])).toBe('1.23');
    expect(typed(['.','5'])).toBe('0.5');expect(typed(['.'])).toBe('0.');expect(typed(['0','.','0','5'])).toBe('0.05');
  });
  it('00 after a point adds two zeros only if there is room',()=>{
    expect(typed(['5','.','00'])).toBe('5.00');expect(typed(['5','.','1','00'])).toBe('5.1');
  });
  it('backspace can remove the point and the decimals',()=>{
    expect(typed(['1','.','5','⌫'])).toBe('1.');expect(typed(['1','.','5','⌫','⌫'])).toBe('1');
  });
  it('cleanAmount keeps digits, one point and two decimals',()=>{
    expect(cleanAmount('12a.5b6')).toBe('12.56');expect(cleanAmount('1.2.3')).toBe('1.23');expect(cleanAmount('')).toBe('');expect(cleanAmount('Rs 5,000')).toBe('5000');expect(cleanAmount('3.456')).toBe('3.45');
  });
});

describe('F-101 Data check compares to 2 decimals',()=>{
  const x=(id,amount,extra={})=>({id,amount,categoryId:'food',date:'2026-12-01',...extra});
  it('rebuild adds cents and the comparison ignores float noise',()=>{
    const rb=rebuild([x('a',0.1),x('b',0.2)]);
    expect(diffSummaries({food:{used:0.3,count:2,subs:{}}},rb)).toEqual([]);
  });
  it('a real difference of one cent is still reported',()=>{
    const rb=rebuild([x('a',10.5)]);
    expect(diffSummaries({food:{used:10.49,count:1,subs:{}}},rb)).toHaveLength(1);
  });
  it('sub-category totals use the same tolerance',()=>{
    const rb=rebuild([x('a',0.1,{subId:'s'}),x('b',0.2,{subId:'s'})]);
    expect(diffSummaries({food:{used:0.3,count:2,subs:{s:0.30000000000000004}}},rb)).toEqual([]);
  });
});

describe('F-101 quick entry, CSV and shopping',()=>{
  it('quick entry keeps cents and still reads whole amounts and thousands',()=>{
    expect(parseAmount('Rs. 1,250.50 for lunch').amount).toBe(1250.5);expect(parseAmount('500 bus fare').amount).toBe(500);expect(parseAmount('2k petrol').amount).toBe(2000);
  });
  it('CSV import keeps cents',()=>{
    const r=readImport('date,amount,category,note\n2026-12-01,"1,250.75",Food,Lunch\n2026-12-02,300,Food,Tea\n',{today:'2026-12-11'});
    expect(r.rows.map(a=>a.amount)).toEqual([1250.75,300]);
  });
  it('shopping totals add cents without float noise',()=>{
    const t=listTotals([{planned:0.1,qty:1},{planned:0.2,qty:1,done:true,actual:0.2},{planned:12.5,qty:3,done:true,actual:37.5}]);
    expect(t.planned).toBe(37.8);expect(t.running).toBe(37.7);expect(t.plannedDone).toBe(37.7);
  });
  it('price each from a ticked item keeps cents',()=>{
    expect(pastTicks([{name:'Rice',qty:3,actual:100,done:true}])[0].price).toBe(33.33);
  });
});

describe('F-101 Add screen',()=>{
  it('shows a decimal point key, and the 00 key is still there',()=>{
    const h=html(<Add {...addProps} onSaved={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('aria-label="Decimal point"');expect(h).toContain('>00<');
  });
  it('shows cents in the amount for an existing expense',()=>{
    const h=html(<Add {...addProps} edit={{id:'e',amount:12.5,categoryId:'food',method:'Cash',date:'2026-12-01'}} onSaved={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('Rs. 12.50');expect(h).not.toContain('cannot be linked to an account');
  });
  it('blocks cents combined with an account, with a clear message',()=>{
    const h=html(<Add {...addProps} accounts={[{id:'a1',name:'Bank'}]} edit={{id:'e',amount:12.5,categoryId:'food',method:'Cash',date:'2026-12-01',accountId:'a1'}} onSaved={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('cannot be linked to an account');expect(h).toMatch(/<button[^>]*class="savebar"[^>]*disabled/);
  });
  it('allows a whole amount with an account', ()=>{
    const h=html(<Add {...addProps} accounts={[{id:'a1',name:'Bank'}]} edit={{id:'e',amount:500,categoryId:'food',method:'Cash',date:'2026-12-01',accountId:'a1'}} onSaved={()=>{}} onClose={()=>{}}/>);
    expect(h).not.toContain('cannot be linked to an account');
  });
});
