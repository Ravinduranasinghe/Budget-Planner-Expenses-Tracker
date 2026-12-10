// Render smoke tests for the Phase 4g health check and weekly digest (server-side render, no browser).
import React from 'react';
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {HealthView} from '../src/screens/Health.jsx';
import DigestCard from '../src/screens/Digest.jsx';

const period={start:'2026-12-01',label:'2026-12'};
const issues=[
  {id:'bill-b1',level:'over',title:'Bill overdue: Power',detail:'Rs. 5,000 was due 2026-12-05. Unpaid bills stay outstanding; nothing is marked paid automatically.',go:'bills',goLabel:'Bills'},
  {id:'fixed-fixed',level:'warn',title:'Fixed expenses is not fully itemised',detail:'Rs. 5,000 of Rs. 15,000 is not yet itemised.',go:'plan',goLabel:'Plan'},
];

describe('health check screen',()=>{
  it('shows urgent and watch groups with links to the fix',()=>{
    const h=html(<HealthView issues={issues} today="2026-12-10" period={period} onGo={()=>{}}/>);
    expect(h).toContain('Household health');
    expect(h).toContain('2 open');
    expect(h).toContain('Current period 2026-12 · checked 2026-12-10');
    expect(h).toContain('Urgent (1)');
    expect(h).toContain('Watch (1)');
    expect(h).toContain('Bill overdue: Power');
    expect(h).toContain('Open Bills');
    expect(h).toContain('Open Plan');
  });
  it('shows the clean state and the no-period state',()=>{
    expect(html(<HealthView issues={[]} today="2026-12-10" period={period} onGo={()=>{}}/>)).toContain('Everything looks good.');
    expect(html(<HealthView issues={[]} today="2026-12-10" period={null} onGo={()=>{}}/>)).toContain('No period is open yet.');
  });
});

const digest={
  week:'2026-W50',spent:44000,remaining:18000,overBy:0,
  due:[{key:'b1',name:'Power',due:'2026-12-12',days:2,left:5000,state:'due'}],dueCount:1,dueTotal:5000,
  pending:true,online:false,backupError:{reason:'Drive quota'},backupStale:true,
};
describe('weekly digest card',()=>{
  it('shows spent, remaining, due items and sync or backup trouble',()=>{
    const h=html(<DigestCard digest={digest} onGo={()=>{}} onHide={()=>{}}/>);
    expect(h).toContain('This week');
    expect(h).toContain('2026-W50');
    expect(h).toContain('Rs. 44,000');
    expect(h).toContain('Rs. 18,000');
    expect(h).toContain('Due in the next 14 days');
    expect(h).toContain('Power Rs. 5,000 on 2026-12-12');
    expect(h).toContain('Rs. 5,000 in total');
    expect(h).toContain('This phone is offline');
    expect(h).toContain('waiting to sync');
    expect(h).toContain('The last backup failed: Drive quota');
    expect(h).toContain('Hide for this week');
    expect(h).toContain('Health check');
  });
  it('shows overspending and stays quiet when everything is fine',()=>{
    const over=html(<DigestCard digest={{...digest,overBy:5000,online:true,pending:false,backupError:null,backupStale:false}} onGo={()=>{}} onHide={()=>{}}/>);
    expect(over).toContain('Over the spending plan by Rs. 5,000');
    expect(over).not.toContain('This phone is offline');
    expect(over).not.toContain('waiting to sync');
    expect(over).not.toContain('backup failed');
    expect(html(<DigestCard digest={null}/>)).toBe('');
  });
});
