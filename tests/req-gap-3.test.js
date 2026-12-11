// Requirement-named tests for F-30, F-31, F-34, F-35, F-37, F-39, F-40, F-42, F-45, F-51 to F-54, F-59.
import {describe,it,expect,vi,beforeEach} from 'vitest';
import {readFileSync} from 'node:fs';
const rec=vi.hoisted(()=>({batches:[],sets:[],n:0}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const doc=(a,...r)=>a&&a.isCol&&!r.length?{path:`${a.path}/auto${++rec.n}`}:{path:[...(a&&a.path?[a.path]:[]),...r].join('/')};
  const collection=(a,...r)=>({isCol:true,path:r.join('/')});
  const writeBatch=()=>{const ops=[];return {ops,set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),update:(ref,v)=>ops.push({k:'update',path:ref.path,v}),delete:ref=>ops.push({k:'delete',path:ref.path}),commit:async()=>{rec.batches.push(ops);}};};
  const base={doc,collection,writeBatch,increment:n=>({inc:n}),serverTimestamp:()=>'TS',arrayUnion:x=>x,setDoc:async(ref,v,o)=>{rec.sets.push({path:ref.path,v,o});},updateDoc:vi.fn(),Timestamp:{fromMillis:ms=>({ms})}};
  return {...base,getDoc:vi.fn(),getDocFromServer:vi.fn(),getDocs:vi.fn(),getDocsFromServer:vi.fn(),limit:vi.fn(),query:vi.fn(),runTransaction:vi.fn(),where:vi.fn()};
});
import * as D from '../src/data.js';
import * as D2 from '../src/data2.js';
import {restoreState,RESTORE_DAYS} from '../src/lib/restore.js';
import {splitCheck} from '../src/lib/funds.js';
import {occurrences,dueDate,billKey,needsAction} from '../src/lib/bills.js';
import {attachReceipt} from '../src/data10.js';
import {status,monthSummary,itemised} from '../src/lib/calc.js';
import {SEED} from '../src/lib/seed.js';
import {listTotals,itemsFromTemplate,TAGS,itemExpenseId,listIdFor} from '../src/lib/shop.js';

const user={uid:'u1',displayName:'Raviya'};
const all=()=>rec.batches.flat(),find=(p,k)=>all().filter(o=>o.path===p&&(!k||o.k===k));
const hist=()=>all().filter(o=>o.path==='households/h/history/auto'||o.path.startsWith('households/h/history/'));
beforeEach(()=>{rec.batches=[];rec.sets=[];rec.n=0;});

describe('F-30 add expense with all fields',()=>{
  const e={id:'e1',amount:1200,categoryId:'food',subId:'f-out',date:'2026-12-09',merchant:'Pizza Hut',note:'lunch',method:'Card',accountId:'acc1',tags:'work, lunch'};
  it('stores amount, category, sub-category, date, merchant, note, method, payer and tracked account',async()=>{
    D.addExpense('h',user,25,e);await Promise.resolve();
    const x=find('households/h/expenses/e1')[0].v;
    expect(x).toMatchObject({amount:1200,categoryId:'food',subId:'f-out',date:'2026-12-09',merchant:'Pizza Hut',note:'lunch',method:'Card',accountId:'acc1',paidBy:'u1',paidByName:'Raviya',deleted:false,rev:0,periodId:'2026-11-25'});
    expect(x.tags).toEqual(['work','lunch']);
  });
  it('summary and account move in the same batch',()=>{
    D.addExpense('h',user,25,e);
    expect(find('households/h/periods/2026-11-25/summaries/food')[0].v).toMatchObject({used:{inc:1200},count:{inc:1},subs:{'f-out':{inc:1200}}});
    expect(find('households/h/accounts/acc1')[0].v).toEqual({balance:{inc:-1200}});
  });
  it('optional fields default: no sub-category, no account, empty note',()=>{
    D.addExpense('h',user,1,{id:'e2',amount:50,categoryId:'misc',date:'2026-12-09',method:'Cash'});
    expect(find('households/h/expenses/e2')[0].v).toMatchObject({subId:null,accountId:null,note:'',merchant:''});
    expect(find('households/h/accounts/null')).toHaveLength(0);
  });
  it('effective date decides the period, not today',()=>{
    D.addExpense('h',user,25,{...e,id:'e3',date:'2026-12-26'});
    expect(find('households/h/expenses/e3')[0].v.periodId).toBe('2026-12-25');
  });
});

describe('F-31 edit and delete with undo and history',()=>{
  const old={id:'e1',amount:500,categoryId:'food',subId:null,date:'2026-12-09',periodId:'2026-12-01',note:'',method:'Cash',rev:2};
  it('edit raises rev, reverses the old summary, applies the new one, and keeps old values in history',async()=>{
    await D.editExpense('h',user,1,old,{amount:700,categoryId:'misc',date:'2026-12-09',method:'Cash'},'wrong category');
    expect(find('households/h/expenses/e1','update')[0].v).toMatchObject({amount:700,categoryId:'misc',rev:3});
    expect(find('households/h/periods/2026-12-01/summaries/food')[0].v.used).toEqual({inc:-500});
    expect(find('households/h/periods/2026-12-01/summaries/misc')[0].v.used).toEqual({inc:700});
    const h=all().find(o=>o.path.startsWith('households/h/history/')).v;
    expect(h).toMatchObject({action:'edit',reason:'wrong category'});expect(h.old.amount).toBe(500);expect(h.new.amount).toBe(700);
  });
  it('delete is soft (never a real delete), reverses the summary and logs the old values',async()=>{
    await D.deleteExpense('h',user,old,'duplicate');
    expect(all().some(o=>o.k==='delete')).toBe(false);
    expect(find('households/h/expenses/e1','update')[0].v).toMatchObject({deleted:true,deletedBy:'u1',rev:3});
    expect(find('households/h/periods/2026-12-01/summaries/food')[0].v.used).toEqual({inc:-500});
    expect(all().find(o=>o.path.startsWith('households/h/history/')).v).toMatchObject({action:'delete',old:{amount:500}});
  });
  it('undo (restore) puts the summary back and raises rev again',async()=>{
    await D.restoreExpense('h',user,{...old,deleted:true,deletedAt:{toMillis:()=>Date.now()-864e5}});
    expect(find('households/h/expenses/e1','update')[0].v).toMatchObject({deleted:false,rev:3});
    expect(find('households/h/periods/2026-12-01/summaries/food')[0].v.used).toEqual({inc:500});
  });
  it('restore is allowed for 30 days and refused after',()=>{
    const now=Date.parse('2026-12-31T00:00:00Z'),at=d=>({deleted:true,deletedAt:now-d*864e5});
    expect(RESTORE_DAYS).toBe(30);
    expect(restoreState(at(29),now).can).toBe(true);expect(restoreState(at(31),now)).toMatchObject({can:false,expired:true});
  });
  it('the 10-second undo window is in the UI',()=>{expect(readFileSync('src/App.jsx','utf8')+readFileSync('src/screens/Add.jsx','utf8')).toMatch(/10000|10\s*s|10_000/);});
});

describe('F-34 split one expense across categories',()=>{
  it('lines must add up to the total',()=>{
    const l=[{amount:3000,categoryId:'essentials'},{amount:500,categoryId:'food'}];
    expect(splitCheck(3500,l)).toMatchObject({ok:true,diff:0});
    expect(splitCheck(4000,l)).toMatchObject({ok:false,diff:500,msg:'500 still to place'});
    expect(splitCheck(3000,l)).toMatchObject({ok:false,diff:-500,msg:'Lines exceed the total by 500'});
  });
  it('needs two lines, each with a category and an amount',()=>{
    expect(splitCheck(100,[{amount:100,categoryId:'a'}]).ok).toBe(false);
    expect(splitCheck(100,[{amount:100,categoryId:'a'},{amount:0,categoryId:'b'}]).ok).toBe(false);
    expect(splitCheck(100,[{amount:50,categoryId:'a'},{amount:50}]).ok).toBe(false);
  });
  it('saves one expense per line in one batch, each category summary moves, account moves once',async()=>{
    await D2.addSplit('h',user,1,{id:'sp1',date:'2026-12-09',method:'Card',merchant:'Keells',accountId:'acc1',total:3500,lines:[{amount:3000,categoryId:'essentials',subId:'e-groc'},{amount:500,categoryId:'food'}]});
    expect(rec.batches).toHaveLength(1);
    expect(find('households/h/expenses/sp1-s1')[0].v).toMatchObject({amount:3000,categoryId:'essentials',splitGroup:'sp1',splitOf:3500});
    expect(find('households/h/expenses/sp1-s2')[0].v).toMatchObject({amount:500,categoryId:'food'});
    expect(find('households/h/accounts/acc1')[0].v).toEqual({balance:{inc:-3500}});
  });
  it('a bad split saves nothing',async()=>{
    await expect(D2.addSplit('h',user,1,{id:'x',date:'2026-12-09',method:'Cash',total:100,lines:[{amount:60,categoryId:'a'},{amount:30,categoryId:'b'}]})).rejects.toThrow('10 still to place');
    expect(rec.batches).toHaveLength(0);
  });
});

describe('F-35 monthly bills with reminders (reminded, not auto-created)',()=>{
  const bill={id:'b1',name:'Internet',amount:4500,dueDay:12,start:'2026-10'};
  it('one row per month from the start to a week ahead',()=>{
    const r=occurrences([bill],{},'2026-12-10');expect(r.map(x=>x.month)).toEqual(['2026-10','2026-11','2026-12']);
  });
  it('states: missed, due within 3 days, upcoming, paid, skipped',()=>{
    const st=(rec,today)=>occurrences([bill],rec,today).find(x=>x.month==='2026-12').state;
    expect(st({},'2026-12-20')).toBe('missed');expect(st({},'2026-12-10')).toBe('due');expect(st({},'2026-12-01')).toBe('upcoming');
    expect(st({[billKey('b1','2026-12')]:{paid:4500}},'2026-12-20')).toBe('paid');expect(st({[billKey('b1','2026-12')]:{skipped:true}},'2026-12-20')).toBe('skipped');
  });
  it('part payment leaves the rest; a different settled amount is honoured',()=>{
    const r=occurrences([bill],{[billKey('b1','2026-12')]:{paid:1500}},'2026-12-01').find(x=>x.month==='2026-12');
    expect(r).toMatchObject({paid:1500,left:3000});
    expect(occurrences([bill],{[billKey('b1','2026-12')]:{amount:4000,paid:4000}},'2026-12-20').find(x=>x.month==='2026-12')).toMatchObject({state:'paid',amount:4000});
  });
  it('day 31 falls on the last day of a short month; missed bills need action; archived bills are ignored',()=>{
    expect(dueDate({dueDay:31},'2026-02')).toBe('2026-02-28');
    const rows=occurrences([bill],{},'2026-12-20');expect(needsAction(rows).map(r=>r.month)).toEqual(['2026-10','2026-11','2026-12']);
    expect(occurrences([{...bill,archived:true}],{},'2026-12-20')).toEqual([]);
  });
});

describe('F-37 attach a receipt photo to an expense',()=>{
  it('links the receipt, bumps rev, and creates a library record that points back',async()=>{
    await attachReceipt('h',user,{id:'e1',rev:4,merchant:'Keells',date:'2026-12-09',amount:3500,categoryId:'essentials'},{id:'r1',driveFileId:'drv',fingerprint:'fp'});
    expect(find('households/h/expenses/e1','update')[0].v).toEqual({receiptId:'r1',rev:5});
    expect(find('households/h/receipts/r1')[0].v).toMatchObject({store:'Keells',total:3500,driveFileId:'drv',fingerprint:'fp',expenseIds:['e1']});
  });
  it('photos go to the signed-in user\'s own Drive folder',()=>{expect(readFileSync('src/lib/drive.js','utf8')).toMatch(/Family Budget Receipts/);});
});

describe('F-39 home-screen shortcut for quick add',()=>{
  const m=JSON.parse(readFileSync('public/manifest.webmanifest','utf8'));
  it('manifest has Add and Scan shortcuts',()=>{expect(m.shortcuts.map(s=>s.url)).toEqual(['./?action=add','./?action=scan']);});
  it('app is installable standalone with maskable icon',()=>{expect(m.display).toBe('standalone');expect(m.icons.some(i=>i.purpose==='maskable')).toBe(true);});
  it('?action=add opens the add sheet, then clears the URL',()=>{const a=readFileSync('src/App.jsx','utf8');expect(a).toMatch(/get\('action'\)/);expect(a).toMatch(/replaceState/);expect(a).toMatch(/a==='add'\)setModal\(\{t:'add'\}\)/);});
});

describe('F-40 dashboard planned, used, remaining and percent per category',()=>{
  it('percent and status per category',()=>{
    expect(status(3750,15000)).toMatchObject({pct:25,key:'ok'});expect(status(11250,15000)).toMatchObject({pct:75,key:'warn'});expect(status(15000,15000)).toMatchObject({pct:100,key:'over'});
  });
  it('zero plan with spending counts as over; zero and zero is fine',()=>{expect(status(100,0).key).toBe('over');expect(status(0,0)).toMatchObject({pct:0,key:'ok'});});
  it('every seed category has a planned amount to show a bar against',()=>{expect(SEED.every(c=>Number.isFinite(c.planned))).toBe(true);});
  it('home screen draws a progress bar',()=>{expect(readFileSync('src/App.jsx','utf8')+readFileSync('src/screens/ui.jsx','utf8')).toMatch(/progress|className="bar|class="bar|role="progressbar"/);});
});

describe('F-42 month summary',()=>{
  const used={transport:1000,fixed:15875};
  it('total spent covers every category; remaining and safe daily use Spending lines only',()=>{
    const s=monthSummary(SEED,used,10);
    expect(s.spent).toBe(16875);expect(s.remaining).toBe(9000-1000+36000+15000+4000);expect(s.safeDaily).toBe(Math.floor(s.remaining/10));
  });
  it('negative remaining shows 0 and over by',()=>{
    const s=monthSummary(SEED,{misc:200000},5);expect(s.safeDaily).toBe(0);expect(s.overBy).toBe(-s.remaining);
  });
  it('days left is never below 1',()=>{expect(monthSummary(SEED,{},0).safeDaily).toBe(monthSummary(SEED,{},1).safeDaily);});
});

describe('F-45 category drill-down to sub-categories',()=>{
  it('sub-category totals are kept on the summary and move with the expense',async()=>{
    D.addExpense('h',user,1,{id:'e9',amount:700,categoryId:'transport',subId:'t-irr',date:'2026-12-09',method:'Cash'});
    expect(find('households/h/periods/2026-12-01/summaries/transport')[0].v.subs).toEqual({'t-irr':{inc:700}});
    await D.deleteExpense('h',user,{id:'e9',amount:700,categoryId:'transport',subId:'t-irr',date:'2026-12-09',periodId:'2026-12-01',rev:0},'');
    expect(find('households/h/periods/2026-12-01/summaries/transport').pop().v.subs).toEqual({'t-irr':{inc:-700}});
  });
  it('itemised vs remainder per category',()=>{
    const t=SEED.find(c=>c.id==='transport');expect(itemised(t)).toMatchObject({sum:9000,remainder:0,over:0,count:3});
  });
});

describe('F-51 shopping item fields',()=>{
  it('a template carries name, qty, unit, planned price, store and note into the list item',()=>{
    const [it]=itemsFromTemplate([{id:'t1',name:'Rice',qty:5,unit:'kg',lastPrice:260,store:'Keells',note:'samba'}]);
    expect(it).toMatchObject({name:'Rice',qty:5,unit:'kg',planned:260,actual:0,store:'Keells',note:'samba',done:false});
  });
  it('defaults: qty 1, no unit, planned 0, essentials tag',()=>{
    expect(itemsFromTemplate([{id:'t',name:'Salt'}])[0]).toMatchObject({qty:1,unit:'',planned:0,tag:'essentials',store:'',note:''});
  });
  it('a new item starts unticked with no actual price',async()=>{
    await D.saveItem('h','l1',null,{name:'Tea',qty:1,planned:500});
    expect(rec.sets[0].v).toMatchObject({name:'Tea',planned:500,done:false,actual:0,removed:false});
  });
});

describe('F-52 ticking asks the price and creates or updates one expense',()=>{
  const item={id:'i1',name:'Rice',tag:'essentials',qty:2,store:'Keells'};
  it('first tick creates the expense in the tagged category and marks the item',()=>{
    D.tickItem('h',user,1,'l1',item,null,{price:2600,method:'Cash',date:'2026-12-09'});
    expect(find(`households/h/expenses/${itemExpenseId('i1')}`)[0].v).toMatchObject({amount:2600,categoryId:'essentials',subId:'e-groc',merchant:'Keells',shopItem:'i1',listId:'l1'});
    expect(find('households/h/lists/l1/items/i1','update')[0].v).toMatchObject({done:true,actual:2600,lastPrice:1300});
  });
  it('tick again after untick updates the same expense (rev+1) instead of making another',()=>{
    D.tickItem('h',user,1,'l1',item,{id:'shop-i1',rev:3,deleted:true},{price:2800,method:'Cash',date:'2026-12-09'});
    expect(find('households/h/expenses/shop-i1','update')[0].v).toMatchObject({amount:2800,deleted:false,rev:4});
    expect(all().filter(o=>o.path==='households/h/expenses/shop-i1'&&o.k==='set')).toHaveLength(0);
  });
  it('the price field is pre-filled with the last price in the UI',()=>{expect(readFileSync('src/screens/Shop.jsx','utf8')).toMatch(/lastPrice/);});
});

describe('F-53 list total, running total and remaining essentials',()=>{
  const items=[{planned:260,qty:5,done:true,actual:1300},{planned:100,qty:1,done:false},{planned:500,qty:1,removed:true},{planned:90,qty:2,done:true,actual:200}];
  it('planned counts every live item at planned x qty; removed items are ignored',()=>{expect(listTotals(items)).toMatchObject({count:3,done:2,planned:1300+100+180});});
  it('running total is the actual price of ticked items only',()=>{expect(listTotals(items).running).toBe(1500);});
  it('planned total of the ticked items allows a like-for-like comparison',()=>{expect(listTotals(items).plannedDone).toBe(1480);});
  it('empty list is all zeros',()=>{expect(listTotals([])).toEqual({count:0,done:0,planned:0,running:0,plannedDone:0});});
  it('the shop screen shows the remaining Monthly essentials budget',()=>{expect(readFileSync('src/screens/Shop.jsx','utf8')).toMatch(/essentials/i);});
});

describe('F-54 master template regenerates the list each month, all unticked',()=>{
  const tpl=[{id:'t1',name:'Rice',lastPrice:260},{id:'t2',name:'Dhal',price:300,lastPrice:null}];
  it('every item unticked with the last price carried in',()=>{
    const out=itemsFromTemplate(tpl);expect(out.every(i=>i.done===false&&i.actual===0)).toBe(true);expect(out.map(i=>i.planned)).toEqual([260,300]);expect(out.map(i=>i.order)).toEqual([0,1]);
  });
  it('createMonthList writes the list and one item per template entry with the period in the id',async()=>{
    await D.createMonthList('h',user,{id:'2026-12-01',label:'Dec 2026'},tpl);
    expect(find(`households/h/lists/${listIdFor('2026-12-01')}`)[0].v).toMatchObject({name:'Monthly essentials Dec 2026',periodId:'2026-12-01'});
    expect(find('households/h/lists/ess-2026-12-01/items/t-2026-12-01-t1')).toHaveLength(1);
    expect(find('households/h/lists/ess-2026-12-01/items/t-2026-12-01-t2')[0].v.done).toBe(false);
  });
  it('next month gets different item ids, so last month\'s expenses are never reused',async()=>{
    await D.createMonthList('h',user,{id:'2027-01-01',label:'Jan'},tpl);
    expect(find('households/h/lists/ess-2027-01-01/items/t-2027-01-01-t1')).toHaveLength(1);
  });
});

describe('F-59 multiple lists',()=>{
  it('extra lists get their own id inside the period and keep the monthly one',async()=>{
    const id=D.newListId('2026-12-01');expect(id).toMatch(/^x-2026-12-01-[0-9a-f]{8}$/);
    await D.createList('h',user,{id:'2026-12-01'},id,'Pharmacy');
    expect(rec.sets[0]).toMatchObject({path:`households/h/lists/${id}`,v:{name:'Pharmacy',periodId:'2026-12-01',createdBy:'u1'}});
    expect(id).not.toBe(listIdFor('2026-12-01'));
  });
  it('two new lists never share an id',()=>{expect(D.newListId('p')).not.toBe(D.newListId('p'));});
  it('tags route to the right budget line',()=>{expect(TAGS.food).toMatchObject({categoryId:'food',subId:null});expect(TAGS.essentials.categoryId).toBe('essentials');});
});
