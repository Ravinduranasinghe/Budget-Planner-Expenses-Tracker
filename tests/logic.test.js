import {describe,it,expect} from 'vitest';
import {SEED,INCOME_EXPECTED} from '../src/lib/seed.js';
import {totalPlanned,unallocated,status,monthSummary,itemised,active} from '../src/lib/calc.js';
import {buildNotes,unreadCount} from '../src/lib/notify.js';
import {hashPin,validPin,lockoutSeconds,setPin,checkPin,hasPin,clearPin} from '../src/lib/pin.js';
import {deviceName} from '../src/lib/device.js';
import {fmt} from '../src/lib/money.js';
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

describe('F-15 itemised vs not-yet-itemised',()=>{
  it('transport is fully itemised',()=>{const i=itemised(SEED.find(c=>c.id==='transport'));expect(i.sum).toBe(9000);expect(i.remainder).toBe(0);expect(i.over).toBe(0);});
  it('fixed with no bills shows whole amount unitemised',()=>{const i=itemised(SEED[0]);expect(i.sum).toBe(0);expect(i.remainder).toBe(15875);});
  it('sub-categories above parent are flagged and archived ones ignored',()=>{
    const c={planned:1000,subs:[{planned:700},{planned:500},{planned:9999,archived:true}]};const i=itemised(c);expect(i.sum).toBe(1200);expect(i.over).toBe(200);expect(i.remainder).toBe(0);});
  it('archived categories leave the totals',()=>{const cats=SEED.map(c=>c.id==='bike'?{...c,archived:true}:c);expect(totalPlanned(active(cats))).toBe(152000-25125);});
});
describe('F-163 notifications',()=>{
  const cats=[{id:'a',name:'A',planned:100},{id:'b',name:'B',planned:100},{id:'c',name:'C',planned:100}];
  const base={cats,sums:{a:50,b:80,c:120},planned:300,income:300,log:[],me:'u1',names:{u2:'Wife'},prefs:{},lastSeen:null,setup:{},pending:false,fmt,status};
  it('lists watch and over alerts',()=>{const n=buildNotes(base).map(x=>x.id);expect(n).toEqual(['w-b','o-c']);});
  it('respects per-user preferences',()=>{expect(buildNotes({...base,prefs:{warn:false,over:false}})).toEqual([]);});
  it('flags allocation above income and skipped setup',()=>{const n=buildNotes({...base,planned:301,setup:{midMonth:'skipped'}}).map(x=>x.id);expect(n).toContain('alloc');expect(n).toContain('setup-mid');});
  it('partner changes are unread only after lastSeen; own changes are hidden',()=>{
    const t=ms=>({toMillis:()=>ms});
    const log=[{id:'1',by:'u2',at:t(2000),entity:'expense',action:'edit'},{id:'2',by:'u1',at:t(3000),entity:'expense',action:'edit'},{id:'3',by:'u2',at:t(500),entity:'category',action:'add'}];
    const n=buildNotes({...base,sums:{},log,lastSeen:t(1000)}).filter(x=>x.kind==='partner');
    expect(n.map(x=>[x.id,x.unread])).toEqual([['h-1',true],['h-3',false]]);expect(unreadCount(n)).toBe(1);});
});
describe('F-04 PIN',()=>{
  const store={};globalThis.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;},removeItem:k=>{delete store[k];}};
  it('validates 4 to 6 digits',()=>{expect(validPin('1234')).toBe(true);expect(validPin('123456')).toBe(true);expect(validPin('123')).toBe(false);expect(validPin('12a4')).toBe(false);expect(validPin('1234567')).toBe(false);});
  it('hash depends on salt and pin',async()=>{const a=await hashPin('1234','s1');expect(a).toBe(await hashPin('1234','s1'));expect(a).not.toBe(await hashPin('1234','s2'));expect(a).not.toBe(await hashPin('1235','s1'));});
  it('set, check, clear; stored value is not the PIN',async()=>{await setPin('4821');expect(hasPin()).toBe(true);expect(store['fb.pin.v1']).not.toContain('4821');expect(await checkPin('4821')).toBe(true);expect(await checkPin('0000')).toBe(false);clearPin();expect(hasPin()).toBe(false);});
  it('lockout escalates after 5 misses and is capped',()=>{expect(lockoutSeconds(4)).toBe(0);expect(lockoutSeconds(5)).toBe(30);expect(lockoutSeconds(10)).toBe(60);expect(lockoutSeconds(500)).toBe(900);});
});
describe('F-161 device names',()=>{
  it('reads os and browser',()=>{expect(deviceName('Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36')).toBe('Android · Chrome');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605 Version/17.5 Mobile Safari/604.1')).toBe('iPhone · Safari');});
});
describe('F-150 opening entries use period start so they land in the open period',()=>{
  it('period start belongs to its own period',()=>{const p=periodFor('2026-12-09',25);expect(periodFor(p.start,25).id).toBe(p.id);});
});
