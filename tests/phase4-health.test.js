// Phase 4g: household health check and weekly digest helpers (F-203, F-209).
import {describe,it,expect} from 'vitest';
import {healthIssues,buildDigest,weekKey} from '../src/phase4/health.js';

const today='2026-12-10';

describe('weekKey',()=>{
  it('uses ISO weeks with Monday as the first day',()=>{
    expect(weekKey('2026-12-07')).toBe('2026-W50');
    expect(weekKey('2026-12-10')).toBe('2026-W50');
    expect(weekKey('2026-12-13')).toBe('2026-W50');
    expect(weekKey('2026-12-14')).toBe('2026-W51');
    expect(weekKey('')).toBe('');
    expect(weekKey('not-a-date')).toBe('');
  });
});

describe('health check (F-203)',()=>{
  const period={start:'2026-12-01',label:'2026-12'};
  const cats=[
    {id:'fixed',name:'Fixed expenses',type:'fixed',planned:15000,subs:[{id:'rent',name:'Rent',planned:10000}]},
    {id:'food',name:'Food',type:'spending',planned:15000,subs:[]},
  ];
  const base={cats,period,today,bills:[],contributions:[],funds:{},accounts:[],recs:[],H:{lastVerifiedBackup:Date.parse('2026-12-10')},pending:false,online:true,now:Date.parse('2026-12-10T12:00:00Z')};

  it('reports a fixed line that is not fully itemised',()=>{
    const out=healthIssues(base);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({id:'fixed-fixed',level:'warn',go:'plan'});
    expect(out[0].title).toContain('not fully itemised');
    expect(out[0].detail).toContain('Rs. 5,000');
  });
  it('reports a fixed line with no itemised lines and ignores a fully itemised one',()=>{
    const out=healthIssues({...base,cats:[{id:'f2',name:'Utilities',type:'fixed',planned:5000,subs:[]},{id:'f3',name:'Phone',type:'fixed',planned:2000,subs:[{planned:2000}]}]});
    expect(out.map(x=>x.id)).toContain('fixed-f2');
    expect(out.map(x=>x.id)).not.toContain('fixed-f3');
    expect(out.find(x=>x.id==='fixed-f2').title).toContain('no itemised lines');
  });
  it('reports pending contributions only after the period is more than 7 days old',()=>{
    const contributions=[{fundId:'savings',name:'Savings',status:'pending',planned:12000},{fundId:'housing',name:'Housing',status:'transferred',planned:5000}];
    const old=healthIssues({...base,contributions});
    expect(old.filter(x=>x.id.startsWith('contrib-')).map(x=>x.id)).toEqual(['contrib-savings']);
    const young=healthIssues({...base,contributions,period:{start:'2026-12-05'},today:'2026-12-10'});
    expect(young.filter(x=>x.id.startsWith('contrib-'))).toHaveLength(0);
  });
  it('reports missed bills as urgent, but not bills that are only due soon',()=>{
    const bills=[
      {key:'b1',bill:{name:'Power'},left:5000,due:'2026-12-05',state:'missed'},
      {key:'b2',bill:{name:'Water'},left:2000,due:'2026-12-12',state:'due'},
    ];
    const out=healthIssues({...base,bills});
    expect(out.filter(x=>x.id.startsWith('bill-'))).toHaveLength(1);
    expect(out.find(x=>x.id==='bill-b1')).toMatchObject({level:'over',go:'bills'});
    expect(out[0].id).toBe('bill-b1'); // urgent first
  });
  it('reports goal estimates from 60 days ago, not 59',()=>{
    const funds={bike:{estimates:[{date:'2026-10-11',amount:200000}]},housing:{estimates:[{date:'2026-10-12',amount:600000}]}};
    const out=healthIssues({...base,funds});
    expect(out.map(x=>x.id)).toContain('goal-bike');
    expect(out.map(x=>x.id)).not.toContain('goal-housing');
    expect(out.find(x=>x.id==='goal-bike').detail).toContain('2026-10-11');
  });
  it('reports accounts not reconciled for 30 days, including never reconciled',()=>{
    const accounts=[{id:'a1',name:'Cash'},{id:'a2',name:'Bank',lastReconciledDate:'2026-11-01'},{id:'a3',name:'Old',archived:true}];
    const recs=[{accountId:'a1',at:{toMillis:()=>Date.parse('2026-12-01')}}];
    const out=healthIssues({...base,accounts,recs});
    expect(out.map(x=>x.id)).not.toContain('rec-a1'); // reconciled 9 days ago through the recs fallback
    expect(out.map(x=>x.id)).toContain('rec-a2'); // 39 days since the stored date
  });
  it('uses the stored last reconciliation and flags a stale one',()=>{
    const accounts=[{id:'a1',name:'Cash'},{id:'a2',name:'Bank',lastReconciledAt:{toMillis:()=>Date.parse('2026-11-01')}},{id:'a3',name:'Wallet',lastReconciledDate:'2026-11-20'}];
    const out=healthIssues({...base,accounts});
    expect(out.map(x=>x.id).filter(id=>id.startsWith('rec-'))).toEqual(['rec-a1','rec-a2']);
    expect(out.find(x=>x.id==='rec-a2').title).toContain('39 days ago');
  });
  it('reports a failed backup as urgent, and a missing or stale backup as a warning',()=>{
    const failed=healthIssues({...base,H:{lastBackupError:{reason:'Drive quota'},lastVerifiedBackup:Date.parse('2026-12-10')}});
    expect(failed.find(x=>x.id==='backup-failed')).toMatchObject({level:'over',go:'backup'});
    expect(healthIssues({...base,H:{}}).map(x=>x.id)).toContain('backup-none');
    expect(healthIssues({...base,H:{lastVerifiedBackup:Date.parse('2026-12-01')}}).map(x=>x.id)).toContain('backup-old');
  });
  it('reports offline and pending-sync states',()=>{
    expect(healthIssues({...base,online:false}).find(x=>x.id==='sync').title).toContain('offline');
    expect(healthIssues({...base,pending:true}).find(x=>x.id==='sync')).toMatchObject({go:'inbox'});
    expect(healthIssues(base).find(x=>x.id==='sync')).toBeUndefined();
  });
  it('returns an empty list when everything is in order',()=>{
    const out=healthIssues({...base,cats:[{id:'food',type:'spending',planned:15000,subs:[]}],H:{lastVerifiedBackup:Date.parse('2026-12-10')}});
    expect(out).toEqual([]);
  });
});

describe('weekly digest (F-209)',()=>{
  const cats=[
    {id:'food',name:'Food',type:'spending',planned:20000},
    {id:'fixed',name:'Fixed',type:'fixed',planned:10000},
    {id:'savings',name:'Savings',type:'fund',planned:12000},
    {id:'gone',name:'Old',type:'spending',planned:5000,archived:true},
  ];
  const sums={food:6000,fixed:10000,savings:12000,gone:4000};
  const dueRows=[
    {key:'b1',bill:{name:'Power'},due:'2026-12-12',days:2,left:5000,state:'due'},
    {key:'b2',bill:{name:'Water'},due:'2026-12-20',days:10,left:0,state:'paid'},
  ];
  it('sums spent, remaining and the due items in the next 14 days',()=>{
    const d=buildDigest({period:{start:'2026-12-01',label:'2026-12'},cats,sums,dueRows,today,lastVerifiedBackup:Date.parse('2026-12-10'),now:Date.parse('2026-12-10T12:00:00Z')});
    expect(d).toMatchObject({week:'2026-W50',period:'2026-12',spent:28000,remaining:14000,overBy:0,dueCount:1,dueTotal:5000,online:true,pending:false,backupStale:false});
    expect(d.due[0]).toMatchObject({name:'Power',left:5000,due:'2026-12-12'});
  });
  it('flags overspending and sync or backup trouble',()=>{
    const d=buildDigest({period:{start:'2026-12-01'},cats,sums:{...sums,food:25000},dueRows:[],today,pending:true,online:false,lastBackupError:{reason:'Drive quota'},lastVerifiedBackup:null,now:Date.parse('2026-12-10T12:00:00Z')});
    expect(d.overBy).toBe(5000);
    expect(d.pending).toBe(true);
    expect(d.online).toBe(false);
    expect(d.backupError).toEqual({reason:'Drive quota'});
    expect(d.backupStale).toBe(true);
  });
});
