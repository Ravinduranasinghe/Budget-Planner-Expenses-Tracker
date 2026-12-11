// Audit patch: F-41 edges, F-73 paging, F-71 "to repay" and month close, F-152 setup checklist, F-180 write failures.
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {status} from '../src/lib/calc.js';
import {mergeHistory,historyCursor} from '../src/lib/history.js';
import History from '../src/screens/History.jsx';
import {drawsToRepay,drawsNotToRepay} from '../src/lib/funds.js';
import {monthEndChecklist,buildCloseModel} from '../src/phase4/periods.js';
import {setupRows,setupSummary} from '../src/lib/setup.js';
import Setup,{SetupCard} from '../src/screens/Setup.jsx';
import {isWriteFailure} from '../src/lib/sync.js';

const at=iso=>({toMillis:()=>Date.parse(iso)});

describe('F-41 threshold edges',()=>{
  it('does not let display rounding move a category across a threshold',()=>{
    expect(status(74.9,100).key).toBe('ok');
    expect(status(75,100).key).toBe('warn');
    expect(status(99.9,100).key).toBe('warn');
    expect(status(100,100).key).toBe('over');
    expect(status(89.9,100,{warn:50,over:90}).key).toBe('warn');
  });
});

describe('F-73 history paging',()=>{
  const latest=[{id:'b',at:at('2026-12-10T10:00:00Z'),entity:'fund'},{id:'a',at:at('2026-12-08T10:00:00Z'),entity:'expense'}];
  const older=[{id:'a',at:at('2026-12-08T10:00:00Z'),entity:'expense'},{id:'z',at:at('2026-12-01T10:00:00Z'),entity:'category'}];
  it('merges pages by id and keeps the newest first',()=>{
    expect(mergeHistory(latest,older).map(l=>l.id)).toEqual(['b','a','z']);
    expect(historyCursor(mergeHistory(latest,older)).toMillis()).toBe(Date.parse('2026-12-01T10:00:00Z'));
  });
  it('offers Load older only while more pages may exist',()=>{
    const users={u:'R'},p={log:latest,users,name:x=>x,fmt:n=>`Rs. ${n}`};
    expect(html(<History {...p} onMore={()=>{}}/>)).toContain('Load older');
    expect(html(<History {...p} onMore={()=>{}} end/>)).toContain('No older changes were found');
  });
});

describe('F-71 to repay and month-close suggestion',()=>{
  const w=(id,amount,toRepay)=>({id:`w-${id}`,type:'withdrawal',amount:-amount,date:'2026-12-01',expenseId:`draw-${id}`,...(toRepay===undefined?{}:{toRepay})});
  it('keeps marked and older draws, and leaves an unmarked draw out',()=>{
    expect(drawsToRepay([w('a',5000,true),w('b',900),w('c',700,false)]).map(x=>x.id)).toEqual(['w-a','w-b']);
    expect(drawsNotToRepay([w('c',700,false)]).map(x=>x.id)).toEqual(['w-c']);
  });
  it('suggests paying marked draws back from the net leftover',()=>{
    const c=monthEndChecklist({income:{expected:0,received:0,late:[]},accounts:[],missingAccounts:[],backupOk:true,netLeftover:3000,repayable:5000,repaySuggestion:3000});
    const step=c.steps.find(s=>s.id==='repay');
    expect(step.state).toBe('todo');
    expect(step.detail).toContain('Rs. 3,000');
    expect(step.detail).toContain('Rs. 5,000');
  });
  it('puts the amount on the close model',()=>{
    const period={id:'2026-12-01',start:'2026-12-01',end:'2026-12-31',plan:{food:{name:'Food',planned:100}}};
    const m=buildCloseModel({period,cats:[{id:'food',name:'Food',type:'spending',planned:100}],sums:{food:50},draws:[w('a',200,true)],today:'2026-12-31'});
    expect(m.repayable).toBe(200);
    expect(m.repaySuggestion).toBe(50);
  });
});

describe('F-152 setup checklist',()=>{
  const rows=setupRows({setup:{midMonth:'skipped',plan:'done'},members:['u1'],sources:[{id:'salary'}],accounts:[],funds:{}});
  it('marks detected steps done and keeps skipped steps open',()=>{
    expect(rows.find(s=>s.id==='income').state).toBe('done');
    expect(rows.find(s=>s.id==='midMonth').state).toBe('skipped');
    expect(rows.find(s=>s.id==='plan').state).toBe('done');
    expect(rows.find(s=>s.id==='accounts').state).toBe('todo');
    expect(setupSummary(rows)).toMatchObject({open:4,skipped:1,todo:3});
  });
  it('finishes a step automatically once its data exists',()=>{
    const later=setupRows({setup:{midMonth:'skipped'},members:['a','b'],sources:[],accounts:[{id:'bank'}],funds:{housing:{openingSet:true}}});
    expect(later.find(s=>s.id==='accounts').state).toBe('done');
    expect(later.find(s=>s.id==='funds').state).toBe('done');
    expect(later.find(s=>s.id==='partner').state).toBe('done');
  });
  it('renders the full checklist and the dashboard card',()=>{
    const h=html(<Setup steps={rows} onOpen={()=>{}} onSkip={()=>{}} onDone={()=>{}} onGo={()=>{}}/>);
    expect(h).toContain('Setup checklist');
    expect(h).toContain('Skipped');
    expect(h).toContain('Mark done');
    expect(html(<SetupCard steps={rows} onOpen={()=>{}} onSkip={()=>{}} onGo={()=>{}}/>)).toContain('View setup checklist');
  });
});

describe('F-180 write failure detection',()=>{
  it('reports Firestore write codes but not validation errors or auth storage codes',()=>{
    expect(isWriteFailure({code:'permission-denied'})).toBe(true);
    expect(isWriteFailure({code:'unavailable'})).toBe(true);
    expect(isWriteFailure(new Error('A reason is required'))).toBe(false);
    expect(isWriteFailure({code:'auth/network-request-failed'})).toBe(false);
    expect(isWriteFailure(undefined)).toBe(false);
  });
});
