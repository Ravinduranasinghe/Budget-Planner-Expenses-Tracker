// Phase 4c pure goal aggregation (Requirements v2.6, F-63 to F-66, F-68, F-78, F-193).
// Firebase and DOM stay out of this file; the calculators live in ./calc.js.
import {goalProgress,gapChange,priceGapAlert,savingsProjection,emergencyTarget,pctChange} from './calc';
import {addMonths,diffDays} from '../lib/dates';
import {avgContribution} from '../lib/funds';
import {fmt} from '../lib/money';

export const GOAL_FUNDS=['bike','housing'];
const num=v=>Number.isFinite(v)?v:0;
const clean=v=>String(v||'').trim();
const byDate=(a,b)=>String(a.date).localeCompare(String(b.date))||String(a.id||'').localeCompare(String(b.id||''));
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);

const estimate=(e,i)=>({
  id:e.id||`est-${e.date||i}`,
  date:String(e.date||''),
  amount:num(e.amount),
  balance:Number.isFinite(e.balance)?e.balance:null,
  source:clean(e.source),
  note:clean(e.note),
});

const quote=(e,i)=>({
  id:e.id||`q-${e.date||i}-${clean(e.label)||'quote'}`,
  date:String(e.date||''),
  amount:num(e.amount),
  label:clean(e.label)||'Quote',
  source:clean(e.source),
  note:clean(e.note),
  kind:e.kind==='estimate'?'estimate':'quote',
});

// F-63: the dated estimate history, oldest first. A single `estimate` written by an older app version still works.
export function estimateHistory(fund){
  const raw=fund?.estimates||fund?.estimateHistory||[];
  const out=(Array.isArray(raw)?raw:[]).map(estimate).filter(e=>e.amount>0).sort(byDate);
  if(!out.length&&num(fund?.estimate)>0)out.push(estimate({date:fund.estimateDate,amount:fund.estimate,source:fund.estimateSource},0));
  return out;
}
export function latestEstimate(fund){
  const list=estimateHistory(fund);
  if(list.length)return list[list.length-1];
  // The Bike buy-or-lease check already holds a shortlisted price; use it until a dated estimate is entered.
  const price=num(fund?.check?.price);
  if(price>0)return {id:'check',date:'',amount:price,balance:null,source:'Buy-or-lease check',note:''};
  return null;
}
// F-65: every dated quote, oldest first.
export function priceLog(fund){
  const raw=fund?.priceLog||[];
  return (Array.isArray(raw)?raw:[]).map(quote).filter(e=>e.amount>0).sort(byDate);
}
// Compare a quote with the previous quote for the same item (so cement is not compared with labour).
export function priceLogRows(fund){
  const rows=priceLog(fund);
  return rows.map((e,i)=>{
    const key=e.kind==='estimate'?'Goal estimate':e.label.toLowerCase();
    const prev=[...rows.slice(0,i)].reverse().find(x=>(x.kind==='estimate'?'Goal estimate':x.label.toLowerCase())===key);
    return {...e,itemKey:key,change:prev?e.amount-prev.amount:null,pct:prev?pctChange(e.amount,prev.amount):null};
  });
}

// F-193: net fund movement per calendar month, oldest first. Opening entries are the starting position, not saving.
// A fund can have many entries; the last `months` months are enough for the projection and its range.
export function monthlyNetSeries(entries,{today,months=12,bucket=null}={}){
  const rows=(entries||[]).filter(e=>e&&e.date&&e.type!=='opening'&&!e.opening&&Number.isFinite(e.amount)&&(!bucket||e.bucket===bucket));
  if(!rows.length)return [];
  const latest=rows.map(e=>String(e.date).slice(0,7)).sort().pop();
  const end=(today?String(today).slice(0,7):latest);
  const start=addMonths(`${end}-01`,-(Math.max(1,months)-1)).slice(0,7);
  const first=rows.map(e=>String(e.date).slice(0,7)).sort()[0];
  const from=first>start?first:start;
  if(from>end)return [];
  const byMonth={};
  for(const e of rows){
    const m=String(e.date).slice(0,7);
    if(m>=from&&m<=end)byMonth[m]=(byMonth[m]||0)+num(e.amount);
  }
  const out=[];
  for(let m=from;m<=end;m=addMonths(`${m}-01`,1).slice(0,7))out.push(Math.round(byMonth[m]||0));
  return out;
}
// F-66: contributions added between the first estimate and today. A reversed contribution subtracts again.
export function contributionsSince(entries,date){
  if(!date)return 0;
  return (entries||[]).filter(e=>e&&String(e.date||'')>=date&&(e.type==='contribution'||(e.type==='reversal'&&e.of==='contribution')))
    .reduce((s,e)=>s+num(e.amount),0);
}

// F-64 / F-66 / F-193: everything the goal panel needs for one fund.
export function goalState({fund,monthlyContribution=0,entries=[],today}={}){
  const estimates=estimateHistory(fund);
  const est=latestEstimate(fund);
  const progress=goalProgress({
    balance:fund?.balance||0,
    estimate:est?.amount,
    monthlyContribution,
    avgMonthlyContribution:avgContribution(entries),
  });
  const balances=estimates.map(e=>e.balance);
  const gap=estimates.length>=2&&balances.every(b=>Number.isFinite(b))
    ?gapChange(estimates,balances):null;
  const alert=priceGapAlert({estimates,contributionsSince:estimates.length?contributionsSince(entries,estimates[0].date):0});
  const monthlyNet=monthlyNetSeries(entries,{today});
  const projection=est?savingsProjection({estimate:est.amount,balance:fund?.balance||0,monthlyNet}):null;
  const daysSinceEstimate=est?.date?diffDays(today,est.date):null;
  return {
    estimate:est,estimates,progress,gapChange:gap,priceAlert:alert,projection,
    monthlyNet,daysSinceEstimate,stale:daysSinceEstimate!==null&&daysSinceEstimate>=30,
  };
}

// F-78 formula: planned Fixed + Transport + Essentials + Food + Miscellaneous (section 6.1).
export function livingCosts(cats){
  return (cats||[]).filter(c=>!c.archived&&(c.type==='spending'||c.type==='fixed'))
    .reduce((s,c)=>s+num(c.planned),0);
}

// F-78: optional emergency target, default 3 months of living costs. The reserve is the Savings s-emg bucket.
export function emergencyState({fund,cats=[],entries=[],today}={}){
  const living=livingCosts(cats);
  const cfg=fund?.emergency||{};
  const mode=cfg.mode==='fixed'?'fixed':'months';
  const months=Math.min(6,Math.max(1,Math.round(num(cfg.months)||3)));
  const target=mode==='fixed'?num(cfg.amount):emergencyTarget(months,living);
  const buckets=fund?.buckets||{};
  const saved=has(buckets,'s-emg')?num(buckets['s-emg']):num(fund?.balance);
  const bucketNet=monthlyNetSeries(entries,{today,bucket:'s-emg'});
  const anyNet=monthlyNetSeries(entries,{today});
  const monthlyNet=bucketNet.some(v=>v!==0)?bucketNet:anyNet;
  const recent=monthlyNet.slice(-6);
  const average=recent.length?Math.round(recent.reduce((s,v)=>s+v,0)/recent.length):0;
  const planned=num((cats||[]).find(c=>c.id==='savings')?.planned);
  const monthly=average>0?average:planned;
  const gap=Math.max(0,target-saved);
  const monthsToTarget=target<=0?null:gap===0?0:monthly>0?Math.ceil(gap/monthly):null;
  return {
    living,mode,months,target,saved,gap,
    progress:target>0?saved/target:null,
    monthly,monthlySource:average>0?'history':'plan',
    monthsToTarget,projection:savingsProjection({estimate:target,balance:saved,monthlyNet}),
    configured:!!fund?.emergency,
  };
}

// F-68: a monthly nudge when a goal estimate is a month old or more. Returns notification-shaped objects.
export function goalReminders(funds,today){
  const names={bike:'Bike',housing:'Housing construction'};
  const out=[];
  for(const fid of GOAL_FUNDS){
    const fund=funds?.[fid];
    const est=latestEstimate(fund);
    if(!est?.date)continue;
    const days=diffDays(today,est.date);
    if(!(days>=30))continue;
    out.push({
      id:`goal-${fid}`,fid,date:est.date,days,
      kind:'alert',level:'warn',
      title:`Refresh the ${names[fid]} estimate`,
      text:`The current estimate ${fmt(est.amount)} was last updated ${days} days ago. Prices move; update it when you have a new quote.`,
    });
  }
  return out;
}
