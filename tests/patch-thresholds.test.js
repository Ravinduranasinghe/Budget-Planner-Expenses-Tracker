import {describe,it,expect} from 'vitest';
import {status,thresholdsOf,validThresholds,DEFAULT_THRESHOLDS} from '../src/lib/calc.js';
import {buildNotes} from '../src/lib/notify.js';

describe('F-41 editable status thresholds',()=>{
  it('uses the defaults when nothing is stored',()=>{expect(thresholdsOf({})).toEqual(DEFAULT_THRESHOLDS);expect(thresholdsOf(undefined)).toEqual(DEFAULT_THRESHOLDS);});
  it('uses stored values when valid',()=>{expect(thresholdsOf({thresholds:{warn:60,over:100,alert:70}})).toEqual({warn:60,over:100,alert:70});});
  it('falls back to defaults when the stored value is invalid',()=>{expect(thresholdsOf({thresholds:{warn:90,over:80,alert:85}})).toEqual(DEFAULT_THRESHOLDS);});
  it('rejects bad input',()=>{
    expect(validThresholds({warn:75,over:100,alert:80})).toBe('');
    expect(validThresholds({warn:0,over:100,alert:80})).not.toBe('');
    expect(validThresholds({warn:100,over:100,alert:100})).not.toBe('');
    expect(validThresholds({warn:75,over:100,alert:70})).not.toBe('');
    expect(validThresholds({warn:75,over:300,alert:80})).not.toBe('');
    expect(validThresholds({warn:'75',over:100,alert:80})).not.toBe('');
  });
  it('status follows the edited thresholds',()=>{
    expect(status(60,100,{warn:50,over:90}).key).toBe('warn');
    expect(status(90,100,{warn:50,over:90}).key).toBe('over');
    expect(status(60,100).key).toBe('ok');
  });
  it('compares the real share, so rounding cannot cross an edge',()=>{
    expect(status(74,100).key).toBe('ok');
    expect(status(74.9,100).key).toBe('ok');
    expect(status(74.9,100).pct).toBe(75);
    expect(status(75,100).key).toBe('warn');
    expect(status(99.9,100).key).toBe('warn');
    expect(status(99.9,100).pct).toBe(100);
    expect(status(100,100).key).toBe('over');
    expect(status(89.9,100,{warn:50,over:90}).key).toBe('warn');
    expect(status(90,100,{warn:50,over:90}).key).toBe('over');
  });
});

describe('F-43 alerts use the alert threshold',()=>{
  const base={cats:[{id:'food',name:'Food',planned:1000}],income:5000,planned:1000,log:[],me:'u',names:{},prefs:{},fmt:n=>`Rs. ${n}`,status,pending:false};
  it('warns at 80% by default and not below it, without rounding up',()=>{
    const t=DEFAULT_THRESHOLDS;
    expect(buildNotes({...base,sums:{food:800},thresholds:t}).some(n=>n.id==='w-food')).toBe(true);
    expect(buildNotes({...base,sums:{food:799},thresholds:t}).some(n=>n.id==='w-food')).toBe(false);
    expect(buildNotes({...base,sums:{food:780},thresholds:t}).some(n=>n.id==='w-food')).toBe(false);
  });
  it('alerts at 100% as over budget',()=>{expect(buildNotes({...base,sums:{food:1000},thresholds:DEFAULT_THRESHOLDS}).some(n=>n.id==='o-food')).toBe(true);});
  it('honours an edited alert point',()=>{expect(buildNotes({...base,sums:{food:600},thresholds:{warn:50,over:100,alert:60}}).some(n=>n.id==='w-food')).toBe(true);});
});
