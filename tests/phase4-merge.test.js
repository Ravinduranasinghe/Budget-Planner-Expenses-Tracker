// Phase 4f pure helpers for merging categories and moving sub-categories (F-18).
import {describe,it,expect} from 'vitest';
import {canMerge,canMoveSub,mergeSubs,mergeSummary,mergePlanEntry,mergedCategory,moveSubInPlan,moveSubInCategory,moveSubSummary} from '../src/phase4/merge.js';

const food={id:'food',name:'Food',type:'spending',planned:30000,subs:[{id:'f-out',name:'Eating out',planned:20000}]};
const transport={id:'transport',name:'Transport',type:'spending',planned:9000,subs:[]};
const savings={id:'savings',name:'Savings',type:'fund',planned:12000,subs:[]};

describe('merge rules',()=>{
  it('allows two active spending categories of the same type',()=>{
    expect(canMerge(food,transport).ok).toBe(true);
    expect(canMerge({...transport,type:'fixed'},transport).ok).toBe(false);
  });
  it('refuses the same category, archived lines, mixed types and fund/debt lines',()=>{
    expect(canMerge(food,food).error).toMatch(/different/);
    expect(canMerge({...food,archived:true},transport).error).toMatch(/already archived/);
    expect(canMerge(food,{...transport,archived:true}).error).toMatch(/restore/);
    expect(canMerge(food,savings).error).toMatch(/same category type/);
    expect(canMerge(savings,{...transport,type:'fund'}).error).toMatch(/funds and debt/);
  });
  it('allows moving a live sub-category to another parent of the same type',()=>{
    const r=canMoveSub(food,transport,food.subs[0]);
    expect(r.ok).toBe(true);
    expect(canMoveSub(food,food,food.subs[0]).error).toMatch(/different parent/);
    expect(canMoveSub(food,transport,{id:'gone',name:'Gone'}).error).toMatch(/no longer there/);
    expect(canMoveSub(food,transport,{...food.subs[0],archived:true}).error).toMatch(/no longer there/);
    expect(canMoveSub(food,savings,food.subs[0]).error).toMatch(/same category type/);
  });
});

describe('merging values',()=>{
  it('adds planned amounts when the same sub-category id appears on both sides',()=>{
    expect(mergeSubs([{id:'a',planned:5},{id:'b',planned:2}],[{id:'b',planned:3},{id:'c',planned:1}]))
      .toEqual([{id:'a',planned:5},{id:'b',planned:5},{id:'c',planned:1}]);
  });
  it('sums used, count and sub totals for a period summary',()=>{
    expect(mergeSummary({used:120,count:3,subs:{a:20}},{used:80,count:2,subs:{a:5,b:1}}))
      .toEqual({used:200,count:5,subs:{a:25,b:1}});
  });
  it('folds the source plan line into the target and removes the source',()=>{
    const plan={food:{name:'Food',planned:30000,subs:[{id:'f-out',planned:20000}]},transport:{name:'Transport',planned:9000,subs:[]}};
    const next=mergePlanEntry(plan,'food','transport','Transport',plan.transport);
    expect(next.food).toBeUndefined();
    expect(next.transport).toEqual({name:'Transport',planned:39000,subs:[{id:'f-out',planned:20000}]});
    expect(plan.food).toBeDefined(); // the input is not mutated
  });
  it('creates the target plan line when a period only stored the source',()=>{
    const next=mergePlanEntry({food:{name:'Food',planned:30000}},'food','transport','Transport');
    expect(next.transport).toEqual({name:'Transport',planned:30000,subs:[]});
  });
  it('sums the live category planned amount and merges its sub-categories',()=>{
    expect(mergedCategory({planned:30000,subs:[{id:'f-out',planned:20000}]},{planned:9000,subs:[{id:'t-reg',planned:4000}]}))
      .toEqual({planned:39000,subs:[{id:'f-out',planned:20000},{id:'t-reg',planned:4000}]});
  });
});

describe('moving a sub-category',()=>{
  const plan={food:{name:'Food',planned:30000,subs:[{id:'f-out',planned:20000},{id:'f-snk',planned:5000}]},transport:{name:'Transport',planned:9000,subs:[]}};
  it('moves the sub line in the stored plan without changing either parent total',()=>{
    const next=moveSubInPlan(plan,'food','transport','f-out');
    expect(next.food.planned).toBe(30000);
    expect(next.food.subs.map(s=>s.id)).toEqual(['f-snk']);
    expect(next.transport.planned).toBe(9000);
    expect(next.transport.subs).toEqual([{id:'f-out',planned:20000,archived:false}]);
  });
  it('creates the destination plan line when the period did not have one',()=>{
    const next=moveSubInPlan({food:{name:'Food',planned:30000,subs:[{id:'f-out',planned:20000}]}},'food','misc','f-out',{name:'Miscellaneous',planned:4000,subs:[]});
    expect(next.misc).toEqual({name:'Miscellaneous',planned:4000,subs:[{id:'f-out',planned:20000,archived:false}]});
  });
  it('moves the sub list between the live category documents',()=>{
    const next=moveSubInCategory({...food,subs:[{id:'f-out',planned:20000},{id:'f-keep',planned:1000}]},transport,'f-out');
    expect(next.from.subs.map(s=>s.id)).toEqual(['f-keep']);
    expect(next.to.subs.map(s=>s.id)).toEqual(['f-out']);
    expect(next.from.planned).toBeUndefined();
    expect(next.to.planned).toBeUndefined();
  });
  it('moves the per-period sub total and live count, and clamps a missing source at zero',()=>{
    const r=moveSubSummary({used:36000,count:4,subs:{'f-out':30000}},{used:4000,count:2,subs:{}},'f-out',1,30000);
    expect(r.source).toEqual({used:6000,count:3,subs:{}});
    expect(r.target).toEqual({used:34000,count:3,subs:{'f-out':30000}});
    const n=moveSubSummary({used:1000,count:1,subs:{}},{used:0,count:0,subs:{}},'gone',1,5000);
    expect(n.source.used).toBe(0);
    expect(n.target).toEqual({used:5000,count:1,subs:{gone:5000}});
  });
});
