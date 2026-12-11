import React from 'react';
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {filterHistory,historyEntities,hasHistoryFilter,historyCsv,dayOf} from '../src/lib/history.js';
import History from '../src/screens/History.jsx';

const ts=iso=>({toMillis:()=>Date.parse(iso),toDate:()=>new Date(iso)});
const log=[
  {id:'1',entity:'fund',entityId:'housing',action:'draw',detail:'Rs. 5,000 drawn from housing',by:'u1',at:ts('2026-12-10T10:00:00+05:30')},
  {id:'2',entity:'category',entityId:'food',action:'edit',field:'planned',old:1000,new:2000,by:'u2',at:ts('2026-12-05T09:00:00+05:30')},
  {id:'3',entity:'expense',entityId:'e1',action:'edit',old:{amount:1,fundId:'bike'},new:{amount:2},by:'u1',origBy:'u2',at:ts('2026-11-30T23:30:00+05:30')},
  {id:'4',entity:'fund',entityId:'savings',action:'adjust',detail:'=cmd()',reason:'fix, "quoted"',by:'u1',at:ts('2026-12-01T08:00:00+05:30')},
];
const users={u1:'Ravindu',u2:'Wife'};

describe('F-73 history filters',()=>{
  it('day uses Sri Lanka time',()=>{expect(dayOf(log[2])).toBe('2026-11-30');expect(dayOf({})).toBe('');});
  it('filters by person, using the original author when restored',()=>{
    expect(filterHistory(log,{by:'u2'}).map(l=>l.id)).toEqual(['2','3']);expect(filterHistory(log,{by:'u1'}).map(l=>l.id)).toEqual(['1','4']);});
  it('filters by fund, including an expense linked to a fund',()=>{
    expect(filterHistory(log,{fund:'housing'}).map(l=>l.id)).toEqual(['1']);expect(filterHistory(log,{fund:'bike'}).map(l=>l.id)).toEqual(['3']);});
  it('filters by date range inclusive',()=>{
    expect(filterHistory(log,{from:'2026-12-01',to:'2026-12-05'}).map(l=>l.id)).toEqual(['2','4']);
    expect(filterHistory(log,{from:'2026-12-06'}).map(l=>l.id)).toEqual(['1']);});
  it('combines filters and lists types',()=>{
    expect(filterHistory(log,{entity:'fund',by:'u1'}).map(l=>l.id)).toEqual(['1','4']);expect(historyEntities(log)).toEqual(['category','expense','fund']);
    expect(hasHistoryFilter({})).toBe(false);expect(hasHistoryFilter({to:'2026-12-01'})).toBe(true);});
});

describe('F-73 export',()=>{
  const csv=historyCsv(log,users);
  it('has a header and one row per entry',()=>{expect(csv.split('\r\n')[0]).toBe('date,time,by,entity,entityId,action,field,detail,reason,old,new');expect(csv.trim().split('\r\n')).toHaveLength(5);});
  it('uses names, restored authors and the local date',()=>{expect(csv).toContain('2026-12-10,10:00,Ravindu,fund,housing,draw');expect(csv).toContain('2026-11-30,23:30,Wife,expense');});
  it('is safe in a spreadsheet and keeps commas and quotes',()=>{expect(csv).toContain("'=cmd()");expect(csv).toContain('"fix, ""quoted"""');});
});

describe('History screen',()=>{
  const p={log,users,name:id=>id,fmt:n=>`Rs. ${n}`};
  it('renders filters, export and entries',()=>{const h=html(<History {...p}/>);expect(h).toContain('Export CSV');expect(h).toContain('All funds');expect(h).toContain('drawn from housing');});
  it('says so when there are no entries',()=>{expect(html(<History {...p} log={[]}/>)).toContain('No changes yet.');});
});
