import {describe,it,expect} from 'vitest';
import {addMonths,diffDays,addDays} from '../src/lib/dates.js';
import {expectedDate,incomeSummary,receiptId} from '../src/lib/income.js';
import {TAGS,listTotals,itemsFromTemplate,itemExpenseId,listIdFor} from '../src/lib/shop.js';
import {pawnStatus,accruedInterest,expectedRenewalInterest,defaultNextRenewal,dueSoon,buildIcs,pawnEvents,fold,renewalId} from '../src/lib/pawn.js';
import {ser,revive,countsOf,sha256,makeBackup,verifyBackup,toCsv,cell,csvFiles,isOlderThan,SCHEMA} from '../src/lib/backup.js';
import {makeZip,crc32} from '../src/lib/zip.js';
import {periodFor} from '../src/lib/period.js';

describe('dates',()=>{
  it('adds months and clips to month end',()=>{expect(addMonths('2026-01-31',1)).toBe('2026-02-28');expect(addMonths('2026-03-15',12)).toBe('2027-03-15');expect(addMonths('2026-11-30',3)).toBe('2027-02-28');expect(addMonths('2024-02-29',12)).toBe('2025-02-28');});
  it('diff and add days',()=>{expect(diffDays('2026-12-25','2026-12-09')).toBe(16);expect(addDays('2026-12-31',1)).toBe('2027-01-01');});
});
describe('F-06/F-07 income',()=>{
  const p=periodFor('2026-12-09',25);// 25 Nov - 24 Dec
  it('finds the expected date inside a 25th-24th period',()=>{expect(expectedDate(p,25)).toBe('2026-11-25');expect(expectedDate(p,5)).toBe('2026-12-05');expect(expectedDate(periodFor('2027-02-10',1),31)).toBe('2027-02-28');expect(expectedDate(p,null)).toBe(null);});
  const sources=[{id:'a',name:'Salary',expected:100000,expectedDay:25},{id:'b',name:'Side',expected:52000,expectedDay:5},{id:'x',name:'Old',expected:9,archived:true}];
  it('expected is the sum of active sources; falls back to the plan when none',()=>{
    expect(incomeSummary({sources,receipts:[],period:p,today:'2026-12-09',fallback:152000,planned:152000}).expected).toBe(152000);
    expect(incomeSummary({sources:[],receipts:[],period:p,today:'2026-12-09',fallback:152000,planned:152000}).expected).toBe(152000);});
  it('flags late sources and short-so-far after their date passes',()=>{
    const s=incomeSummary({sources,receipts:[{periodId:p.id,sourceId:'a',amount:100000,date:'2026-11-25'}],period:p,today:'2026-12-09',fallback:0,planned:152000});
    expect(s.rows.map(r=>r.status)).toEqual(['received','late']);expect(s.late).toHaveLength(1);expect(s.shortSoFar).toBe(52000);expect(s.received).toBe(100000);});
  it('pending before the date, received amount may differ from expected',()=>{
    const s=incomeSummary({sources,receipts:[],period:p,today:'2026-11-26',fallback:0,planned:152000});expect(s.rows[1].status).toBe('pending');expect(s.shortSoFar).toBe(100000);});
  it('one-off income counts as received but never satisfies a source; deleted ignored; other periods ignored',()=>{
    const r=[{periodId:p.id,sourceId:null,amount:5000},{periodId:p.id,sourceId:'a',amount:90000,deleted:true},{periodId:'2026-10-25',sourceId:'b',amount:1}];
    const s=incomeSummary({sources,receipts:r,period:p,today:'2026-12-09',fallback:0,planned:152000});expect(s.extra).toBe(5000);expect(s.fromSources).toBe(0);expect(s.received).toBe(5000);expect(s.rows[0].status).toBe('late');});
  it('flags receiving less than the plan once every source is in',()=>{
    const r=[{periodId:p.id,sourceId:'a',amount:100000},{periodId:p.id,sourceId:'b',amount:40000}];
    const s=incomeSummary({sources,receipts:r,period:p,today:'2026-12-09',fallback:0,planned:152000});expect(s.belowPlan).toBe(true);expect(s.belowBy).toBe(12000);});
  it('receipt ids are deterministic so marking twice cannot duplicate',()=>{expect(receiptId('2026-11-25','a')).toBe('2026-11-25_a');});
});
describe('F-50..F-57 shopping',()=>{
  it('tags map to the right budget line',()=>{expect(TAGS.essentials.categoryId).toBe('essentials');expect(TAGS.essentials.subId).toBe('e-groc');expect(TAGS.food.categoryId).toBe('food');});
  it('totals: planned (price x qty) and running actual of ticked items',()=>{
    const t=listTotals([{planned:100,qty:2,done:true,actual:210},{planned:50,qty:1,done:false},{planned:999,removed:true},{planned:30,done:true,actual:25}]);
    expect(t).toMatchObject({count:3,done:2,planned:280,running:235,plannedDone:230});});
  it('template regenerates unticked items with the last price',()=>{
    const items=itemsFromTemplate([{id:'t1',name:'Rice',qty:5,unit:'kg',price:250,lastPrice:270,tag:'essentials'},{id:'t2',name:'Biscuits',price:120,tag:'food'}]);
    expect(items.map(i=>[i.name,i.planned,i.done,i.tag,i.templateId])).toEqual([['Rice',270,false,'essentials','t1'],['Biscuits',120,false,'food','t2']]);});
  it('ids are deterministic (exactly one linked expense per item, one list per period)',()=>{expect(itemExpenseId('abc')).toBe('shop-abc');expect(listIdFor('2026-12-01')).toBe('ess-2026-12-01');});
});
describe('F-113..F-117 pawn',()=>{
  const p={id:'p1',principal:100000,rate:2,ratePeriod:'month',pawnDate:'2026-01-10',termStart:'2026-01-10',renewalDate:'2027-01-10',termMonths:12,status:'active'};
  it('status: ok, soon within 30 days with tiers, overdue after the date, closed when redeemed',()=>{
    expect(pawnStatus(p,'2026-12-09')).toMatchObject({state:'ok',days:32,tier:null});
    expect(pawnStatus(p,'2026-11-01').state).toBe('ok');
    expect(pawnStatus(p,'2026-12-11')).toMatchObject({state:'soon',days:30,tier:30});
    expect(pawnStatus(p,'2026-12-27').tier).toBe(14);expect(pawnStatus(p,'2027-01-03').tier).toBe(7);expect(pawnStatus(p,'2027-01-09').tier).toBe(1);expect(pawnStatus(p,'2027-01-10')).toMatchObject({state:'soon',days:0,tier:1});
    expect(pawnStatus(p,'2027-01-11')).toMatchObject({state:'overdue',days:-1});expect(pawnStatus({...p,status:'redeemed'},'2027-02-01').state).toBe('closed');});
  it('interest: monthly rate x12, annual rate as is, rounded; expected interest over a full term',()=>{
    expect(expectedRenewalInterest(p)).toBe(Math.round(100000*0.24*365/365));
    expect(expectedRenewalInterest({...p,rate:24,ratePeriod:'year'})).toBe(24000);
    expect(accruedInterest({...p,rate:12,ratePeriod:'year'},'2026-07-11')).toBe(Math.round(100000*0.12*182/365));});
  it('default next renewal is one term later (editable) and renewal ids are per old date',()=>{expect(defaultNextRenewal(p)).toBe('2028-01-10');expect(renewalId('p1','2027-01-10')).toBe('p1_2027-01-10');});
  it('dueSoon lists overdue first then soonest, skipping far and closed ones',()=>{
    const L=[{...p,id:'a',renewalDate:'2026-12-20'},{...p,id:'b',renewalDate:'2026-12-01'},{...p,id:'c',renewalDate:'2027-06-01'},{...p,id:'d',renewalDate:'2026-12-12',status:'redeemed'}];
    expect(dueSoon(L,'2026-12-10').map(x=>x.p.id)).toEqual(['b','a']);});
  it('ICS: valid structure, all-day event, four alarms, stable UID, CRLF, folded lines',()=>{
    const ics=buildIcs(pawnEvents([p,{...p,id:'r',status:'redeemed'}]),new Date('2026-12-09T08:00:00Z'));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);expect(ics).toContain('UID:pawn-p1@family-budget');expect(ics).toContain('DTSTART;VALUE=DATE:20270110');expect(ics).toContain('DTEND;VALUE=DATE:20270111');
    for(const n of [30,14,7,1])expect(ics).toContain(`TRIGGER:-P${n}D`);expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(4);
    for(const line of ics.split('\r\n'))expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);expect(ics).not.toMatch(/[^\r]\n/);});
  it('ICS escapes commas, semicolons and newlines; folding keeps text intact',()=>{
    const ics=buildIcs([{uid:'x',date:'2026-12-31',title:'A, B; C',desc:'line1\nline2 '+'x'.repeat(200)}],new Date('2026-12-09T00:00:00Z'));
    expect(ics).toContain('SUMMARY:A\\, B\; C');expect(ics.replace(/\r\n /g,'')).toContain('line1\\nline2 '+'x'.repeat(200));expect(fold('a'.repeat(160))).toHaveLength(3);});
});
describe('F-182/F-92 backup format',()=>{
  const data={categories:[{id:'c',name:'Food',subs:[{id:'s',name:'Snacks'}]}],expenses:[{id:'e1',amount:5,categoryId:'c',subId:'s',date:'2026-12-01',createdAt:{toMillis:()=>1700000000000},note:'=SUM(A1)',method:'Cash'}],history:[],pawns:[]};
  it('timestamps round-trip through JSON',()=>{const j=JSON.parse(JSON.stringify(ser(data)));expect(j.expenses[0].createdAt).toEqual({_t:1700000000000});const back=revive(j,ms=>({ms}));expect(back.expenses[0].createdAt).toEqual({ms:1700000000000});expect(back.categories[0].subs[0].id).toBe('s');});
  it('counts, checksum and verify succeed on an intact backup',async()=>{
    const b=await makeBackup(ser(data),new Date('2026-12-09T10:20:00Z'));expect(b.counts).toMatchObject({categories:1,expenses:1,history:0});expect(b.name).toBe('family-budget-202612091020');
    const v=await verifyBackup(b.body,{checksum:b.checksum,counts:b.counts});expect(v.ok).toBe(true);expect(JSON.parse(b.body).schema).toBe(SCHEMA);});
  it('detects a corrupted, truncated or altered backup',async()=>{
    const b=await makeBackup(ser(data));
    expect((await verifyBackup(b.body.replace('"amount":5','"amount":6'),{checksum:b.checksum})).ok).toBe(false);
    expect((await verifyBackup(b.body.slice(0,-20),{})).ok).toBe(false);
    const tampered=JSON.parse(b.body);tampered.data.expenses=[];expect((await verifyBackup(JSON.stringify(tampered),{})).reason).toMatch(/count/i);
    expect((await verifyBackup('{"a":1}',{})).ok).toBe(false);});
  it('stale check: older than 24 hours or never',()=>{const now=Date.now();expect(isOlderThan(null,24,now)).toBe(true);expect(isOlderThan(now-23*36e5,24,now)).toBe(false);expect(isOlderThan(now-25*36e5,24,now)).toBe(true);});
});
describe('F-198 CSV and zip export',()=>{
  it('quotes cells and neutralises spreadsheet formulas but keeps negative numbers',()=>{expect(cell('a,b')).toBe('"a,b"');expect(cell('say "hi"')).toBe('"say ""hi"""');expect(cell('=1+1')).toBe("'=1+1");expect(cell('@x')).toBe("'@x");expect(cell(-5)).toBe('-5');expect(cell(null)).toBe('');});
  it('expense CSV has readable headers and names',()=>{
    const f=csvFiles({categories:[{id:'c',name:'Food',subs:[{id:'s',name:'Snacks'}]}],expenses:[{id:'e',amount:5,categoryId:'c',subId:'s',date:'2026-12-01',method:'Cash',paidByName:'Me',note:'=x',deleted:true}]});
    const lines=f['expenses.csv'].trim().split('\r\n');expect(lines[0]).toBe('date,amount,category,sub_category,method,paid_by,note,merchant,tags,deleted,opening,period,id');expect(lines[1]).toBe("2026-12-01,5,Food,Snacks,Cash,Me,'=x,,,yes,,,e");});
  it('zip is a valid archive: central directory, sizes and CRCs check out and contents read back byte for byte',()=>{
    const files=[{name:'a.json',data:'{"é":1}'},{name:'dir/b.csv',data:'x,y\r\n1,2\r\n'}],z=makeZip(files),v=new DataView(z.buffer,z.byteOffset,z.byteLength),dec=new TextDecoder();
    const eocd=z.length-22;expect(v.getUint32(eocd,true)).toBe(0x06054b50);expect(v.getUint16(eocd+10,true)).toBe(files.length);
    let p=v.getUint32(eocd+16,true);const out=[];
    for(let i=0;i<files.length;i++){
      expect(v.getUint32(p,true)).toBe(0x02014b50);const crc=v.getUint32(p+16,true),size=v.getUint32(p+24,true),nl=v.getUint16(p+28,true),el=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),off=v.getUint32(p+42,true);
      const name=dec.decode(z.subarray(p+46,p+46+nl));
      expect(v.getUint32(off,true)).toBe(0x04034b50);const lnl=v.getUint16(off+26,true),lel=v.getUint16(off+28,true),start=off+30+lnl+lel,data=z.subarray(start,start+size);
      expect(crc32(data)).toBe(crc);out.push(name+':'+dec.decode(data));p+=46+nl+el+cl;}
    expect(out).toEqual(['a.json:{"é":1}','dir/b.csv:x,y\r\n1,2\r\n']);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926);});
});
