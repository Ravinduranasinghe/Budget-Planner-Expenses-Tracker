// Phase 4b report reads. Everything here runs only when the Reports screen is open (quota-safe, F-189).
// getDocs is deliberate: it may be served from the local cache, so the screen still opens offline with the last copy.
import {collection,getDocs,query,where} from 'firebase/firestore';
import {db} from './firebase';
import {FUND_IDS} from './lib/funds';
import {shiftPeriodId} from './phase4/reports';

const chunk=(list,n)=>{const out=[];for(let i=0;i<list.length;i+=n)out.push(list.slice(i,i+n));return out;};
const read=(hid,path)=>getDocs(collection(db,'households',hid,...path)).then(s=>s.docs.map(d=>({id:d.id,...d.data()})));

// Receipts and debt payments are read with `in` on periodId (Firestore allows 30 values per query).
async function byPeriod(hid,name,ids,extra=[]){
  const out=[];
  for(const part of chunk([...new Set(ids)].filter(Boolean),30)){
    const s=await getDocs(query(collection(db,'households',hid,name),...extra,where('periodId','in',part)));
    out.push(...s.docs.map(d=>({id:d.id,...d.data()})));
  }
  return out;
}

export async function loadReportData(hid,{periodId,startDay=1,year,pawns=null}){
  const periods=(await read(hid,['periods'])).sort((a,b)=>String(b.id).localeCompare(String(a.id)));
  const known=new Set(periods.map(p=>p.id)),yearIds=periods.filter(p=>String(p.id).startsWith(`${year}-`)).map(p=>p.id);
  const compareIds=[-1,-2,-3,-12].map(k=>shiftPeriodId(periodId,k,startDay));
  const recentIds=[0,-1,-2,-3,-4,-5].map(k=>shiftPeriodId(periodId,k,startDay));
  const summaryIds=[...new Set([periodId,...compareIds,...recentIds,...yearIds])];
  const sumsByPeriod={};
  await Promise.all(summaryIds.map(async pid=>{
    const s=await getDocs(collection(db,'households',hid,'periods',pid,'summaries'));
    if(!s.size&&!known.has(pid))return;
    sumsByPeriod[pid]=Object.fromEntries(s.docs.map(d=>[d.id,d.data().used||0]));
  }));
  const payIds=[...new Set([...yearIds,periodId])];
  const pawnRows=pawns||await read(hid,['pawns']);
  const [receipts,debtPays,medical,renewalLists,...ledgers]=await Promise.all([
    byPeriod(hid,'incomeReceipts',payIds),
    byPeriod(hid,'debtPayments',payIds),
    // F-72: only fund draws (category 'funded', a handful a year), equality filters only so no composite index is needed.
    byPeriod(hid,'expenses',payIds,[where('categoryId','==','funded')]),
    Promise.all(pawnRows.map(p=>read(hid,['pawns',p.id,'renewals']))),
    ...FUND_IDS.map(fid=>read(hid,['funds',fid,'ledger']).then(rows=>rows.map(x=>({...x,fundId:fid})))),
  ]);
  return {periods,yearIds,sumsByPeriod,receipts,debtPays,medical,renewals:renewalLists.flat(),ledgers:ledgers.flat()};
}
