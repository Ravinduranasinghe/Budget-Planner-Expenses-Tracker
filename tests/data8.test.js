// Phase 4f: merging categories and moving a sub-category against an in-memory Firestore mock (F-18).
import {describe,it,expect,vi,beforeEach} from 'vitest';
const S=vi.hoisted(()=>({store:{},n:0}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const isInc=x=>x&&typeof x==='object'&&'__inc' in x;
  const merge=(old,v)=>{const o={...(old||{})};for(const [k,x] of Object.entries(v)){if(isInc(x))o[k]=(o[k]||0)+x.__inc;else if(x&&typeof x==='object'&&!Array.isArray(x))o[k]=merge(o[k],x);else o[k]=x;}return o;};
  const apply=ops=>{for(const o of ops){
    if(o.k==='delete'){delete S.store[o.path];continue;}
    if(o.k==='update'){S.store[o.path]={...(S.store[o.path]||{}),...o.v};continue;}
    S.store[o.path]=o.o?.merge?merge(S.store[o.path],o.v):merge({},o.v);
  }};
  const path=(a,...r)=>[...(a?.path?[a.path]:[]),...r].join('/');
  const doc=(a,...r)=>a?.isCol&&!r.length?{path:`${a.path}/auto${++S.n}`}:{path:path(a,...r)};
  const collection=(a,...r)=>({isCol:true,path:path(a,...r)});
  const where=(field,op,value)=>({f:true,field,op,value});
  const limit=n=>({lim:n});
  const query=(ref,...parts)=>({...ref,filters:parts.filter(p=>p.f),lim:parts.find(p=>p.lim)?.lim});
  const direct=base=>{const prefix=base+'/';return Object.keys(S.store).filter(k=>k.startsWith(prefix)&&!k.slice(prefix.length).includes('/'));};
  const getDocs=async ref=>{
    let keys=direct(ref.path);
    for(const f of ref.filters||[])keys=keys.filter(k=>S.store[k]?.[f.field]===f.value);
    if(ref.lim)keys=keys.slice(0,ref.lim);
    return {empty:keys.length===0,docs:keys.map(k=>({id:k.slice(ref.path.length+1),ref:{path:k},data:()=>S.store[k]})),size:keys.length};
  };
  function writeBatch(){
    const ops=[];
    return {
      set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),
      update:(ref,v)=>ops.push({k:'update',path:ref.path,v}),
      delete:ref=>ops.push({k:'delete',path:ref.path}),
      commit:async()=>{apply(ops);ops.length=0;},
    };
  }
  return {doc,collection,query,where,limit,getDocs,writeBatch,serverTimestamp:()=>'TS',increment:n=>({__inc:n})};
});
import {mergeCategories,moveSubcategory} from '../src/data8.js';
const user={uid:'u1',displayName:'Me'},H='h';
const st=p=>S.store[`households/h/${p}`];
const hist=()=>Object.keys(S.store).filter(k=>k.startsWith('households/h/history/')).map(k=>S.store[k]);

function seed(){
  S.store['households/h']={startDay:1,lastPeriod:'p2'};
  S.store['households/h/categories/food']={id:'food',name:'Food',type:'spending',planned:30000,subs:[
    {id:'f-out',name:'Eating out',planned:20000},{id:'f-snk',name:'Snacks',planned:5000}]};
  S.store['households/h/categories/transport']={id:'transport',name:'Transport',type:'spending',planned:9000,subs:[]};
  S.store['households/h/categories/savings']={id:'savings',name:'Savings',type:'fund',planned:12000,subs:[]};
  S.store['households/h/periods/p1']={start:'2026-12-01',end:'2026-12-31',label:'2026-12',plan:{
    food:{name:'Food',planned:30000,subs:[{id:'f-out',name:'Eating out',planned:20000},{id:'f-snk',name:'Snacks',planned:5000}]},
    transport:{name:'Transport',planned:9000,subs:[]},
  }};
  S.store['households/h/periods/p2']={start:'2027-01-01',end:'2027-01-31',label:'2027-01',plan:{
    food:{name:'Food',planned:30000,subs:[{id:'f-out',name:'Eating out',planned:20000},{id:'f-snk',name:'Snacks',planned:5000}]},
    transport:{name:'Transport',planned:9000,subs:[]},
  }};
  S.store['households/h/periods/p1/summaries/food']={used:37000,count:4,subs:{'f-out':35000}};
  S.store['households/h/periods/p1/summaries/transport']={used:4000,count:2,subs:{}};
  S.store['households/h/periods/p2/summaries/food']={used:20000,count:1,subs:{'f-out':20000}};
  S.store['households/h/periods/p2/summaries/transport']={used:0,count:0,subs:{}};
  S.store['households/h/expenses/e1']={categoryId:'food',subId:'f-out',periodId:'p1',amount:30000};
  S.store['households/h/expenses/e2']={categoryId:'food',subId:'f-out',periodId:'p1',amount:5000,deleted:true};
  S.store['households/h/expenses/e3']={categoryId:'food',subId:'f-out',periodId:'p2',amount:20000};
  S.store['households/h/expenses/e4']={categoryId:'food',periodId:'p1',amount:1000};
  S.store['households/h/expenses/e5']={categoryId:'food',subId:'f-out',periodId:'p1',amount:7000,fundId:'s-ann'};
}
const food=()=>st('categories/food'),transport=()=>st('categories/transport');
beforeEach(()=>{S.store={};S.n=0;seed();});

describe('merging categories (F-18)',()=>{
  it('moves every past entry, merges summaries and stored plans, then archives the source',async()=>{
    const r=await mergeCategories(H,user,food(),transport(),{reason:'Combine food and transport'});
    expect(r).toEqual({moved:5,source:'food',target:'transport'});
    for(const id of ['e1','e2','e3','e4','e5'])expect(st(`expenses/${id}`).categoryId).toBe('transport');
    expect(st('expenses/e1').rev).toBe(1);
    expect(food()).toMatchObject({archived:true,mergedInto:'transport'});
    expect(transport().planned).toBe(39000);
    expect(transport().subs.map(s=>s.id)).toEqual(['f-out','f-snk']);
    expect(st('periods/p1/summaries/transport')).toEqual({used:41000,count:6,subs:{'f-out':35000}});
    expect(st('periods/p1/summaries/food')).toBeUndefined();
    expect(st('periods/p2/summaries/transport')).toEqual({used:20000,count:1,subs:{'f-out':20000}});
    expect(st('periods/p1').plan.food).toBeUndefined();
    expect(st('periods/p1').plan.transport).toMatchObject({planned:39000});
    expect(st('periods/p1').plan.transport.subs.map(s=>s.id)).toEqual(['f-out','f-snk']);
    const h=hist().find(x=>x.action==='merge');
    expect(h).toMatchObject({entity:'category',entityId:'food',reason:'Combine food and transport'});
    expect(h.detail).toContain('5 past entries moved');
  });
  it('requires a reason and keeps fund categories out of a merge',async()=>{
    await expect(mergeCategories(H,user,food(),transport(),{})).rejects.toThrow(/reason is required/);
    await expect(mergeCategories(H,user,food(),st('categories/savings'),{reason:'x'})).rejects.toThrow(/same category type/);
    expect(food().archived).toBeUndefined();
  });
  it('refuses to run offline',async()=>{
    vi.stubGlobal('navigator',{onLine:false});
    await expect(mergeCategories(H,user,food(),transport(),{reason:'x'})).rejects.toThrow(/connection/);
    vi.unstubAllGlobals();
    expect(food().archived).toBeUndefined();
  });
});

describe('moving a sub-category (F-18)',()=>{
  it('moves its past entries, summaries and plan line while the parent budgets stay put',async()=>{
    const sub=food().subs[0];
    const r=await moveSubcategory(H,user,food(),transport(),sub,{reason:'Eating out belongs with transport'});
    expect(r).toEqual({moved:4});
    for(const id of ['e1','e2','e3','e5'])expect(st(`expenses/${id}`).categoryId).toBe('transport');
    expect(st('expenses/e4').categoryId).toBe('food');
    expect(food()).toMatchObject({planned:30000});
    expect(food().subs.map(s=>s.id)).toEqual(['f-snk']);
    expect(transport()).toMatchObject({planned:9000});
    expect(transport().subs.map(s=>s.id)).toEqual(['f-out']);
    expect(st('periods/p1/summaries/food')).toEqual({used:2000,count:3,subs:{}});
    expect(st('periods/p1/summaries/transport')).toEqual({used:39000,count:3,subs:{'f-out':35000}});
    expect(st('periods/p2/summaries/food')).toEqual({used:0,count:0,subs:{}});
    expect(st('periods/p2/summaries/transport')).toEqual({used:20000,count:1,subs:{'f-out':20000}});
    expect(st('periods/p1').plan.food.planned).toBe(30000);
    expect(st('periods/p1').plan.food.subs.map(s=>s.id)).toEqual(['f-snk']);
    expect(st('periods/p1').plan.transport.planned).toBe(9000);
    expect(st('periods/p1').plan.transport.subs.map(s=>s.id)).toEqual(['f-out']);
    const h=hist().find(x=>x.action==='move');
    expect(h).toMatchObject({entity:'subcategory',entityId:'f-out',reason:'Eating out belongs with transport'});
    expect(h.detail).toContain('from "Food" to "Transport"');
  });
  it('requires a reason and refuses a missing or archived sub-category',async()=>{
    await expect(moveSubcategory(H,user,food(),transport(),food().subs[0],{})).rejects.toThrow(/reason is required/);
    await expect(moveSubcategory(H,user,food(),transport(),{id:'gone',name:'Gone'},{reason:'x'})).rejects.toThrow(/no longer there/);
  });
});
