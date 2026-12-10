// Render smoke test for the Phase 4f merge and move controls on the Plan screen (server-side render, no browser).
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
vi.mock('../src/data',()=>({addCategory:vi.fn(),updateCategory:vi.fn(),swapCategories:vi.fn(),saveSubs:vi.fn()}));
vi.mock('../src/data8',()=>({mergeCategories:vi.fn(),moveSubcategory:vi.fn()}));
import {SEED} from '../src/lib/seed.js';
import Plan,{MergeForm,MoveSubForm} from '../src/screens/Plan.jsx';

const cats=SEED.map((c,i)=>({...c,order:i,archived:false}));
const user={uid:'u1',email:'a@b.c'};
const transport=cats.find(c=>c.id==='transport'),savings=cats.find(c=>c.id==='savings');

describe('merge and move controls',()=>{
  it('offers merge on spending categories and move on their sub-categories',()=>{
    const h=html(<Plan hid="h" user={user} cats={cats} allCats={cats} income={152000} pid="2026-12-01"/>);
    expect(h).toContain('Merge…');
    expect(h).toContain('>Move<');
  });
  it('explains the merge and asks for a reason before it can run',()=>{
    const h=html(<MergeForm c={transport} cats={cats} onSave={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('Merge Transport');
    expect(h).toContain('Past entries move into the category you choose');
    expect(h).toContain('archived, not deleted');
    expect(h).toContain('Move entries into');
    expect(h).toContain('Monthly essentials');
    expect(h).toMatch(/<button disabled[^>]*>Merge Transport into Monthly essentials/);
  });
  it('shows the destination parent and explains that parent budgets do not change',()=>{
    const h=html(<MoveSubForm c={transport} s={transport.subs[0]} cats={cats} onSave={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('Move Regular public transport');
    expect(h).toContain('The parent budgets do not change');
    expect(h).toContain('New parent');
    expect(h).toMatch(/<button disabled[^>]*>Move to Monthly essentials/);
  });
  it('says when there is no other line of the same type',()=>{
    const h=html(<MergeForm c={savings} cats={[savings]} onSave={()=>{}} onClose={()=>{}}/>);
    expect(h).toContain('no other fund category to merge into');
  });
});
