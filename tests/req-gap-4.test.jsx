// Requirement-named tests for the last 38 unnamed IDs. `it.todo` marks a clause of a requirement the app does not meet yet.
// Server access rules for F-02/F-05/F-160/F-170/F-186 are in rules.test.js (emulator).
import React from 'react';
import {readFileSync,existsSync} from 'node:fs';
import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';

// In-memory Firestore: applies increments and nested merges; a batch or transaction applies only if it finishes.
const S=vi.hoisted(()=>({store:{},n:0,queries:[],auth:{currentUser:{uid:'u1'}},token:'tok',reauth:[]}));
vi.mock('../src/firebase',()=>({db:{},auth:S.auth,driveProvider:{id:'drive'}}));
vi.mock('firebase/app',()=>({initializeApp:c=>c}));
vi.mock('firebase/auth',()=>{
  class GoogleAuthProvider{constructor(){this.scopes=[];}addScope(s){this.scopes.push(s);}static credentialFromResult(){return S.token?{accessToken:S.token}:null;}}
  return {GoogleAuthProvider,getAuth:()=>S.auth,reauthenticateWithPopup:async(u,p)=>{S.reauth.push([u,p]);return {};}};
});
vi.mock('firebase/firestore',()=>{
  const isInc=x=>x&&typeof x==='object'&&'__inc' in x;
  const merge=(old,v)=>{const o={...(old||{})};for(const [k,x] of Object.entries(v)){if(isInc(x))o[k]=(o[k]||0)+x.__inc;else if(x&&typeof x==='object'&&!Array.isArray(x)&&!(x instanceof Date))o[k]=merge(o[k],x);else o[k]=x;}return o;};
  const apply=ops=>{for(const o of ops){const cur=S.store[o.path];
    if(o.k==='set')S.store[o.path]=o.o?.merge?merge(cur,o.v):merge({},o.v);
    else{const n={...(cur||{})};for(const [k,x] of Object.entries(o.v))n[k]=isInc(x)?(n[k]||0)+x.__inc:x;S.store[o.path]=n;}}};
  const doc=(a,...r)=>a&&a.isCol&&!r.length?{path:`${a.path}/auto${++S.n}`}:{path:[...(a&&a.path?[a.path]:[]),...r].join('/')};
  const collection=(a,...r)=>({isCol:true,path:r.join('/')});
  const rec=ops=>({set:(ref,v,o)=>ops.push({k:'set',path:ref.path,v,o}),update:(ref,v)=>ops.push({k:'update',path:ref.path,v})});
  const writeBatch=()=>{const ops=[],r=rec(ops),b={set:(...a)=>(r.set(...a),b),update:(...a)=>(r.update(...a),b),commit:async()=>apply(ops)};return b;};
  const runTransaction=async(db,fn)=>{const ops=[];const tx={get:async ref=>({exists:()=>!!S.store[ref.path],data:()=>S.store[ref.path]}),...rec(ops)};await fn(tx);apply(ops);};
  return {doc,collection,writeBatch,runTransaction,increment:n=>({__inc:n}),serverTimestamp:()=>'TS',arrayUnion:x=>({union:x}),
    setDoc:vi.fn(),updateDoc:vi.fn(),getDoc:vi.fn(),getDocsFromServer:vi.fn(),getDocFromServer:vi.fn(),onSnapshot:vi.fn(),orderBy:vi.fn(),limit:vi.fn(),
    query:(c,...w)=>({c,w}),where:(...a)=>a,getDocs:vi.fn(async q=>{S.queries.push(q);return {docs:[],size:0,empty:true};}),
    initializeFirestore:()=>({}),persistentLocalCache:x=>x,persistentMultipleTabManager:()=>({}),Timestamp:{fromMillis:x=>x}};
});
const T=vi.hoisted(()=>({workers:[]}));
vi.mock('tesseract.js',()=>({default:{createWorker:async(...a)=>{T.workers.push(a);return {setParameters:async()=>{},recognize:async()=>({data:{text:'TOTAL 100.00',confidence:91}}),terminate:async()=>{}};}}}));

import * as D from '../src/data.js';
import * as D2 from '../src/data2.js';
import * as D3 from '../src/data3.js';
import {SEED,INCOME_EXPECTED,METHODS} from '../src/lib/seed.js';
import {monthSummary,totalPlanned,unallocated,rebuild,diffSummaries,filterExpenses} from '../src/lib/calc.js';
import {incomeSummary} from '../src/lib/income.js';
import {periodFor,todayColombo} from '../src/lib/period.js';
import {contributionRows,isFundLinked,FUNDED} from '../src/lib/funds.js';
import {bikeCheck,nextDue,leaseDue} from '../src/lib/bike.js';
import {pace,remainingOf,paidOf} from '../src/lib/debt.js';
import {pawnStatus,accruedInterest,expectedRenewalInterest,unpaidInterest,redemptionAmount,reservePlan,defaultNextRenewal,dueSoon} from '../src/lib/pawn.js';
import {suggestBudgets} from '../src/phase5/insights.js';
import {searchReceipts,duplicates} from '../src/phase5/receipts.js';
import {buildNotes} from '../src/lib/notify.js';
import {calendarEvents} from '../src/lib/calendar.js';
import {DOC_KINDS,expiring,loanToValue,driveLink} from '../src/lib/vault.js';
import {backupToDrive,driveToken,uploadDocument} from '../src/lib/drive.js';
import {makeBackup,csvFiles} from '../src/lib/backup.js';
import {makeZip} from '../src/lib/zip.js';
import {readText} from '../src/lib/ocr.js';
import {canMakePreset,presetFromExpense,suggestPresetName,findSamePreset} from '../src/lib/presets.js';
import {reminderDaysOf,billLeadOf,parseReminderDays} from '../src/lib/reminders.js';
import {occurrences} from '../src/lib/bills.js';
import {buildIcs} from '../src/lib/pawn.js';
import {coveredBy} from '../src/lib/coverage.js';
import {medicalSpending} from '../src/phase4/reports.js';
import {monthlyReport,reportCsv,reportPdf} from '../src/phase4/export.js';
import Plan from '../src/screens/Plan.jsx';
import Income from '../src/screens/Income.jsx';
import Add from '../src/screens/Add.jsx';
import History from '../src/screens/History.jsx';
import Backup from '../src/screens/Backup.jsx';
import Receipts from '../src/screens/Receipts.jsx';
import Vault from '../src/screens/Vault.jsx';
import Pawn from '../src/screens/Pawn.jsx';
import {InsightsView} from '../src/screens/Insights.jsx';

const user={uid:'u1',displayName:'Ravi',email:'r@x'},wife={uid:'u2',displayName:'Nimali',email:'n@x'};
const st=p=>S.store[`households/h/${p}`];
const under=p=>Object.entries(S.store).filter(([k])=>k.startsWith(p)&&!k.slice(p.length).includes('/')).map(([k,v])=>({id:k.slice(p.length),...v}));
const rows=c=>under(`households/h/${c}/`);
const hist=()=>rows('history');
const src=p=>readFileSync(p,'utf8');
const seed=(p,v)=>{S.store[`households/h/${p}`]=v;};
const spend=(id,extra={})=>D.addExpense('h',user,1,{id,amount:500,categoryId:'food',date:'2026-12-10',method:'Cash',...extra});
beforeEach(()=>{S.store={};S.n=0;S.queries=[];S.reauth=[];S.token='tok';T.workers=[];});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

// ---------- core entry and setup ----------
describe('F-01 sign in with Google, with Drive access',()=>{
  it('uses Google as the provider; the Drive provider asks only for files the app creates',async()=>{
    const f=await vi.importActual('../src/firebase.js');
    expect(f.provider.scopes).toEqual([]);
    expect(f.driveProvider.scopes).toEqual(['https://www.googleapis.com/auth/drive.file']);
  });
  it('Drive consent re-authenticates the signed-in account, and a refusal is an error',async()=>{
    S.token=null;await expect(driveToken()).rejects.toThrow('Google did not give Drive access');
    expect(S.reauth[0]).toEqual([S.auth.currentUser,{id:'drive'}]);
  });
  it('the signed-out screen offers Google sign-in',()=>{expect(src('src/App.jsx')).toContain('signInWithPopup(auth,provider)');});
});

describe('F-02 household and invite for the second user',()=>{
  it('a new household has one member and the seeded plan',async()=>{
    const id=await D.createHousehold(user);
    expect(S.store[`households/${id}`]).toMatchObject({members:['u1'],startDay:1});
    expect(under(`households/${id}/categories/`)).toHaveLength(SEED.length);
  });
  it('invite is "<household>.<secret>", unused and revocable; replacing it revokes the old one',async()=>{
    const a=await D.createInvite('h',user),b=await D.createInvite('h',user,a),inv=c=>S.store[`invites/${c.replace('.','_')}`];
    expect(a).toMatch(/^h\.[0-9a-f]{12}$/);expect(inv(a)).toMatchObject({revoked:true});
    expect(inv(b)).toMatchObject({hid:'h',createdBy:'u1',used:false,revoked:false});expect(S.store['households/h'].inviteCode).toBe(b);
    await D.revokeInvite(b);expect(inv(b).revoked).toBe(true);
  });
  it('joining with the code adds the user and consumes the invite in one batch',async()=>{
    const code=await D.createInvite('h',user);await D.joinHousehold(wife,` ${code} `);
    expect(S.store[`invites/${code.replace('.','_')}`]).toMatchObject({used:true,usedBy:'u2'});
    expect(S.store['households/h'].members).toEqual({union:'u2'});
    expect(st('joins/u2').secret).toBe(code.split('.')[1]);
    await expect(D.joinHousehold(wife,'nonsense')).rejects.toThrow('Bad code');
  });
  // Owner decision of 2026-12-11 (README): the code does not expire after 7 days.
  it('the code is lifetime by decision',async()=>{
    const code=await D.createInvite('h',user);
    expect(S.store[`invites/${code.replace('.','_')}`].expiresAt.getUTCFullYear()).toBe(2100);
  });
});

describe('F-03 both users see the same data, with the name on each entry',()=>{
  it('each entry records who made it',async()=>{
    spend('a');D.addExpense('h',wife,1,{id:'b',amount:200,categoryId:'food',date:'2026-12-10',method:'Card'});
    expect([st('expenses/a').paidByName,st('expenses/b').paidByName]).toEqual(['Ravi','Nimali']);
    expect(st('periods/2026-12-01/summaries/food').used).toBe(700);
  });
  it('households are found by membership, so both accounts open the same one',async()=>{
    const fs=await import('firebase/firestore');await D.findHouseholds('u2');
    expect(fs.getDocs.mock.calls.at(-1)[0].w[0]).toEqual(['members','array-contains','u2']);
  });
  it('history shows the name of the person who made each change',()=>{
    const out=html(<History log={[{id:'1',by:'u2',at:null,entity:'category',action:'edit',detail:'Food: Rs. 1 → Rs. 2'}]} users={{u2:'Nimali'}} name={x=>x} fmt={x=>x}/>);
    expect(out).toContain('Nimali');
  });
});

describe('F-05 identical access, no roles',()=>{
  it('neither creating nor joining stores a role or permission',async()=>{
    const id=await D.createHousehold(user);await D.joinHousehold(wife,await D.createInvite(id,user));
    for(const [k,v] of Object.entries(S.store))expect(Object.keys(v).filter(f=>/role|admin|owner|permission/i.test(f)),k).toEqual([]);
  });
  it('rules decide by membership only',()=>{expect(src('firestore.rules')).not.toMatch(/role|admin|owner/i);});
});

const period={id:'2026-12-01',start:'2026-12-01',end:'2026-12-31',label:'2026-12'};
const sources=[{id:'a',name:'Salary',expected:100000,expectedDay:5},{id:'b',name:'Second',expected:52000,expectedDay:25}];
const received=[{id:'r',periodId:period.id,sourceId:'a',label:'Salary',amount:90000}];
describe('F-08 expected vs received income and shortfall',()=>{
  const s=incomeSummary({sources,receipts:received,period,today:'2026-12-10',planned:152000});
  it('totals expected and received, and counts the shortfall on what is due so far',()=>{expect(s).toMatchObject({expected:152000,received:90000,shortSoFar:10000,belowPlan:false});});
  it('flags a late source',()=>{expect(incomeSummary({sources,receipts:[],period,today:'2026-12-10'}).late.map(r=>r.s.name)).toEqual(['Salary']);});
  it('once everything is in, flags income below the budget',()=>{
    const all=incomeSummary({sources,receipts:[...received,{periodId:period.id,sourceId:'b',amount:52000}],period,today:'2026-12-28',planned:152000});
    expect(all).toMatchObject({belowPlan:true,belowBy:10000});
  });
  it('the Income screen shows both figures',()=>{
    const out=html(<Income hid="h" user={user} period={period} summary={s} users={{}} today="2026-12-10"/>);
    expect(out).toContain('Rs. 152,000');expect(out).toContain('Rs. 90,000');
  });
});

describe('F-09 one-off income with a source label',()=>{
  it('saves a receipt with no recurring source and logs it',async()=>{
    await D.addOneOff('h',user,period,{label:'Bonus',amount:25000,date:'2026-12-20'});
    const [r]=rows('incomeReceipts');
    expect(r).toMatchObject({sourceId:null,label:'Bonus',amount:25000,periodId:period.id,byName:'Ravi'});
    expect(hist()[0]).toMatchObject({action:'one-off',by:'u1'});
    expect(incomeSummary({sources,receipts:[r],period,today:'2026-12-21'})).toMatchObject({extra:25000,received:25000,expected:152000});
  });
});

describe('F-10 monthly budget with income and allocations',()=>{
  it('the seeded allocations add up to the expected income',()=>{expect(totalPlanned(SEED)).toBe(INCOME_EXPECTED);expect(unallocated(INCOME_EXPECTED,SEED)).toBe(0);});
  it('starting a month stores each allocation',async()=>{
    await D.startPeriod('h',user,period,SEED,null);
    expect(st(`periods/${period.id}`).allocated).toBe(152000);expect(st(`periods/${period.id}`).plan.bike.planned).toBe(25125);
  });
});

describe('F-11 income, allocated, unallocated and over-allocation warning',()=>{
  const view=income=>html(<Plan hid="h" user={user} cats={SEED} allCats={SEED} income={income} pid={period.id}/>);
  it('shows all three figures with no warning when it fits',()=>{
    const out=view(160000);for(const t of ['Expected income','Rs. 160,000','Allocated','Rs. 152,000','Unallocated','Rs. 8,000'])expect(out).toContain(t);
    expect(out).not.toContain('Allocated exceeds income');
  });
  it('warns by how much allocations exceed income',()=>{expect(view(150000)).toContain('Allocated exceeds income by Rs. 2,000');});
});

describe('F-12 edit any amount, with a change record',()=>{
  it('a budget edit records who, when, old, new and reason',async()=>{
    await D.setPlanned('h',user,SEED[3],18000,'More eating out',period.id);
    expect(st('categories/food').planned).toBe(18000);
    expect(hist()[0]).toMatchObject({by:'u1',at:'TS',field:'planned',old:15000,new:18000,reason:'More eating out'});
  });
  it('an expense edit keeps the old values',async()=>{
    const x=spend('a');await D.editExpense('h',wife,1,x,{...x,amount:650},'typo');
    expect(hist()[0]).toMatchObject({by:'u2',reason:'typo',old:{amount:500},new:{amount:650}});
  });
  it('an expected-income edit is logged with both amounts',async()=>{
    await D.saveIncomeSource('h',user,sources[0],{...sources[0],expected:110000},'raise');
    expect(hist()[0].detail).toContain('Rs. 100,000 → Rs. 110,000');expect(hist()[0].reason).toBe('raise');
  });
});

describe('F-17 category types Spending, Fixed, Debt, Fund',()=>{
  it('the seed uses exactly the four types',()=>{expect([...new Set(SEED.map(c=>c.type))].sort()).toEqual(['debt','fixed','fund','spending']);});
  it('only Spending lines count in what is left to spend',()=>{
    const cats=['spending','fixed','debt','fund'].map(t=>({id:t,type:t,planned:1000}));
    expect(monthSummary(cats,{},10).remaining).toBe(1000);
  });
  it('the type is stored and shown',async()=>{
    await D.addCategory('h',user,{name:'Loan',type:'debt',planned:1},0,'new');
    expect(rows('categories')[0].type).toBe('debt');
    expect(html(<Plan hid="h" user={user} cats={rows('categories')} allCats={[]} income={1}/>)).toContain('>debt</span>');
  });
});

describe('F-20 move money between categories with a reason, always logged',()=>{
  it('moves room from one line to another and logs it',async()=>{
    await D.transferBudget('h',user,period.id,'misc','food',1000,'Birthday dinner');
    expect(st(`periods/${period.id}/summaries/misc`).used).toBe(1000);expect(st(`periods/${period.id}/summaries/food`).used).toBe(-1000);
    expect(rows('transfers')[0]).toMatchObject({from:'misc',to:'food',amount:1000,reason:'Birthday dinner',by:'u1'});
    expect(hist()[0]).toMatchObject({entity:'transfer',reason:'Birthday dinner'});
  });
  it('a rebuild from the ledger keeps the move',()=>{expect(rebuild([],[{from:'misc',to:'food',amount:1000}]).food.used).toBe(-1000);});
  it('the Move button stays disabled without a reason',()=>{expect(src('src/App.jsx')).toContain('+amt>0&&why.trim()');});
  it('moves room between two sub-categories of one category: the split shifts, the category total does not',async()=>{
    await D.transferBudget('h',user,period.id,'food/veg','food/meat',500,'Meat is dearer','Food › Vegetables');
    const f=st(`periods/${period.id}/summaries/food`);
    expect(f.subs).toEqual({veg:500,meat:-500});expect(f.used??0).toBe(0);
    expect(rows('transfers')[0]).toMatchObject({from:'food',to:'food',fromSub:'veg',toSub:'meat',amount:500});
    expect(hist()[0]).toMatchObject({entity:'transfer',reason:'Meat is dearer',old:{fromSub:'veg',toSub:'meat'}});
  });
  it('moves between sub-categories of different categories: both totals and both splits move',async()=>{
    await D.transferBudget('h',user,period.id,'misc/gift','food/veg',300,'Party');
    expect(st(`periods/${period.id}/summaries/misc`)).toMatchObject({used:300,subs:{gift:300}});
    expect(st(`periods/${period.id}/summaries/food`)).toMatchObject({used:-300,subs:{veg:-300}});
  });
  it('a sub-category can be the source or target of a whole-category move',async()=>{
    await D.transferBudget('h',user,period.id,'misc','food/veg',200,'Top up');
    expect(st(`periods/${period.id}/summaries/misc`)).toMatchObject({used:200});
    expect(st(`periods/${period.id}/summaries/food`)).toMatchObject({used:-200,subs:{veg:-200}});
  });
  it('refuses a move to itself, or from a category into its own sub-category',async()=>{
    await expect(D.transferBudget('h',user,period.id,'food/veg','food/veg',100,'x')).rejects.toThrow();
    await expect(D.transferBudget('h',user,period.id,'food','food/veg',100,'x')).rejects.toThrow();
    expect(rows('transfers')).toHaveLength(0);
  });
  it('a rebuild from the ledger agrees with the live summaries after every kind of move',async()=>{
    await D.transferBudget('h',user,period.id,'food/veg','food/meat',500,'a');await D.transferBudget('h',user,period.id,'misc/gift','food/veg',300,'b');await D.transferBudget('h',user,period.id,'misc','food',100,'c');
    const sums=Object.fromEntries(under(`households/h/periods/${period.id}/summaries/`).map(x=>[x.id,x]));
    expect(diffSummaries(sums,rebuild([],rows('transfers')))).toEqual([]);
  });
  it('the Move sheet lists sub-categories and the history shows their names',()=>{
    expect(src('src/App.jsx')).toContain('`${c.id}/${x.id}`');
    expect(src('src/screens/History.jsx')).toContain('l.old.fromLabel||name(l.old.from)');
  });
  it('a move inside one category is not counted as cover for an overspent category',()=>{
    expect(coveredBy('food',[{from:'food',to:'food',fromSub:'veg',toSub:'meat',amount:500}])).toEqual([]);
    expect(coveredBy('food',[{from:'misc',to:'food',amount:200}])[0]).toMatchObject({fromId:'misc',amount:200});
  });
});

describe('F-22 notes per category',()=>{
  it('saves a note, logs a change and shows it on the plan',async()=>{
    await D.addCategory('h',user,{name:'Pets',type:'spending',planned:1000,note:'Vet in March'},0,'new');
    const c=rows('categories')[0];expect(c.note).toBe('Vet in March');
    await D.updateCategory('h',user,c,{note:'Vet in April'});
    expect(hist().find(h=>h.field==='note')).toMatchObject({old:'Vet in March',new:'Vet in April'});
    expect(html(<Plan hid="h" user={user} cats={[{...c,note:'Vet in April'}]} allCats={[]} income={1000}/>)).toContain('Vet in April');
  });
});

// ---------- funds and debts ----------
const draw=(extra={})=>D2.drawFromFund('h',user,1,{id:'d1',fid:'savings',bucket:'s-emg',amount:5000,date:'2026-12-10',reason:'Clinic',method:'Cash',tag:'Medical',...extra});
describe('F-72 medical and emergency spending has no plan line',()=>{
  beforeEach(()=>seed('funds/savings',{balance:20000,buckets:{'s-emg':20000},n:1}));
  it('is tagged and keeps its funding source',async()=>{
    await draw();expect(st('expenses/draw-d1')).toMatchObject({categoryId:FUNDED,tag:'Medical',fundId:'savings',bucket:'s-emg'});
  });
  it('never touches a category summary, live or rebuilt',async()=>{
    await draw();expect(Object.keys(S.store).some(k=>k.includes('/summaries/'))).toBe(false);
    expect(rebuild([st('expenses/draw-d1')])).toEqual({});
    expect(SEED.some(c=>/medical|emergency/i.test(c.name))).toBe(false);
  });
  it('monthly and yearly reports list this spending with its Medical or Emergency tag and funding source',async()=>{
    await draw();await draw({id:'d2',amount:2000,tag:'Emergency',date:'2026-11-20',reason:'Car towing'});await draw({id:'d3',amount:900,tag:'',reason:'Bike part'});
    const all=rows('expenses').filter(e=>e.categoryId===FUNDED);
    const m=medicalSpending({expenses:all,periodId:st('expenses/draw-d1').periodId});
    expect(m.rows).toHaveLength(1);expect(m.rows[0]).toMatchObject({tag:'Medical',amount:5000,source:'Savings · Emergency & medical reserve'});
    const y=medicalSpending({expenses:all,year:'2026'});
    expect(y.total).toBe(7000);expect(y.byTag).toEqual({Medical:5000,Emergency:2000}); // the untagged draw is not medical
    const csv=reportCsv(monthlyReport({medical:m,period:{id:'p',label:'p'}}));
    expect(csv).toContain('Medical and emergency spending');expect(csv).toContain('Savings · Emergency & medical reserve');expect(csv).toContain('5000');
    expect(reportPdf(monthlyReport({medical:m,period:{id:'p'}}))).toContain('Medical and emergency spending');
  });
  it('a refunded or deleted draw is not counted, and the loader asks for draws with equality filters only',()=>{
    expect(medicalSpending({expenses:[{id:'a',categoryId:FUNDED,tag:'Medical',amount:1000,refunded:1000,periodId:'p'},{id:'b',categoryId:FUNDED,tag:'Medical',amount:500,deleted:true,periodId:'p'}]}).total).toBe(0);
    expect(src('src/data4.js')).toContain("where('categoryId','==','funded')");
  });
});

describe('F-74 bike buy-or-lease check',()=>{
  const q={price:400000,advance:100000,instalment:15000,term:24,fees:5000};
  it('buy: whether the balance covers it and months to go',()=>{
    expect(bikeCheck(q,400000,25125).buy).toEqual({covers:true,months:0});
    expect(bikeCheck(q,150000,25125).buy).toEqual({covers:false,months:10});
  });
  it('lease: advance, monthly shortfall and total payable',()=>{
    expect(bikeCheck(q,150000,12000).lease).toMatchObject({coversAdvance:true,months:0,shortfall:3000,totalPayable:465000});
    expect(bikeCheck(q,50000,25000).lease).toMatchObject({coversAdvance:false,months:2,shortfall:0});
  });
  it('saving the check commits no money',async()=>{
    seed('funds/bike',{balance:150000,n:1});await D3.saveBikeCheck('h',user,q);
    expect(st('funds/bike')).toMatchObject({balance:150000,check:q});expect(rows('expenses')).toHaveLength(0);
  });
});

describe('F-112 interest-free open-ended loans',()=>{
  it('needs no rate, due date or total',async()=>{
    await D3.saveDebt('h',user,null,{name:'Uncle',type:'open',startDate:'2026-10-01'});
    const [d]=rows('debts');expect(d).toMatchObject({total:0,paid:0,status:'open'});
    expect(d.rate).toBeUndefined();expect(d.renewalDate).toBeUndefined();
  });
  it('takes any amount at any time and shows paid and remaining',async()=>{
    seed('debts/l',{name:'Uncle',type:'open',total:100000,paid:0,status:'open'});
    for(const [id,n] of [['p1',1234],['p2',20000]])await D3.payDebt('h',user,1,{id,targetId:'l',date:'2026-12-10',amount:n,principal:n,method:'Cash'});
    expect(paidOf(st('debts/l'))).toBe(21234);expect(remainingOf(st('debts/l'))).toBe(78766);
  });
  it('average monthly payment and estimated clear date at that pace',()=>{
    const d={id:'l',total:100000,paid:20000},pays=[{debtId:'l',principal:10000,date:'2026-10-10'},{debtId:'l',principal:10000,date:'2026-11-10'}];
    expect(pace(d,pays,'2026-12-10')).toEqual({avg:10000,months:8,clear:'2027-08-10'});
  });
});

const pawn={id:'p1',shop:'City',ticket:'T9',item:'Chain',principal:100000,rate:2,ratePeriod:'month',pawnDate:'2026-01-01',termStart:'2026-01-01',termMonths:12,renewalDate:'2027-01-01',status:'active'};
const pawnStore=(extra={})=>seed('pawns/p1',{...pawn,...extra});
describe('F-115 renew a pawn loan',()=>{
  it('records interest, keeps principal, moves the date and adds history with who and when',async()=>{
    pawnStore();expect(defaultNextRenewal(pawn)).toBe('2028-01-01');
    await D.renewPawn('h',user,1,pawn,{interest:24000,date:'2026-12-28',newDate:defaultNextRenewal(pawn),record:true,method:'Cash'});
    expect(st('pawns/p1')).toMatchObject({principal:100000,renewalDate:'2028-01-01',interestPaid:24000});
    expect(st('pawns/p1/renewals/p1_2027-01-01')).toMatchObject({interestPaid:24000,oldDate:'2027-01-01',by:'u1',byName:'Ravi',at:'TS'});
  });
});

describe('F-116 pawn interest estimate and shop quote',()=>{
  it('accrued to date, expected at renewal and redemption today',()=>{
    expect(accruedInterest(pawn,'2026-07-02')).toBe(11967);
    expect(expectedRenewalInterest(pawn)).toBe(24000);
    expect(redemptionAmount(pawn,'2026-07-02')).toBe(111967);
  });
  it('the quoted figure replaces the estimate, until the loan changes',async()=>{
    pawnStore();await D3.saveQuote('h',user,pawn,113000,'2026-07-02');
    expect(redemptionAmount(st('pawns/p1'),'2026-07-02')).toBe(113000);
    expect(redemptionAmount({...st('pawns/p1'),principal:90000},'2026-07-02')).not.toBe(113000);
  });
});

describe('F-118 pawn renewal reserve',()=>{
  it('target is the expected interest, spread over the months to renewal',()=>{
    expect(reservePlan(pawn,'2026-07-01')).toEqual({target:24000,saved:0,months:6,monthly:4000});
  });
  it('a set-aside counts in Debt repayment and renewal interest is paid from it first',async()=>{
    pawnStore();await D3.setAside('h',user,1,pawn,{id:'s1',amount:20000,date:'2026-12-05',method:'Cash'});
    expect(st('pawns/p1').reserve).toBe(20000);expect(st(`periods/${period.id}/summaries/debt`).used).toBe(20000);
    await D.renewPawn('h',user,1,pawn,{interest:24000,date:'2026-12-28',newDate:'2028-01-01',record:true,method:'Cash',fromReserve:20000});
    expect(st('pawns/p1').reserve).toBe(0);expect(st('expenses/renew-p1_2027-01-01').amount).toBe(4000);
    expect(st(`periods/${period.id}/summaries/debt`).used).toBe(24000);
  });
});

describe('F-119 redeem a pawn loan',()=>{
  const redeem=()=>D3.payDebt('h',user,1,{id:'r1',kind:'pawn',targetId:'p1',date:'2026-12-10',amount:122000,principal:100000,interest:22000,method:'Cash',redeem:true});
  it('pays principal plus interest, closes the loan and keeps its history',async()=>{
    pawnStore();await redeem();
    expect(st('pawns/p1')).toMatchObject({status:'redeemed',redeemedOn:'2026-12-10',principal:0,principalPaid:100000,interestPaid:22000});
    expect(st('debtPayments/dp-r1')).toMatchObject({redeem:true,amount:122000});
    expect(pawnStatus(st('pawns/p1'),'2027-02-01').state).toBe('closed');
    const out=html(<Pawn hid="h" user={user} startDay={1} today="2026-12-11" pawns={[st('pawns/p1')]} methods={METHODS}/>);
    expect(out).toContain('Redeemed (1)');expect(out).toContain('Chain');
  });
  it('money already set aside is used first, so it is not budgeted twice',async()=>{
    pawnStore({reserve:20000});await redeem();
    expect(st('expenses/debtpay-r1').amount).toBe(102000);expect(st('pawns/p1').reserve).toBe(0);
  });
  it('refuses to redeem without the whole principal',async()=>{
    pawnStore();await expect(D3.payDebt('h',user,1,{id:'r2',kind:'pawn',targetId:'p1',date:'2026-12-10',amount:500,principal:500,method:'Cash',redeem:true})).rejects.toThrow('whole principal');
    expect(st('pawns/p1').status).toBe('active');
  });
});

describe('F-122 bike lease',()=>{
  const terms={company:'LOLC',bike:'FZ',price:400000,advance:100000,financed:300000,instalment:15000,term:24,fees:5000,firstDue:'2027-01-05',date:'2026-12-10',method:'Cash'};
  const make=async()=>{seed('funds/bike',{balance:150000,n:1});await D3.leaseBike('h',user,1,terms);return rows('debts')[0];};
  it('only the advance leaves the fund and the lease keeps the full terms',async()=>{
    const d=await make();
    expect(st('funds/bike')).toMatchObject({balance:50000,status:'leased'});
    expect(d).toMatchObject({type:'lease',creditor:'LOLC',total:300000,advance:100000,cashPrice:400000,instalment:15000,term:24,firstDue:'2027-01-05',finance:60000,totalPayable:465000});
  });
  it('an instalment is split, lowers the amount financed and counts in the Bike line',async()=>{
    const d=await make();
    await D3.payDebt('h',user,1,{id:'i1',targetId:d.id,date:'2027-01-05',amount:15000,principal:12500,interest:2000,fees:500,method:'Cash'});
    const now=rows('debts')[0];
    expect(remainingOf(now)).toBe(287500);expect(now.instalments).toBe(1);expect(nextDue(now)).toBe('2027-02-05');
    expect(st('expenses/debtpay-i1').categoryId).toBe('bike');expect(st('periods/2027-01-01/summaries/debt')).toBeUndefined();
  });
  it('the Bike line pays the instalment first, the surplus is still saved, and the date is on the calendar',async()=>{
    const d={...(await make()),id:'x'},cats=SEED.filter(c=>c.id==='bike');
    expect(contributionRows(cats,[],period.id,{bike:leaseDue([d])})[0].planned).toBe(10125);
    expect(calendarEvents({debts:[d]},'2026-12-11')[0]).toMatchObject({date:'2027-01-05',amount:15000});
    expect(src('src/App.jsx')).toContain('diffDays(nextDue(d),today)<=7');
  });
});

describe('F-130 payment methods',()=>{
  it('starts with the four fixed methods',()=>{expect(METHODS).toEqual(['Cash','Card','Bank transfer','Online payment']);});
  it('the list is editable and the change is logged',async()=>{
    await D.saveMethods('h',user,[...METHODS,'Wallet'],'Added payment method "Wallet"');
    expect(S.store['households/h'].methods).toContain('Wallet');expect(hist()[0]).toMatchObject({entityId:'methods',by:'u1'});
  });
  it('is used on the expense form and in filters; a removed method stays on old entries',()=>{
    expect(filterExpenses([{method:'Card'},{method:'Cash'}],{method:'Card'})).toHaveLength(1);
    const out=html(<Add cats={SEED} presets={[]} methods={['Cash']} expenses={[]} hh={{id:'h'}} user={user} today="2026-12-11" startDay={1} edit={{id:'e',amount:5,categoryId:'food',method:'Card',date:'2026-12-01'}}/>);
    expect(out).toMatch(/<option[^>]*>Card<\/option>/);
  });
});

describe('F-132 map each fund to the account holding its money',()=>{
  it('stores the mapping, logs it, and a contribution lands in that account',async()=>{
    await D2.mapFundAccount('h',user,'housing','boc');
    expect(st('funds/housing').accountId).toBe('boc');expect(hist()[0]).toMatchObject({entityId:'housing',action:'account'});
    seed('accounts/boc',{balance:0});seed('accounts/pay',{balance:50000});
    await D2.transferContribution('h',user,{pid:period.id,fid:'housing',amount:20000,fromAccountId:'pay',date:'2026-12-10'});
    expect([st('accounts/boc').balance,st('accounts/pay').balance]).toEqual([20000,30000]);
  });
});

describe('F-140 suggested budget from the last 3 months',()=>{
  const cats=[{id:'food',name:'Food',type:'spending',planned:15000},{id:'misc',name:'Misc',type:'spending',planned:4000}];
  const history=[{food:18000,misc:4100},{food:19000,misc:4300},{food:20000,misc:4200}];
  it('suggests only where the average differs by more than 10%',()=>{
    expect(suggestBudgets({cats,history}).rows.map(r=>[r.average,r.suggested])).toEqual([[19000,19000],[4200,null]]);
  });
  it('the screen shows average beside plan and changes nothing by itself',()=>{
    const onSuggest=vi.fn(),out=html(<InsightsView cats={cats} period={period} today="2026-12-11" history={history} onSuggest={onSuggest}/>);
    expect(out).toContain('Use Rs. 19,000');expect(out).toContain('Nothing changes until you confirm');
    expect(onSuggest).not.toHaveBeenCalled();expect(Object.keys(S.store)).toHaveLength(0);
    expect(src('src/App.jsx')).toContain('confirm(`Change ${c.name}');
  });
});

// ---------- security and data ----------
describe('F-160 invite security',()=>{
  it('each code has its own secret, starts unused and can be revoked before use',async()=>{
    const a=await D.createInvite('h',user),b=await D.createInvite('h',user);
    expect(a).not.toBe(b);await D.revokeInvite(a);
    expect(S.store[`invites/${a.replace('.','_')}`]).toMatchObject({used:false,revoked:true});
  });
  it('rules refuse used, revoked and expired codes',()=>{
    const r=src('firestore.rules');for(const c of ['inv.used == false','inv.revoked == false','inv.expiresAt > request.time'])expect(r).toContain(c);
  });
  // 7-day editable expiry deliberately not built: owner decision in README.
});

describe('F-162 recovery into a new household from a backup',()=>{
  it('either user restores alone; the old household is not touched',async()=>{
    seed('expenses/a',{amount:1});
    const nid=await D.restoreHousehold(wife,{household:{id:'h',name:'Our household',members:['u1','u2'],inviteCode:'h.x'},expenses:[{id:'a',amount:500,rev:0}],history:[{id:'z',by:'u1'}]});
    expect(nid).not.toBe('h');
    expect(S.store[`households/${nid}`]).toMatchObject({members:['u2'],restoring:false,restoredFrom:'h',inviteCode:null});
    expect(S.store[`households/${nid}/expenses/a`].amount).toBe(500);
    expect(S.store[`households/${nid}/history/z`]).toMatchObject({by:'u2',origBy:'u1'});
    expect(st('expenses/a')).toEqual({amount:1});
  });
});

describe('F-170 a transaction id is created before saving',()=>{
  it('the entry is stored under the caller\'s id and a resubmission reuses it',()=>{
    spend('client-1');spend('client-1');expect(rows('expenses').map(x=>x.id)).toEqual(['client-1']);
  });
  it('the Add screen makes the id before saving',()=>{expect(src('src/screens/Add.jsx')).toContain('{...e,id:crypto.randomUUID()}');});
  it('a resubmitted payment is rejected, so nothing counts twice',async()=>{
    seed('debts/l',{name:'U',type:'open',paid:0,status:'open'});
    const pay=()=>D3.payDebt('h',user,1,{id:'same',targetId:'l',date:'2026-12-10',amount:100,principal:100,method:'Cash'});
    await pay();await expect(pay()).rejects.toThrow('already saved');
    expect(st('debts/l').paid).toBe(100);expect(st(`periods/${period.id}/summaries/debt`).used).toBe(100);
  });
});

describe('F-174 backdated entries',()=>{
  it('keep the effective date and the real creation time, and count in the older period',()=>{
    spend('old',{date:'2026-10-15'});
    expect(st('expenses/old')).toMatchObject({date:'2026-10-15',createdAt:'TS',periodId:'2026-10-01'});
    expect(st('periods/2026-10-01/summaries/food').used).toBe(500);
  });
  it('moving a date recalculates both periods and leaves createdAt alone',async()=>{
    const x=spend('a');await D.editExpense('h',user,1,x,{...x,date:'2026-11-30'});
    expect(st('periods/2026-12-01/summaries/food').used).toBe(0);expect(st('periods/2026-11-01/summaries/food').used).toBe(500);
    expect(st('expenses/a').createdAt).toBe('TS');
  });
});

describe('F-179 explicit period dates in Asia/Colombo',()=>{
  it('today is the Colombo date, not the UTC date',()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-31T19:00:00Z'));expect(todayColombo()).toBe('2027-01-01');
  });
  it('any start day gives explicit start and end; YYYY-MM is only the label',()=>{
    expect(periodFor('2027-01-10',25)).toEqual({id:'2026-12-25',start:'2026-12-25',end:'2027-01-24',label:'2026-12'});
  });
  it('both dates are stored, and the household records its time zone',async()=>{
    const id=await D.createHousehold(user);expect(S.store[`households/${id}`].tz).toBe('Asia/Colombo');
    await D.startPeriod('h',user,periodFor('2026-12-30',25),[],null);
    expect(st('periods/2026-12-25')).toMatchObject({start:'2026-12-25',end:'2027-01-24'});
  });
});

describe('F-184 losing Drive never deletes live data',()=>{
  it('a failed Drive backup throws, deletes nothing and only records the error',async()=>{
    spend('a');const before=structuredClone(S.store),fetch=vi.fn(async()=>({ok:false,status:401,text:async()=>''}));vi.stubGlobal('fetch',fetch);
    await expect(backupToDrive({expenses:[]})).rejects.toThrow('Drive error 401');
    expect(S.store).toEqual(before);expect(fetch.mock.calls.every(c=>c[1]?.method!=='DELETE')).toBe(true);
    await D.recordBackup('h',user,{verified:false,error:'Drive error 401'});
    expect(st('expenses/a')).toBeDefined();expect(S.store['households/h'].lastBackupError.reason).toBe('Drive error 401');
  });
  it('the screen says so and offers a local export that needs no network',async()=>{
    const out=html(<Backup hid="h" user={user} H={{lastBackupError:{at:1,reason:'Drive error 401'}}} households={[]}/>);
    expect(out).toContain('never deletes your live data');expect(out).toContain('Download export (.zip)');
    const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
    const data={expenses:[{id:'a',amount:5}]},b=await makeBackup(data);
    expect(makeZip([{name:'backup.json',data:b.body},...Object.entries(csvFiles(data)).map(([name,data])=>({name,data}))]).length).toBeGreaterThan(100);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('F-185 on-device OCR only',()=>{
  it('engine and language data come from this site, no image is sent and no key is passed',async()=>{
    const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
    vi.stubGlobal('createImageBitmap',async()=>({width:10,height:10}));
    vi.stubGlobal('document',{baseURI:'https://me.github.io/app/',createElement:()=>({getContext:()=>({fillRect(){},drawImage(){}}),toBlob:cb=>cb({})})});
    expect(await readText({},{sinhala:true})).toEqual({text:'TOTAL 100.00',confidence:91});
    const [langs,,opts]=T.workers[0];expect(langs).toEqual(['eng','sin']);
    for(const k of ['workerPath','corePath','langPath'])expect(opts[k].startsWith('https://me.github.io/app/ocr')).toBe(true);
    expect(JSON.stringify(opts)).not.toMatch(/key|token/i);expect(fetch).not.toHaveBeenCalled();
  });
  it('the build copies those files from installed packages',()=>{
    for(const f of ['worker.min.js','eng.traineddata.gz','sin.traineddata.gz'])expect(src('scripts/copy-ocr.mjs')).toContain(f);
    expect(src('src/lib/ocr.js')).not.toMatch(/https?:\/\//);
  });
});

describe('F-186 history is append-only',()=>{
  it('every change adds a new entry and leaves earlier ones as they were',async()=>{
    const x=spend('a');await D.editExpense('h',user,1,x,{...x,amount:600},'one');
    const first=structuredClone(hist()[0]);await D.deleteExpense('h',user,{...x,amount:600,rev:1},'two');
    expect(hist()).toHaveLength(2);expect(hist()[0]).toEqual(first);
  });
  it('rules forbid update and delete',()=>{expect(src('firestore.rules')).toMatch(/match \/history\/\{id\}.*allow update, delete: if false/);});
});

describe('F-188 free plan, no server code',()=>{
  it('no Cloud Functions and no server dependency',()=>{
    expect(JSON.parse(src('firebase.json')).functions).toBeUndefined();
    expect(existsSync('functions')).toBe(false);
    const p=JSON.parse(src('package.json'));
    expect(Object.keys({...p.dependencies,...p.devDependencies}).filter(d=>/firebase-functions|firebase-admin|express/.test(d))).toEqual([]);
  });
});

describe('F-189 quota-safe summaries',()=>{
  it('2,000 expenses collapse into one small summary per category per period that rebuilds exactly',()=>{
    const cats=['food','transport','essentials','misc'];
    for(let i=0;i<2000;i++)spend(`e${i}`,{amount:100+i%7,categoryId:cats[i%4],date:`2026-${String(7+i%6).padStart(2,'0')}-10`});
    const keys=Object.keys(S.store).filter(k=>k.includes('/summaries/'));
    expect(keys.length).toBeLessThanOrEqual(6*cats.length);
    for(let m=7;m<=12;m++){
      const pid=`2026-${String(m).padStart(2,'0')}-01`;
      expect(diffSummaries(Object.fromEntries(under(`households/h/periods/${pid}/summaries/`).map(s=>[s.id,s])),rebuild(rows('expenses').filter(x=>x.periodId===pid)))).toEqual([]);
    }
  });
  it('the dashboard listens to summaries and at most 100 expenses of the current period',()=>{
    const app=src('src/App.jsx');
    expect(app).toContain("onSnapshot(collection(db,...base,'periods',p.id,'summaries')");
    expect(app).toContain("where('periodId','==',p.id),orderBy('date','desc'),limit(100)");
  });
  // Fixed: Add reads past periods once and caches them on the phone; see tests/f189-quota.test.js (counted history reads + modelled listeners).
  it('opening Add reads cached past periods, not the whole ledger',()=>{expect(src('src/data9.js')).toContain('loadHistory');expect(src('src/App.jsx')).not.toMatch(/\[-5,-4,-3,-2,-1,0\]/);});
});

// ---------- smaller items ----------
describe('F-195 receipt library',()=>{
  const lib=[{id:'r1',store:'Keells',date:'2026-12-01',total:4500,categoryId:'essentials',items:[{name:'Rice',lineTotal:1100}],driveFileId:'F1',expenseIds:['e1'],fingerprint:'abc'},
    {id:'r2',store:'Ceypetco',date:'2026-11-02',total:3000,categoryId:'transport',items:[]}];
  const ids=(f)=>searchReceipts(lib,f,id=>id==='transport'?'Transport':'Monthly essentials').map(r=>r.id);
  it('searches by store, date, amount, category and item',()=>{
    expect(ids({q:'keells'})).toEqual(['r1']);expect(ids({from:'2026-12-01'})).toEqual(['r1']);expect(ids({q:'3000'})).toEqual(['r2']);
    expect(ids({q:'transport'})).toEqual(['r2']);expect(ids({q:'rice'})).toEqual(['r1']);
  });
  it('shows the original image link and the extracted items',()=>{
    const out=html(<Receipts hid="h" receipts={[lib[0]]} catName={x=>x}/>);
    expect(out).toContain(driveLink('F1'));expect(out).toContain('Rice');expect(out).toContain('Linked expenses');
  });
  it('detects the same photo uploaded twice',()=>{expect(duplicates({fingerprint:'abc'},lib)[0].strength).toBe('photo');});
  it('searches by the linked expense (its note or merchant), from the saved text or the expenses on the phone',()=>{
    const ex=[{id:'e1',note:'Weekly groceries',merchant:'Arpico'}];
    const f=(q,r=lib,e=[])=>searchReceipts(r,{q},id=>id,e).map(x=>x.id);
    expect(f('groceries',lib,ex)).toEqual(['r1']);expect(f('arpico',lib,ex)).toEqual(['r1']);expect(f('groceries')).toEqual([]);
    expect(f('birthday',[{...lib[1],expenseText:'Birthday cake'}])).toEqual(['r2']);
    expect(src('src/data10.js')).toContain('expenseText:[expense.note,expense.merchant]');
  });
});

describe('F-197 reminders, with critical ones inside the app every time it opens',()=>{
  const base={cats:[],sums:{},planned:0,income:0,log:[],me:'u1',names:{},fmt:String,status:()=>({}),lastVerifiedBackup:Date.now()};
  it('pawn reminder steps are 30, 14, 7 and 1 days, then overdue',()=>{
    expect(['2026-12-02','2026-12-18','2026-12-25','2026-12-31','2027-01-02'].map(d=>pawnStatus(pawn,d).tier)).toEqual([30,14,7,1,0]);
  });
  it('pawn and bill reminders appear even with every preference switched off',()=>{
    const notes=buildNotes({...base,prefs:{warn:false,over:false,partner:false,allocation:false,income:false},pawns:dueSoon([pawn],'2026-12-25'),bills:[{key:'k',state:'missed',bill:{name:'Water'},left:900,due:'2026-12-01'}]});
    expect(notes.map(n=>n.id)).toEqual(['pawn-p1','bill-k']);
  });
  it('the Budget screen banners them from the stored records',()=>{expect(src('src/App.jsx')).toMatch(/soon\.map[\s\S]*billDue\.length>0/);});
  it('the user chooses the reminder intervals; the defaults stay 30, 14, 7 and 1',()=>{
    expect(reminderDaysOf({})).toEqual([30,14,7,1]);expect(billLeadOf({})).toBe(3);
    expect(parseReminderDays('10, 3 ; 20 3')).toEqual({ok:true,days:[20,10,3]});
    for(const bad of ['','0','91','2.5','abc','1,2,3,4,5,6,7'])expect(parseReminderDays(bad).ok).toBe(false);
    expect(reminderDaysOf({reminderDays:[7,45]})).toEqual([45,7]);expect(reminderDaysOf({reminderDays:'junk'})).toEqual([30,14,7,1]);
  });
  it('pawn steps follow the chosen days (banner from the largest, tier = smallest step reached)',()=>{
    const p={...pawn,renewalDate:'2026-12-25'};
    expect(pawnStatus(p,'2026-12-11').state).toBe('soon');            // 14 days, default 30
    expect(pawnStatus(p,'2026-12-11',[10,3]).state).toBe('ok');        // outside a 10-day window
    expect(pawnStatus(p,'2026-12-18',[10,3])).toMatchObject({state:'soon',tier:10});
    expect(pawnStatus(p,'2026-12-23',[10,3])).toMatchObject({tier:3});
    expect(dueSoon([p],'2026-12-11',[10,3])).toEqual([]);expect(dueSoon([p],'2026-12-20',[10,3])).toHaveLength(1);
  });
  it('calendar-file alarms use the chosen days',()=>{
    const ev=[{uid:'a',date:'2026-12-25',title:'T',desc:'d'}];
    const out=buildIcs(ev,new Date('2026-12-11T00:00:00Z'),[10,2]);
    expect(out).toContain('TRIGGER:-P10D');expect(out).toContain('TRIGGER:-P2D');expect(out).not.toContain('TRIGGER:-P30D');
    expect(buildIcs(ev,new Date('2026-12-11T00:00:00Z')).match(/TRIGGER/g)).toHaveLength(4);
  });
  it('a bill shows as due from the chosen lead time',()=>{
    const b=[{id:'w',name:'Water',amount:1000,dueDay:20,start:'2026-12'}];
    const st=lead=>occurrences(b,{},'2026-12-11','2026-12',lead)[0].state;
    expect(st(3)).toBe('upcoming');expect(st(9)).toBe('due');expect(st(0)).toBe('upcoming');
  });
  it('saving logs the change; a bad list or lead is refused before anything is written',async()=>{
    seed('households/h',{name:'H'});
    await D.saveReminders('h',user,{days:'14, 7, 2',billLead:5});
    expect(S.store['households/h']).toMatchObject({reminderDays:[14,7,2],billLeadDays:5});expect(hist().find(h=>h.entityId==='reminders').detail).toContain('14, 7, 2');
    await expect(D.saveReminders('h',user,{days:'0',billLead:3})).rejects.toThrow();await expect(D.saveReminders('h',user,{days:'7',billLead:20})).rejects.toThrow();
  });
  it('critical pawn and bill reminders still show with every preference off',()=>{expect(src('src/App.jsx')).toContain('dueSoon(pawns,today,rSteps)');});
});

describe('F-200 expense presets',()=>{
  const preset={id:'b',name:'Bus fare',amount:150,categoryId:'transport',method:'Cash'};
  it('is saved from the Add form and offered as a one-tap chip',async()=>{
    const {id,...v}=preset;await D.savePreset('h',v);expect(rows('presets')[0]).toMatchObject(v);
    const out=html(<Add cats={SEED} presets={[preset]} methods={METHODS} expenses={[]} hh={{id:'h'}} user={user} today="2026-12-11" startDay={1}/>);
    expect(out).toContain('★ Bus fare Rs. 150');expect(out).toContain('Save as preset');
  });
  it('tapping fills amount, category, method and note',()=>{expect(src('src/screens/Add.jsx')).toContain('setAmt(String(x.amount));setCat(x.categoryId);');});
  it('creates a preset from an expense already in history, with the note as its name',()=>{
    const e={id:'x1',amount:150,categoryId:'transport',subId:null,method:'Cash',note:'Bus fare',date:'2026-12-01'};
    expect(canMakePreset(e)).toBe(true);expect(suggestPresetName(e,'Transport')).toBe('Bus fare');
    expect(presetFromExpense(e,'Bus fare')).toEqual({ok:true,preset:{name:'Bus fare',amount:150,categoryId:'transport',subId:null,method:'Cash'}});
    expect(presetFromExpense(e,'  ').ok).toBe(false);
    expect(suggestPresetName({amount:1,merchant:'Keells'},'Food')).toBe('Keells');expect(suggestPresetName({amount:1},'Food')).toBe('Food');
  });
  it('does not offer presets for draws, contributions, opening entries, bill payments or deleted entries',()=>{
    const base={amount:500,categoryId:'food',method:'Cash'};
    for(const x of [{fundId:'savings'},{categoryId:'funded'},{contribution:true},{opening:true},{billKey:'b'},{reserve:true},{debtPayment:true},{deleted:true}])expect(canMakePreset({...base,...x})).toBe(false);
  });
  it('the saved preset appears as a chip and refuses a second identical favourite',async()=>{
    const e={amount:150,categoryId:'transport',method:'Cash',note:'Bus fare'},{preset}=presetFromExpense(e,'Bus fare');
    await D.savePreset('h',preset);expect(rows('presets')[0]).toMatchObject(preset);
    expect(findSamePreset(rows('presets'),preset)).not.toBeNull();expect(findSamePreset(rows('presets'),{...preset,amount:160})).toBeNull();
    expect(html(<Add cats={SEED} presets={rows('presets')} methods={METHODS} expenses={[]} hh={{id:'h'}} user={user} today="2026-12-11" startDay={1}/>)).toContain('★ Bus fare Rs. 150');
  });
  it('the expense list has a ★ Preset button',()=>{expect(src('src/App.jsx')).toContain('★ Preset');});
});

describe('F-205 document vault',()=>{
  const d={id:'d1',kind:'insurance',name:'Bike insurance',expiry:'2027-01-05',driveFileId:'F9',byName:'Ravi',linkId:'p1'};
  it('covers pawn tickets, leases, insurance and warranties',()=>{for(const k of ['ticket','lease','insurance','warranty'])expect(DOC_KINDS.map(x=>x[0])).toContain(k);});
  it('uploads a PDF to Drive and keeps only the file id with the related record',async()=>{
    const bodies=[],fetch=vi.fn(async(url,o)=>{bodies.push([url,o?.body]);return {ok:true,json:async()=>url.includes('/upload/')?{id:'F9'}:{files:[{id:'folder'}]}};});vi.stubGlobal('fetch',fetch);
    const id=await uploadDocument(Object.assign(new Blob(['%PDF'],{type:'application/pdf'}),{name:'ticket.pdf'}));
    expect(id).toBe('F9');expect(bodies.at(-1)[0]).toContain('googleapis.com/upload/drive');
    await D3.saveDocument('h',user,{kind:'ticket',name:'Ticket T9',linkId:'p1',expiry:null,driveFileId:id});
    expect(rows('documents')[0]).toMatchObject({driveFileId:'F9',linkId:'p1',removed:false});
  });
  it('reminds 30 days before expiry and puts it on the calendar',()=>{
    expect(expiring([d],'2026-12-06')).toHaveLength(1);expect(expiring([d],'2026-12-05')).toHaveLength(0);
    expect(calendarEvents({vault:[d]},'2026-12-11')[0]).toMatchObject({date:'2027-01-05',title:'Expires: Bike insurance'});
  });
  it('lists the document against its record',()=>{
    const out=html(<Vault hid="h" user={user} today="2026-12-11" vault={[d]} pawns={[pawn]} debts={[]}/>);
    expect(out).toContain('Pawn: Chain');expect(out).toContain(driveLink('F9'));
  });
});

describe('F-206 pawn item valuation',()=>{
  const valuation={value:120000,weight:8,purity:'22K',date:'2026-12-01'};
  it('is optional, and stores weight, purity, value and date',async()=>{
    expect(loanToValue(100000,0)).toBeNull();
    pawnStore();await D3.saveValuation('h',user,pawn,valuation);expect(st('pawns/p1').valuation).toEqual(valuation);
  });
  it('flags loan-to-value from 90%',()=>{expect(loanToValue(89000,100000)).toEqual({pct:89,high:false});expect(loanToValue(90000,100000)).toEqual({pct:90,high:true});});
  it('the pawn card shows it',()=>{
    const owed=pawn.principal+unpaidInterest(pawn,'2026-12-11'),out=html(<Pawn hid="h" user={user} startDay={1} today="2026-12-11" pawns={[{...pawn,valuation}]} methods={METHODS}/>);
    expect(out).toContain(`loan-to-value ${Math.round(owed*100/120000)}%`);expect(out).toContain('close to or above');
  });
});
