// Phase 5b receipt parsing, suggestions, matching, duplicates and search.
import {describe,it,expect} from 'vitest';
import {parseReceipt,findDate,findTotal,suggestCategory,matchItems,splitScan,duplicates,searchReceipts} from '../src/phase5/receipts.js';

const BILL=`KEELLS SUPER
No 12, Galle Road, Colombo
Tel: 011 2345678
Date: 09/12/2026  Time: 18:42
Samba Rice 5kg        1,150.00
Anchor Milk Powder 400g
   2 x 1,050.00       2,100.00
Sunlight Soap   3   130.00   390.00
Sub Total             3,640.00
Discount                140.00
Net Total             3,500.00
Cash                  4,000.00
Balance                 500.00
Total Items 3`;

describe('parseReceipt',()=>{
  const r=parseReceipt(BILL,{today:'2026-12-11',confidence:90});
  it('reads store, date and net total',()=>{expect(r).toMatchObject({store:'KEELLS SUPER',date:'2026-12-09',total:3500,currency:'LKR',confidence:90});});
  it('reads the item lines, including a name on its own line',()=>{
    expect(r.items).toEqual([{name:'Samba Rice 5kg',qty:1,unitPrice:1150,lineTotal:1150},{name:'Anchor Milk Powder 400g',qty:2,unitPrice:1050,lineTotal:2100},{name:'Sunlight Soap',qty:3,unitPrice:130,lineTotal:390}]);
  });
  it('rejects future and impossible dates',()=>{expect(findDate('31/02/2026 12/12/2027','2026-12-11')).toBeNull();expect(findDate('5 Dec 2026','2026-12-11')).toBe('2026-12-05');});
  it('does not take a sub total or item count as the total when a total exists',()=>{expect(findTotal(['Sub Total 900.00','TOTAL 850.00','Total Items 4'])).toBe(850);});
  it('returns nothing rather than guessing from an unreadable photo',()=>{expect(parseReceipt('~~ ## ..',{today:'2026-12-11'})).toMatchObject({total:null,date:null,items:[]});});
});
describe('suggestions, matching and duplicates',()=>{
  const cats=[{id:'essentials'},{id:'food'},{id:'misc'}];
  it('learns the category you chose for a store',()=>{
    expect(suggestCategory({store:'KEELLS SUPER'},[],cats).categoryId).toBe('essentials');
    expect(suggestCategory({store:'Keells'},[{store:'KEELLS SUPER',categoryId:'misc',date:'2026-11-01'}],cats).categoryId).toBe('misc');
  });
  it('matches unticked items only, one line each',()=>{
    const lines=[{name:'Samba Rice 5kg',lineTotal:1150},{name:'Sunlight Soap',lineTotal:390}];
    expect(matchItems(lines,[{id:'a',name:'Rice'},{id:'b',name:'Soap',done:true},{id:'c',name:'Rice'},{id:'d',name:'Tea'}])).toEqual([{itemId:'a',line:0,price:1150}]);
  });
  it('never counts matched items twice',()=>{
    expect(splitScan(3500,[{price:1150}])).toEqual({items:1150,remainder:2350,ok:true});
    expect(splitScan(1000,[{price:1150}]).ok).toBe(false);
  });
  it('flags the same photo, the same bill and the same expense',()=>{
    const old=[{fingerprint:'abc',total:3500,date:'2026-12-09',store:'Keells'}];
    expect(duplicates({fingerprint:'abc',total:1,date:'x'},old)[0].strength).toBe('photo');
    expect(duplicates({fingerprint:'z',total:3500,date:'2026-12-09',store:'KEELLS SUPER'},old)[0].strength).toBe('bill');
    expect(duplicates({total:200,date:'2026-12-01'},[],[{amount:200,date:'2026-12-01'}])[0].strength).toBe('expense');
  });
  it('searches store, amount, category and item names',()=>{
    const rows=[{id:'1',store:'Keells',total:3500,date:'2026-12-09',categoryId:'e',items:[{name:'Soap'}]},{id:'2',store:'KFC',total:900,date:'2026-11-01',categoryId:'f'}];
    const n=id=>({e:'Essentials',f:'Food'}[id]);
    for(const q of ['keel','3500','essen','soap'])expect(searchReceipts(rows,{q},n).map(r=>r.id)).toEqual(['1']);
    expect(searchReceipts(rows,{to:'2026-11-30'},n).map(r=>r.id)).toEqual(['2']);
  });
});
