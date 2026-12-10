// Phase 4b: the Reports read layer. Uses an in-memory stand-in for Firestore reads, including the `in` queries.
import {describe,it,expect,vi} from 'vitest';
const S=vi.hoisted(()=>({store:{}}));
vi.mock('../src/firebase',()=>({db:{}}));
vi.mock('firebase/firestore',()=>{
  const collection=(db,...path)=>({path:path.join('/')});
  const where=(field,op,value)=>({field,op,value});
  const query=(ref,w)=>({path:ref.path,where:w});
  const getDocs=async ref=>{
    let rows=S.store[ref.path]||[];
    if(ref.where){const w=ref.where;rows=rows.filter(r=>w.value.includes(r[w.field]));}
    return {docs:rows.map(r=>({id:r.id,data:()=>{const {id,...v}=r;return v;}})),size:rows.length};
  };
  return {collection,where,query,getDocs};
});
import {loadReportData} from '../src/data4.js';

S.store={
  'households/h/periods':[{id:'2026-12-25'},{id:'2026-11-25'},{id:'2026-01-25'},{id:'2025-12-25'}],
  'households/h/periods/2026-12-25/summaries':[{id:'food',used:30000}],
  'households/h/periods/2026-11-25/summaries':[],
  'households/h/periods/2026-01-25/summaries':[{id:'food',used:10000}],
  'households/h/periods/2025-12-25/summaries':[{id:'food',used:20000}],
  'households/h/incomeReceipts':[
    {id:'r1',periodId:'2026-01-25',amount:150000,date:'2026-01-25'},
    {id:'r2',periodId:'2025-12-25',amount:999999,date:'2025-12-25'},
  ],
  'households/h/debtPayments':[
    {id:'p1',periodId:'2026-01-25',principal:5000,kind:'debt'},
    {id:'p2',periodId:'2025-12-25',principal:9999,kind:'debt'},
  ],
  'households/h/pawns/p1/renewals':[{id:'rn',renewedOn:'2026-04-01',interestPaid:300}],
  'households/h/funds/savings/ledger':[{id:'l1',date:'2026-01-05',amount:1000,type:'contribution'}],
  'households/h/funds/housing/ledger':[{id:'l2',date:'2026-02-05',amount:2000,type:'contribution'}],
  'households/h/funds/bike/ledger':[],
};

describe('loadReportData',()=>{
  it('loads period snapshots, receipts, payments and subcollection ledgers for the screen',async()=>{
    const d=await loadReportData('h',{periodId:'2026-12-25',startDay:25,year:'2026',pawns:[{id:'p1'}]});
    expect(d.periods.map(p=>p.id)).toEqual(['2026-12-25','2026-11-25','2026-01-25','2025-12-25']);
    expect(d.sumsByPeriod['2026-12-25']).toEqual({food:30000});
    expect(d.sumsByPeriod['2026-11-25']).toEqual({}); // a real period with no spending
    expect(d.sumsByPeriod['2026-10-25']).toBeUndefined(); // not a period, no summary
    expect(d.sumsByPeriod['2025-12-25']).toEqual({food:20000}); // same period last year
    expect(d.receipts.map(r=>r.id)).toEqual(['r1']); // 2025 receipt is outside the year/current query
    expect(d.debtPays.map(r=>r.id)).toEqual(['p1']);
    expect(d.renewals).toEqual([{id:'rn',renewedOn:'2026-04-01',interestPaid:300}]);
    expect(d.ledgers.map(l=>l.fundId).sort()).toEqual(['housing','savings']);
    expect(d.ledgers.reduce((s,l)=>s+l.amount,0)).toBe(3000);
  });
});
