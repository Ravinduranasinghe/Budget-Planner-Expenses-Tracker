// Render smoke tests for the Phase 5a Insights screen and its settings cleaner.
import React from 'react';
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {InsightsView} from '../src/screens/Insights.jsx';
import {cleanInsightSettings} from '../src/phase5/insights.js';

const cats=[{id:'food',name:'Food',type:'spending',planned:15000},{id:'debt',name:'Debt repayment',type:'debt',planned:15000},{id:'bike',name:'Bike',type:'fund',planned:25000}];
const props={cats,sums:{food:16000},period:{id:'2026-12',start:'2026-12-01',end:'2026-12-31'},today:'2026-12-16',H:{},income:152000,
  tpl:[{id:'t1',name:'Rice',priceLog:[{date:'2026-10-01',price:240},{date:'2026-12-01',price:260}]}],items:[{done:true,actual:1500,sub:'Grocery'}],
  debts:[{id:'d1',name:'Loan',total:60000,paid:0,monthly:5000}],funds:{bike:{estimate:300000,balance:100000}}};

describe('Insights screen',()=>{
  it('shows the check-in, price rises, item totals and planner',()=>{
    const h=html(<InsightsView {...props}/>);
    expect(h).toContain('Mid-month check-in');expect(h).toContain('Over budget (1)');expect(h).toContain('+8.33%');
    expect(h).toContain('This month by item type');expect(h).toContain('What-if planner');expect(h).toContain('Nothing is saved');
  });
  it('explains an empty price log instead of showing nothing',()=>{
    expect(html(<InsightsView {...props} tpl={[]} items={[]}/>)).toContain('Needs at least two recorded prices');
  });
});
describe('settings cleaner',()=>{
  it('keeps valid values and drops invalid ones',()=>{
    expect(cleanInsightSettings({checkinDay:'10',unusual:{medianMultiple:'2.5',averagePct:'150'}})).toEqual({checkinDay:10,unusual:{medianMultiple:2.5,averagePct:150}});
    expect(cleanInsightSettings({checkinDay:31,unusual:{medianMultiple:0,averagePct:50}})).toEqual({});
  });
});
