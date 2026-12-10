// Phase 4d pure Housing phase and material aggregation (Requirements v2.6, F-67, F-75, F-77).
// No Firebase and no DOM: the Housing fund document holds the phase list, this file only reads and totals it.
const num=v=>Number.isFinite(v)?v:0;
const clean=v=>String(v||'').trim();
const byOrder=(a,b)=>a.order-b.order||a.name.localeCompare(b.name);

const material=(x,i)=>({
  id:x.id||`mat-${x.date||i}-${i}`,
  item:clean(x.item)||'Material',
  quantity:num(x.quantity),
  unit:clean(x.unit),
  unitPrice:num(x.unitPrice),
  amount:Math.round(num(x.quantity)*num(x.unitPrice)),
  supplier:clean(x.supplier),
  date:String(x.date||''),
});

const phase=(p,i)=>({
  id:p.id||`phase-${i}`,
  name:clean(p.name)||`Phase ${i+1}`,
  estimate:num(p.estimate),
  order:Number.isFinite(p.order)?p.order:i,
  items:(Array.isArray(p.items)?p.items:[]).map(material),
});

// F-67: the phases the household defines, in the order they were added.
export function housingPhases(fund){
  const raw=fund?.phases||fund?.housingPhases||[];
  return (Array.isArray(raw)?raw:[]).map(phase).sort(byOrder);
}
export function phaseTotals(p){
  const spent=(p?.items||[]).reduce((s,x)=>s+(Number.isFinite(x.amount)?x.amount:Math.round(num(x.quantity)*num(x.unitPrice))),0);
  const estimate=num(p?.estimate);
  return {
    spent,estimate,
    remaining:estimate>0?Math.max(0,estimate-spent):null,
    over:estimate>0?Math.max(0,spent-estimate):0,
    progress:estimate>0?Math.min(1,spent/estimate):null,
  };
}
// The estimated cost of a phase can come from the phase or, before phases are entered, from the 4c goal estimate.
export function housingTotals(fund){
  const phases=housingPhases(fund);
  const phaseEstimate=phases.reduce((s,p)=>s+num(p.estimate),0);
  const estimate=phaseEstimate>0?phaseEstimate:num(fund?.estimate);
  const spent=phases.reduce((s,p)=>s+phaseTotals(p).spent,0);
  return {
    phases,estimate,spent,
    remaining:estimate>0?Math.max(0,estimate-spent):null,
    over:estimate>0?Math.max(0,spent-estimate):0,
    progress:estimate>0?Math.min(1,spent/estimate):null,
  };
}

// F-65/F-67: the latest dated quote for one material name, so a phase can be re-estimated from real prices.
export function latestQuote(priceLog,name){
  const key=clean(name).toLowerCase();
  if(!key)return null;
  return (Array.isArray(priceLog)?priceLog:[])
    .filter(q=>q&&q.kind!=='estimate'&&clean(q.label).toLowerCase()===key&&num(q.amount)>0)
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0]||null;
}
// The purchase rows, each with the latest quote for the same item (or null when there is no newer quote).
export function materialRows(p,priceLog){
  return (p?.items||[]).map(m=>{
    const q=latestQuote(priceLog,m.item);
    return {...m,latest:q,quoteChange:q?num(q.amount)-m.unitPrice:null};
  });
}
