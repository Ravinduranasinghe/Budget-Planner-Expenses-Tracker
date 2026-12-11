import React from 'react';
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {normTag,parseTags,tagsText,tagCounts,hasTag,MAX_TAGS,MAX_LEN} from '../src/lib/tags.js';
import {filterExpenses,hasFilter} from '../src/lib/calc.js';
import {csvFiles} from '../src/lib/backup.js';
import Filters,{EMPTY} from '../src/screens/Filters.jsx';

describe('F-33 tag parsing',()=>{
  it('normalises case, #, spaces and length',()=>{expect(normTag('  #School Fees ')).toBe('school-fees');expect(normTag('x'.repeat(50))).toHaveLength(MAX_LEN);expect(normTag(null)).toBe('');});
  it('splits on commas, semicolons, new lines and #',()=>{expect(parseTags('School, trip;fuel\nbike')).toEqual(['school','trip','fuel','bike']);expect(parseTags('#a #b')).toEqual(['a','b']);});
  it('drops blanks and duplicates and caps the count',()=>{expect(parseTags('a, A, ,a,b')).toEqual(['a','b']);expect(parseTags('1,2,3,4,5,6,7')).toHaveLength(MAX_TAGS);});
  it('accepts an array and round-trips as text',()=>{expect(parseTags(['X','y'])).toEqual(['x','y']);expect(parseTags(tagsText(['a','b']))).toEqual(['a','b']);expect(parseTags(undefined)).toEqual([]);});
});
describe('F-33 counts and filtering',()=>{
  const ex=[{id:1,amount:100,tags:['school','trip'],date:'2026-12-01'},{id:2,amount:50,tags:['school'],date:'2026-12-02'},{id:3,amount:10,date:'2026-12-03'},{id:4,amount:5,tags:['trip'],deleted:true,date:'2026-12-03'}];
  it('counts live entries only, most used first',()=>{expect(tagCounts(ex)).toEqual([{tag:'school',count:2},{tag:'trip',count:1}]);});
  it('filters by tag and combines with other filters',()=>{
    expect(filterExpenses(ex,{tag:'school'}).map(x=>x.id)).toEqual([1,2]);expect(filterExpenses(ex,{tag:'trip',min:'50'}).map(x=>x.id)).toEqual([1]);
    expect(filterExpenses(ex,{}).length).toBe(4);expect(hasTag(ex[2],'school')).toBe(false);expect(hasFilter({...EMPTY,tag:'school'})).toBe(true);});
  it('filter panel shows the tag picker only when tags exist',()=>{
    const p={f:EMPTY,setF:()=>{},cats:[],methods:[],users:{},shown:0,total:0};
    expect(html(<Filters {...p} tags={[{tag:'school',count:2}]}/>)).toContain('#school (2)');expect(html(<Filters {...p}/>)).not.toContain('All tags');});
});
describe('F-33 export',()=>{
  it('adds a tags column to expenses.csv',()=>{
    const csv=csvFiles({categories:[{id:'c',name:'Food',subs:[]}],expenses:[{id:'e',date:'2026-12-01',amount:100,categoryId:'c',method:'Cash',tags:['school','trip']}]})['expenses.csv'];
    expect(csv.split('\r\n')[0]).toContain(',tags,');expect(csv).toContain('school trip');});
});
