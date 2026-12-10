// Phase 4d: Housing phases and item-wise material purchases (F-67, F-75, F-77).
import {describe,it,expect} from 'vitest';
import {housingPhases,phaseTotals,housingTotals,latestQuote,materialRows} from '../src/phase4/housing.js';

const fund={
  phases:[
    {id:'p2',name:'Roof',order:2,estimate:100000,items:[
      {id:'m2',item:'Steel',quantity:2,unit:'ton',unitPrice:50000,supplier:'Shop B',date:'2026-12-01'},
    ]},
    {id:'p1',name:'Foundation',order:1,estimate:250000,items:[
      {id:'m1',item:'Cement',quantity:100,unit:'bag',unitPrice:2000,supplier:'Shop A',date:'2026-11-01'},
    ]},
  ],
  priceLog:[
    {label:'Cement',amount:2100,date:'2026-10-01'},
    {label:'cement',amount:2200,date:'2026-11-05'},
    {label:'Steel',amount:52000,date:'2026-12-03'},
    {label:'Goal estimate',amount:300000,date:'2026-12-05',kind:'estimate'},
  ],
};

describe('Housing phases (F-67)',()=>{
  it('sorts user-defined phases and totals the spent, estimate and remaining cost',()=>{
    expect(housingPhases(fund).map(p=>p.name)).toEqual(['Foundation','Roof']);
    const sum=housingTotals(fund);
    expect(sum).toMatchObject({estimate:350000,spent:300000,remaining:50000,over:0});
    expect(Math.round(sum.progress*1000)/1000).toBe(0.857);
  });
  it('calculates a single phase and handles no estimate',()=>{
    const p=housingPhases(fund)[0];
    expect(phaseTotals(p)).toMatchObject({spent:200000,estimate:250000,remaining:50000,over:0,progress:0.8});
    const empty=phaseTotals({name:'Walls',items:[{quantity:1,unitPrice:5000}]});
    expect(empty).toMatchObject({spent:5000,estimate:0,remaining:null,progress:null});
  });
  it('falls back to the 4c goal estimate before phases are entered',()=>{
    expect(housingTotals({estimate:500000})).toMatchObject({estimate:500000,spent:0,remaining:500000,progress:0});
  });
});

describe('material purchase rows (F-67, F-65)',()=>{
  it('shows each purchase with the latest quote for the same item',()=>{
    const rows=materialRows(housingPhases(fund)[0],fund.priceLog);
    expect(rows[0]).toMatchObject({item:'Cement',quantity:100,unit:'bag',unitPrice:2000,amount:200000,supplier:'Shop A'});
    expect(rows[0].latest).toMatchObject({amount:2200,date:'2026-11-05'});
    expect(rows[0].quoteChange).toBe(200);
  });
  it('matches the item name without case and ignores goal estimates',()=>{
    expect(latestQuote(fund.priceLog,'CEMENT')).toMatchObject({amount:2200});
    expect(latestQuote(fund.priceLog,'Goal estimate')).toBe(null);
    expect(latestQuote(fund.priceLog,'Labour')).toBe(null);
  });
});
