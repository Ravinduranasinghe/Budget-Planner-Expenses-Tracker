import {describe,it,expect} from 'vitest';
import React from 'react';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {SEED} from '../src/lib/seed.js';
import {coveredBy,coverSources,overspendCoverage,coverageTotals,isBuffer} from '../src/lib/coverage.js';
import CoverageNote from '../src/screens/Coverage.jsx';

const cats=SEED.map((c,i)=>({...c,order:i,archived:false}));
const money=n=>'Rs. '+Math.round(n).toLocaleString('en-US');
const funds={savings:{balance:50000,buckets:{'s-emg':20000,'s-gen':30000}},bike:{balance:8000},housing:{balance:12000}};
const names={u1:'Ravi',u2:'Wife'},nameOf=id=>cats.find(c=>c.id===id)?.name||id;
const sums=o=>({fixed:0,transport:0,essentials:0,food:0,misc:0,debt:0,savings:0,housing:0,bike:0,...o});

describe('F-46 sources and order',()=>{
  it('lists Miscellaneous, then buffers, then Savings (General), Bike, Housing',()=>{
    const s=coverSources({cats,sums:sums({}),subs:{},funds,targetIds:['food']});
    expect(s.map(x=>x.key)).toEqual(['misc','buffer:transport','buffer:essentials','savings-general','bike','housing']);
    expect(s.map(x=>x.capacity)).toEqual([4000,1400,3000,30000,8000,12000]);
  });
  it('a buffer gives only what is unused in the buffer and in its category',()=>{
    const subs={transport:{'t-buf':1000},essentials:{}};
    expect(coverSources({cats,sums:sums({transport:8800}),subs,funds,targetIds:['food']}).find(x=>x.key==='buffer:transport').capacity).toBe(200);
    expect(coverSources({cats,sums:sums({transport:2000}),subs,funds,targetIds:['food']}).find(x=>x.key==='buffer:transport').capacity).toBe(400);
  });
  it('an overspent line never gives, and the target never covers itself',()=>{
    const s=coverSources({cats,sums:sums({misc:5000,transport:9500}),subs:{},funds,targetIds:['food']});
    expect(s.find(x=>x.key==='misc').capacity).toBe(0);expect(s.find(x=>x.key==='buffer:transport').capacity).toBe(0);
    expect(coverSources({cats,sums:sums({}),subs:{},funds,targetIds:['misc','transport']}).map(x=>x.key)).not.toContain('misc');
    expect(coverSources({cats,sums:sums({}),subs:{},funds,targetIds:['misc','transport']}).map(x=>x.key)).not.toContain('buffer:transport');
  });
  it('funds are capped at their balance and missing funds give nothing (fund floor)',()=>{
    const s=coverSources({cats,sums:sums({}),subs:{},funds:{savings:{balance:100,buckets:{}}},targetIds:[]});
    expect(s.filter(x=>x.kind==='fund').map(x=>x.capacity)).toEqual([0,0,0]);
  });
  it('recognises a buffer sub-line by the Plan flag or by the seeded name',()=>{expect(isBuffer({name:'Buffer'})).toBe(true);expect(isBuffer({name:' buffer '})).toBe(true);expect(isBuffer({name:'Buffer',archived:true})).toBe(false);expect(isBuffer({name:'Buffer stock'})).toBe(false);
    expect(isBuffer({name:'Rainy day',buffer:true})).toBe(true);expect(isBuffer({name:'Rainy day',buffer:true,archived:true})).toBe(false);expect(isBuffer({name:'Rainy day',buffer:false})).toBe(false);expect(isBuffer(undefined)).toBe(false);});
  it('a sub-line flagged as a buffer on the Plan screen covers, whatever it is called',()=>{
    const c2=cats.map(c=>c.id==='food'?{...c,subs:[{id:'f-x',name:'Spare',planned:2500,buffer:true},{id:'f-out',name:'Eating out',planned:0}]}:c);
    const s=coverSources({cats:c2,sums:sums({food:1000}),subs:{food:{'f-x':400}},funds,targetIds:['transport']});
    expect(s.find(x=>x.key==='buffer:food')).toMatchObject({label:'Food (eating out & snacks) buffer',capacity:2100});
  });
  it('several buffer lines in one category are added once and still limited by the category',()=>{
    const c2=cats.map(c=>c.id==='food'?{...c,planned:3000,subs:[{id:'a',name:'Buffer',planned:2000},{id:'b',name:'Spare',planned:2000,buffer:true}]}:c);
    const one=coverSources({cats:c2,sums:sums({food:0}),subs:{},funds,targetIds:[]}).filter(x=>x.key==='buffer:food');
    expect(one).toHaveLength(1);expect(one[0].capacity).toBe(3000);
    expect(coverSources({cats:c2,sums:sums({food:2500}),subs:{food:{a:500}},funds,targetIds:[]}).find(x=>x.key==='buffer:food').capacity).toBe(500);
  });
});

describe('F-46 proposal',()=>{
  it('no overspend means no rows',()=>{expect(overspendCoverage({cats,sums:sums({food:15000}),funds})).toEqual([]);});
  it('covers from Miscellaneous first',()=>{
    const [r]=overspendCoverage({cats,sums:sums({food:16500}),funds});
    expect(r).toMatchObject({id:'food',remaining:1500,covered:0,shortfall:1500,uncovered:0});
    expect(r.proposal).toEqual([expect.objectContaining({key:'misc',amount:1500,kind:'line',id:'misc'})]);
  });
  it('spills down the order and stops when covered',()=>{
    const [r]=overspendCoverage({cats,sums:sums({food:15000+4000+1400+3000+5000}),funds});
    expect(r.proposal.map(p=>[p.key,p.amount])).toEqual([['misc',4000],['buffer:transport',1400],['buffer:essentials',3000],['savings-general',5000]]);
    expect(r.uncovered).toBe(0);
  });
  it('reports what nothing can cover',()=>{
    const [r]=overspendCoverage({cats,sums:sums({food:15000+100000}),funds});
    const given=r.proposal.reduce((s,p)=>s+p.amount,0);
    expect(given).toBe(4000+1400+3000+30000+8000+12000);expect(r.uncovered).toBe(100000-given);
    expect(r.proposal.at(-1).key).toBe('housing');
  });
  it('shares each source between overspent categories without proposing it twice',()=>{
    const rows=overspendCoverage({cats,sums:sums({food:15000+3000,essentials:36000+2000}),funds});
    const misc=rows.flatMap(r=>r.proposal).filter(p=>p.key==='misc').reduce((s,p)=>s+p.amount,0);
    expect(misc).toBe(4000);
    expect(rows.find(r=>r.id==='essentials').proposal[0]).toMatchObject({key:'misc',amount:2000});
    expect(rows.find(r=>r.id==='food').proposal.map(p=>[p.key,p.amount])).toEqual([['misc',2000],['buffer:transport',1000]]);
  });
  it('a category being covered does not offer its own buffer',()=>{
    const [r]=overspendCoverage({cats,sums:sums({transport:9000+500}),funds});
    expect(r.proposal.map(p=>p.key)).toEqual(['misc']);
  });
  it('Fixed, Debt and Fund lines are not covered by this indicator',()=>{expect(overspendCoverage({cats,sums:sums({fixed:99999,debt:99999,savings:99999}),funds})).toEqual([]);});
  it('does not change its inputs',()=>{const a=JSON.stringify({cats,funds}),s=sums({food:20000});overspendCoverage({cats,sums:s,funds});expect(JSON.stringify({cats,funds})).toBe(a);expect(s.food).toBe(20000);});
});

describe('F-46 what already covered it',()=>{
  // transferBudget(from=misc,to=food,2000): used(misc)+=2000, used(food)-=2000, so food now shows 500 over instead of 2500.
  const t=[{from:'misc',to:'food',amount:2000,by:'u1',reason:'Wedding gift',at:null,periodId:'p'}];
  it('shows the line, who and why, and the shortfall before cover',()=>{
    const [r]=overspendCoverage({cats,sums:sums({food:15500,misc:2000}),funds,transfers:t});
    expect(r).toMatchObject({id:'food',remaining:500,covered:2000,shortfall:2500});
    expect(r.coveredBy).toEqual([expect.objectContaining({fromId:'misc',amount:2000,by:'u1',reason:'Wedding gift'})]);
    expect(r.proposal[0]).toMatchObject({key:'misc',amount:500});
  });
  it('a fully covered category still shows how it was covered, with nothing left to propose',()=>{
    const [r]=overspendCoverage({cats,sums:sums({food:15000,misc:2000}),funds,transfers:t});
    expect(r).toMatchObject({remaining:0,covered:2000,proposal:[],uncovered:0});
  });
  it('money moved back out cancels the cover; fully reversed shows no row',()=>{
    const back=[...t,{from:'food',to:'misc',amount:2000,by:'u1',reason:'undo'}];
    expect(coveredBy('food',back)).toEqual([]);expect(overspendCoverage({cats,sums:sums({food:15000}),funds,transfers:back})).toEqual([]);
    expect(coveredBy('food',[...t,{from:'food',to:'misc',amount:500}])[0].amount).toBe(1500);
  });
  it('adds several transfers from one line and keeps the others separate',()=>{
    const m=coveredBy('food',[{from:'misc',to:'food',amount:300},{from:'misc',to:'food',amount:200,reason:'again'},{from:'essentials',to:'food',amount:100}]);
    expect(m.find(x=>x.fromId==='misc')).toMatchObject({amount:500,count:2,reason:'again'});expect(m).toHaveLength(2);
  });
  it('ignores bad or unrelated transfers',()=>{expect(coveredBy('food',[null,{from:'a',to:'food',amount:0},{from:'a',to:'b',amount:5},{from:'a',to:'food',amount:'x'}])).toEqual([]);});
  it('totals',()=>{
    const rows=overspendCoverage({cats,sums:sums({food:15500,misc:2000,essentials:36000+200000}),funds,transfers:t});
    expect(coverageTotals(rows)).toEqual({over:500+200000,covered:2000,uncovered:rows.reduce((s,r)=>s+r.uncovered,0)});
  });
});

describe('F-46 indicator text',()=>{
  const [r]=overspendCoverage({cats,sums:sums({food:15000+4000+1400+3000+5000}),funds});
  it('shows the shortfall, the order, and a cover button for budget lines only',()=>{
    const h=html(<CoverageNote row={r} money={money} nameOf={nameOf}/>);
    expect(h).toContain('Over by Rs. 13,400');expect(h).toContain('Miscellaneous Rs. 4,000, then Transport buffer Rs. 1,400, then Monthly essentials buffer Rs. 3,000, then Savings (General) Rs. 5,000');
    expect(h).toContain('Cover Rs. 4,000 from Miscellaneous');expect(h).toContain('Savings (General) has Rs. 5,000: open Funds to draw it');expect(h).not.toContain('would still be uncovered');
  });
  it('says so when nothing can cover',()=>{
    const [x]=overspendCoverage({cats,sums:sums({food:16000}),funds:{},transfers:[]}),h=html(<CoverageNote row={{...x,proposal:[],uncovered:1000}} money={money} nameOf={nameOf}/>);
    expect(h).toContain('No line has room to cover this');
  });
  it('shows who covered it, when and why',()=>{
    const [x]=overspendCoverage({cats,sums:sums({food:15000,misc:2000}),funds,transfers:[{from:'misc',to:'food',amount:2000,by:'u2',reason:'Wedding gift',at:{toDate:()=>new Date('2026-12-05T10:00:00Z')}}]});
    const h=html(<CoverageNote row={x} money={money} names={names} nameOf={nameOf}/>);
    expect(h).toContain('Covered Rs. 2,000');expect(h).toContain('Rs. 2,000 from Miscellaneous · Wife · 05/12/2026 · &quot;Wedding gift&quot;');expect(h).not.toContain('Over by');
  });
  it('renders nothing for a category that is fine',()=>{expect(html(<CoverageNote row={undefined} money={money}/>)).toBe('');});
});
