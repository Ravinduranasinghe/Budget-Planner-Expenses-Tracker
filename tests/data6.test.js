// Phase 4d: Housing phases, material withdrawals and sinking-fund writes against an in-memory Firestore transaction.
import {describe,it,expect,vi,beforeEach} from 'vitest';
const S=vi.hoisted(()=>({store:{},n:0}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const isInc=x=>x&&typeof x==='object'&&'__inc' in x;
  const merge=(old,v)=>{const o={...(old||{})};for(const [k,x] of Object.entries(v)){if(isInc(x))o[k]=(o[k]||0)+x.__inc;else if(x&&typeof x==='object'&&!Array.isArray(x))o[k]=merge(o[k],x);else o[k]=x;}return o;};
  const apply=ops=>{for(const o of ops){
    if(o.k==='delete'){delete S.store[o.path];continue;}
    if(o.k==='update'){S.store[o.path]=merge(S.store[o.path],o.v);continue;}
    S.store[o.path]=o.o?.merge?merge(S.store[o.path],o.v):merge({},o.v);
  }};
  const path=(a,...r)=>[...(a?.path?[a.path]:[]),...r].join('/');
  const doc=(a,...r)=>a?.isCol&&!r.length?{path:`${a.path}/auto${++S.n}`}:{path:path(a,...r)};
  const collection=(a,...r)=>({isCol:true,path:path(a,...r)});
  const rec=ops=>({
    set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),
    update:(ref,v)=>ops.push({k:'update',path:ref.path,v}),
    delete:ref=>ops.push({k:'delete',path:ref.path}),
  });
  const runTransaction=async(_db,fn)=>{const ops=[];const tx={get:async ref=>({exists:()=>!!S.store[ref.path],data:()=>S.store[ref.path]}),...rec(ops)};const out=await fn(tx);apply(ops);return out;};
  return {doc,collection,runTransaction,serverTimestamp:()=>'TS',increment:n=>({__inc:n})};
});
import {saveHousingPhase,removeHousingPhase,addMaterialPurchase,removeMaterialPurchase,saveSinkingItem,allocateSinking,paySinkingItem} from '../src/data6.js';
const user={uid:'u1',displayName:'Me'},H='h';
const st=p=>S.store[`households/h/${p}`];
const keys=p=>Object.keys(S.store).filter(k=>k.startsWith(`households/h/${p}`));
beforeEach(()=>{S.store={};S.n=0;});

describe('Housing phases (F-67)',()=>{
  it('adds, edits and removes an empty phase',async()=>{
    S.store['households/h/funds/housing']={balance:0};
    const id=await saveHousingPhase(H,user,{name:'Foundation',estimate:250000});
    expect(st('funds/housing').phases[0]).toMatchObject({id,name:'Foundation',estimate:250000,order:0,items:[]});
    await saveHousingPhase(H,user,{id,name:'Foundation and footing',estimate:300000});
    expect(st('funds/housing').phases).toHaveLength(1);
    expect(st('funds/housing').phases[0]).toMatchObject({name:'Foundation and footing',estimate:300000});
    await removeHousingPhase(H,user,id);
    expect(st('funds/housing').phases).toEqual([]);
  });
  it('does not remove a phase that already has purchases',async()=>{
    S.store['households/h/funds/housing']={balance:0,phases:[{id:'p1',name:'Walls',estimate:1,items:[{id:'m1',item:'Bricks',amount:1}]}]};
    await expect(removeHousingPhase(H,user,'p1')).rejects.toThrow(/material/);
    expect(st('funds/housing').phases).toHaveLength(1);
  });
});

describe('material purchases (F-67, F-77)',()=>{
  it('logs the item and withdraws the same amount from Housing in one transaction',async()=>{
    S.store['households/h/funds/housing']={balance:500000,n:1,phases:[{id:'p1',name:'Foundation',estimate:250000,items:[]}]};
    S.store['households/h/accounts/a1']={balance:600000};
    await addMaterialPurchase(H,user,1,{phaseId:'p1',item:'Cement',quantity:100,unit:'bag',unitPrice:2000,supplier:'Shop A',date:'2026-12-05',method:'Cash',accountId:'a1'});
    const f=st('funds/housing'),item=f.phases[0].items[0];
    expect(f.balance).toBe(300000);
    expect(item).toMatchObject({item:'Cement',quantity:100,unit:'bag',unitPrice:2000,amount:200000,supplier:'Shop A',date:'2026-12-05'});
    expect(st('expenses/draw-'+item.id)).toMatchObject({amount:200000,categoryId:'funded',fundId:'housing',phaseId:'p1',periodId:'2026-12-01'});
    expect(st(`funds/housing/ledger/w-${item.id}`)).toMatchObject({amount:-200000,type:'withdrawal',balanceAfter:300000});
    expect(st('accounts/a1').balance).toBe(400000);
    expect(f.n).toBe(2);
  });
  it('refuses a purchase the Housing fund cannot cover and saves nothing',async()=>{
    S.store['households/h/funds/housing']={balance:100000,n:1,phases:[{id:'p1',name:'Foundation',estimate:250000,items:[]}]};
    const before=JSON.stringify(S.store);
    await expect(addMaterialPurchase(H,user,1,{phaseId:'p1',item:'Cement',quantity:100,unitPrice:2000,date:'2026-12-05'})).rejects.toThrow(/Not enough/);
    expect(JSON.stringify(S.store)).toBe(before);
  });
  it('undoes a purchase with a reversing ledger entry and keeps the expense history',async()=>{
    S.store['households/h/funds/housing']={balance:500000,n:1,phases:[{id:'p1',name:'Foundation',estimate:250000,items:[]}]};
    S.store['households/h/accounts/a1']={balance:600000};
    await addMaterialPurchase(H,user,1,{phaseId:'p1',item:'Cement',quantity:100,unitPrice:2000,date:'2026-12-05',accountId:'a1'});
    const item=st('funds/housing').phases[0].items[0];
    await removeMaterialPurchase(H,user,item.id);
    expect(st('funds/housing').balance).toBe(500000);
    expect(st('funds/housing').phases[0].items).toEqual([]);
    expect(st(`funds/housing/ledger/r-${item.id}`)).toMatchObject({amount:200000,type:'reversal',of:'withdrawal'});
    expect(st('expenses/draw-'+item.id).deleted).toBe(true);
    expect(st('accounts/a1').balance).toBe(600000);
    await expect(removeMaterialPurchase(H,user,item.id)).rejects.toThrow(/already removed/);
  });
});

describe('sinking-fund items (F-79)',()=>{
  it('adds an item and edits it without losing the amount already set aside',async()=>{
    S.store['households/h/funds/savings']={balance:0,buckets:{'s-ann':50000},sinking:[{id:'s1',name:'Insurance',target:50000,dueDate:'2027-06-10',saved:20000}]};
    await saveSinkingItem(H,user,{id:'s1',name:'Insurance renewal',target:60000,dueDate:'2027-07-01'});
    expect(st('funds/savings').sinking[0]).toMatchObject({name:'Insurance renewal',target:60000,dueDate:'2027-07-01',saved:20000});
    await saveSinkingItem(H,user,{name:'School items',target:10000,dueDate:'2027-01-10'});
    expect(st('funds/savings').sinking).toHaveLength(2);
    expect(st('funds/savings').sinking[1]).toMatchObject({name:'School items',saved:0,paid:0,done:false});
  });
  it('earmarks only the unassigned Annual & irregular money and can release it again',async()=>{
    S.store['households/h/funds/savings']={balance:0,buckets:{'s-ann':50000},sinking:[{id:'s1',name:'Insurance',target:50000,saved:0},{id:'s2',name:'School',target:50000,saved:0}]};
    await allocateSinking(H,user,'s1',{amount:20000,date:'2026-12-10'});
    expect(st('funds/savings').sinking[0].saved).toBe(20000);
    await expect(allocateSinking(H,user,'s2',{amount:40000,date:'2026-12-10'})).rejects.toThrow(/unassigned/);
    await allocateSinking(H,user,'s1',{amount:-5000,date:'2026-12-10'});
    expect(st('funds/savings').sinking[0].saved).toBe(15000);
  });
  it('pays an item from its own earmark and completes it when the target is reached',async()=>{
    S.store['households/h/funds/savings']={balance:100000,n:1,buckets:{'s-ann':50000,'s-gen':50000},sinking:[{id:'s1',name:'Insurance',target:30000,saved:20000,paid:0}]};
    await paySinkingItem(H,user,1,'s1',{amount:20000,date:'2026-12-10',method:'Cash'});
    expect(st('funds/savings')).toMatchObject({balance:80000,buckets:{'s-ann':30000,'s-gen':50000}});
    expect(st('funds/savings').sinking[0]).toMatchObject({saved:0,paid:20000,done:false});
    const ids=keys('expenses').filter(k=>k.includes('/expenses/draw-sink-'));
    expect(ids).toHaveLength(1);
    expect(st(ids[0].replace('households/h/',''))).toMatchObject({amount:20000,categoryId:'funded',fundId:'savings',bucket:'s-ann',sinkingId:'s1'});
    await allocateSinking(H,user,'s1',{amount:10000,date:'2026-12-10'});
    await paySinkingItem(H,user,1,'s1',{amount:10000,date:'2026-12-10',method:'Cash'});
    expect(st('funds/savings').sinking[0]).toMatchObject({saved:0,paid:30000,done:true,paidOn:'2026-12-10'});
    expect(st('funds/savings').balance).toBe(70000);
  });
  it('rejects a payment above what is set aside or above the remaining target',async()=>{
    S.store['households/h/funds/savings']={balance:100000,n:1,buckets:{'s-ann':50000},sinking:[{id:'s1',name:'Insurance',target:30000,saved:5000,paid:0}]};
    await expect(paySinkingItem(H,user,1,'s1',{amount:6000,date:'2026-12-10'})).rejects.toThrow(/set aside/);
    await expect(paySinkingItem(H,user,1,'s1',{amount:5000,date:''})).rejects.toThrow(/date/);
  });
});
