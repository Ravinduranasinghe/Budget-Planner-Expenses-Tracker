// Render smoke test for the Phase 4d Housing phases and sinking-fund panels (server-side render, no browser).
import React from 'react';
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {HousingPhases} from '../src/screens/Housing.jsx';
import {SinkingPanel} from '../src/screens/Sinking.jsx';

const today='2026-12-10';
const housing={
  balance:300000,
  phases:[
    {id:'p1',name:'Foundation',estimate:250000,items:[{id:'m1',item:'Cement',quantity:100,unit:'bag',unitPrice:2000,supplier:'Shop A',date:'2026-11-01'}]},
    {id:'p2',name:'Roof',estimate:100000,items:[{id:'m2',item:'Steel',quantity:2,unit:'ton',unitPrice:50000,supplier:'Shop B',date:'2026-12-01'}]},
  ],
  priceLog:[{label:'Cement',amount:2200,date:'2026-11-05'},{label:'Steel',amount:52000,date:'2026-12-03'}],
};

describe('Housing phases panel',()=>{
  const h=html(<HousingPhases fund={housing} today={today} methods={['Cash']}/>);
  it('shows the phase estimate, spend and remaining cost',()=>{
    expect(h).toContain('Housing phases');
    expect(h).toContain('Rs. 50,000 remaining');
    expect(h).toContain('Spent Rs. 300,000 of Rs. 350,000');
    expect(h).toContain('86%');
  });
  it('shows the item-wise purchase log with supplier and latest quote',()=>{
    expect(h).toContain('Foundation');
    expect(h).toContain('Cement');
    expect(h).toContain('100 bag');
    expect(h).toContain('Shop A');
    expect(h).toContain('Latest quote Rs. 2,200 on 2026-11-05 (+Rs. 200)');
    expect(h).toContain('Add purchase');
    expect(h).toContain('Add phase');
  });
  it('explains the empty state and hides the purchase form until asked',()=>{
    const n=html(<HousingPhases fund={{balance:0}} today={today}/>);
    expect(n).toContain('Add the phases you control');
    expect(n).toContain('No estimate');
    expect(n).not.toContain('Save purchase');
  });
});

const savings={
  buckets:{'s-ann':60000,'s-gen':10000},
  sinking:[
    {id:'ins',name:'Insurance',target:50000,dueDate:'2027-06-10',reminderDays:30,saved:20000},
    {id:'av',name:'Avurudu',target:30000,dueDate:'2026-12-31',reminderDays:30,saved:10000,paid:20000},
    {id:'school',name:'School items',target:10000,dueDate:'2026-12-01',reminderDays:14,saved:0},
    {id:'old',name:'Old item',target:1000,dueDate:'2026-01-01',saved:0,done:true,paid:1000,paidOn:'2026-01-05'},
  ],
};

describe('sinking-fund panel',()=>{
  const h=html(<SinkingPanel fund={savings} today={today} methods={['Cash']}/>);
  it('shows the bucket, unassigned amount and active items',()=>{
    expect(h).toContain('Annual &amp; irregular items');
    expect(h).toContain('Annual &amp; irregular holds Rs. 60,000');
    expect(h).toContain('Rs. 30,000 not yet assigned to an item');
    expect(h).toContain('Insurance');
    expect(h).toContain('Rs. 20,000 of Rs. 50,000');
    expect(h).toContain('Saved Rs. 20,000 so far · set aside Rs. 5,000 a month');
  });
  it('shows due dates, overdue items and the actions',()=>{
    expect(h).toContain('21 days left');
    expect(h).toContain('9 days overdue');
    expect(h).toContain('Set aside');
    expect(h).toContain('Pay item');
    expect(h).toContain('Add item');
  });
  it('keeps completed items in a separate list',()=>{
    expect(h).toContain('Completed items (1)');
    expect(h).toContain('Old item');
    expect(h).toContain('paid Rs. 1,000 on 2026-01-05');
  });
});
