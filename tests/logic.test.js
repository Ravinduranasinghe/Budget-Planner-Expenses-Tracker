import {describe,it,expect} from 'vitest';
import {SEED,INCOME_EXPECTED} from '../src/lib/seed.js';
import {totalPlanned,unallocated,status,monthSummary,itemised,active,rebuild,diffSummaries,findDuplicate,filterExpenses,hasFilter,recentCategories} from '../src/lib/calc.js';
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
  const base={cats,sums:{a:50,b:80,c:120},planned:300,income:300,log:[],me:'u1',names:{u2:'Wife'},prefs:{},lastSeen:null,setup:{},pending:false,fmt,status,lastVerifiedBackup:Date.now()};
  it('lists watch and over alerts',()=>{const n=buildNotes(base).map(x=>x.id);expect(n).toEqual(['w-b','o-c']);});
  it('respects per-user preferences',()=>{expect(buildNotes({...base,prefs:{warn:false,over:false}})).toEqual([]);});
  it('flags allocation above income and any open setup step',()=>{const n=buildNotes({...base,planned:301,setupOpen:[{id:'midMonth',label:'Already spent this period',state:'skipped'}]}).map(x=>x.id);expect(n).toContain('alloc');expect(n).toContain('setup');});
  it('adds the monthly goal estimate reminder',()=>{const n=buildNotes({...base,goals:[{id:'goal-bike',kind:'alert',level:'warn',title:'Refresh the Bike estimate',text:'Old estimate'}]}).map(x=>x.id);expect(n).toContain('goal-bike');});
  it('adds sinking-fund reminders',()=>{const n=buildNotes({...base,sinking:[{id:'sink-av',kind:'alert',level:'warn',title:'Sinking fund due: Avurudu',text:'Rs. 5,000 still to save'}]}).map(x=>x.id);expect(n).toContain('sink-av');});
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

describe('I.24 rebuild and compare',()=>{
  const ex=[{categoryId:'food',amount:500,subId:'f-out'},{categoryId:'food',amount:300,subId:'f-snk'},{categoryId:'food',amount:999,deleted:true},{categoryId:'misc',amount:100}];
  const tr=[{from:'misc',to:'food',amount:50}];
  it('rebuilds used, counts and sub totals; deleted entries and transfers handled',()=>{const r=rebuild(ex,tr);
    expect(r.food).toEqual({used:800-50,count:2,subs:{'f-out':500,'f-snk':300}});expect(r.misc).toEqual({used:150,count:1,subs:{}});});
  it('zero differences when summaries match the ledger',()=>{const r=rebuild(ex,tr);expect(diffSummaries(JSON.parse(JSON.stringify(r)),r)).toEqual([]);});
  it('reports used, count and sub-category drift and missing or stale docs',()=>{const r=rebuild(ex,tr);
    const s={food:{used:800,count:2,subs:{'f-out':500,'f-snk':200}},misc:{used:150,count:1},ghost:{used:10,count:1}};
    const d=diffSummaries(s,r);expect(d.map(x=>x.id).sort()).toEqual(['food','ghost']);expect(d.find(x=>x.id==='food').subs).toEqual(['f-snk']);});
  it('empty ledger and no summaries agree',()=>{expect(diffSummaries({},rebuild([],[]))).toEqual([]);});
});
describe('F-173 duplicates',()=>{
  const list=[{id:'a',date:'2026-12-09',amount:150,method:'Cash',note:'Bus'},{id:'b',date:'2026-12-09',amount:150,method:'Cash',note:'Old',deleted:true},{id:'o',date:'2026-12-09',amount:700,method:'Opening',opening:true}];
  it('matches same date, amount, method and note ignoring case and spaces',()=>{expect(findDuplicate(list,{date:'2026-12-09',amount:150,method:'Cash',note:' bus '})?.id).toBe('a');});
  it('differs on amount, date, method or note',()=>{for(const o of [{amount:151},{date:'2026-12-08'},{method:'Card'},{note:'Taxi'}])expect(findDuplicate(list,{date:'2026-12-09',amount:150,method:'Cash',note:'Bus',...o})).toBe(null);});
  it('ignores deleted and opening entries and the entry itself',()=>{expect(findDuplicate(list,{date:'2026-12-09',amount:150,method:'Cash',note:'Old'})).toBe(null);expect(findDuplicate(list,{date:'2026-12-09',amount:700,method:'Opening',note:''})).toBe(null);expect(findDuplicate(list,{id:'a',date:'2026-12-09',amount:150,method:'Cash',note:'Bus'})).toBe(null);});
});
describe('F-36 filters',()=>{
  const L=[{categoryId:'food',method:'Cash',paidBy:'u1',date:'2026-12-02',amount:200},{categoryId:'food',method:'Card',paidBy:'u2',date:'2026-12-05',amount:900},{categoryId:'transport',method:'Cash',paidBy:'u2',date:'2026-12-09',amount:50}];
  const E={cat:'',method:'',by:'',from:'',to:'',min:'',max:''};
  it('no filter returns all',()=>{expect(filterExpenses(L,E)).toHaveLength(3);expect(hasFilter(E)).toBe(false);});
  it('combines category, method, person, date and amount range',()=>{expect(filterExpenses(L,{...E,cat:'food',method:'Card'})).toHaveLength(1);expect(filterExpenses(L,{...E,by:'u2'})).toHaveLength(2);
    expect(filterExpenses(L,{...E,from:'2026-12-03',to:'2026-12-09'})).toHaveLength(2);expect(filterExpenses(L,{...E,min:'100',max:'500'})).toHaveLength(1);expect(hasFilter({...E,min:'1'})).toBe(true);});
});
describe('F-32 recent categories',()=>{
  const t=m=>({toMillis:()=>m});
  it('newest first, distinct, skips deleted and opening, pending counts as newest',()=>{
    const L=[{categoryId:'a',createdAt:t(1)},{categoryId:'b',createdAt:t(3)},{categoryId:'a',createdAt:t(2)},{categoryId:'z',createdAt:t(9),deleted:true},{categoryId:'o',createdAt:t(8),opening:true},{categoryId:'p',createdAt:null}];
    expect(recentCategories(L)).toEqual(['p','b','a']);expect(recentCategories(L,2)).toEqual(['p','b']);});
});
