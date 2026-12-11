import {describe,it,expect,vi} from 'vitest';
import {entryState,syncSummary,ago,STATES,STUCK_MS,onSyncFailure,reportFailure} from '../src/lib/sync.js';

const NOW=1_800_000_000_000;
describe('F-180 entry state',()=>{
  it('is Synced when nothing is waiting',()=>{expect(entryState({pending:false},{now:NOW})).toBe(STATES.synced);expect(entryState({},{now:NOW}).label).toBe('Synced');});
  it('is Saved on this device when waiting and offline',()=>{expect(entryState({pending:true},{online:false,now:NOW,since:NOW-5000})).toBe(STATES.device);});
  it('is Syncing when waiting and online',()=>{expect(entryState({pending:true},{online:true,now:NOW,since:NOW-5000})).toBe(STATES.syncing);expect(entryState({pending:true},{now:NOW}).key).toBe('syncing');});
  it('needs attention when stuck online past the limit, but not offline',()=>{
    expect(entryState({pending:true},{online:true,now:NOW,since:NOW-STUCK_MS-1}).key).toBe('attention');
    expect(entryState({pending:true},{online:true,now:NOW,since:NOW-STUCK_MS}).key).toBe('syncing');
    expect(entryState({pending:true},{online:false,now:NOW,since:NOW-STUCK_MS*10}).key).toBe('device');});
  it('a refused write always needs attention',()=>{expect(entryState({pending:false},{failed:true}).label).toBe('Needs attention');});
});
describe('F-180 last sync wording',()=>{
  it('formats age',()=>{expect(ago(null,NOW)).toBe('not yet on this phone');expect(ago(NOW-10000,NOW)).toBe('just now');expect(ago(NOW-5*60000,NOW)).toBe('5 min ago');expect(ago(NOW-3*3600000,NOW)).toBe('3 h ago');expect(ago(NOW-2*86400000,NOW)).toBe('2 d ago');});
});
describe('F-180 overall summary and recovery action',()=>{
  const at=NOW-120000;
  it('all synced shows the last sync time and no action',()=>{const s=syncSummary({rows:[{id:'a'}],now:NOW,lastSyncAt:at});expect(s).toMatchObject({state:'synced',text:'Synced',action:null});expect(s.detail).toBe('Last synced 2 min ago');});
  it('offline with waiting entries',()=>{const s=syncSummary({rows:[{id:'a',pending:true},{id:'b',pending:true}],online:false,now:NOW,lastSyncAt:at});expect(s.state).toBe('device');expect(s.text).toContain('2 waiting');expect(s.action).toBe(null);});
  it('online and waiting is syncing, singular and plural',()=>{expect(syncSummary({rows:[{id:'a',pending:true}],now:NOW}).text).toBe('Syncing 1 change…');expect(syncSummary({rows:[{id:'a',pending:true},{id:'b',pending:true}],now:NOW}).text).toBe('Syncing 2 changes…');});
  it('stuck entries offer Check now',()=>{const s=syncSummary({rows:[{id:'a',pending:true}],now:NOW,since:{a:NOW-STUCK_MS-1},lastSyncAt:at});expect(s).toMatchObject({state:'attention',action:'check'});expect(s.text).toContain('taking too long');});
  it('refused writes offer Try again and win over everything else',()=>{const s=syncSummary({rows:[{id:'a',pending:true}],failed:[{id:'x',message:'no'}],online:false,now:NOW,lastSyncAt:at});expect(s).toMatchObject({state:'attention',action:'retry',text:'1 change could not be saved'});
    expect(syncSummary({failed:[{id:'x'},{id:'y'}],now:NOW}).text).toBe('2 changes could not be saved');});
  it('offline stuck entries are not flagged (they cannot sync yet)',()=>{expect(syncSummary({rows:[{id:'a',pending:true}],online:false,now:NOW,since:{a:NOW-STUCK_MS*5}}).state).toBe('device');});
});
describe('F-180 failure reporter',()=>{
  it('delivers id, message and retry to subscribers, and unsubscribes',()=>{
    const fn=vi.fn(),off=onSyncFailure(fn),retry=()=>1;
    reportFailure('e1',new Error('Missing or insufficient permissions.'),retry);
    expect(fn).toHaveBeenCalledWith({id:'e1',message:'Missing or insufficient permissions.',retry});
    off();reportFailure('e2','boom');expect(fn).toHaveBeenCalledTimes(1);});
  it('falls back to a plain message',()=>{const fn=vi.fn(),off=onSyncFailure(fn);reportFailure('e3');expect(fn.mock.calls[0][0].message).toBe('The change was refused');off();});
});
