// Phase 4e: month close totals, restatement comparison, checklist and start-day safety (F-21, F-178, F-210).
import {describe,it,expect} from 'vitest';
import {periodTotals,compareClose,unpaidBills,monthEndChecklist,buildCloseModel,periodStatus,statusText,safeStartDays} from '../src/phase4/periods.js';

const cats=[
  {id:'food',name:'Food',type:'spending',planned:30000},
  {id:'transport',name:'Transport',type:'spending',planned:10000},
  {id:'savings',name:'Savings',type:'fund',planned:12000},
];
const period={id:'2026-12-01',start:'2026-12-01',end:'2026-12-31',label:'2026-12',plan:{
  food:{name:'Food',planned:30000},transport:{name:'Transport',planned:10000},savings:{name:'Savings',planned:12000},
}};
const sums={food:20000,transport:12000,savings:12000};

describe('month close totals (F-178, Addendum D)',()=>{
  it('shows planned, spent, underspend, overspend and the net leftover',()=>{
    const t=periodTotals({period,cats,sums});
    expect(t).toMatchObject({planned:52000,used:44000,spendingPlanned:40000,spendingUsed:32000,leftover:10000,overspend:2000,netLeftover:8000});
    expect(t.leftovers.map(r=>r.id)).toEqual(['food']);
    expect(t.overspent.map(r=>r.id)).toEqual(['transport']);
    expect(t.remaining).toBe(8000);
  });
  it('reports open, closed and restated status',()=>{
    expect(periodStatus({})).toBe('open');
    expect(periodStatus({status:'closed'})).toBe('closed');
    expect(periodStatus({status:'restated'})).toBe('restated');
    expect(statusText({status:'restated'})).toBe('Restated');
  });
});

describe('restatement comparison (F-178)',()=>{
  const close={sums:{food:20000,transport:12000},plan:{food:30000,transport:10000}};
  it('detects later spending and plan changes with the old and new values',()=>{
    const c=compareClose(close,{sums:{food:25000,transport:12000},plan:{food:30000,transport:10000}});
    expect(c.changed).toBe(true);
    expect(c.changes).toEqual([{id:'food',was:{used:20000,planned:30000},now:{used:25000,planned:30000},usedDelta:5000,plannedDelta:0}]);
    expect(c.usedDelta).toBe(5000);
  });
  it('is unchanged when the snapshot matches',()=>{
    expect(compareClose(close,{sums:{food:20000,transport:12000},plan:{food:30000,transport:10000}})).toMatchObject({changed:false,changes:[]});
    expect(compareClose(undefined,{})).toMatchObject({changed:false});
  });
});

const bills=[{id:'rent',name:'Rent',amount:30000,dueDay:5,start:'2026-12',archived:false},{id:'power',name:'Power',amount:5000,dueDay:10,start:'2026-12',archived:false}];
const billMonths={'rent_2026-12':{amount:30000,paid:30000},'power_2026-12':{amount:5000,paid:0}};

describe('bills in the close (Addendum D)',()=>{
  it('keeps unpaid bills outstanding and ignores paid or skipped ones',()=>{
    const rows=unpaidBills(bills,billMonths,period,'2026-12-31');
    expect(rows.map(r=>r.bill.name)).toEqual(['Power']);
    expect(rows[0]).toMatchObject({due:'2026-12-10',left:5000});
    const skipped={...billMonths,'power_2026-12':{amount:5000,paid:0,skipped:true}};
    expect(unpaidBills(bills,skipped,period,'2026-12-31')).toEqual([]);
  });
});

describe('month-end checklist (F-210)',()=>{
  const base={income:{expected:150000,received:150000,late:[]},unpaid:[],pending:[],accounts:[{id:'a1',name:'Bank'}],missingAccounts:[],backupOk:true,leftoversReviewed:false,netLeftover:8000};
  it('lists the guided steps in order and marks reviewed leftovers as the only todo',()=>{
    const c=monthEndChecklist(base);
    expect(c.steps.map(s=>s.id)).toEqual(['income','bills','contributions','repay','accounts','backup','leftovers']);
    expect(c.steps.map(s=>s.state)).toEqual(['done','done','done','done','done','done','todo']);
    expect(c.open).toBe(1);
    expect(monthEndChecklist({...base,leftoversReviewed:true}).open).toBe(0);
  });
  it('suggests repaying marked draws from the net leftover',()=>{
    const c=monthEndChecklist({...base,repayable:12000,repaySuggestion:8000});
    const step=c.steps.find(s=>s.id==='repay');
    expect(step.state).toBe('todo');
    expect(step.detail).toContain('Rs. 8,000');
    expect(step.detail).toContain('Rs. 12,000');
    expect(monthEndChecklist({...base,repayable:12000,repaySuggestion:0}).steps.find(s=>s.id==='repay').detail).toContain('no net leftover');
  });
  it('warns about late income, unpaid bills, pending contributions, missing reconciliations and a stale backup',()=>{
    const c=monthEndChecklist({...base,income:{expected:150000,received:0,late:[{s:{name:'Salary'},due:'2026-12-05'}]},unpaid:[{bill:{name:'Power'},left:5000,due:'2026-12-10'}],pending:[{name:'Savings',planned:12000}],missingAccounts:[{name:'Bank'}],backupOk:false,backupText:'No verified backup yet.'});
    expect(c.steps.filter(s=>s.state==='warn').map(s=>s.id)).toEqual(['income','bills','contributions','accounts','backup']);
    expect(c.steps[0].detail).toContain('Salary');
    expect(c.steps[1].detail).toContain('Unpaid bills stay outstanding');
    expect(c.open).toBe(6);
  });
  it('does not ask for reconciliations when there are no accounts',()=>{
    const c=monthEndChecklist({...base,accounts:[],missingAccounts:[]});
    expect(c.steps.find(s=>s.id==='accounts').state).toBe('info');
  });
});

describe('close model',()=>{
  it('combines totals, income, funds, accounts and debt status',()=>{
    const m=buildCloseModel({period,cats,sums,income:{expected:150000,received:140000,late:[]},bills,billMonths,contribRows:[{name:'Savings',planned:12000,status:'pending'}],accounts:[{id:'a1',name:'Bank',balance:60000}],reconciliations:[{accountId:'a1',date:'2026-12-15'}],funds:{savings:{balance:50000},housing:{balance:20000}},debts:[{id:'d1',status:'open',total:100000,paid:20000}],pawns:[],lastVerifiedBackup:Date.now()-3600e3,leftoversReviewed:true,today:'2026-12-31'});
    expect(m).toMatchObject({pendingAmount:12000,fundTotal:70000,accountTotal:60000,debtOutstanding:80000,debtCount:1,backupOk:true,openSteps:2});
    expect(m.totals.netLeftover).toBe(8000);
  });
});

describe('start-day safety (F-102)',()=>{
  it('allows only days whose next period starts after the closed period',()=>{
    expect(safeStartDays('2027-01-05',period)).toEqual([1,2,3,4,5]);
    expect(safeStartDays('2027-01-05',{...period,end:'2027-01-31'})).toEqual([]);
  });
});
