// Render smoke test for the Phase 4c goals panels (server-side render, no browser).
import React from 'react';
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {GoalPanel,EmergencyPanel} from '../src/screens/Goals.jsx';

const cats=[
  {id:'fixed',type:'fixed',planned:15875},
  {id:'transport',type:'spending',planned:9000},
  {id:'essentials',type:'spending',planned:36000},
  {id:'food',type:'spending',planned:15000},
  {id:'misc',type:'spending',planned:4000},
  {id:'debt',type:'debt',planned:15000},
  {id:'savings',type:'fund',planned:12000},
];
const fund={
  balance:100000,
  estimates:[
    {id:'e1',date:'2026-09-01',amount:400000,balance:80000,source:'Dealer'},
    {id:'e2',date:'2026-12-01',amount:460000,balance:100000,source:'Dealer'},
  ],
  priceLog:[
    {id:'p1',date:'2026-09-01',amount:400000,label:'Goal estimate',kind:'estimate'},
    {id:'p2',date:'2026-10-01',amount:2000,label:'Cement 50kg',source:'Shop A'},
    {id:'p3',date:'2026-11-01',amount:2200,label:'Cement 50kg',source:'Shop B'},
  ],
};
const entries=[
  {date:'2026-09-05',amount:30000,type:'contribution'},
  {date:'2026-10-05',amount:30000,type:'contribution'},
  {date:'2026-11-05',amount:30000,type:'contribution'},
  {date:'2026-12-05',amount:30000,type:'contribution'},
];

describe('goal panel',()=>{
  const h=html(<GoalPanel fid="housing" name="Housing construction" fund={fund} monthly={25000} entries={entries} today="2026-12-10"/>);
  it('shows the current estimate, progress, gap change and projection',()=>{
    expect(h).toContain('Current estimate');
    expect(h).toContain('Rs. 460,000');
    expect(h).toContain('Rs. 100,000 of Rs. 460,000 · 22%');
    expect(h).toContain('14.4 months to go');
    expect(h).toContain('Gap since the previous estimate');
    expect(h).toContain('+Rs. 40,000');
    expect(h).toContain('At the recent net saving of Rs. 30,000 a month');
    expect(h).toContain('about 12 months to go');
    expect(h).toContain('Estimate history');
  });
  it('shows the dated price log with the item-wise change',()=>{
    expect(h).toContain('Price log');
    expect(h).toContain('Cement 50kg');
    expect(h).toContain('Shop B');
    expect(h).toContain('+Rs. 200 (+10%)');
  });
  it('shows a price-gap alert when the estimate outruns contributions',()=>{
    const a=html(<GoalPanel fid="bike" name="Bike purchase fund" fund={fund} monthly={25000} entries={entries.slice(0,1)} today="2026-12-10"/>);
    expect(a).toContain('The estimate rose Rs. 60,000');
    expect(a).toContain('more than the Rs. 30,000 added');
  });
  it('explains a goal with no estimate yet',()=>{
    const n=html(<GoalPanel fid="bike" name="Bike purchase fund" fund={{balance:50000}} monthly={25125} today="2026-12-10"/>);
    expect(n).toContain('Not set');
    expect(n).toContain('No estimate yet');
    expect(n).toContain('Update estimate');
  });
});

describe('emergency panel',()=>{
  const fund={balance:100000,buckets:{'s-emg':80000,'s-gen':20000}};
  it('shows the default 3-month target, reserve progress and months to target',()=>{
    const h=html(<EmergencyPanel fund={fund} cats={cats} today="2026-12-10"/>);
    expect(h).toContain('Emergency &amp; medical target');
    expect(h).toContain('Rs. 239,625');
    expect(h).toContain('Rs. 80,000 saved · 33%');
    expect(h).toContain('14 months');
    expect(h).toContain('Default: 3 months of living costs');
    expect(h).toContain('living costs Rs. 79,875 a month');
    expect(h).toContain('using the Savings plan of Rs. 12,000');
    expect(h).toContain('No contribution history yet');
    expect(h).toContain('Change target');
  });
  it('uses reserve contribution history when it exists',()=>{
    const entries=[
      {date:'2026-11-05',amount:20000,type:'contribution',bucket:'s-emg'},
      {date:'2026-12-05',amount:20000,type:'contribution',bucket:'s-emg'},
    ];
    const h=html(<EmergencyPanel fund={fund} cats={cats} entries={entries} today="2026-12-10"/>);
    expect(h).toContain('8 months');
    expect(h).toContain('recent reserve saving Rs. 20,000 a month');
    expect(h).toContain('At the recent net saving of Rs. 20,000 a month');
  });
  it('shows a fixed target',()=>{
    const h=html(<EmergencyPanel fund={{...fund,emergency:{mode:'fixed',amount:300000}}} cats={cats} today="2026-12-10"/>);
    expect(h).toContain('Rs. 300,000');
    expect(h).toContain('Fixed target');
  });
});
