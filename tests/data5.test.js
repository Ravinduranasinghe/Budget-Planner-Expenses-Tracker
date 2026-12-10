// Phase 4c: goal writes on the fund document, against an in-memory Firestore transaction.
import {describe,it,expect,vi,beforeEach} from 'vitest';
const S=vi.hoisted(()=>({store:{},n:0}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const merge=(old,v)=>{const o={...(old||{})};for(const [k,x] of Object.entries(v)){if(x&&typeof x==='object'&&!Array.isArray(x))o[k]=merge(o[k],x);else o[k]=x;}return o;};
  const apply=ops=>{for(const o of ops)S.store[o.path]=o.o?.merge?merge(S.store[o.path],o.v):merge({},o.v);};
  const path=(a,...r)=>[...(a?.path?[a.path]:[]),...r].join('/');
  const doc=(a,...r)=>a?.isCol&&!r.length?{path:`${a.path}/auto${++S.n}`}:{path:path(a,...r)};
  const collection=(a,...r)=>({isCol:true,path:path(a,...r)});
  const rec=ops=>({set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o})});
  const runTransaction=async(_db,fn)=>{const ops=[];const tx={get:async ref=>({exists:()=>!!S.store[ref.path],data:()=>S.store[ref.path]}),...rec(ops)};await fn(tx);apply(ops);};
  return {doc,collection,runTransaction,serverTimestamp:()=>'TS'};
});
import {saveGoalEstimate,savePriceQuote,saveEmergencyTarget} from '../src/data5.js';
const user={uid:'u1',displayName:'Me'},H='h';
const st=p=>S.store[`households/h/${p}`];
beforeEach(()=>{S.store={};S.n=0;});

describe('goal estimate history (F-63)',()=>{
  it('sets the current estimate and keeps a dated history with the balance at each date',async()=>{
    S.store['households/h/funds/bike']={balance:100000};
    await saveGoalEstimate(H,user,'bike',{amount:400000,date:'2026-12-01',source:'Dealer'});
    expect(st('funds/bike')).toMatchObject({estimate:400000,estimateDate:'2026-12-01',estimateSource:'Dealer'});
    expect(st('funds/bike').estimates[0]).toMatchObject({date:'2026-12-01',amount:400000,balance:100000,source:'Dealer'});
    expect(st('funds/bike').priceLog.find(e=>e.kind==='estimate')).toMatchObject({amount:400000,label:'Goal estimate'});
  });
  it('keeps history sorted and replaces the figure for the same date',async()=>{
    S.store['households/h/funds/bike']={balance:100000};
    await saveGoalEstimate(H,user,'bike',{amount:400000,date:'2026-12-01'});
    await saveGoalEstimate(H,user,'bike',{amount:410000,date:'2026-12-01'});
    expect(st('funds/bike').estimates).toHaveLength(1);
    expect(st('funds/bike').estimate).toBe(410000);
    expect(st('funds/bike').priceLog.filter(e=>e.kind==='estimate')).toHaveLength(1);
    await saveGoalEstimate(H,user,'bike',{amount:390000,date:'2026-09-01'});
    expect(st('funds/bike').estimates.map(e=>e.amount)).toEqual([390000,410000]);
  });
  it('refuses a missing estimate and saves nothing',async()=>{
    const before=JSON.stringify(S.store);
    await expect(saveGoalEstimate(H,user,'bike',{amount:0,date:'2026-12-01'})).rejects.toThrow(/estimate/);
    await expect(saveGoalEstimate(H,user,'bike',{amount:1,date:''})).rejects.toThrow(/date/);
    expect(JSON.stringify(S.store)).toBe(before);
  });
});

describe('price quotes (F-65)',()=>{
  it('appends a dated quote without changing the current estimate',async()=>{
    S.store['households/h/funds/housing']={balance:1,estimate:400000,estimates:[{date:'2026-12-01',amount:400000}]};
    await savePriceQuote(H,user,'housing',{amount:2200,date:'2026-12-05',label:'Cement 50kg',source:'Shop A'});
    expect(st('funds/housing').estimate).toBe(400000);
    expect(st('funds/housing').priceLog.at(-1)).toMatchObject({label:'Cement 50kg',amount:2200,kind:'quote',source:'Shop A'});
  });
  it('needs an item and a price',async()=>{
    S.store['households/h/funds/housing']={balance:1};
    await expect(savePriceQuote(H,user,'housing',{amount:0,date:'2026-12-05',label:'Cement'})).rejects.toThrow(/price/);
    await expect(savePriceQuote(H,user,'housing',{amount:1,date:'',label:'Cement'})).rejects.toThrow(/date/);
  });
});

describe('emergency target (F-78)',()=>{
  it('stores months or a fixed amount on the Savings fund',async()=>{
    await saveEmergencyTarget(H,user,{mode:'months',months:4});
    expect(st('funds/savings').emergency).toEqual({mode:'months',months:4,amount:null});
    await saveEmergencyTarget(H,user,{mode:'fixed',amount:300000,months:3});
    expect(st('funds/savings').emergency).toEqual({mode:'fixed',months:3,amount:300000});
  });
  it('rejects a fixed target of zero',async()=>{
    const before=JSON.stringify(S.store);
    await expect(saveEmergencyTarget(H,user,{mode:'fixed',amount:0})).rejects.toThrow(/fixed/);
    expect(JSON.stringify(S.store)).toBe(before);
  });
});
