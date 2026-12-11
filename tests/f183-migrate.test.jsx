import {describe,it,expect,vi,beforeEach} from 'vitest';
import React from 'react';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {SCHEMA,MIGRATIONS,schemaOf,planMigration,migrateBackup,migrateLive} from '../src/lib/migrate.js';
import {makeBackup,verifyBackup} from '../src/lib/backup.js';

// Test-only chain: 0 -> 1 -> 2 -> 3, so the engine is exercised past the single real step.
const chain=[
  {from:0,to:1,name:'one',data:d=>({...d,household:{...d.household,a:1}})},
  {from:1,to:2,name:'two',data:d=>({...d,expenses:(d.expenses||[]).map(e=>({...e,tags:e.tags||[]}))})},
  {from:2,to:3,name:'three',data:d=>({...d,extra:true})},
];
describe('F-183 schema number',()=>{
  it('the real table reaches the current schema with no gaps',()=>{expect(planMigration(0).ok).toBe(true);expect(planMigration(SCHEMA).steps).toEqual([]);expect(MIGRATIONS.at(-1).to).toBe(SCHEMA);});
  it('missing or odd values count as 0',()=>{for(const v of [undefined,null,'1',-1,1.5,NaN])expect(schemaOf(v)).toBe(0);expect(schemaOf(2)).toBe(2);});
  it('plans the steps in order from any older version',()=>{expect(planMigration(0,3,chain).steps.map(s=>s.name)).toEqual(['one','two','three']);expect(planMigration(2,3,chain).steps.map(s=>s.name)).toEqual(['three']);});
  it('refuses newer data and says so',()=>{const p=planMigration(SCHEMA+1);expect(p).toMatchObject({ok:false,newer:true});expect(p.reason).toContain('Update the app');});
  it('reports a gap instead of skipping it',()=>{const p=planMigration(0,3,[chain[0],chain[2]]);expect(p).toMatchObject({ok:false,newer:false});expect(p.reason).toContain('schema 1 to 2');});
});
describe('F-183 backup migration',()=>{
  const old={app:'family-budget',createdAt:'2026-01-01T00:00:00.000Z',counts:{expenses:1},data:{household:{name:'H'},expenses:[{id:'e1',amount:5}]}};
  it('a backup with no schema number is upgraded to the current one',()=>{const m=migrateBackup(old);expect(m.ok).toBe(true);expect(m).toMatchObject({from:0,to:SCHEMA});expect(m.parsed.schema).toBe(SCHEMA);expect(m.parsed.data.household).toMatchObject({name:'H',schema:SCHEMA});expect(m.parsed.data.expenses).toEqual(old.data.expenses);});
  it('does not change the input',()=>{const snap=JSON.stringify(old);migrateBackup(old);migrateBackup(old,3,chain);expect(JSON.stringify(old)).toBe(snap);});
  it('runs every step on a multi-version jump',()=>{const m=migrateBackup(old,3,chain);expect(m.applied).toEqual(['one','two','three']);expect(m.parsed.data.expenses[0].tags).toEqual([]);expect(m.parsed.data.extra).toBe(true);expect(m.parsed.data.household.schema).toBe(3);});
  it('a current backup passes through with nothing applied',()=>{const m=migrateBackup({...old,schema:SCHEMA});expect(m.applied).toEqual([]);expect(m.parsed.schema).toBe(SCHEMA);});
  it('a newer backup is refused, not guessed at',()=>{const m=migrateBackup({...old,schema:SCHEMA+1});expect(m).toMatchObject({ok:false,newer:true,from:SCHEMA+1});});
  it('a failing step gives a readable reason and no partial result',()=>{const bad=[{from:0,to:1,name:'boom',data:()=>{throw new Error('bad row');}}];const m=migrateBackup(old,1,bad);expect(m.ok).toBe(false);expect(m.reason).toContain('bad row');expect(m.parsed).toBeUndefined();});
  it('a step that returns nothing is an error',()=>{expect(migrateBackup(old,1,[{from:0,to:1,name:'x',data:()=>null}]).ok).toBe(false);});
  it('a fresh backup is written at the current schema and still verifies',async()=>{const b=await makeBackup({household:{name:'H'},expenses:[]});const v=await verifyBackup(b.body,{checksum:b.checksum});expect(v.parsed.schema).toBe(SCHEMA);expect(migrateBackup(v.parsed).applied).toEqual([]);});
});
describe('F-183 live migration',()=>{
  const live=(log,failAt)=>[
    {from:0,to:1,name:'a',live:async()=>{log.push('live1');}},
    {from:1,to:2,name:'b',live:async()=>{log.push('live2');if(failAt===2)throw new Error('offline');}},
    {from:2,to:3,name:'c'},
  ];
  it('saves each step as it finishes, in order',async()=>{const log=[],saved=[];const r=await migrateLive({hid:'h',hh:{}},async v=>{saved.push(v);},3,live(log));expect(r).toMatchObject({ok:true,from:0,to:3});expect(saved).toEqual([1,2,3]);expect(log).toEqual(['live1','live2']);});
  it('a failed step keeps the earlier saves and a retry resumes there',async()=>{
    const log=[],saved=[];let r=await migrateLive({hid:'h',hh:{schema:0}},async v=>{saved.push(v);},3,live(log,2));
    expect(r.ok).toBe(false);expect(r.done).toBe(1);expect(saved).toEqual([1]);expect(r.reason).toContain('schema 1 to 2');expect(r.reason).toContain('Nothing was lost');
    r=await migrateLive({hid:'h',hh:{schema:1}},async v=>{saved.push(v);},3,live(log));expect(r.ok).toBe(true);expect(saved).toEqual([1,2,3]);expect(log).toEqual(['live1','live2','live2']);});
  it('a failing save stops the run',async()=>{const r=await migrateLive({hid:'h',hh:{}},async()=>{throw new Error('permission-denied');},1,[{from:0,to:1,name:'a'}]);expect(r.ok).toBe(false);expect(r.reason).toContain('permission-denied');});
  it('does nothing for a current household and refuses a newer one',async()=>{const save=vi.fn();expect(await migrateLive({hid:'h',hh:{schema:SCHEMA}},save)).toMatchObject({ok:true,applied:[]});const r=await migrateLive({hid:'h',hh:{schema:SCHEMA+1}},save);expect(r).toMatchObject({ok:false,newer:true});expect(save).not.toHaveBeenCalled();});
});

// The gate. Server-side render only (effects do not run), so this checks which screen each schema gets.
vi.mock('../src/data',()=>({migrateHousehold:vi.fn()}));
import SchemaGate from '../src/screens/SchemaGate.jsx';
describe('F-183 gate',()=>{
  const Kid=()=><p>HOME</p>;
  it('opens the app straight away at the current schema',()=>{expect(html(<SchemaGate hh={{id:'h',schema:SCHEMA}}><Kid/></SchemaGate>)).toContain('HOME');});
  it('shows an upgrade screen, not the app, for an unnumbered household',()=>{const h=html(<SchemaGate hh={{id:'h'}}><Kid/></SchemaGate>);expect(h).toContain('Upgrading your data');expect(h).not.toContain('HOME');});
  it('blocks a household from a newer version and leaves it untouched',()=>{const h=html(<SchemaGate hh={{id:'h',schema:SCHEMA+1}}><Kid/></SchemaGate>);expect(h).toContain('Update needed');expect(h).toContain('has not been changed');expect(h).not.toContain('HOME');});
});
