// Checks the exact Firestore operations the Phase 1b data functions produce, using a recording stand-in for Firestore.
import {describe,it,expect,vi,beforeEach} from 'vitest';
const rec=vi.hoisted(()=>({batches:[],cur:null,n:0}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const doc=(a,...r)=>a&&a.isCol&&!r.length?{path:`${a.path}/auto${++rec.n}`}:{path:[...(a&&a.path?[a.path]:[]),...r].join('/')};
  const collection=(a,...r)=>({isCol:true,path:r.join('/')});
  const writeBatch=()=>{const ops=[];return {ops,set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),update:(ref,v)=>ops.push({k:'update',path:ref.path,v}),delete:ref=>ops.push({k:'delete',path:ref.path}),commit:async()=>{rec.batches.push(ops);}};};
  return {doc,collection,writeBatch,increment:n=>({inc:n}),serverTimestamp:()=>'TS',arrayUnion:x=>x,setDoc:vi.fn(),updateDoc:vi.fn(),getDocs:vi.fn(),getDocsFromServer:vi.fn(),getDocFromServer:vi.fn(),getDoc:vi.fn(),query:vi.fn(),limit:vi.fn(),where:vi.fn(),Timestamp:{fromMillis:ms=>({ms})}};
});
import * as D from '../src/data.js';
const user={uid:'u1',displayName:'Me',email:'m@x'};
const all=()=>rec.batches.flat(),find=(path,k)=>all().filter(o=>o.path===path&&(!k||o.k===k));
beforeEach(()=>{rec.batches=[];rec.n=0;});

describe('shopping tick creates exactly one expense',()=>{
  const item={id:'t-t1',name:'Rice',tag:'essentials'};
  it('first tick: one expense with a fixed id, summary +price, item ticked, template price updated',async()=>{
    await D.tickItem('h',user,25,'ess-1',item,null,{price:1300,method:'Cash',store:'Keells',date:'2026-12-09',template:{id:'tpl1'}});
    const ex=find('households/h/expenses/shop-t-t1');expect(ex).toHaveLength(1);expect(ex[0].k).toBe('set');
    expect(ex[0].v).toMatchObject({amount:1300,categoryId:'essentials',subId:'e-groc',date:'2026-12-09',periodId:'2026-11-25',rev:0,deleted:false,merchant:'Keells',shopItem:'t-t1'});
    expect(find('households/h/periods/2026-11-25/summaries/essentials')[0].v).toMatchObject({used:{inc:1300},count:{inc:1},subs:{'e-groc':{inc:1300}}});
    expect(find('households/h/lists/ess-1/items/t-t1','update')[0].v).toMatchObject({done:true,actual:1300,lastPrice:1300});
    expect(find('households/h/templateItems/tpl1','update')[0].v).toEqual({lastPrice:1300,priceLog:[{date:'2026-12-09',price:1300}]});
    expect(all().filter(o=>o.path.includes('/expenses/'))).toHaveLength(1);});
  it('food tag goes to Food with no sub-category',async()=>{
    await D.tickItem('h',user,1,'l',{id:'i',name:'Biscuits',tag:'food'},null,{price:90,method:'Cash',date:'2026-12-09'});
    expect(find('households/h/expenses/shop-i')[0].v).toMatchObject({categoryId:'food',subId:null});expect(find('households/h/periods/2026-12-01/summaries/food')[0].v.subs).toBeUndefined();});
  it('re-tick after untick revives the same expense with rev+1 (never a second document)',async()=>{
    await D.tickItem('h',user,1,'l',item,{id:'shop-t-t1',rev:3,deleted:true},{price:1400,method:'Cash',date:'2026-12-09'});
    const ex=find('households/h/expenses/shop-t-t1');expect(ex).toHaveLength(1);expect(ex[0].k).toBe('update');expect(ex[0].v).toMatchObject({rev:4,deleted:false,amount:1400});});
  it('untick deletes the live expense (rev+1), reverses the summary and logs history',async()=>{
    const exp={id:'shop-t-t1',amount:1300,categoryId:'essentials',subId:'e-groc',periodId:'2026-12-01',rev:0,date:'2026-12-09',note:'Rice'};
    await D.untickItem('h',user,'l',item,exp);
    expect(find('households/h/expenses/shop-t-t1')[0].v).toMatchObject({deleted:true,rev:1});
    expect(find('households/h/periods/2026-12-01/summaries/essentials')[0].v).toMatchObject({used:{inc:-1300},count:{inc:-1}});
    expect(all().some(o=>o.path.startsWith('households/h/history/')&&o.v.action==='delete')).toBe(true);
    expect(find('households/h/lists/l/items/t-t1','update')[0].v).toEqual({done:false});});
  it('untick when the expense was already deleted only clears the item (no double reversal)',async()=>{
    await D.untickItem('h',user,'l',item,{id:'shop-t-t1',deleted:true,amount:5});
    expect(all().filter(o=>o.path.includes('/summaries/'))).toHaveLength(0);expect(all()).toHaveLength(1);});
  it('month list: one list document and items with template-based fixed ids',async()=>{
    await D.createMonthList('h',user,{id:'2026-12-01',label:'2026-12'},[{id:'a',name:'Rice',price:250,tag:'essentials'},{id:'b',name:'Tea',price:100,lastPrice:120}]);
    expect(find('households/h/lists/ess-2026-12-01')).toHaveLength(1);
    expect(find('households/h/lists/ess-2026-12-01/items/t-2026-12-01-a')[0].v).toMatchObject({done:false,planned:250});expect(find('households/h/lists/ess-2026-12-01/items/t-2026-12-01-b')[0].v.planned).toBe(120);});
});
describe('a template item can be ticked again next month',()=>{
  it('each month gets its own item and expense id',async()=>{
    const tpl=[{id:'a',name:'Rice',price:250}];
    for(const id of ['2026-12-01','2027-01-01'])await D.createMonthList('h',user,{id,label:id},tpl);
    const ids=all().filter(o=>o.path.includes('/items/')).map(o=>o.path.split('/').pop());
    expect(new Set(ids).size).toBe(2);});
});
describe('prices are kept per unit',()=>{
  it('a 5 kg tick stores the total on the expense and the unit price on the item and template',async()=>{
    await D.tickItem('h',user,1,'l',{id:'r',name:'Rice',qty:5},null,{price:1100,method:'Cash',date:'2026-12-09',template:{id:'t'}});
    expect(find('households/h/expenses/shop-r')[0].v.amount).toBe(1100);
    expect(find('households/h/lists/l/items/r','update')[0].v).toMatchObject({actual:1100,lastPrice:220});
    expect(find('households/h/templateItems/t','update')[0].v).toEqual({lastPrice:220,priceLog:[{date:'2026-12-09',price:220}]});});
});
describe('pawn renew',()=>{
  const pawn={id:'p1',shop:'City',ticket:'T9',item:'Chain',principal:100000,renewalDate:'2026-12-20'};
  it('records history, moves the date, keeps principal, and creates one Debt expense',async()=>{
    await D.renewPawn('h',user,25,pawn,{interest:24000,date:'2026-12-18',newDate:'2027-12-20',note:'',record:true,method:'Cash'});
    expect(find('households/h/pawns/p1/renewals/p1_2026-12-20')[0].v).toMatchObject({interestPaid:24000,oldDate:'2026-12-20',newDate:'2027-12-20',principal:100000,expenseId:'renew-p1_2026-12-20'});
    const up=find('households/h/pawns/p1','update')[0].v;expect(up).toEqual({renewalDate:'2027-12-20',termStart:'2026-12-18',interestPaid:{inc:24000}});expect('principal' in up).toBe(false);
    expect(find('households/h/expenses/renew-p1_2026-12-20')[0].v).toMatchObject({amount:24000,categoryId:'debt',periodId:'2026-11-25',rev:0});
    expect(find('households/h/periods/2026-11-25/summaries/debt')[0].v.used).toEqual({inc:24000});});
  it('without recording there is no expense and no summary change',async()=>{
    await D.renewPawn('h',user,25,pawn,{interest:24000,date:'2026-12-18',newDate:'2027-12-20',record:false,method:'Cash'});
    expect(all().filter(o=>o.path.includes('/expenses/')||o.path.includes('/summaries/'))).toHaveLength(0);expect(find('households/h/pawns/p1/renewals/p1_2026-12-20')[0].v.expenseId).toBe(null);});
});
describe('income and backup records',()=>{
  it('marking received twice targets the same document id',async()=>{
    for(let i=0;i<2;i++)await D.markReceived('h',user,{id:'2026-11-25'},{id:'a',name:'Salary'},100000,'2026-11-25');
    expect(find('households/h/incomeReceipts/2026-11-25_a')).toHaveLength(2);expect(new Set(all().filter(o=>o.path.includes('incomeReceipts')).map(o=>o.path)).size).toBe(1);});
  it('verified backup stamps the household; a failed one records the error without touching the stamp',async()=>{
    await D.recordBackup('h',user,{verified:true,checksum:'x',counts:{}});await D.recordBackup('h',user,{verified:false,error:'Checksum does not match'});
    const ups=find('households/h','update');expect(ups[0].v).toMatchObject({lastBackupError:null});expect(typeof ups[0].v.lastVerifiedBackup).toBe('number');
    expect(ups[1].v).toEqual({lastBackupError:{at:expect.any(Number),reason:'Checksum does not match'}});});
});
describe('restore into a new household',()=>{
  const data={household:{id:'old',name:'Ours',members:['a','b'],inviteCode:'old.code',startDay:25,createdAt:{_t:1}},
    categories:[{id:'food',name:'Food',planned:100,subs:[]}],expenses:Array.from({length:850},(_,i)=>({id:'e'+i,amount:1,categoryId:'food',createdAt:{_t:1700000000000+i}})),
    history:[{id:'h1',by:'b',entity:'expense',action:'edit',at:{_t:5}}],users:[{id:'a',name:'Me'},{id:'b',name:'Wife'}],
    pawns:[{id:'p1',item:'x'}],renewals:[{id:'r1',pawnId:'p1',interestPaid:5}],lists:[{id:'l1'}],listItems:[{id:'i1',listId:'l1',name:'Rice'}],periods:[{id:'2026-12-01'}],summaries:[{id:'food',periodId:'2026-12-01',used:850}],transfers:[],presets:[],incomeSources:[],incomeReceipts:[],templateItems:[]};
  it('creates a hidden household for the current user only, then reveals it',async()=>{
    const prog=[],nid=await D.restoreHousehold(user,data,(i,n)=>prog.push([i,n]));
    const first=rec.batches[0];expect(first).toHaveLength(1);expect(first[0].path).toBe(`households/${nid}`);expect(first[0].v).toMatchObject({members:['u1'],restoring:true,restoredFrom:'old',startDay:25,name:'Ours'});expect('inviteCode' in first[0].v).toBe(false);
    const last=rec.batches.at(-1);expect(last).toEqual([{k:'update',path:`households/${nid}`,v:{restoring:false,inviteCode:null}}]);
    for(const b of rec.batches.slice(1,-1))expect(b.length).toBeLessThanOrEqual(400);
    expect(find(`households/${nid}/expenses/e849`)).toHaveLength(1);expect(find(`households/${nid}/expenses/e0`)[0].v.createdAt).toEqual({ms:1700000000000});
    expect(find(`households/${nid}/history/h1`)[0].v).toMatchObject({by:'u1',origBy:'b',restored:true,at:{ms:5}});
    expect(find(`households/${nid}/lists/l1/items/i1`)[0].v).toEqual({name:'Rice'});expect(find(`households/${nid}/periods/2026-12-01/summaries/food`)[0].v).toEqual({used:850});
    expect(find(`households/${nid}/pawns/p1/renewals/r1`)[0].v).toEqual({interestPaid:5});
    expect(all().some(o=>/invites|devices|joins/.test(o.path))).toBe(false);
    expect(find(`households/${nid}/users/b`)[0].v.name).toBe('Wife');expect(prog.at(-1)[0]).toBe(prog.at(-1)[1]);});
});

describe('saving a scanned bill (Phase 5b)',()=>{
  it('writes ticked items, the rest and the receipt in one batch, and the amounts add up to the total',async()=>{
    const S=await import('../src/data10.js');
    await S.saveScan('h',user,1,{id:'r1',categoryId:'essentials',method:'Cash',accountId:'a1',remainder:2350,
      matches:[{listId:'l',item:{id:'i1',name:'Rice',qty:5},exp:null,price:1150}],receipt:{store:'Keells',date:'2026-12-09',total:3500}});
    expect(rec.batches).toHaveLength(1);
    const ex=all().filter(o=>o.path.includes('/expenses/'));
    expect(ex.reduce((t,o)=>t+o.v.amount,0)).toBe(3500);expect(ex.every(o=>o.v.receiptId==='r1'&&o.v.accountId==='a1')).toBe(true);
    expect(find('households/h/accounts/a1').reduce((t,o)=>t+o.v.balance.inc,0)).toBe(-3500);
    expect(find('households/h/receipts/r1')[0].v).toMatchObject({total:3500,expenseIds:['shop-i1','rcp-r1'],driveFileId:null});
  });
  it('unticking an item paid from an account gives the money back',async()=>{
    await D.untickItem('h',user,'l',{id:'i1'},{id:'shop-i1',amount:1150,accountId:'a1',categoryId:'essentials',periodId:'2026-12-01',date:'2026-12-09'});
    expect(find('households/h/accounts/a1')[0].v.balance).toEqual({inc:1150});
  });
});
