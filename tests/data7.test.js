// Phase 4e: close, reopen, restate, leftover transfer and start-day change against an in-memory transaction.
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
  const snapshot=ref=>{
    if(ref.isCol){
      const prefix=ref.path+'/',keys=Object.keys(S.store).filter(k=>k.startsWith(prefix)&&!k.slice(prefix.length).includes('/'));
      return {docs:keys.map(k=>({id:k.slice(prefix.length),data:()=>S.store[k]})),size:keys.length,exists:()=>true};
    }
    return {exists:()=>!!S.store[ref.path],data:()=>S.store[ref.path]};
  };
  const opsFor=ops=>({
    set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),
    update:(ref,v)=>ops.push({k:'update',path:ref.path,v}),
  });
  const runTransaction=async(_db,fn)=>{const ops=[];const tx={get:async ref=>snapshot(ref),...opsFor(ops)};const out=await fn(tx);apply(ops);return out;};
  return {doc,collection,runTransaction,getDocs:async ref=>snapshot(ref),serverTimestamp:()=>'TS',increment:n=>({__inc:n})};
});
import {closePeriod,reopenPeriod,markPeriodRestated,recordLeftoverTransfer,changePeriodStartDay,loadPeriods} from '../src/data7.js';
const user={uid:'u1',displayName:'Me'},H='h';
const st=p=>S.store[`households/h/${p}`];
const hist=()=>Object.keys(S.store).filter(k=>k.startsWith('households/h/history/')).map(k=>S.store[k]);

function seedPeriod(pid='p1'){
  S.store[`households/h/periods/${pid}`]={start:'2026-12-01',end:'2026-12-31',label:'2026-12',plan:{
    food:{name:'Food',planned:30000},savings:{name:'Savings',planned:12000},
  }};
  S.store['households/h/categories/food']={name:'Food',type:'spending',planned:30000};
  S.store['households/h/categories/savings']={name:'Savings',type:'fund',planned:12000};
  S.store[`households/h/periods/${pid}/summaries/food`]={used:20000};
  S.store[`households/h/periods/${pid}/summaries/savings`]={used:12000};
  S.store['households/h']={startDay:1,lastPeriod:pid};
}
beforeEach(()=>{S.store={};S.n=0;seedPeriod();});

describe('closing a period (F-178, F-210)',()=>{
  it('stores a close snapshot with the current plan and summaries',async()=>{
    const r=await closePeriod(H,user,'p1',{note:'Month done'});
    expect(r.version).toBe(1);
    expect(st('periods/p1')).toMatchObject({status:'closed',closedByName:'Me',closeVersion:1});
    expect(st('periods/p1').close).toMatchObject({used:32000,planned:42000,spendingUsed:20000,spendingPlanned:30000,leftover:10000,overspend:0,netLeftover:10000,note:'Month done',version:1});
    expect(st('periods/p1').close.sums).toEqual({food:20000,savings:12000});
    expect(st('periods/p1').close.plan).toEqual({food:30000,savings:12000});
    expect(hist().some(x=>x.action==='close'&&x.detail.includes('Closed 2026-12'))).toBe(true);
  });
  it('refuses a second close so no rollover can duplicate',async()=>{
    await closePeriod(H,user,'p1');
    await expect(closePeriod(H,user,'p1')).rejects.toThrow(/already closed/);
    expect(st('periods/p1').closeVersion).toBe(1);
    expect(hist().filter(x=>x.action==='close')).toHaveLength(1);
  });
  it('reopens only with a reason and keeps the reopen log',async()=>{
    await closePeriod(H,user,'p1');
    await expect(reopenPeriod(H,user,'p1',{})).rejects.toThrow(/reason/);
    await reopenPeriod(H,user,'p1',{reason:'Wrong date on a bill'});
    expect(st('periods/p1')).toMatchObject({status:'open',reopenedBy:'u1'});
    expect(st('periods/p1').reopenLog[0]).toMatchObject({by:'u1',byName:'Me',reason:'Wrong date on a bill'});
    expect(st('periods/p1').close.netLeftover).toBe(10000);
    expect(hist().some(x=>x.action==='reopen'&&x.reason==='Wrong date on a bill')).toBe(true);
  });
});

describe('restating a closed period (F-178)',()=>{
  it('marks the period restated once when spending changes later',async()=>{
    await closePeriod(H,user,'p1');
    S.store['households/h/periods/p1/summaries/food']={used:25000};
    const r=await markPeriodRestated(H,user,'p1',{reason:'Late receipt'});
    expect(r).toMatchObject({changed:true,status:'restated'});
    expect(r.changes[0]).toMatchObject({id:'food',name:'Food',usedDelta:5000});
    expect(st('periods/p1')).toMatchObject({status:'restated',restatedBy:'u1'});
    expect(st('periods/p1').restatements).toHaveLength(1);
    const again=await markPeriodRestated(H,user,'p1',{reason:'same'});
    expect(again).toMatchObject({changed:false,status:'restated'});
    expect(st('periods/p1').restatements).toHaveLength(1);
    expect(hist().filter(x=>x.action==='restate')).toHaveLength(1);
  });
  it('does nothing when the snapshot still matches or the period has no close',async()=>{
    await closePeriod(H,user,'p1');
    expect(await markPeriodRestated(H,user,'p1')).toMatchObject({changed:false});
    S.store['households/h/periods/p2']={start:'2027-01-01',end:'2027-01-31',label:'2027-01'};
    expect(await markPeriodRestated(H,user,'p2')).toMatchObject({changed:false,status:'open'});
  });
});

describe('leftover assignment (F-21, Addendum D)',()=>{
  it('moves only the net close leftover into a fund and writes the ledger',async()=>{
    await closePeriod(H,user,'p1');
    S.store['households/h/funds/savings']={balance:100000,buckets:{'s-gen':60000,'s-ann':40000},n:2,accountId:'a2'};
    S.store['households/h/accounts/a1']={balance:50000};
    S.store['households/h/accounts/a2']={balance:10000};
    const r=await recordLeftoverTransfer(H,user,{pid:'p1',fid:'savings',bucket:'s-gen',amount:6000,date:'2027-01-02',fromAccountId:'a1'});
    expect(r).toMatchObject({balance:106000,leftoverLeft:4000});
    expect(st('funds/savings')).toMatchObject({balance:106000,buckets:{'s-gen':66000,'s-ann':40000},n:3});
    expect(st('accounts/a1').balance).toBe(44000);
    expect(st('accounts/a2').balance).toBe(16000);
    expect(st('periods/p1')).toMatchObject({leftoverMoved:6000});
    expect(st('periods/p1').leftoverTransfers[0]).toMatchObject({amount:6000,fid:'savings',bucket:'s-gen',fromAccountId:'a1'});
    const led=Object.entries(S.store).find(([k])=>k.includes('/funds/savings/ledger/'))[1];
    expect(led).toMatchObject({type:'contribution',amount:6000,bucket:'s-gen',leftover:true,periodId:'p1',balanceAfter:106000});
    expect(hist().some(x=>x.action==='leftover'&&x.detail.includes('6,000'))).toBe(true);
  });
  it('refuses more than the leftover, an open period or a non-savings bucket',async()=>{
    await closePeriod(H,user,'p1');
    S.store['households/h/funds/savings']={balance:100000,buckets:{'s-gen':100000},n:2};
    await expect(recordLeftoverTransfer(H,user,{pid:'p1',fid:'savings',bucket:'s-gen',amount:12000,date:'2027-01-02'})).rejects.toThrow(/Only Rs\. 10,000/);
    await expect(recordLeftoverTransfer(H,user,{pid:'p1',fid:'savings',bucket:'nope',amount:1000,date:'2027-01-02'})).rejects.toThrow(/part of Savings/);
    S.store['households/h/periods/p2']={start:'2027-01-01',end:'2027-01-31',label:'2027-01'};
    await expect(recordLeftoverTransfer(H,user,{pid:'p2',fid:'savings',bucket:'s-gen',amount:1000,date:'2027-01-02'})).rejects.toThrow(/Close the period/);
  });
});

describe('start-day change after close (F-102)',()=>{
  it('changes the start day only when the next period begins after the closed period',async()=>{
    await closePeriod(H,user,'p1');
    await changePeriodStartDay(H,user,'p1',5,'2027-01-05');
    expect(S.store['households/h'].startDay).toBe(5);
    expect(hist().some(x=>x.action==='edit'&&x.detail.includes('start day changed to 5'))).toBe(true);
  });
  it('rejects a day that would overlap, an open period or a newer last period',async()=>{
    await closePeriod(H,user,'p1');
    await expect(changePeriodStartDay(H,user,'p1',6,'2027-01-05')).rejects.toThrow(/overlap/);
    S.store['households/h/periods/p2']={start:'2027-01-01',end:'2027-01-31',label:'2027-01'};
    await expect(changePeriodStartDay(H,user,'p2',5,'2027-01-05')).rejects.toThrow(/Close the latest/);
    S.store['households/h'].lastPeriod='p2';
    await expect(changePeriodStartDay(H,user,'p1',5,'2027-01-05')).rejects.toThrow(/Close the latest/);
  });
});

describe('recent periods',()=>{
  it('lists periods newest first',async()=>{
    S.store['households/h/periods/p0']={start:'2026-11-01',end:'2026-11-30',label:'2026-11'};
    const rows=await loadPeriods(H);
    expect(rows.map(r=>r.id)).toEqual(['p1','p0']);
  });
});
