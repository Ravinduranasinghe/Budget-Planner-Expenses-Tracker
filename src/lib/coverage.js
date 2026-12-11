// F-46 / requirements 6.2: which line covers an overspent Spending category, and which line already did.
// Pure logic, no Firestore. Order of cover: Miscellaneous, then category buffers, then Savings (General), then Bike fund, then Housing fund.
// Nothing here moves money. A budget line is covered by a recorded transfer (F-20: used(from)+=amount, used(to)-=amount);
// a fund is covered by a fund draw on the Funds screen. This only shows the shortfall, what covered it, and what is proposed next.
export const MISC_ID='misc';
// A buffer is a sub-line flagged as one on the Plan screen (F-16), or the seeded lines simply named "Buffer".
export const isBuffer=sb=>!!sb&&!sb.archived&&(sb.buffer===true||/^buffer$/i.test(String(sb.name||'').trim()));
const n=v=>Number(v)||0,pos=v=>Math.max(0,n(v));

// Transfers into `catId` this period, net of money moved back out to the same line. [{fromId,amount,by,reason,at,count}]
export function coveredBy(catId,transfers=[]){
  const net=new Map();
  for(const t of transfers){
    if(!t||!(n(t.amount)>0)||t.from===t.to)continue; // a move between two sub-categories of one category changes no category budget (F-20)
    const into=t.to===catId,out=t.from===catId;if(!into&&!out)continue;
    const other=into?t.from:t.to,r=net.get(other)||{fromId:other,amount:0,by:null,reason:'',at:null,count:0};
    r.amount+=into?n(t.amount):-n(t.amount);r.count++;
    if(into){r.by=t.by??r.by;r.reason=t.reason||r.reason;r.at=t.at??r.at;}
    net.set(other,r);
  }
  return [...net.values()].filter(r=>r.amount>0);
}

// What each line could give right now, in cover order. Targets and fixed/debt/fund lines never give. Fund floor (F-176): never more than the balance.
export function coverSources({cats=[],sums={},subs={},funds={},targetIds=[]}={}){
  const spend=cats.filter(c=>c.type==='spending'&&!c.archived),left=c=>pos(n(c.planned)-n(sums[c.id])),out=[];
  const misc=spend.find(c=>c.id===MISC_ID&&!targetIds.includes(c.id));
  if(misc)out.push({key:'misc',kind:'line',id:misc.id,label:misc.name,capacity:left(misc)});
  for(const c of spend){
    if(c.id===MISC_ID||targetIds.includes(c.id))continue;
    // A buffer is part of its category's plan: it can give only what is unused in its buffer line(s) AND unused in the category.
    // Several buffer lines in one category count once, so the category's own room is never counted twice.
    const bufs=(c.subs||[]).filter(isBuffer);
    if(bufs.length)out.push({key:`buffer:${c.id}`,kind:'line',id:c.id,label:`${c.name} buffer`,capacity:Math.min(bufs.reduce((t,sb)=>t+pos(n(sb.planned)-n(subs[c.id]?.[sb.id])),0),left(c))});
  }
  out.push({key:'savings-general',kind:'fund',id:'savings',bucket:'s-gen',label:'Savings (General)',capacity:pos(funds.savings?.buckets?.['s-gen'])});
  out.push({key:'bike',kind:'fund',id:'bike',bucket:null,label:'Bike fund',capacity:pos(funds.bike?.balance)});
  out.push({key:'housing',kind:'fund',id:'housing',bucket:null,label:'Housing fund',capacity:pos(funds.housing?.balance)});
  return out;
}

// One row per Spending category that is over its plan or was covered this period.
//   shortfall = what the category was over by before any cover; covered = recorded cover; remaining = still over.
//   proposal  = [{key,kind,id,bucket,label,amount}] taken in order from remaining, sharing each source between categories so nothing is proposed twice.
//   uncovered = what no source can cover. Only categories with remaining>0 get a proposal.
export function overspendCoverage({cats=[],sums={},subs={},funds={},transfers=[]}={}){
  const spend=cats.filter(c=>c.type==='spending'&&!c.archived);
  const base=spend.map(c=>{const over=pos(n(sums[c.id])-n(c.planned)),by=coveredBy(c.id,transfers),covered=by.reduce((s,r)=>s+r.amount,0);
    return {id:c.id,name:c.name,planned:n(c.planned),used:n(sums[c.id]),remaining:over,covered,shortfall:over+covered,coveredBy:by};}).filter(r=>r.remaining>0||r.covered>0);
  const targets=base.filter(r=>r.remaining>0).map(r=>r.id);
  const pool=coverSources({cats,sums,subs,funds,targetIds:targets}).map(s=>({...s,left:s.capacity}));
  return base.map(r=>{
    let need=r.remaining;const proposal=[];
    for(const s of pool){if(need<=0)break;const take=Math.min(need,s.left);if(take<=0)continue;s.left-=take;need-=take;
      proposal.push({key:s.key,kind:s.kind,id:s.id,bucket:s.bucket??null,label:s.label,amount:take});}
    return {...r,proposal,uncovered:need};
  });
}
export const coverageTotals=rows=>({over:rows.reduce((s,r)=>s+r.remaining,0),covered:rows.reduce((s,r)=>s+r.covered,0),uncovered:rows.reduce((s,r)=>s+r.uncovered,0)});
