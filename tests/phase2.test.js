// Phase 2: pure logic plus the exact Firestore operations, run against an in-memory stand-in that applies increments and
// applies a transaction or batch only if it finishes without an error (so "all linked entries save or none do" is really tested).
import {describe,it,expect,vi,beforeEach} from 'vitest';
const S=vi.hoisted(()=>({store:{},n:0}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const isInc=x=>x&&typeof x==='object'&&'__inc' in x;
  const merge=(old,v)=>{const o={...(old||{})};for(const [k,x] of Object.entries(v)){if(isInc(x))o[k]=(o[k]||0)+x.__inc;else if(x&&typeof x==='object'&&!Array.isArray(x))o[k]=merge(o[k],x);else o[k]=x;}return o;};
  const apply=ops=>{for(const o of ops){const cur=S.store[o.path];
    if(o.k==='set')S.store[o.path]=o.o?.merge?merge(cur,o.v):merge({},o.v);
    else if(o.k==='update'){const n={...(cur||{})};for(const [k,x] of Object.entries(o.v))n[k]=isInc(x)?(n[k]||0)+x.__inc:x;S.store[o.path]=n;}}};
  const doc=(a,...r)=>a&&a.isCol&&!r.length?{path:`${a.path}/auto${++S.n}`}:{path:[...(a&&a.path?[a.path]:[]),...r].join('/')};
  const collection=(a,...r)=>({isCol:true,path:r.join('/')});
  const rec=ops=>({set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),update:(ref,v)=>ops.push({k:'update',path:ref.path,v})});
  const writeBatch=()=>{const ops=[];return {...rec(ops),commit:async()=>apply(ops)};};
  const runTransaction=async(db,fn)=>{const ops=[];const tx={get:async ref=>({exists:()=>!!S.store[ref.path],data:()=>S.store[ref.path]}),...rec(ops)};await fn(tx);apply(ops);};
  return {doc,collection,writeBatch,runTransaction,increment:n=>({__inc:n}),serverTimestamp:()=>'TS',arrayUnion:x=>x,setDoc:vi.fn(),updateDoc:vi.fn(),getDocs:vi.fn(),getDocsFromServer:vi.fn(),getDocFromServer:vi.fn(),getDoc:vi.fn(),query:vi.fn(),limit:vi.fn(),where:vi.fn(),Timestamp:{fromMillis:x=>x}};
});
import * as DB from '../src/lib/debt.js';import * as D3 from '../src/data3.js';import * as F from '../src/lib/funds.js';import * as D from '../src/data2.js';import * as D1 from '../src/data.js';import {rebuild,diffSummaries} from '../src/lib/calc.js';
const user={uid:'u1',displayName:'Me'},H='h',P='2026-11-25',st=p=>S.store[`households/h/${p}`];
const led=fid=>Object.entries(S.store).filter(([k])=>k.startsWith(`households/h/funds/${fid}/ledger/`)).map(([k,v])=>({id:k.split('/').pop(),...v}));
beforeEach(()=>{S.store={};S.n=0;});

describe('fund logic',()=>{
  it('post never goes below zero, in total or in a bucket',()=>{
    expect(F.post({balance:100,buckets:{a:60,b:40}},{amount:-60,bucket:'a'})).toEqual({balance:40,buckets:{a:0,b:40}});
    expect(()=>F.post({balance:100,buckets:{a:60,b:40}},{amount:-61,bucket:'a'})).toThrow(/that part/);
    expect(()=>F.post({balance:50},{amount:-51})).toThrow(/Not enough/);expect(()=>F.post({balance:50},{amount:0})).toThrow();});
  it('running ledger and verify detect drift',()=>{
    const e=[{amount:1000,seq:1,bucket:'a',date:'2026-11-01'},{amount:-300,seq:2,bucket:'a',date:'2026-11-02'}];
    expect(F.runningLedger(e).map(x=>x.running)).toEqual([1000,700]);
    expect(F.verifyFund({balance:700,buckets:{a:700}},e).ok).toBe(true);
    const v=F.verifyFund({balance:800,buckets:{a:700}},e);expect(v.ok).toBe(false);expect(v.ledger).toBe(700);});
  it('contribution rows are pending until transferred; only fund categories',()=>{
    const cats=[{id:'savings',name:'Savings',type:'fund',planned:12000},{id:'food',name:'Food',type:'spending',planned:1},{id:'bike',name:'Bike',type:'fund',planned:25125}];
    const r=F.contributionRows(cats,[{periodId:P,fundId:'savings',status:'transferred',amount:11000}],P);
    expect(r.map(x=>[x.fundId,x.status,x.amount])).toEqual([['savings','transferred',11000],['bike','pending',25125]]);expect(F.pendingTotal(r)).toBe(25125);});
  it('suggests the first fund in the default order that can cover a draw',()=>{
    const funds={savings:{balance:5000,buckets:{'s-emg':1000,'s-gen':4000}},bike:{balance:90000},housing:{balance:1}};
    expect(F.suggestDraw(funds,800)).toEqual({fundId:'savings',bucket:'s-emg'});expect(F.suggestDraw(funds,3000)).toEqual({fundId:'savings',bucket:'s-gen'});
    expect(F.suggestDraw(funds,20000)).toEqual({fundId:'bike',bucket:null});expect(F.suggestDraw(funds,500000)).toBeNull();});
  it('position: free cash and the over-allocation warning, silenced by an explanation',()=>{
    const acc=[{balance:50000},{balance:10000},{balance:5,archived:true}];
    expect(F.position(acc,{savings:{balance:20000},bike:{balance:30000}})).toMatchObject({tracked:60000,allocated:50000,free:10000,warn:false});
    expect(F.position(acc,{bike:{balance:70000}})).toMatchObject({free:-10000,warn:true,over:10000});
    expect(F.position(acc,{bike:{balance:70000}},'cash kept at home').warn).toBe(false);expect(F.position([],{bike:{balance:1}}).warn).toBe(false);});
  it('refund check caps at what is left and refuses contributions',()=>{
    expect(F.refundCheck({amount:1000,refunded:0},400)).toEqual({refunded:400,left:600,full:false});
    expect(F.refundCheck({amount:1000,refunded:400},600).full).toBe(true);
    expect(()=>F.refundCheck({amount:1000,refunded:400},601)).toThrow(/600/);expect(()=>F.refundCheck({amount:1,deleted:true},1)).toThrow();expect(()=>F.refundCheck({amount:1,contribution:true},1)).toThrow(/reverse/);});
  it('split lines must add up exactly',()=>{
    const L=a=>a.map(n=>({categoryId:'x',amount:n}));
    expect(F.splitCheck(1000,L([600,400])).ok).toBe(true);expect(F.splitCheck(1000,L([600,300]))).toMatchObject({ok:false,diff:100});
    expect(F.splitCheck(1000,L([700,400])).msg).toMatch(/exceed/);expect(F.splitCheck(1000,L([1000])).ok).toBe(false);});
  it('partial payments: outstanding falls by exactly the amount paid, history kept',()=>{
    let o={original:10000};o=F.applyPayment(o,3000,'2026-12-01');o=F.applyPayment(o,2500,'2026-12-05');
    expect(o).toMatchObject({paid:5500,outstanding:4500});expect(o.history).toHaveLength(2);expect(()=>F.applyPayment(o,4501,'x')).toThrow(/4500/);});
  it('average monthly contribution counts contributions and their reversals',()=>{
    expect(F.avgContribution([{type:'contribution',amount:10000,date:'2026-10-05'},{type:'contribution',amount:20000,date:'2026-11-05'},{type:'withdrawal',amount:-999,date:'2026-11-06'}])).toBe(15000);});
});

describe('opening position (F-60, F-151)',()=>{
  it('writes ledger entries per bucket, no expense, no income, and refuses a second opening',async()=>{
    await D.setFundOpening(H,user,'savings',{buckets:{'s-emg':80000,'s-ann':0,'s-gen':20000},date:'2026-12-10'});
    expect(st('funds/savings')).toMatchObject({balance:100000,buckets:{'s-emg':80000,'s-gen':20000},openingSet:true,opening:100000});
    expect(led('savings').map(e=>e.type)).toEqual(['opening','opening']);
    expect(Object.keys(S.store).some(k=>k.includes('/expenses/')||k.includes('incomeReceipts'))).toBe(false);
    await expect(D.setFundOpening(H,user,'savings',{buckets:{'s-gen':5},date:'2026-12-10'})).rejects.toThrow(/already recorded/);
    expect(st('funds/savings').balance).toBe(100000);});
  it('adjustment needs a reason and keeps a ledger entry',async()=>{
    await expect(D.adjustFund(H,user,'bike',{amount:500,reason:' ',date:'2026-12-10'})).rejects.toThrow(/reason/);
    await D.adjustFund(H,user,'bike',{amount:500,reason:'Found cash',date:'2026-12-10'});expect(st('funds/bike').balance).toBe(500);expect(led('bike')[0]).toMatchObject({type:'adjustment',amount:500,reason:'Found cash'});});
});

describe('contributions: Pending until Transferred (F-76)',()=>{
  const args={pid:P,fid:'savings',name:'Savings',amount:12000,bucket:'s-gen',date:'2026-12-01'};
  it('transfer adds to the fund and counts as used, once',async()=>{
    await D.transferContribution(H,user,args);
    expect(st('funds/savings')).toMatchObject({balance:12000,buckets:{'s-gen':12000}});
    expect(st(`expenses/cx-${P}-savings`)).toMatchObject({amount:12000,categoryId:'savings',subId:'s-gen',periodId:P,contribution:true,deleted:false,rev:0});
    expect(st(`periods/${P}/summaries/savings`)).toMatchObject({used:12000,count:1,subs:{'s-gen':12000}});
    expect(st(`contributions/contrib-${P}-savings`)).toMatchObject({status:'transferred',times:1});
    await expect(D.transferContribution(H,user,args)).rejects.toThrow(/already/);
    expect(st('funds/savings').balance).toBe(12000);expect(st(`periods/${P}/summaries/savings`).used).toBe(12000);});
  it('undo is a reversing entry; money already spent blocks it; re-transfer revives the same expense',async()=>{
    await D.transferContribution(H,user,args);
    await D.drawFromFund(H,user,25,{id:'d1',fid:'savings',bucket:'s-gen',amount:9000,date:'2026-12-02',reason:'Clinic',method:'Cash',tag:'Medical'});
    await expect(D.revertContribution(H,user,st(`contributions/contrib-${P}-savings`),'oops')).rejects.toThrow(/Not enough/);
    expect(st(`periods/${P}/summaries/savings`).used).toBe(12000);expect(st(`expenses/cx-${P}-savings`).deleted).toBe(false);
    await D.reverseDraw(H,user,{id:'draw-d1',fundId:'savings'},'wrong fund');
    await D.revertContribution(H,user,st(`contributions/contrib-${P}-savings`),'sent to wrong account');
    expect(st('funds/savings').balance).toBe(0);expect(st(`periods/${P}/summaries/savings`)).toMatchObject({used:0,count:0});
    expect(st(`contributions/contrib-${P}-savings`).status).toBe('pending');expect(led('savings').some(e=>e.type==='reversal'&&e.of==='contribution')).toBe(true);
    await D.transferContribution(H,user,{...args,amount:11000});
    expect(st(`expenses/cx-${P}-savings`)).toMatchObject({deleted:false,amount:11000,rev:2});expect(st('funds/savings').balance).toBe(11000);
    expect(F.verifyFund(st('funds/savings'),led('savings')).ok).toBe(true);});
  it('moves money between accounts when the fund is mapped to another account',async()=>{
    S.store['households/h/accounts/cash']={balance:20000};S.store['households/h/accounts/bank']={balance:1000};S.store['households/h/funds/bike']={balance:0,accountId:'bank'};
    await D.transferContribution(H,user,{...args,fid:'bike',name:'Bike',bucket:null,amount:5000,fromAccountId:'cash'});
    expect(st('accounts/cash').balance).toBe(15000);expect(st('accounts/bank').balance).toBe(6000);
    await D.revertContribution(H,user,st(`contributions/contrib-${P}-bike`),'undo');expect(st('accounts/cash').balance).toBe(20000);expect(st('accounts/bank').balance).toBe(1000);});
});

describe('draws from a fund (F-69, F-70, F-176)',()=>{
  beforeEach(async()=>{await D.setFundOpening(H,user,'savings',{buckets:{'s-emg':50000,'s-gen':10000},date:'2026-12-01'});});
  it('creates a linked expense and ledger entry, lowers the fund, and leaves category summaries alone',async()=>{
    await D.drawFromFund(H,user,25,{id:'d1',fid:'savings',bucket:'s-emg',amount:30000,date:'2026-12-09',reason:'Surgery deposit',method:'Bank transfer',tag:'Medical'});
    expect(st('funds/savings')).toMatchObject({balance:30000,buckets:{'s-emg':20000,'s-gen':10000}});
    expect(st('expenses/draw-d1')).toMatchObject({amount:30000,categoryId:'funded',fundId:'savings',bucket:'s-emg',tag:'Medical',reason:'Surgery deposit',periodId:P});
    expect(led('savings').find(e=>e.id==='w-d1')).toMatchObject({type:'withdrawal',amount:-30000,balanceAfter:30000,expenseId:'draw-d1'});
    expect(Object.keys(S.store).some(k=>k.includes('/summaries/'))).toBe(false);
    expect(Object.values(S.store).some(v=>v.entity==='fund'&&v.action==='draw'&&v.reason==='Surgery deposit')).toBe(true);});
  it('an overdraw saves nothing at all (not the expense, not the ledger entry)',async()=>{
    const before=JSON.stringify(S.store);
    await expect(D.drawFromFund(H,user,25,{id:'d2',fid:'savings',bucket:'s-gen',amount:10001,date:'2026-12-09',reason:'x',method:'Cash'})).rejects.toThrow(/Not enough/);
    await expect(D.drawFromFund(H,user,25,{id:'d3',fid:'savings',bucket:null,amount:60001,date:'2026-12-09',reason:'x',method:'Cash'})).rejects.toThrow(/Not enough/);
    expect(JSON.stringify(S.store)).toBe(before);});
  it('two withdrawals that together exceed the balance: the second is rejected',async()=>{
    await D.drawFromFund(H,user,25,{id:'a',fid:'savings',bucket:'s-emg',amount:40000,date:'2026-12-09',reason:'one',method:'Cash'});
    await expect(D.drawFromFund(H,user,25,{id:'b',fid:'savings',bucket:'s-emg',amount:40000,date:'2026-12-09',reason:'two',method:'Cash'})).rejects.toThrow();
    expect(st('funds/savings').balance).toBe(20000);expect(st('expenses/draw-b')).toBeUndefined();});
  it('needs a reason; the same draw id cannot be saved twice',async()=>{
    await expect(D.drawFromFund(H,user,25,{id:'z',fid:'savings',bucket:'s-gen',amount:1,date:'2026-12-09',reason:'',method:'Cash'})).rejects.toThrow(/reason/);
    const a={id:'z',fid:'savings',bucket:'s-gen',amount:5,date:'2026-12-09',reason:'r',method:'Cash'};await D.drawFromFund(H,user,25,a);await expect(D.drawFromFund(H,user,25,a)).rejects.toThrow(/already/);expect(st('funds/savings').balance).toBe(59995);});
  it('reversing a draw credits the fund back through a linked entry',async()=>{
    await D.drawFromFund(H,user,25,{id:'d1',fid:'savings',bucket:'s-emg',amount:30000,date:'2026-12-09',reason:'r',method:'Cash'});
    await D.reverseDraw(H,user,{id:'draw-d1',fundId:'savings'},'entered twice');
    expect(st('funds/savings')).toMatchObject({balance:60000,buckets:{'s-emg':50000}});expect(st('expenses/draw-d1').deleted).toBe(true);
    await expect(D.reverseDraw(H,user,{id:'draw-d1',fundId:'savings'},'again')).rejects.toThrow(/already reversed/);expect(st('funds/savings').balance).toBe(60000);});
  it('reversing a sinking or material draw keeps the fund detail in step',async()=>{
    S.store['households/h/funds/savings']={balance:80000,n:3,buckets:{'s-ann':30000},sinking:[{id:'s1',name:'Insurance',target:30000,saved:0,paid:20000,done:false}]};
    S.store['households/h/expenses/draw-sink-x']={amount:20000,categoryId:'funded',fundId:'savings',bucket:'s-ann',sinkingId:'s1',deleted:false,rev:0};
    await D.reverseDraw(H,user,{id:'draw-sink-x',fundId:'savings'},'wrong item');
    expect(st('funds/savings')).toMatchObject({balance:100000,buckets:{'s-ann':50000}});
    expect(st('funds/savings').sinking[0]).toMatchObject({saved:20000,paid:0,done:false});
    S.store['households/h/funds/housing']={balance:300000,n:2,phases:[{id:'p1',name:'Walls',items:[{id:'m1',amount:200000}]}]};
    S.store['households/h/expenses/draw-m1']={amount:200000,categoryId:'funded',fundId:'housing',materialId:'m1',deleted:false,rev:0};
    await D.reverseDraw(H,user,{id:'draw-m1',fundId:'housing'},'wrong entry');
    expect(st('funds/housing').balance).toBe(500000);
    expect(st('funds/housing').phases[0].items).toEqual([]);});
});

describe('accounts, transfers and reconciliation (F-131 to F-134)',()=>{
  it('saves an account with an opening balance; editing the opening moves the balance by the difference',async()=>{
    await D.saveAccount(H,user,null,{name:'Cash in hand',kind:'cash',opening:5000});const id=Object.keys(S.store).find(k=>k.includes('/accounts/')).split('/').pop();
    expect(st(`accounts/${id}`)).toMatchObject({balance:5000,opening:5000});
    await D.saveAccount(H,user,{id,...st(`accounts/${id}`)},{name:'Cash in hand',kind:'cash',opening:6000});expect(st(`accounts/${id}`).balance).toBe(6000);});
  it('transfers move money both ways, refuse an overdraw and a repeated id',async()=>{
    S.store['households/h/accounts/a']={name:'Bank',balance:10000};S.store['households/h/accounts/c']={name:'Cash',balance:0};
    await D.moveMoney(H,user,{id:'m1',from:'a',to:'c',amount:4000,date:'2026-12-10'});expect(st('accounts/a').balance).toBe(6000);expect(st('accounts/c').balance).toBe(4000);
    await expect(D.moveMoney(H,user,{id:'m2',from:'a',to:'c',amount:6001,date:'2026-12-10'})).rejects.toThrow(/only has/);
    await expect(D.moveMoney(H,user,{id:'m1',from:'a',to:'c',amount:1,date:'2026-12-10'})).rejects.toThrow(/already/);
    await expect(D.moveMoney(H,user,{id:'m3',from:'a',to:'a',amount:1,date:'2026-12-10'})).rejects.toThrow(/different/);
    expect(st('accounts/a').balance).toBe(6000);});
  it('reconciliation is always kept; an adjustment needs a reason and sets the balance',async()=>{
    S.store['households/h/accounts/a']={name:'Bank',balance:10000};
    await D.reconcile(H,user,'a',{real:10000,adjust:false,date:'2026-12-10'});
    await expect(D.reconcile(H,user,'a',{real:9500,adjust:true,reason:'',date:'2026-12-10'})).rejects.toThrow(/reason/);expect(st('accounts/a').balance).toBe(10000);
    await D.reconcile(H,user,'a',{real:9500,adjust:true,reason:'Bank fee',date:'2026-12-10'});
    const recs=Object.entries(S.store).filter(([k])=>k.includes('/reconciliations/')).map(([,v])=>v);
    expect(recs).toHaveLength(2);expect(recs.find(r=>r.diff===-500)).toMatchObject({calculated:10000,real:9500,adjusted:true,reason:'Bank fee',by:'u1'});expect(st('accounts/a').balance).toBe(9500);
    expect(st('accounts/a')).toMatchObject({lastReconciledAt:'TS',lastReconciledDate:'2026-12-10'});});
  it('expenses linked to an account move its balance, including edit, delete and restore',async()=>{
    S.store['households/h/accounts/a']={balance:10000};
    const x=D1.addExpense(H,user,25,{id:'e1',amount:2000,categoryId:'food',date:'2026-12-09',method:'Card',accountId:'a'});await new Promise(r=>setTimeout(r));
    expect(st('accounts/a').balance).toBe(8000);
    await D1.editExpense(H,user,25,{...st('expenses/e1'),id:'e1'},{amount:2500,categoryId:'food',date:'2026-12-09',method:'Card',accountId:'a'});expect(st('accounts/a').balance).toBe(7500);
    await D1.deleteExpense(H,user,{...st('expenses/e1'),id:'e1'});expect(st('accounts/a').balance).toBe(10000);
    await D1.restoreExpense(H,user,{...st('expenses/e1'),id:'e1'});expect(st('accounts/a').balance).toBe(7500);expect(x.id).toBe('e1');});
});

describe('refunds (F-172)',()=>{
  const seed=()=>D1.addExpense(H,user,25,{id:'e1',amount:1000,categoryId:'food',subId:'f-out',date:'2026-12-09',method:'Cash',accountId:'a'});
  beforeEach(async()=>{S.store['households/h/accounts/a']={balance:5000};seed();await new Promise(r=>setTimeout(r));});
  it('partial then full refund reduce the category, sub-category and account; the total can never exceed the original',async()=>{
    await D.refundExpense(H,user,{id:'e1'},{id:'r1',amount:400,date:'2026-12-10',reason:'Returned'});
    expect(st('expenses/e1')).toMatchObject({refunded:400,rev:1});expect(st(`periods/${P}/summaries/food`)).toMatchObject({used:600,subs:{'f-out':600}});expect(st('accounts/a').balance).toBe(4400);
    expect(st('refunds/r1')).toMatchObject({expenseId:'e1',amount:400,periodId:P,categoryId:'food',full:false});
    await expect(D.refundExpense(H,user,{id:'e1'},{id:'r2',amount:601,date:'2026-12-10'})).rejects.toThrow(/600/);
    await D.refundExpense(H,user,{id:'e1'},{id:'r3',amount:600,date:'2026-12-11'});expect(st(`periods/${P}/summaries/food`).used).toBe(0);expect(st('refunds/r3').full).toBe(true);
    expect(Object.keys(S.store).some(k=>k.includes('incomeReceipts'))).toBe(false);});
  it('the same refund id is not applied twice; a deleted expense cannot be refunded',async()=>{
    await D.refundExpense(H,user,{id:'e1'},{id:'r1',amount:100,date:'2026-12-10'});await expect(D.refundExpense(H,user,{id:'e1'},{id:'r1',amount:100,date:'2026-12-10'})).rejects.toThrow(/already/);
    expect(st('expenses/e1').refunded).toBe(100);});
  it('deleting a partly refunded expense reverses only the net amount',async()=>{
    await D.refundExpense(H,user,{id:'e1'},{id:'r1',amount:400,date:'2026-12-10'});await D1.deleteExpense(H,user,{...st('expenses/e1'),id:'e1'});
    expect(st(`periods/${P}/summaries/food`)).toMatchObject({used:0,count:0});expect(st('accounts/a').balance).toBe(5000);
    await expect(D.refundExpense(H,user,{id:'e1'},{id:'r9',amount:1,date:'2026-12-10'})).rejects.toThrow(/deleted/);});
  it('refunding a fund draw credits the fund and leaves category summaries alone',async()=>{
    await D.setFundOpening(H,user,'bike',{amount:50000,date:'2026-12-01'});
    await D.drawFromFund(H,user,25,{id:'d1',fid:'bike',amount:20000,date:'2026-12-09',reason:'Helmet and gear',method:'Cash'});
    await D.refundExpense(H,user,{id:'draw-d1',fundId:'bike'},{id:'rf',amount:5000,date:'2026-12-10',reason:'Return'});
    expect(st('funds/bike').balance).toBe(35000);expect(led('bike').find(e=>e.type==='refund')).toMatchObject({amount:5000,refundId:'rf'});
    expect(F.verifyFund(st('funds/bike'),led('bike')).ok).toBe(true);});
  it('contributions cannot be refunded',async()=>{
    await D.transferContribution(H,user,{pid:P,fid:'bike',name:'Bike',amount:100,date:'2026-12-01'});
    await expect(D.refundExpense(H,user,{id:`cx-${P}-bike`},{id:'r5',amount:10,date:'2026-12-10'})).rejects.toThrow(/reverse/);});
});

describe('split payments',()=>{
  it('refuses lines that do not add up and saves nothing',async()=>{
    await expect(D.addSplit(H,user,25,{id:'s',date:'2026-12-09',method:'Cash',total:1000,lines:[{categoryId:'food',amount:600},{categoryId:'misc',amount:300}]})).rejects.toThrow(/100/);
    expect(Object.keys(S.store)).toHaveLength(0);});
  it('saves one linked expense per line, each in its own category, with the right summaries',async()=>{
    S.store['households/h/accounts/a']={balance:3000};
    await D.addSplit(H,user,25,{id:'s',date:'2026-12-09',method:'Cash',merchant:'Keells',total:1000,accountId:'a',lines:[{categoryId:'essentials',subId:'e-groc',amount:700},{categoryId:'food',subId:'f-snk',amount:300}]});
    expect(st('expenses/s-s1')).toMatchObject({amount:700,categoryId:'essentials',splitGroup:'s',splitOf:1000,merchant:'Keells'});expect(st('expenses/s-s2')).toMatchObject({amount:300,categoryId:'food'});
    expect(st(`periods/${P}/summaries/essentials`)).toMatchObject({used:700,subs:{'e-groc':700}});expect(st(`periods/${P}/summaries/food`).used).toBe(300);expect(st('accounts/a').balance).toBe(2000);});
});

describe('ledger rebuild with refunds and fund draws (I.24)',()=>{
  const ex=[{id:'a',amount:1000,categoryId:'food',subId:'f-out'},{id:'b',amount:500,categoryId:'food',deleted:true},{id:'draw-1',amount:9000,categoryId:'funded',fundId:'bike'},{id:'c',amount:200,categoryId:'misc'}];
  it('skips fund draws, subtracts refunds of live expenses only',()=>{
    const r=rebuild(ex,[],[{expenseId:'a',amount:300},{expenseId:'b',amount:100}]);
    expect(r.food).toEqual({used:700,count:1,subs:{'f-out':700}});expect(r.funded).toBeUndefined();expect(r.misc.used).toBe(200);});
  it('matches the summaries the data layer wrote',async()=>{
    D1.addExpense(H,user,25,{id:'a',amount:1000,categoryId:'food',subId:'f-out',date:'2026-12-09',method:'Cash'});await new Promise(r=>setTimeout(r));
    await D.refundExpense(H,user,{id:'a'},{id:'r1',amount:300,date:'2026-12-10'});
    const sums={food:st(`periods/${P}/summaries/food`)};
    expect(diffSummaries(sums,rebuild([{...st('expenses/a'),id:'a'}],[],[{expenseId:'a',amount:300}]))).toEqual([]);});
});

describe('restore keeps Phase 2 records and satisfies the append-only rules',()=>{
  it('re-stamps by/origBy on ledger, reconciliation and refund records; copies funds, accounts and contributions',async()=>{
    const data={household:{id:'old',name:'Ours',members:['a','b']},funds:[{id:'bike',balance:900,n:1}],ledger:[{id:'opening',fundId:'bike',amount:900,by:'b',seq:1}],
      accounts:[{id:'a1',balance:5}],contributions:[{id:'c1',status:'transferred'}],accountMoves:[{id:'m1',amount:1}],reconciliations:[{id:'r1',diff:0,by:'b'}],refunds:[{id:'f1',amount:5,by:'b'}]};
    const nid=await D1.restoreHousehold({uid:'u1',displayName:'Me'},data);const g=p=>S.store[`households/${nid}/${p}`];
    expect(g('funds/bike')).toMatchObject({balance:900});expect(g('funds/bike/ledger/opening')).toMatchObject({amount:900,by:'u1',origBy:'b',restored:true});expect('fundId' in g('funds/bike/ledger/opening')).toBe(false);
    expect(g('reconciliations/r1')).toMatchObject({by:'u1',origBy:'b'});expect(g('refunds/f1')).toMatchObject({by:'u1',origBy:'b',amount:5});
    expect(g('accounts/a1')).toEqual({balance:5});expect(g('contributions/c1').status).toBe('transferred');expect(g('accountMoves/m1').amount).toBe(1);});
});

describe('Phase 3a: debts and payments (F-110 to F-114, F-120, F-121)',()=>{
  const pay=(o={})=>D3.payDebt(H,user,25,{id:'p1',targetId:'d1',date:'2026-12-09',amount:5000,principal:5000,method:'Cash',...o});
  beforeEach(async()=>{await D3.saveDebt(H,user,null,{name:'Loan from uncle',type:'open',total:50000,openingPaid:10000,startDate:'2026-12-01'});
    const id=Object.keys(S.store).find(k=>k.includes('/debts/')).split('/').pop();S.store['households/h/debts/d1']=S.store[`households/h/debts/${id}`];delete S.store[`households/h/debts/${id}`];});
  it('allocation parts must add up; only principal reduces the balance',()=>{
    expect(DB.allocationCheck(1000,{principal:700,interest:200,fees:100}).ok).toBe(true);expect(DB.allocationCheck(1000,{principal:700})).toMatchObject({ok:false,diff:300});
    expect(DB.allocationCheck(1000,{principal:900,interest:200}).msg).toMatch(/exceed/);
    const d={total:50000,openingPaid:10000,paid:5000};expect([DB.paidOf(d),DB.remainingOf(d),DB.progressOf(d)]).toEqual([15000,35000,0.3]);
    expect(DB.remainingOf({paid:5})).toBeNull();expect(DB.progressOf({paid:5})).toBeNull();});
  it('one payment creates the payment, the Debt repayment expense, the summary and the balance together',async()=>{
    await pay({amount:6000,principal:5000,interest:600,fees:400});
    expect(st('debts/d1')).toMatchObject({paid:5000,interestPaid:600,feesPaid:400});expect(st('debtPayments/dp-p1')).toMatchObject({amount:6000,principal:5000,voided:false,expenseId:'debtpay-p1'});
    expect(st('expenses/debtpay-p1')).toMatchObject({amount:6000,categoryId:'debt',subId:'d1',periodId:P,debtPayment:true});
    expect(st(`periods/${P}/summaries/debt`)).toMatchObject({used:6000,count:1,subs:{d1:6000}});});
  it('bad allocation, too much principal, a repeated id or a closed debt save nothing',async()=>{
    const before=JSON.stringify(S.store);
    await expect(pay({amount:6000,principal:5000})).rejects.toThrow(/still to allocate/);await expect(pay({amount:40001,principal:40001})).rejects.toThrow(/40000/);
    expect(JSON.stringify(S.store)).toBe(before);await pay();await expect(pay()).rejects.toThrow(/already/);
    await D3.setDebtStatus(H,user,{id:'d1',name:'x'},'closed');await expect(pay({id:'p2'})).rejects.toThrow(/closed/);expect(st('debts/d1').paid).toBe(5000);});
  it('voiding reverses the balance, expense and summary once, and needs a reason',async()=>{
    await pay({amount:6000,principal:5000,interest:1000});const p={id:'dp-p1',...st('debtPayments/dp-p1')};
    await expect(D3.voidDebtPayment(H,user,p,' ')).rejects.toThrow(/reason/);await D3.voidDebtPayment(H,user,p,'wrong debt');
    expect(st('debts/d1')).toMatchObject({paid:0,interestPaid:0});expect(st('expenses/debtpay-p1').deleted).toBe(true);expect(st(`periods/${P}/summaries/debt`)).toMatchObject({used:0,count:0,subs:{d1:0}});
    expect(st('debtPayments/dp-p1')).toMatchObject({voided:true,voidReason:'wrong debt'});await expect(D3.voidDebtPayment(H,user,p,'again')).rejects.toThrow(/already/);});
  it('paying a pawn loan lowers its principal and adds to interest paid; void restores it',async()=>{
    S.store['households/h/pawns/w1']={item:'Gold chain',shop:'Shop',principal:100000,status:'active'};
    await D3.payDebt(H,user,25,{id:'q1',kind:'pawn',targetId:'w1',date:'2026-12-09',amount:30000,principal:25000,interest:4000,renewal:1000,method:'Cash'});
    expect(st('pawns/w1')).toMatchObject({principal:75000,principalPaid:25000,interestPaid:5000});
    await expect(D3.payDebt(H,user,25,{id:'q2',kind:'pawn',targetId:'w1',date:'2026-12-09',amount:80000,principal:80000,method:'Cash'})).rejects.toThrow(/75000/);
    await D3.voidDebtPayment(H,user,{id:'dp-q1',...st('debtPayments/dp-q1')},'typo');expect(st('pawns/w1')).toMatchObject({principal:100000,principalPaid:0,interestPaid:0});});
  it('the paying account falls by the full payment and void returns it',async()=>{
    S.store['households/h/accounts/a1']={balance:20000};
    await pay({amount:6000,principal:5000,interest:1000,accountId:'a1'});expect(st('accounts/a1').balance).toBe(14000);
    await D3.voidDebtPayment(H,user,{id:'dp-p1',...st('debtPayments/dp-p1')},'typo');expect(st('accounts/a1').balance).toBe(20000);});
  it('a total below what is already paid is rejected',async()=>{
    await pay();await expect(D3.saveDebt(H,user,{id:'d1',...st('debts/d1')},{name:'x',type:'open',total:14999,openingPaid:10000})).rejects.toThrow(/already paid/);
    expect(st('debts/d1').total).toBe(50000);});
  it('part payment lowers pawn interest from its date; redeem closes the loan and void reopens it',async()=>{
    const PW=await import('../src/lib/pawn.js');
    S.store['households/h/pawns/w2']={item:'Ring',principal:100000,rate:1,ratePeriod:'month',pawnDate:'2026-01-01',renewalDate:'2027-01-01',status:'active'};
    const w=()=>st('pawns/w2'),go=o=>D3.payDebt(H,user,25,{kind:'pawn',targetId:'w2',method:'Cash',...o});
    await go({id:'a',date:'2026-07-02',amount:52000,principal:50000,interest:2000});
    const to=PW.interestFor({...w(),principal:100000},182)+PW.interestFor(w(),183);
    expect(PW.expectedRenewalInterest(w())).toBe(to-2000);
    await expect(go({id:'b',date:'2026-12-10',amount:1000,principal:1000,redeem:true})).rejects.toThrow(/whole principal/);
    await go({id:'c',date:'2026-12-10',amount:55000,principal:50000,interest:5000,redeem:true});
    expect(w()).toMatchObject({status:'redeemed',principal:0,redeemedOn:'2026-12-10'});
    await expect(D3.voidDebtPayment(H,user,{id:'dp-a',...st('debtPayments/dp-a')},'x')).rejects.toThrow(/redemption/);
    await D3.voidDebtPayment(H,user,{id:'dp-c',...st('debtPayments/dp-c')},'x');
    expect(w()).toMatchObject({status:'active',principal:50000});expect(Object.keys(w().pays)).toEqual(['dp-a']);});
  it('a shop quote replaces the estimate until the principal changes',async()=>{
    const PW=await import('../src/lib/pawn.js');
    const p={principal:1000,rate:0,pawnDate:'2026-01-01',renewalDate:'2027-01-01',quote:{amount:1234,date:'2026-12-01',principal:1000}};
    expect(PW.redemptionAmount(p,'2026-12-10')).toBe(1234);expect(PW.redemptionAmount({...p,principal:900},'2026-12-10')).toBe(900);});
  it('pawn reserve: monthly set-aside, undo, and redeem uses it without counting twice',async()=>{
    const PW=await import('../src/lib/pawn.js');
    S.store['households/h/pawns/w3']={item:'Bangle',principal:100000,rate:1,ratePeriod:'month',pawnDate:'2026-01-01',renewalDate:'2027-01-01',status:'active'};
    S.store['households/h/accounts/a1']={balance:200000};
    const w=()=>st('pawns/w3'),plan=PW.reservePlan(w(),'2026-09-01');
    expect(plan.months).toBe(4);expect(plan.monthly).toBe(Math.ceil(plan.target/4));
    await D3.setAside(H,user,25,{id:'w3'},{id:'s1',amount:3000,date:'2026-12-09',method:'Cash'});
    await D3.setAside(H,user,25,{id:'w3'},{id:'s2',amount:500,date:'2026-12-09',method:'Cash'});
    await D3.undoSetAside(H,user,{id:'reserve-s2',subId:'w3'});expect(w().reserve).toBe(3000);expect(st('accounts/a1').balance).toBe(200000);
    await D3.payDebt(H,user,25,{id:'r',kind:'pawn',targetId:'w3',date:'2026-12-10',amount:112000,principal:100000,interest:12000,method:'Cash',accountId:'a1',redeem:true});
    expect(w().reserve).toBe(0);expect(st('accounts/a1').balance).toBe(88000);expect(st(`periods/${P}/summaries/debt`).used).toBe(112000);
    await expect(D3.undoSetAside(H,user,{id:'reserve-s1',subId:'w3'})).rejects.toThrow(/already been used/);
    await D3.voidDebtPayment(H,user,{id:'dp-r',...st('debtPayments/dp-r')},'x');
    expect(w().reserve).toBe(3000);expect(st('accounts/a1').balance).toBe(200000);expect(st(`periods/${P}/summaries/debt`).used).toBe(3000);});
  it('renewal paid from the reserve only adds the rest to the budget',async()=>{
    await D1.renewPawn(H,user,25,{id:'w4',principal:1,renewalDate:'2027-01-01'},{interest:1000,date:'2026-12-10',newDate:'2028-01-01',record:true,method:'Cash',fromReserve:600});
    expect(st('expenses/renew-w4_2027-01-01').amount).toBe(400);expect(st('pawns/w4').reserve).toBe(-600);});
  it('bike check compares buying and leasing',async()=>{
    const B=await import('../src/lib/bike.js'),r=B.bikeCheck({price:400000,advance:100000,instalment:30000,term:12,fees:5000},100000,25000);
    expect(r.buy).toEqual({covers:false,months:12});expect(r.lease).toEqual({coversAdvance:true,months:0,shortfall:5000,financed:300000,finance:60000,totalPayable:465000});
    expect(B.goalStatus({balance:5},0)).toBe('collecting');expect(B.goalStatus({balance:5},5)).toBe('ready');});
  it('lease: only the advance leaves the fund, instalments count in the Bike line, and it can be undone',async()=>{
    const B=await import('../src/lib/bike.js');S.store['households/h/funds/bike']={balance:150000};
    await D3.leaseBike(H,user,25,{company:'Co',advance:100000,instalment:30000,term:12,financed:300000,firstDue:'2027-01-05',date:'2026-12-09',method:'Cash'});
    const id=Object.keys(S.store).find(k=>k.includes('/debts/lease-')).split('/').pop(),d=()=>st(`debts/${id}`),draw={id:`draw-${id}`,fundId:'bike'};
    expect(st('funds/bike')).toMatchObject({balance:50000,status:'leased'});expect(d()).toMatchObject({total:300000,totalPayable:460000});
    expect(B.leaseDue([d()])).toBe(30000);
    await D3.payDebt(H,user,25,{id:'i1',targetId:id,date:'2026-12-09',amount:30000,principal:25000,interest:5000,method:'Cash'});
    expect(st(`periods/${P}/summaries/bike`).used).toBe(30000);expect(st(`periods/${P}/summaries/debt`)).toBeUndefined();
    expect(B.nextDue(d())).toBe('2027-02-05');await expect(D.reverseDraw(H,user,draw,'x')).rejects.toThrow(/Void them/);
    await D3.voidDebtPayment(H,user,{id:'dp-i1',...st('debtPayments/dp-i1')},'x');expect(st(`periods/${P}/summaries/bike`).used).toBe(0);
    await D.reverseDraw(H,user,draw,'cancelled');expect(st('funds/bike')).toMatchObject({balance:150000,status:null});expect(d().status).toBe('closed');});
  it('buying withdraws once and marks Purchased',async()=>{
    S.store['households/h/funds/bike']={balance:200000};await D3.buyBike(H,user,25,{amount:180000,date:'2026-12-09',method:'Cash'});
    expect(st('funds/bike')).toMatchObject({balance:20000,status:'purchased'});});
  it('bill rows show missed, due and upcoming months',async()=>{
    const B=await import('../src/lib/bills.js'),bill={id:'b',name:'Power',amount:3000,dueDay:31,start:'2026-11',categoryId:'fixed'};
    expect(B.occurrences([bill],{},'2026-12-29').map(r=>[r.due,r.state])).toEqual([['2026-11-30','missed'],['2026-12-31','due'],['2027-01-31','upcoming']]);
    expect(B.occurrences([bill],{'b_2026-11':{skipped:true},'b_2026-12':{paid:1000}},'2026-12-10').map(r=>[r.state,r.left])).toEqual([['skipped',3000],['upcoming',2000]]);});
  it('bill part payment, settle at a different amount, and undo',async()=>{
    const r={key:'b_2026-12',month:'2026-12',bill:{id:'b',name:'Power',amount:3000,categoryId:'fixed'}},go=o=>D3.payBill(H,user,25,r,{date:'2026-12-09',method:'Cash',...o});
    S.store['households/h/accounts/a1']={balance:10000};
    await go({id:'1',amount:1000,accountId:'a1'});await expect(go({id:'2',amount:2500})).rejects.toThrow(/left/);
    await go({id:'3',amount:2500,settle:true});expect(st('billMonths/b_2026-12')).toMatchObject({paid:3500,amount:3500});
    await expect(go({id:'4',amount:1})).rejects.toThrow(/already paid/);expect(st(`periods/${P}/summaries/fixed`).used).toBe(3500);
    await D3.undoBillPayment(H,user,{id:'billpay-3'});expect(st('billMonths/b_2026-12')).toMatchObject({paid:1000,amount:3000});
    await D3.undoBillPayment(H,user,{id:'billpay-1'});expect(st('accounts/a1').balance).toBe(10000);expect(st(`periods/${P}/summaries/fixed`).used).toBe(0);});
  it('calendar merges bills, pawn renewals and lease instalments in date order',async()=>{
    const C=await import('../src/lib/calendar.js');
    const ev=C.calendarEvents({bills:[{id:'b',name:'Power',amount:3000,dueDay:5,start:'2026-12'}],billMonths:{'b_2027-01':{skipped:true}},
      pawns:[{id:'w',item:'Ring',principal:0,rate:0,pawnDate:'2026-01-01',renewalDate:'2027-09-01'}],
      debts:[{id:'l',type:'lease',creditor:'Co',instalment:30000,term:2,instalments:1,firstDue:'2026-12-20'}]},'2026-12-10');
    expect(ev.map(e=>e.date)).toEqual(['2026-12-05','2027-01-20','2027-02-05','2027-03-05','2027-09-01']);
    expect(C.dueWithin(ev,'2026-12-10',30)).toBe(3000);});
  it('document expiry reminders and loan-to-value flag',async()=>{
    const V=await import('../src/lib/vault.js'),d=[{id:'1',expiry:'2027-01-09'},{id:'2',expiry:'2027-03-01'},{id:'3',expiry:'2026-12-01'},{id:'4',expiry:'2026-12-11',removed:true}];
    expect(V.expiring(d,'2026-12-10').map(x=>x.id)).toEqual(['3','1']);
    expect(V.loanToValue(90,100)).toEqual({pct:90,high:true});expect(V.loanToValue(50,100).high).toBe(false);expect(V.loanToValue(1,0)).toBeNull();});
  it('payments are included in a ledger rebuild and match the summary',()=>{
    const ex=[{id:'debtpay-p1',amount:6000,categoryId:'debt',subId:'d1'}];expect(rebuild(ex).debt).toEqual({used:6000,count:1,subs:{d1:6000}});});
  it('pace, projection, interest saved, overview and priority',()=>{
    const d={id:'d1',total:50000,openingPaid:0,paid:12000},pays=[{debtId:'d1',date:'2026-09-10',principal:6000},{debtId:'d1',date:'2026-11-10',principal:6000},{debtId:'d1',date:'2026-11-12',principal:9,voided:true}];
    const pc=DB.pace(d,pays,'2026-12-10');expect(pc.avg).toBe(4000);expect(pc.months).toBe(10);expect(DB.monthsToClear(38000,4000)).toBe(10);expect(DB.monthsToClear(0,4000)).toBeNull();
    const pawn={principal:100000,rate:2,ratePeriod:'month',renewalDate:'2027-03-10',status:'active',item:'Chain'};
    expect(DB.interestSaved(pawn,50000,'2026-12-10')).toBe(Math.round(50000*0.24*90/365));expect(DB.interestSaved(pawn,999999,'2026-12-10')).toBe(Math.round(100000*0.24*90/365));
    const ov=DB.overview([{total:50000,paid:12000,openingPaid:0},{paid:3000},{status:'closed',total:1,paid:1}],[{principal:90000,principalPaid:10000,interestPaid:7000,renewalDate:'2027-02-01',item:'A'},{status:'redeemed',principal:1,interestPaid:500}],);
    expect(ov).toMatchObject({outstanding:128000,unknownTotals:1,paidSinceStart:25001,pawnInterest:7500});expect(ov.nextRenewals).toHaveLength(1);
    expect(DB.priority([{id:'a',item:'A',rate:1,ratePeriod:'month',renewalDate:'2027-01-01'},{id:'b',item:'B',rate:20,ratePeriod:'year',renewalDate:'2027-01-01'}]).map(x=>x.id)).toEqual(['b','a']);});
});
