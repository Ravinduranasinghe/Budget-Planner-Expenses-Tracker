// Requirement-named tests for F-13, F-14, F-16, F-19, F-62, F-111, F-175 (were unnamed in any test).
import {describe,it,expect,vi,beforeEach} from 'vitest';
const rec=vi.hoisted(()=>({batches:[],n:0}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const doc=(a,...r)=>a&&a.isCol&&!r.length?{path:`${a.path}/auto${++rec.n}`}:{path:[...(a&&a.path?[a.path]:[]),...r].join('/')};
  const collection=(a,...r)=>({isCol:true,path:r.join('/')});
  const writeBatch=()=>{const ops=[];return {ops,set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),update:(ref,v)=>ops.push({k:'update',path:ref.path,v}),delete:ref=>ops.push({k:'delete',path:ref.path}),commit:async()=>{rec.batches.push(ops);}};};
  return {doc,collection,writeBatch,increment:n=>({inc:n}),serverTimestamp:()=>'TS',arrayUnion:x=>x,setDoc:vi.fn(),updateDoc:vi.fn(),getDocs:vi.fn(),getDocsFromServer:vi.fn(),getDocFromServer:vi.fn(),getDoc:vi.fn(),query:vi.fn(),limit:vi.fn(),where:vi.fn(),Timestamp:{fromMillis:ms=>({ms})}};
});
import * as D from '../src/data.js';
import {SEED} from '../src/lib/seed.js';
import {active,itemised,totalPlanned} from '../src/lib/calc.js';
import {isBuffer} from '../src/lib/coverage.js';
import {BUCKETS,post,verifyFund,applyPayment,DRAW_ORDER} from '../src/lib/funds.js';
import {paidOf,remainingOf,progressOf} from '../src/lib/debt.js';

const user={uid:'u1'};
const all=()=>rec.batches.flat(),find=(p,k)=>all().filter(o=>o.path===p&&(!k||o.k===k));
const hist=()=>all().filter(o=>o.path.startsWith('households/h/history/'));
beforeEach(()=>{rec.batches=[];rec.n=0;});

describe('F-13 add, rename, reorder, archive categories',()=>{
  it('add appends at the given order, not archived, with a history entry and plan snapshot',async()=>{
    await D.addCategory('h',user,{name:'Pets',type:'spending',planned:2000},9,'new need','2026-12-25');
    const c=all().find(o=>o.path.includes('/categories/'));
    expect(c.v).toMatchObject({name:'Pets',type:'spending',planned:2000,order:9,archived:false,subs:[]});
    expect(hist()[0].v).toMatchObject({entity:'category',action:'add',by:'u1',reason:'new need'});
    expect(find('households/h/periods/2026-12-25')[0].v.plan[c.path.split('/').pop()]).toEqual({name:'Pets',planned:2000});
  });
  it('rename is logged with old and new name',async()=>{
    await D.updateCategory('h',user,{id:'food',name:'Food',planned:100},{name:'Eating out'},'');
    expect(find('households/h/categories/food','update')[0].v).toEqual({name:'Eating out'});
    expect(hist()[0].v).toMatchObject({field:'name',old:'Food',new:'Eating out'});
  });
  it('reorder swaps the two order values',async()=>{
    await D.swapCategories('h',user,{id:'a',name:'A',order:1},{id:'b',name:'B',order:2});
    expect(find('households/h/categories/a','update')[0].v).toEqual({order:2});
    expect(find('households/h/categories/b','update')[0].v).toEqual({order:1});
  });
  it('archive is a flag, never a delete, and active() hides it',async()=>{
    await D.updateCategory('h',user,{id:'misc',name:'Misc',planned:1,archived:false},{archived:true},'');
    expect(all().some(o=>o.k==='delete')).toBe(false);
    expect(find('households/h/categories/misc','update')[0].v).toEqual({archived:true});
    expect(active([{id:'a'},{id:'b',archived:true}]).map(c=>c.id)).toEqual(['a']);
  });
});

describe('F-14 sub-categories with amount, due day and note',()=>{
  it('saveSubs stores amount, dueDay and note and logs old and new',async()=>{
    const subs=[{id:'x1',name:'Internet',planned:4500,dueDay:12,note:'Dialog'}];
    await D.saveSubs('h',user,{id:'fixed',name:'Fixed expenses',planned:15875,subs:[]},subs,'added Internet','','2026-12-25');
    expect(find('households/h/categories/fixed','update')[0].v.subs).toEqual(subs);
    expect(hist()[0].v).toMatchObject({entity:'subcategory',old:[],new:subs});
  });
  it('plan snapshot keeps only active subs',async()=>{
    await D.saveSubs('h',user,{id:'fixed',name:'F',planned:10,subs:[]},[{id:'a',name:'A',planned:5},{id:'b',name:'B',planned:3,archived:true}],'x','','p1');
    expect(find('households/h/periods/p1')[0].v.plan.fixed.subs).toEqual([{id:'a',name:'A',planned:5}]);
  });
  it('seed Fixed expenses accepts subs; itemised sums them',()=>{
    const c={planned:15875,subs:[{planned:4500},{planned:11375}]};
    expect(itemised(c)).toMatchObject({sum:15875,remainder:0,over:0});
  });
});

describe('F-16 buffer line per category or sub-category',()=>{
  it('flagged sub-line is a buffer',()=>{expect(isBuffer({name:'Spare',buffer:true})).toBe(true);});
  it('seeded line named Buffer counts, case-insensitive and trimmed',()=>{expect(isBuffer({name:' buffer '})).toBe(true);});
  it('archived or ordinary lines are not buffers',()=>{expect(isBuffer({name:'Buffer',archived:true})).toBe(false);expect(isBuffer({name:'Groceries'})).toBe(false);expect(isBuffer(null)).toBe(false);});
  it('seed has Transport buffer 1,400 and Essentials buffer 3,000',()=>{
    const b=id=>SEED.find(c=>c.id===id).subs.filter(isBuffer).reduce((s,x)=>s+x.planned,0);
    expect(b('transport')).toBe(1400);expect(b('essentials')).toBe(3000);
  });
});

describe('F-19 period start with plan snapshot, copied from last month',()=>{
  it('snapshot holds every category plan and total allocated',async()=>{
    const cats=SEED.slice(0,3);
    await D.startPeriod('h',user,{id:'2026-12-25',start:'2026-12-25',end:'2027-01-24',label:'Dec'},cats,'2026-11-25');
    const p=find('households/h/periods/2026-12-25')[0];
    expect(Object.keys(p.v.plan)).toEqual(cats.map(c=>c.id));
    expect(p.v.plan.transport.planned).toBe(9000);expect(p.v.allocated).toBe(totalPlanned(cats));
    expect(p.v.copiedFrom).toBe('2026-11-25');expect(p.o).toEqual({merge:true});
  });
  it('remembers latest period and logs where the budget was copied from',async()=>{
    await D.startPeriod('h',user,{id:'p2',start:'a',end:'b',label:'L'},[],'p1');
    expect(find('households/h','update')[0].v).toEqual({lastPeriod:'p2'});
    expect(hist()[0].v.detail).toContain('p1');
  });
  it('no copy source, no history entry; archived subs left out of snapshot',async()=>{
    await D.startPeriod('h',user,{id:'p3',start:'a',end:'b',label:'L'},[{id:'c',name:'C',planned:5,subs:[{id:'s',name:'S',planned:1,archived:true}]}],null);
    expect(hist()).toHaveLength(0);expect(find('households/h/periods/p3')[0].v.plan.c.subs).toEqual([]);
  });
});

describe('F-62 Savings bucket "Annual & irregular expenses"',()=>{
  it('exists as a bucket in the fund and as a Savings sub-line',()=>{
    expect(BUCKETS.map(b=>b.name)).toContain('Annual & irregular expenses');
    expect(SEED.find(c=>c.id==='savings').subs.map(s=>s.name)).toContain('Annual & irregular expenses');
  });
  it('earmarks money inside Savings: bucket and total move together',()=>{
    const f=post({balance:5000,buckets:{'s-gen':5000}},{amount:2000,bucket:'s-ann'});
    expect(f).toEqual({balance:7000,buckets:{'s-gen':5000,'s-ann':2000}});
  });
  it('cannot spend more from the bucket than it holds even if the fund has it',()=>{
    expect(()=>post({balance:5000,buckets:{'s-gen':5000,'s-ann':100}},{amount:-500,bucket:'s-ann'})).toThrow('Not enough in that part of the fund');
  });
  it('ledger check flags drift between bucket entries and stored buckets',()=>{
    expect(verifyFund({balance:300,buckets:{'s-ann':300}},[{amount:300,bucket:'s-ann'}]).ok).toBe(true);
    expect(verifyFund({balance:300,buckets:{'s-ann':200,'s-gen':100}},[{amount:300,bucket:'s-ann'}]).drift.sort()).toEqual(['s-ann','s-gen']);
  });
  it('is not first in the draw order (emergency and general come before bike or housing)',()=>{
    expect(DRAW_ORDER[0]).toEqual({fundId:'savings',bucket:'s-emg'});
  });
});

describe('F-111 optional total debt amount',()=>{
  it('no total: paid so far only, no remaining, no progress',()=>{
    const d={paid:3000};expect(paidOf(d)).toBe(3000);expect(remainingOf(d)).toBeNull();expect(progressOf(d)).toBeNull();
  });
  it('with total: remaining and progress',()=>{
    const d={total:10000,paid:2500};expect(remainingOf(d)).toBe(7500);expect(progressOf(d)).toBe(0.25);
  });
  it('money paid before the app counts as opening amount',()=>{
    const d={total:10000,openingPaid:4000,paid:1000};expect(paidOf(d)).toBe(5000);expect(remainingOf(d)).toBe(5000);
  });
  it('total can be added later; overpaid never goes negative or above 100%',()=>{
    const d={paid:2000};expect(remainingOf({...d,total:8000})).toBe(6000);
    expect(remainingOf({total:1000,paid:1500})).toBe(0);expect(progressOf({total:1000,paid:1500})).toBe(1);
  });
});

describe('F-175 partial payments of bills and debts',()=>{
  const ob={original:10000};
  it('outstanding falls by exactly the amount paid and history is kept',()=>{
    const a=applyPayment(ob,3000,'2026-12-01'),b=applyPayment(a,2000,'2026-12-10');
    expect(a).toMatchObject({paid:3000,outstanding:7000});
    expect(b).toMatchObject({paid:5000,outstanding:5000});
    expect(b.history).toEqual([{amount:3000,date:'2026-12-01'},{amount:2000,date:'2026-12-10'}]);
  });
  it('does not mutate the input',()=>{const h=[];applyPayment({original:100,history:h},10,'d');expect(h).toHaveLength(0);});
  it('rejects zero, negative, fractional and over-outstanding amounts',()=>{
    for(const n of [0,-5,10.5,NaN])expect(()=>applyPayment(ob,n,'d')).toThrow('Enter a payment amount');
    expect(()=>applyPayment({original:100,paid:90},11,'d')).toThrow('Only 10 is outstanding');
  });
  it('final payment clears to exactly zero',()=>{expect(applyPayment({original:100,paid:60},40,'d').outstanding).toBe(0);});
});
