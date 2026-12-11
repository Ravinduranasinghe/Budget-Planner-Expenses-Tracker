// F-189 quota-safe reads: opening Add must not read the whole ledger every time.
import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {loadHistory,compactExpenses,histKey,RECENT_TTL,OLDER_TTL} from '../src/lib/expcache';
import {categoryHistory,unusualExpense} from '../src/phase5/insights';

const mem=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i]??null,get length(){return m.size;},_m:m};};
const PIDS=['2026-07-01','2026-08-01','2026-09-01','2026-10-01','2026-11-01'];
const mkLedger=(n=2000)=>{const per={};for(let i=0;i<n;i++){const pid=[...PIDS,'2026-12-01'][i%6];(per[pid]=per[pid]||[]).push({id:`e${i}`,categoryId:['food','transport','essentials','misc'][i%4],amount:100+i%9*50});}return per;};
const counter=ledger=>{const c={reads:0,queries:0};return {c,fetchPeriod:async pid=>{const r=ledger[pid]||[];c.queries++;c.reads+=Math.max(1,r.length);return r;}};};
const D=864e5,T0=Date.parse('2026-12-11T08:00:00Z');

describe('F-189 expense history cache',()=>{
  it('keeps only net, live, non-opening amounts',()=>{
    expect(compactExpenses([{id:'a',categoryId:'food',amount:500,refunded:200},{id:'b',categoryId:'food',amount:100,deleted:true},{id:'c',categoryId:'food',amount:100,opening:true},{id:'d',categoryId:'food',amount:300,refunded:300},{id:'e',amount:50}]))
      .toEqual([{id:'a',categoryId:'food',amount:300}]);
  });
  it('reads each past period once, then serves the phone copy',async()=>{
    const {c,fetchPeriod}=counter(mkLedger()),store=mem();
    const a=await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store,now:T0});
    const first=c.reads;expect(c.queries).toBe(5);
    const b=await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store,now:T0+60e3});
    expect(c.reads).toBe(first);expect(b).toEqual(a);
  });
  it('refreshes only the latest finished period after 2 days, older ones after 30',async()=>{
    const {c,fetchPeriod}=counter(mkLedger()),store=mem();
    await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store,now:T0});c.queries=0;
    await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store,now:T0+RECENT_TTL+1});expect(c.queries).toBe(1);
    c.queries=0;await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store,now:T0+OLDER_TTL+1});expect(c.queries).toBe(5);
  });
  it('uses the stale copy when the read fails, and returns [] if there is none',async()=>{
    const store=mem(),ok=counter(mkLedger());
    const warm=await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod:ok.fetchPeriod,store,now:T0});
    const off=await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod:async()=>{throw new Error('offline');},store,now:T0+40*D});
    expect(off).toEqual(warm);
    expect(await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod:async()=>{throw new Error('x');},store:mem(),now:T0})).toEqual([]);
  });
  it('works with no storage, a full storage and a corrupt entry',async()=>{
    const {fetchPeriod}=counter(mkLedger());
    expect((await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store:null,now:T0})).length).toBeGreaterThan(0);
    const full={...mem(),setItem(){throw new Error('QuotaExceeded');}};
    expect((await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store:full,now:T0})).length).toBeGreaterThan(0);
    const bad=mem();bad.setItem(histKey('h',PIDS[0]),'{not json');
    expect((await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store:bad,now:T0})).length).toBeGreaterThan(0);
  });
  it('drops periods that left the window and never touches another household',async()=>{
    const {fetchPeriod}=counter(mkLedger()),store=mem();
    store.setItem(histKey('h','2025-01-01'),JSON.stringify({at:T0,rows:[]}));store.setItem(histKey('other','2025-01-01'),'x');
    await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store,now:T0});
    expect(store.getItem(histKey('h','2025-01-01'))).toBeNull();expect(store.getItem(histKey('other','2025-01-01'))).toBe('x');
  });
  it('still drives the unusual-expense check from the cached rows',async()=>{
    const {fetchPeriod}=counter(mkLedger());
    const rows=await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod,store:mem(),now:T0});
    expect(unusualExpense({amount:5000,history:categoryHistory(rows,'food')})).not.toBeNull();
    expect(unusualExpense({amount:300,history:categoryHistory(rows,'food')})).toBeNull();
  });
});

describe('F-189 daily read budget, 2,000 expenses, two phones',()=>{
  // The history part is measured with a counting reader. The live listeners are modelled from their limits in App.jsx
  // (expenses 100, history 50, summaries, categories and small collections); a real-phone count is still outstanding.
  const OPENS=20,ADDS=30,PHONES=2,LISTENER_DOCS_PER_OPEN=100+50+60+40+150+3*40,LIVE_UPDATES=ADDS*PHONES*4*2; // 4 docs touched per add, seen by both phones
  it('the old behaviour would have broken the free plan',()=>{
    const per=2000/6*6,old=PHONES*ADDS*per; // every Add read six periods in full
    expect(old).toBeGreaterThan(50000);
  });
  it('the cached behaviour stays well under 50,000 reads on the worst day (cold cache) and on an ordinary one',async()=>{
    const ledger=mkLedger();let worst=0,ordinary=0;
    const stores=[mem(),mem()],counters=[counter(ledger),counter(ledger)];
    for(let phone=0;phone<PHONES;phone++)for(let a=0;a<ADDS;a++)await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod:counters[phone].fetchPeriod,store:stores[phone],now:T0+a*60e3});
    const cold=counters.reduce((t,x)=>t+x.c.reads,0);
    worst=cold+PHONES*OPENS*LISTENER_DOCS_PER_OPEN+LIVE_UPDATES;
    counters.forEach(x=>{x.c.reads=0;});
    for(let phone=0;phone<PHONES;phone++)for(let a=0;a<ADDS;a++)await loadHistory({hid:'h',periodIds:PIDS,fetchPeriod:counters[phone].fetchPeriod,store:stores[phone],now:T0+D+a*60e3});
    ordinary=counters.reduce((t,x)=>t+x.c.reads,0)+PHONES*OPENS*LISTENER_DOCS_PER_OPEN+LIVE_UPDATES;
    expect(worst).toBeLessThan(50000);expect(ordinary).toBeLessThan(30000);
    expect(PHONES*ADDS*4).toBeLessThan(20000); // writes: expense + summary + history + device touch per add
  });
});

describe('F-189 wiring',()=>{
  const app=readFileSync('src/App.jsx','utf8'),d9=readFileSync('src/data9.js','utf8');
  it('reads past periods only and merges the live list for the current one',()=>{
    expect(app).toContain('[-5,-4,-3,-2,-1].map(k=>shiftPeriodId');
    expect(app).not.toMatch(/\[-5,-4,-3,-2,-1,0\]/);
    expect(app).toContain('history={[...expHistory,...exps]}');
  });
  it('queries one period at a time, never "in" over the whole window',()=>{
    expect(d9).toContain("where('periodId','==',pid)");
    expect(d9).not.toMatch(/loadExpenseHistory[^\n]*where\('periodId','in'/);
  });
});
