import {describe,it,expect} from 'vitest';
import {RESTORE_DAYS,restoreState,deletedMs} from '../src/lib/restore.js';

const DAY=864e5,NOW=1_800_000_000_000,del=(ago,extra={})=>({deleted:true,deletedAt:{toMillis:()=>NOW-ago},...extra});
describe('F-171 30-day restore window',()=>{
  it('is 30 days',()=>{expect(RESTORE_DAYS).toBe(30);});
  it('can restore right after deleting',()=>{expect(restoreState(del(1000),NOW)).toMatchObject({can:true,daysLeft:30});});
  it('counts the days left, rounding up so the last day still shows 1',()=>{
    expect(restoreState(del(10*DAY),NOW).daysLeft).toBe(20);
    expect(restoreState(del(29*DAY+1000),NOW).daysLeft).toBe(1);
    expect(restoreState(del(30*DAY-1),NOW)).toMatchObject({can:true,daysLeft:1});});
  it('ends exactly at 30 days',()=>{
    expect(restoreState(del(30*DAY),NOW)).toMatchObject({can:false,expired:true});
    expect(restoreState(del(31*DAY),NOW).reason).toContain('30 days');
    expect(restoreState(del(400*DAY),NOW).can).toBe(false);});
  it('a delete still waiting for the server time can be undone',()=>{expect(restoreState({deleted:true,deletedAt:null},NOW)).toMatchObject({can:true,until:null});expect(restoreState({deleted:true},NOW).can).toBe(true);});
  it('an entry that is not deleted has nothing to restore',()=>{expect(restoreState({deleted:false},NOW)).toMatchObject({can:false,expired:false});expect(restoreState(null,NOW).can).toBe(false);expect(restoreState(undefined,NOW).can).toBe(false);});
  it('reads every kind of stored time',()=>{
    expect(deletedMs({toMillis:()=>5})).toBe(5);expect(deletedMs(new Date(7))).toBe(7);expect(deletedMs(9)).toBe(9);expect(deletedMs({_t:11})).toBe(11);
    for(const v of [null,undefined,'x',NaN,{}])expect(deletedMs(v)).toBe(null);
    expect(restoreState({deleted:true,deletedAt:NOW-31*DAY},NOW).can).toBe(false);
    expect(restoreState({deleted:true,deletedAt:{_t:NOW-DAY}},NOW).daysLeft).toBe(29);});
  it('the window can be changed',()=>{expect(restoreState(del(8*DAY),NOW,7).can).toBe(false);expect(restoreState(del(6*DAY),NOW,7).daysLeft).toBe(1);});
});
