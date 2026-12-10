// Phase 4d: sinking-fund items, set-aside formula, reminders and the financial calendar (F-79).
import {describe,it,expect} from 'vitest';
import {sinkingItems,monthsUntil,monthlySetAside,itemState,sinkingState,sinkingReminders} from '../src/phase4/sinking.js';
import {calendarEvents} from '../src/lib/calendar.js';

const today='2026-12-10';
const fund={
  buckets:{'s-ann':60000,'s-gen':10000},
  sinking:[
    {id:'ins',name:'Insurance',target:50000,dueDate:'2027-06-10',reminderDays:30,saved:20000},
    {id:'av',name:'Avurudu',target:30000,dueDate:'2026-12-31',reminderDays:30,saved:10000,paid:20000},
    {id:'school',name:'School items',target:10000,dueDate:'2026-12-01',reminderDays:14,saved:0},
    {id:'old',name:'Old item',target:1000,dueDate:'2026-01-01',saved:0,done:true,paid:1000},
  ],
};

describe('sinking-fund items (F-79)',()=>{
  it('normalises the item list and keeps completed items apart',()=>{
    expect(sinkingItems(fund).map(i=>i.name)).toEqual(['Insurance','Avurudu','School items','Old item']);
    const s=sinkingState(fund,today);
    expect(s).toMatchObject({bucket:60000,allocated:30000,unallocated:30000,target:90000,saved:30000,paid:20000});
    expect(s.active.map(i=>i.id)).toEqual(['ins','av','school']);
    expect(s.done.map(i=>i.id)).toEqual(['old']);
  });
  it('uses whole months until the due date and the section 6.1 set-aside formula',()=>{
    expect(monthsUntil('2027-06-10',today)).toBe(6);
    expect(monthsUntil('2026-12-01',today)).toBe(1);
    expect(monthlySetAside(fund.sinking[0],today)).toBe(5000);
    expect(monthlySetAside(fund.sinking[1],today)).toBe(0);
    expect(monthlySetAside(fund.sinking[2],today)).toBe(10000);
    expect(monthlySetAside({...fund.sinking[0],dueDate:''},today)).toBe(null);
  });
  it('marks due-soon and overdue items and includes paid plus saved in progress',()=>{
    const av=itemState(fund.sinking[1],today);
    expect(av).toMatchObject({covered:30000,gap:0,days:21,dueSoon:true,overdue:false,monthly:0});
    expect(av.progress).toBe(1);
    const school=itemState(fund.sinking[2],today);
    expect(school).toMatchObject({gap:10000,days:-9,overdue:true,dueSoon:false,monthly:10000});
  });
  it('reminds before the due date and when overdue, but not for completed items',()=>{
    const r=sinkingReminders({savings:fund},today);
    expect(r.map(x=>x.id)).toEqual(['sink-av','sink-school']);
    expect(r[0]).toMatchObject({id:'sink-av',days:21,level:'warn'});
    expect(r[1]).toMatchObject({id:'sink-school',level:'over'});
    expect(r[1].title).toContain('overdue');
    expect(r[0].text).toContain('target is covered');
  });
});

describe('financial calendar (F-190, F-199)',()=>{
  it('adds sinking-fund due dates with the amount still to save',()=>{
    const ev=calendarEvents({sinking:sinkingItems(fund)},today);
    const av=ev.find(e=>e.uid==='sink-av'),ins=ev.find(e=>e.uid==='sink-ins'),school=ev.find(e=>e.uid==='sink-school');
    expect(av).toMatchObject({date:'2026-12-31',title:'Sinking fund: Avurudu',amount:0,go:'funds'});
    expect(ins).toMatchObject({date:'2027-06-10',amount:30000});
    expect(school).toMatchObject({date:'2026-12-01',amount:10000});
    expect(ev.find(e=>e.uid==='sink-old')).toBeUndefined();
  });
});
