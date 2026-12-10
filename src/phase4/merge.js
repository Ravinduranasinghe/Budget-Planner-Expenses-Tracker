// Phase 4f pure helpers for merging categories and moving a sub-category (Requirements v2.6, F-18).
// No Firebase and no DOM: the data layer reads the documents, these helpers decide the new values.
const num=v=>Number.isFinite(v)?v:0;
const copy=v=>JSON.parse(JSON.stringify(v??null));
const MOVE_TYPES=new Set(['spending','fixed']);

// Merging a fund or debt category would break the link to its fund or debt records.
function movable(c){return MOVE_TYPES.has(c?.type||'spending');}

export function canMerge(source,target){
  if(!source||!target)return {ok:false,error:'Choose a category to merge into'};
  if(source.id===target.id)return {ok:false,error:'Choose two different categories'};
  if(source.archived)return {ok:false,error:`"${source.name}" is already archived`};
  if(target.archived)return {ok:false,error:`"${target.name}" is archived; restore it first`};
  if((source.type||'spending')!==(target.type||'spending'))return {ok:false,error:'Merge works within the same category type'};
  if(!movable(source)||!movable(target))return {ok:false,error:'Only spending and fixed categories can be merged; funds and debt stay separate'};
  return {ok:true};
}
export function canMoveSub(from,to,sub){
  if(!from||!to||!sub)return {ok:false,error:'Choose a sub-category and a destination'};
  if(sub.archived)return {ok:false,error:'That sub-category is no longer there'};
  if(from.id===to.id)return {ok:false,error:'Choose a different parent category'};
  if(from.archived||to.archived)return {ok:false,error:'Restore the category first'};
  if((from.type||'spending')!==(to.type||'spending'))return {ok:false,error:'Move a sub-category within the same category type'};
  if(!movable(from)||!movable(to))return {ok:false,error:'Only spending and fixed sub-categories can move'};
  if(!(from.subs||[]).some(s=>s.id===sub.id&&!s.archived))return {ok:false,error:'That sub-category is no longer there'};
  return {ok:true};
}

// Two sub-category lists merged by id; duplicate ids add their planned amounts instead of overwriting.
export function mergeSubs(a=[],b=[]){
  const out=(a||[]).map(s=>({...s}));
  for(const s of b||[]){
    const i=out.findIndex(x=>x.id===s.id);
    if(i<0)out.push({...s});
    else out[i]={...out[i],...s,planned:num(out[i].planned)+num(s.planned)};
  }
  return out;
}
export function mergeSummary(source,target){
  const subs={...(target?.subs||{})};
  for(const [id,v] of Object.entries(source?.subs||{}))subs[id]=num(subs[id])+num(v);
  return {used:num(source?.used)+num(target?.used),count:num(source?.count)+num(target?.count),subs};
}
// The stored period snapshots move with the live plan, so an old period does not keep a phantom line.
export function mergePlanEntry(plan,sourceId,targetId,targetName='',targetFallback={}){
  const out=copy(plan)||{},source=out[sourceId];
  if(!source)return out;
  const target=out[targetId]||{name:targetName||targetFallback.name||targetId,planned:num(targetFallback.planned),subs:targetFallback.subs||[]};
  out[targetId]={name:target.name||targetName||targetId,planned:num(target.planned)+num(source.planned),subs:mergeSubs(source.subs,target.subs)};
  delete out[sourceId];
  return out;
}
export function mergedCategory(source,target){
  return {planned:num(target.planned)+num(source.planned),subs:mergeSubs(source.subs,target.subs)};
}

// A sub-category keeps its planned amount when it changes parent. The parent totals do not change:
// sub-categories are an itemised breakdown of the parent's budget, not extra money on top of it.
export function moveSubInPlan(plan,fromId,toId,subId,toFallback={}){
  const out=copy(plan)||{},from=out[fromId],sub=(from?.subs||[]).find(s=>s.id===subId);
  if(!from||!sub)return out;
  const target=out[toId]||{name:toFallback.name||toId,planned:num(toFallback.planned),subs:toFallback.subs||[]};
  out[fromId]={...from,subs:(from.subs||[]).filter(s=>s.id!==subId)};
  out[toId]={...target,subs:mergeSubs((target.subs||[]).filter(s=>s.id!==subId),[{...sub,archived:false}])};
  return out;
}
export function moveSubInCategory(from,to,subId){
  const sub=(from?.subs||[]).find(s=>s.id===subId);
  if(!sub)return null;
  return {
    from:{subs:(from.subs||[]).filter(s=>s.id!==subId)},
    to:{subs:mergeSubs((to?.subs||[]).filter(s=>s.id!==subId),[{...sub,archived:false}])},
  };
}
// The stored sub total is authoritative because it already accounts for refunds; `fallback` covers a missing doc.
export function moveSubSummary(source,target,subId,liveCount=0,fallback=0){
  const hasSub=!!(source?.subs&&Object.prototype.hasOwnProperty.call(source.subs,subId));
  const amount=hasSub?num(source.subs[subId]):num(fallback);
  const sourceSubs={...(source?.subs||{})};delete sourceSubs[subId];
  const targetSubs={...(target?.subs||{})};targetSubs[subId]=num(targetSubs[subId])+amount;
  return {
    source:{used:Math.max(0,num(source?.used)-amount),count:Math.max(0,num(source?.count)-num(liveCount)),subs:sourceSubs},
    target:{used:num(target?.used)+amount,count:num(target?.count)+num(liveCount),subs:targetSubs},
  };
}
