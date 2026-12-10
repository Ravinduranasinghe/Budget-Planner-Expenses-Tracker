// Phase 4f category administration (Requirements v2.6, F-18).
// Past expenses are moved first, then one batch writes the summaries, stored plans, categories and history.
// No financial balance changes here: this only re-labels budget lines, so no rules deploy is needed.
import {doc,collection,getDocs,query,where,limit,writeBatch,serverTimestamp} from 'firebase/firestore';
import {db} from './firebase';
import {fmt} from './lib/money';
import {canMerge,canMoveSub,mergeSummary,mergePlanEntry,mergedCategory,moveSubInPlan,moveSubInCategory,moveSubSummary} from './phase4/merge';

const R=(hid,...p)=>doc(db,'households',hid,...p);
const num=v=>Number.isFinite(v)?v:0;
const clean=v=>String(v||'').trim();
const CHUNK=400;
const online=()=>typeof navigator==='undefined'||navigator.onLine!==false;
const log=(b,hid,user,e)=>b.set(doc(collection(db,'households',hid,'history')),{by:user.uid,at:serverTimestamp(),...e});

// Expenses are moved in chunks because a batch is capped. Retrying continues where the last chunk stopped.
// Soft-deleted entries move too, so history still points at the right line.
async function moveExpenses(hid,fromId,toId,subId=null){
  let moved=0,live=0;const byPeriod={};
  for(;;){
    const filters=[where('categoryId','==',fromId)];
    if(subId)filters.push(where('subId','==',subId));
    const snap=await getDocs(query(collection(db,'households',hid,'expenses'),...filters,limit(CHUNK)));
    if(snap.empty)break;
    const b=writeBatch(db);
    for(const d of snap.docs){
      const x=d.data();
      b.update(d.ref,{categoryId:toId,rev:(x.rev||0)+1});moved++;
      if(!x.deleted&&!x.fundId){
        live++;const pid=x.periodId||'';const row=byPeriod[pid]||(byPeriod[pid]={live:0,amount:0});
        row.live++;row.amount+=num(x.amount);
      }
    }
    await b.commit();
  }
  return {moved,live,byPeriod};
}
const summaries=(hid,pid)=>getDocs(collection(db,'households',hid,'periods',pid,'summaries'));
const summaryRef=(hid,pid,cid)=>R(hid,'periods',pid,'summaries',cid);
const periodRef=(hid,pid)=>R(hid,'periods',pid);
const planUpdate=(b,hid,pid,plan)=>b.update(periodRef(hid,pid),{plan,updatedAt:serverTimestamp()});

// F-18: merge one category into another. The source is archived, never deleted, so old history still resolves.
export async function mergeCategories(hid,user,source,target,{reason}={}){
  if(!online())throw new Error('This needs a connection.');
  const check=canMerge(source,target);if(!check.ok)throw new Error(check.error);
  const why=clean(reason);if(!why)throw new Error('A reason is required to merge categories');
  const periods=(await getDocs(collection(db,'households',hid,'periods'))).docs.map(d=>({id:d.id,...d.data()}));
  // The final batch is atomic; keep it comfortably below the 500-write cap.
  if(periods.length*5+4>450)throw new Error('Too many stored periods to merge in one step. Archive the source category instead.');
  const moved=await moveExpenses(hid,source.id,target.id);
  const b=writeBatch(db);
  b.update(R(hid,'categories',source.id),{archived:true,mergedInto:target.id,mergedAt:serverTimestamp()});
  b.update(R(hid,'categories',target.id),mergedCategory(source,target));
  for(const p of periods){
    const docs=(await summaries(hid,p.id)).docs;
    const src=docs.find(d=>d.id===source.id),tgt=docs.find(d=>d.id===target.id);
    if(src){
      b.set(summaryRef(hid,p.id,target.id),mergeSummary(src.data(),tgt?.data()));
      b.delete(summaryRef(hid,p.id,source.id));
    }
    if(p.plan&&p.plan[source.id])planUpdate(b,hid,p.id,mergePlanEntry(p.plan,source.id,target.id,target.name,p.plan[target.id]));
  }
  log(b,hid,user,{entity:'category',entityId:source.id,action:'merge',
    old:{id:source.id,name:source.name,planned:num(source.planned)},
    new:{id:target.id,name:target.name,planned:num(target.planned)+num(source.planned)},
    detail:`Merged "${source.name}" into "${target.name}" (${fmt(source.planned)} added to the plan); ${moved.moved} past entr${moved.moved===1?'y':'ies'} moved`,
    reason:why});
  await b.commit();
  return {moved:moved.moved,source:source.id,target:target.id};
}

// F-18: move one sub-category to another parent. Its entries and summaries move with it; the parent totals stay put.
export async function moveSubcategory(hid,user,from,to,sub,{reason}={}){
  if(!online())throw new Error('This needs a connection.');
  const check=canMoveSub(from,to,sub);if(!check.ok)throw new Error(check.error);
  const why=clean(reason);if(!why)throw new Error('A reason is required to move a sub-category');
  const periods=(await getDocs(collection(db,'households',hid,'periods'))).docs.map(d=>({id:d.id,...d.data()}));
  if(periods.length*5+4>450)throw new Error('Too many stored periods to move a sub-category in one step.');
  const moved=await moveExpenses(hid,from.id,to.id,sub.id);
  const cats=moveSubInCategory(from,to,sub.id);
  const b=writeBatch(db);
  b.update(R(hid,'categories',from.id),cats.from);
  b.update(R(hid,'categories',to.id),cats.to);
  for(const p of periods){
    const docs=(await summaries(hid,p.id)).docs;
    const src=docs.find(d=>d.id===from.id),tgt=docs.find(d=>d.id===to.id);
    const count=moved.byPeriod[p.id]?.live||0,fallback=moved.byPeriod[p.id]?.amount||0;
    if(src||tgt||count){
      const next=moveSubSummary(src?.data(),tgt?.data(),sub.id,count,fallback);
      if(src)b.set(summaryRef(hid,p.id,from.id),next.source);
      if(tgt||count)b.set(summaryRef(hid,p.id,to.id),next.target);
    }
    if(p.plan&&p.plan[from.id]&&(p.plan[from.id].subs||[]).some(x=>x.id===sub.id))planUpdate(b,hid,p.id,moveSubInPlan(p.plan,from.id,to.id,sub.id,p.plan[to.id]||{name:to.name,planned:to.planned,subs:[]}));
  }
  log(b,hid,user,{entity:'subcategory',entityId:sub.id,action:'move',
    old:{parent:from.id,parentName:from.name,sub:sub.name,planned:num(sub.planned)},
    new:{parent:to.id,parentName:to.name},
    detail:`Moved sub-category "${sub.name}" from "${from.name}" to "${to.name}" (${moved.moved} past entr${moved.moved===1?'y':'ies'} moved)`,
    reason:why});
  await b.commit();
  return {moved:moved.moved};
}
