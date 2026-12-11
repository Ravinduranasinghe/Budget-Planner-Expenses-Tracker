// Phase 5a writes. Settings live on the household document; the rules already let either member update it (members list untouched).
import {doc,updateDoc,collection,getDocs,query,where} from 'firebase/firestore';
import {db} from './firebase';
import {cleanInsightSettings} from './phase5/insights';
import {pastTicks} from './lib/shop';
import {loadHistory} from './lib/expcache';
export function saveInsightSettings(hid,x){const o=cleanInsightSettings(x);return Object.keys(o).length?updateDoc(doc(db,'households',hid),o):Promise.resolve();}
// Reads for the insight features. getDocs may answer from the local cache, so they also work offline.
const rows=s=>s.docs.map(d=>({id:d.id,...d.data()}));
// F-189: PAST periods only (the live listener has the current one), one period per query, cached on the phone (lib/expcache).
const phoneStore=()=>{try{return window.localStorage;}catch{return null;}};
export const loadExpenseHistory=(hid,periodIds,store=phoneStore())=>loadHistory({hid,periodIds,store,fetchPeriod:pid=>getDocs(query(collection(db,'households',hid,'expenses'),where('periodId','==',pid))).then(rows)});
// Oldest first; a period with no summaries has no records and is dropped.
export async function loadPeriodSums(hid,periodIds){
  const out=await Promise.all(periodIds.map(async id=>{const s=await getDocs(collection(db,'households',hid,'periods',id,'summaries'));return s.size?{id,sums:Object.fromEntries(s.docs.map(d=>[d.id,d.data().used||0]))}:null;}));
  return out.filter(Boolean);
}
// F-58: ticked items from the lists of up to 12 earlier or current periods, oldest first.
export async function loadPastItems(hid,currentPeriodId){
  const lists=rows(await getDocs(collection(db,'households',hid,'lists'))).filter(l=>l.periodId&&l.periodId<=currentPeriodId).sort((a,b)=>a.periodId.localeCompare(b.periodId));
  const recent=[...new Set(lists.map(l=>l.periodId))].slice(-12);
  const items=await Promise.all(lists.filter(l=>recent.includes(l.periodId)).map(l=>getDocs(collection(db,'households',hid,'lists',l.id,'items')).then(rows)));
  return pastTicks(items.flat());
}
