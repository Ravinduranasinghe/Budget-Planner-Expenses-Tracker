import {describe,it,expect} from 'vitest';
import {SEED,INCOME_EXPECTED} from '../src/lib/seed.js';
import {totalPlanned,unallocated,status,monthSummary} from '../src/lib/calc.js';
import {periodFor,daysLeft} from '../src/lib/period.js';
describe('seed',()=>{
  it('totals 152,000 with 0 unallocated',()=>{expect(totalPlanned(SEED)).toBe(152000);expect(unallocated(INCOME_EXPECTED,SEED)).toBe(0);});
  it('sub-categories sum to parent where itemised',()=>{for(const c of SEED){if(c.subs.some(s=>s.planned>0))expect(c.subs.reduce((s,x)=>s+x.planned,0)).toBe(c.planned);}});
});
describe('status',()=>{
  it('thresholds',()=>{expect(status(74,100).key).toBe('ok');expect(status(75,100).key).toBe('warn');expect(status(99,100).key).toBe('warn');expect(status(100,100).key).toBe('over');});
});
describe('periods (25th-24th, Asia/Colombo)',()=>{
  it('before start day belongs to previous period',()=>{const p=periodFor('2026-12-09',25);expect(p.start).toBe('2026-11-25');expect(p.end).toBe('2026-12-24');});
  it('on/after start day',()=>{const p=periodFor('2026-12-25',25);expect(p.start).toBe('2026-12-25');expect(p.end).toBe('2027-01-24');});
  it('default day 1',()=>{const p=periodFor('2026-02-10');expect(p.start).toBe('2026-02-01');expect(p.end).toBe('2026-02-28');});
  it('backdated entry lands in right period',()=>{expect(periodFor('2026-11-30',25).id).toBe('2026-11-25');});
  it('days left min 1',()=>{expect(daysLeft('2026-12-31',periodFor('2026-12-31'))).toBe(1);});
});
describe('month summary',()=>{
  it('safe daily spend uses Spending lines only',()=>{const s=monthSummary(SEED,{transport:1000,fixed:15875},10);expect(s.remaining).toBe(9000-1000+36000+15000+4000);expect(s.safeDaily).toBe(Math.floor(s.remaining/10));});
  it('negative shows 0 and over by',()=>{const s=monthSummary(SEED,{misc:5000+100000},5);expect(s.safeDaily).toBe(0);expect(s.overBy).toBeGreaterThan(0);});
});
