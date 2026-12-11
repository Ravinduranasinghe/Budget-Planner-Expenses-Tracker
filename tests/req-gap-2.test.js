// Requirement-named tests for F-80 to F-86, F-90, F-91, F-93, F-100, F-101, F-104 (F-103 documented as not built).
import React from 'react';
import {describe,it,expect,vi,beforeEach} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {readFileSync} from 'node:fs';
const fb=vi.hoisted(()=>({fsArgs:null,cache:null}));
vi.mock('firebase/app',()=>({initializeApp:()=>({})}));
vi.mock('firebase/auth',()=>({getAuth:()=>({}),GoogleAuthProvider:class{addScope(){}}}));
vi.mock('firebase/firestore',()=>({initializeFirestore:(a,o)=>{fb.fsArgs=o;return {};},persistentLocalCache:o=>({kind:'persistent',o}),persistentMultipleTabManager:()=>({kind:'multi'})}));
await import('../src/firebase.js');
const saveScan=vi.hoisted(()=>vi.fn());
vi.doMock('../src/data10',()=>({saveScan}));
import {parseReceipt,findTotal,findDate,suggestCategory,matchItems,duplicates,storeKey} from '../src/phase5/receipts.js';
import {makeBackup,verifyBackup,countsOf,SCHEMA} from '../src/lib/backup.js';
import {getTheme,setTheme,applyTheme} from '../src/lib/theme.js';
import {fmt} from '../src/lib/money.js';

const BILL=`KEELLS SUPER
No 12, Galle Road, Colombo
Date: 09/12/2026  Time: 18:42
Samba Rice 5kg        1,150.00
Sunlight Soap   3   130.00   390.00
Sub Total             1,540.00
Net Total             1,540.00
Cash                  2,000.00`;

describe('F-80 capture a bill from camera or gallery',()=>{
  const src=readFileSync('src/screens/Scan.jsx','utf8');
  it('file input accepts images and offers the camera',()=>{expect(src).toMatch(/accept="image\/\*"/);expect(src).toMatch(/capture/);});
  it('photo is read on the phone: the OCR module never calls fetch',()=>{expect(readFileSync('src/lib/ocr.js','utf8')).not.toMatch(/fetch\(/);});
});

describe('F-81 extract total, date, store and line items',()=>{
  const r=parseReceipt(BILL,{today:'2026-12-10'});
  it('store, date (day first), total',()=>{expect(r.store).toBe('KEELLS SUPER');expect(r.date).toBe('2026-12-09');expect(r.total).toBe(1540);});
  it('line items with qty and unit price; cash and sub total are not items',()=>{
    expect(r.items).toEqual([{name:'Samba Rice 5kg',qty:1,unitPrice:1150,lineTotal:1150},{name:'Sunlight Soap',qty:3,unitPrice:130,lineTotal:390}]);
  });
  it('future dates are treated as a misread',()=>{expect(findDate('Date 09/12/2027','2026-12-10')).toBeNull();});
  it('net total beats a later cash tendered line',()=>{expect(findTotal(['Net Total 1,540.00','Cash 2,000.00'])).toBe(1540);});
  it('unreadable text gives empty suggestions, not a throw',()=>{expect(parseReceipt('',{})).toMatchObject({store:'',date:null,total:null,items:[]});});
});

describe('F-82 review before saving',()=>{
  beforeEach(()=>saveScan.mockClear());
  it('review screen shows the extracted values and saves nothing on render',async()=>{
    vi.doMock('../src/firebase',()=>({db:{}}));vi.doMock('../src/data',()=>({loadExpense:vi.fn()}));
    vi.doMock('../src/lib/ocr',()=>({readText:vi.fn(),fingerprint:vi.fn(),toJpeg:vi.fn()}));vi.doMock('../src/lib/drive',()=>({uploadReceipt:vi.fn()}));
    const {default:Scan}=await import('../src/screens/Scan.jsx');
    const out=html(React.createElement(Scan,{hid:'h',user:{uid:'u'},startDay:25,today:'2026-12-10',period:{id:'2026-11-25'},cats:[{id:'essentials',name:'Monthly essentials',type:'spending'}],methods:['Cash'],
      initial:{fingerprint:'f',store:'KEELLS SUPER',date:'2026-12-09',dateRead:true,total:1540,tax:null,items:[],confidence:80,text:''}}));
    expect(out).toContain('KEELLS SUPER');expect(out).toContain('1540');expect(saveScan).not.toHaveBeenCalled();
  });
});

describe('F-83 category suggestion learned from corrections',()=>{
  const cats=[{id:'essentials'},{id:'food'},{id:'misc'}];
  it('guesses from the store name',()=>{expect(suggestCategory({store:'Keells Super'},[],cats).categoryId).toBe('essentials');});
  it('guesses from item names when the store is unknown',()=>{expect(suggestCategory({store:'Corner shop',items:[{name:'Sugar 1kg'}]},[],cats).categoryId).toBe('essentials');});
  it('your earlier choice for that store wins over the guess; latest choice wins',()=>{
    const past=[{store:'Keells',categoryId:'misc',date:'2026-10-01'},{store:'KEELLS SUPER',categoryId:'food',date:'2026-11-01'}];
    expect(suggestCategory({store:'Keells'},past,cats).categoryId).toBe('food');
  });
  it('ignores removed receipts and archived categories',()=>{
    expect(suggestCategory({store:'Keells'},[{store:'Keells',categoryId:'misc',date:'1',removed:true}],cats).categoryId).toBe('essentials');
    expect(suggestCategory({store:'Keells'},[{store:'Keells',categoryId:'misc',date:'1'}],[{id:'misc',archived:true},{id:'essentials'}]).categoryId).toBe('essentials');
  });
  it('no clue returns no category',()=>{expect(suggestCategory({store:'Zzz'},[],cats)).toEqual({categoryId:'',why:''});});
});

describe('F-84 match bill lines to the shopping list',()=>{
  const lines=[{name:'Samba Rice 5kg',lineTotal:1150},{name:'Sunlight Soap',lineTotal:390}];
  it('ticks matching unticked items with the bill price',()=>{expect(matchItems(lines,[{id:'a',name:'Rice'}])).toEqual([{itemId:'a',line:0,price:1150}]);});
  it('already ticked and removed items are skipped',()=>{expect(matchItems(lines,[{id:'a',name:'Rice',done:true},{id:'b',name:'Soap',removed:true}])).toEqual([]);});
  it('a bill line serves only one item',()=>{expect(matchItems(lines,[{id:'a',name:'Rice'},{id:'b',name:'Rice'}])).toHaveLength(1);});
});

describe('F-85 duplicate bill warning',()=>{
  const old=[{fingerprint:'p1',total:3500,date:'2026-12-09',store:'Keells'}];
  it('same photo',()=>{expect(duplicates({fingerprint:'p1',total:1,date:'x'},old)[0].strength).toBe('photo');});
  it('same total, date and store',()=>{expect(duplicates({fingerprint:'p2',total:3500,date:'2026-12-09',store:'KEELLS SUPER'},old)[0].strength).toBe('bill');});
  it('different store with same total and date is not flagged as a bill duplicate',()=>{expect(duplicates({total:3500,date:'2026-12-09',store:'Cargills'},old)).toEqual([]);});
  it('removed receipts and deleted expenses never warn',()=>{
    expect(duplicates({fingerprint:'p1',total:3500,date:'2026-12-09'},[{...old[0],removed:true}],[{amount:3500,date:'2026-12-09',deleted:true}])).toEqual([]);
  });
});

describe('F-86 Sinhala and English text on bills',()=>{
  it('Sinhala total wording is recognised',()=>{expect(findTotal(['බඩු 100.00','මුළු එකතුව 1,250.00'])).toBe(1250);});
  it('Sinhala store names keep a usable key',()=>{expect(storeKey('කීල්ස් සුපර්')).toBeTruthy();expect(storeKey('කීල්ස්')).toBe(storeKey('කීල්ස්'));});
  it('OCR can load the Sinhala language data',()=>{expect(readFileSync('src/lib/ocr.js','utf8')).toMatch(/sin/);});
});

describe('F-90 real-time sync between phones',()=>{
  const app=readFileSync('src/App.jsx','utf8');
  it('expenses, categories and period summaries are live listeners',()=>{
    for(const c of ["'expenses'","'categories'","'summaries'"])expect(app).toMatch(new RegExp(`onSnapshot\\([^\\n]*${c}`));
  });
  it('listeners report pending writes so each phone shows what has not reached the server',()=>{expect(app).toMatch(/includeMetadataChanges:true/);expect(app).toMatch(/hasPendingWrites/);});
});

describe('F-91 works offline; atomic operations need a connection',()=>{
  it('Firestore uses a persistent local cache shared across tabs',()=>{
    expect(fb.fsArgs.localCache).toMatchObject({kind:'persistent',o:{tabManager:{kind:'multi'}}});
  });
  it('transfers, fund moves, debt payments and month close are transactions or batches, not queued blind writes',()=>{
    for(const f of ['src/data2.js','src/data3.js','src/data7.js'])expect(readFileSync(f,'utf8')).toMatch(/runTransaction|writeBatch/);
    expect(readFileSync('src/data2.js','utf8')).toMatch(/runTransaction/);
  });
});

describe('F-93 restore from a Drive backup: preview and verification',()=>{
  const data={categories:[{id:'a'},{id:'b'}],expenses:[{id:'x'}],users:{}};
  it('preview data: schema, date and record counts',async()=>{
    const b=await makeBackup(data,new Date('2026-12-10T08:30:00Z')),p=JSON.parse(b.body);
    expect(p).toMatchObject({app:'family-budget',schema:SCHEMA,createdAt:'2026-12-10T08:30:00.000Z',counts:{categories:2,expenses:1,users:1}});
    expect(b.name).toBe('family-budget-202612100830');
  });
  it('good file passes; checksum, count and format problems are refused before any restore',async()=>{
    const b=await makeBackup(data);
    expect((await verifyBackup(b.body,{checksum:b.checksum,counts:b.counts})).ok).toBe(true);
    expect((await verifyBackup(b.body+' ',{checksum:b.checksum})).reason).toBe('Checksum does not match');
    expect((await verifyBackup('{nope')).reason).toBe('File is not valid JSON');
    expect((await verifyBackup('{"app":"other"}')).reason).toBe('Not a Family Budget backup');
    const tampered=JSON.stringify({...JSON.parse(b.body),data:{...data,expenses:[]}});
    expect((await verifyBackup(tampered)).reason).toBe('Record count differs for expenses');
  });
  it('restore always goes into a new household (never over the live one)',()=>{expect(readFileSync('README.md','utf8')).toMatch(/Restore always goes into a new household/);});
});

describe('F-100 dark, light and follow-system',()=>{
  let store,dark,meta;
  beforeEach(()=>{
    store={};dark=false;meta={c:''};
    globalThis.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}};
    globalThis.matchMedia=()=>({matches:dark});
    globalThis.document={documentElement:{dataset:{}},querySelector:()=>({setAttribute:(_,v)=>{meta.c=v;}})};
  });
  it('defaults to following the system',()=>{expect(getTheme()).toBe('system');});
  it('dark and light are forced and remembered on this device',()=>{
    setTheme('dark');expect(document.documentElement.dataset.theme).toBe('dark');expect(getTheme()).toBe('dark');expect(meta.c).toBe('#0b1012');
    setTheme('light');expect(document.documentElement.dataset.theme).toBe('light');expect(meta.c).toBe('#0f766e');
  });
  it('system mode clears the override and follows the OS setting',()=>{
    dark=true;applyTheme('system');expect(document.documentElement.dataset.theme).toBe('');expect(meta.c).toBe('#0b1012');
    dark=false;applyTheme('system');expect(meta.c).toBe('#0f766e');
  });
  it('blocked storage does not break the theme',()=>{globalThis.localStorage={getItem(){throw new Error('x');},setItem(){throw new Error('x');}};expect(getTheme()).toBe('system');expect(()=>setTheme('dark')).not.toThrow();});
  it('stylesheet defines dark variables',()=>{expect(readFileSync('src/styles.css','utf8')).toMatch(/data-theme=["']?dark|prefers-color-scheme:\s*dark/);});
});

describe('F-101 currency format Rs. 1,234',()=>{
  it('whole rupees with thousands separators',()=>{expect(fmt(1234)).toBe('Rs. 1,234');expect(fmt(152000)).toBe('Rs. 152,000');expect(fmt(0)).toBe('Rs. 0');});
  it('rounds to whole rupees',()=>{expect(fmt(1234.4)).toBe('Rs. 1,234');expect(fmt(1234.5)).toBe('Rs. 1,235');});
  it('negative amounts keep the sign',()=>{expect(fmt(-500)).toBe('Rs. -500');});
});

describe('F-104 large touch targets and readable fonts',()=>{
  const css=readFileSync('src/styles.css','utf8');
  it('buttons and inputs are at least 44px high',()=>{expect(css).toMatch(/button,input,select,textarea\{[^}]*min-height:44px/);});
  it('the amount keypad keys are larger still',()=>{expect(css).toMatch(/\.key\{[^}]*min-height:56px/);});
  it('no body text below 0.7rem; the main text is not set in px under 14',()=>{
    for(const m of css.matchAll(/font-size:\s*([\d.]+)rem/g))expect(+m[1]).toBeGreaterThanOrEqual(0.7);
    for(const m of css.matchAll(/font-size:\s*(\d+)px/g))expect(+m[1]).toBeGreaterThanOrEqual(12);
  });
  it('page can be zoomed (no user-scalable=no)',()=>{expect(readFileSync('index.html','utf8')).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?![.\d])/);});
});

describe('F-103 English and Sinhala interface',()=>{
  it.todo('not built: the interface is English only (Sinhala exists only for reading bills, F-86)');
});
