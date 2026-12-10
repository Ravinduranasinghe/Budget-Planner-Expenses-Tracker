// Phase 4h: monthly report export as CSV and PDF (F-94).
import {describe,it,expect} from 'vitest';
import {monthlyReport,reportCsv,reportPdf} from '../src/phase4/export.js';

const period={id:'2026-12-01',label:'2026-12',start:'2026-12-01',end:'2026-12-31'};
const cats=[
  {id:'food',name:'Food',type:'spending',planned:30000},
  {id:'rent',name:'Rent',type:'fixed',planned:25000},
  {id:'savings',name:'Savings',type:'fund',planned:12000},
  {id:'old',name:'Old line',type:'spending',planned:5000,archived:true},
];
const used={food:18000,rent:25000,savings:12000,old:4000};
const receipts=[
  {date:'2026-12-05',label:'Gift',amount:5000,byName:'Wife'},
  {date:'2026-12-01',label:'Salary',amount:152000,byName:'Me'},
  {date:'2026-12-06',label:'Removed',amount:1000,deleted:true},
];
const bills=[
  {key:'b2',bill:{name:'Water'},due:'2027-01-05',amount:2000,paid:0,left:2000,state:'upcoming'},
  {key:'b1',bill:{name:'Power'},due:'2026-12-05',amount:6000,paid:2000,left:4000,state:'missed'},
];
const make=over=>monthlyReport({period,cats,used,receipts,bills,pendingContrib:3000,generated:'2026-12-10',...over});

describe('monthly report model',()=>{
  it('sums income, consumption, funds, pending contributions and period bills',()=>{
    const r=make();
    expect(r.summary).toEqual({
      income:157000,plan:55000,spent:43000,left:12000,overBy:0,
      fundPlan:12000,fundSpent:12000,pendingContributions:3000,billsOutstanding:6000,
    });
    expect(r.categories.map(c=>c.name)).toEqual(['Food','Rent','Savings']);
    expect(r.bills.map(b=>b.name)).toEqual(['Power','Water']); // sorted by due date
    expect(r.income.map(x=>x.label)).toEqual(['Salary','Gift']); // deleted receipt and date order
  });
  it('reports overspending instead of a negative remaining',()=>{
    const r=make({used:{...used,food:40000}});
    expect(r.summary.left).toBe(-10000);
    expect(r.summary.spent).toBe(65000);
    expect(r.summary.overBy).toBe(10000);
  });
});

describe('monthly report CSV',()=>{
  it('writes every section with raw rupee amounts',()=>{
    const csv=reportCsv(make());
    expect(csv.split('\r\n')[0]).toBe('Monthly report,2026-12');
    expect(csv).toContain('Period,2026-12-01 to 2026-12-31');
    expect(csv).toContain('Income received,157000');
    expect(csv).toContain('Consumption plan,55000');
    expect(csv).toContain('Consumption spent,43000');
    expect(csv).toContain('Remaining,12000');
    expect(csv).toContain('Fund contributions spent,12000');
    expect(csv).toContain('Pending contributions,3000');
    expect(csv).toContain('Bills outstanding,6000');
    expect(csv).toContain('Food,Spending,30000,18000,12000');
    expect(csv).toContain('Power,2026-12-05,6000,2000,4000,missed');
    expect(csv).toContain('Salary,152000,Me');
    expect(csv).not.toContain('Old line');
  });
  it('quotes commas and defuses a spreadsheet formula',()=>{
    const r=make({cats:[{id:'x',name:'=HYPERLINK("x")',type:'spending',planned:1000}],used:{x:0},receipts:[{date:'2026-12-01',label:'A, B',amount:10}]});
    const csv=reportCsv(r);
    expect(csv).toContain(`'=HYPERLINK(""x"")`); // prefixed with ' and quotes doubled
    expect(csv).toContain('"A, B"');
  });
});

// Read the xref table back: every offset must point at the object it claims.
function checkXref(pdf){
  const at=pdf.lastIndexOf('startxref');
  expect(at).toBeGreaterThan(0);
  const start=Number(pdf.slice(at+9).trim().split('\n')[0]);
  expect(pdf.slice(start,start+4)).toBe('xref');
  const lines=pdf.slice(start).split('\n');
  const size=Number(lines[1].split(' ')[1]);
  expect(size).toBeGreaterThanOrEqual(7);
  for(let i=1;i<size;i++){
    const off=Number(lines[2+i].slice(0,10));
    expect(pdf.slice(off,off+`${i} 0 obj`.length)).toBe(`${i} 0 obj`);
  }
  return size;
}

describe('monthly report PDF',()=>{
  it('writes a valid one-page PDF with the figures and the source note',()=>{
    const pdf=reportPdf(make());
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('/Type /Catalog');
    expect(pdf).toContain('/BaseFont /Helvetica');
    expect(pdf).toContain('Monthly report');
    expect(pdf).toContain('2026-12-01 to 2026-12-31');
    expect(pdf).toContain('Rs. 157,000');
    expect(pdf).toContain('Rs. 55,000');
    expect(pdf).toContain('Rs. 43,000');
    expect(pdf).toContain('Food \\(Spending\\)');
    expect(pdf).toContain('Plan Rs. 30,000  Spent Rs. 18,000  Left Rs. 12,000');
    expect(pdf).toContain('Power  due 2026-12-05  missed');
    expect(pdf).toContain('Generated from the records in the app. Nothing was changed or uploaded.');
    expect(pdf).toContain('Page 1 of 1');
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    checkXref(pdf);
  });
  it('starts a new page when the category list is long',()=>{
    const many=Array.from({length:80},(_,i)=>({id:`c${i}`,name:`Category ${i}`,type:'spending',planned:1000}));
    const pdf=reportPdf(make({cats:many,used:{}}));
    const m=pdf.match(/\/Count (\d+)/);
    const pages=Number(m[1]);
    expect(pages).toBeGreaterThan(1);
    expect(pdf).toContain(`Page 1 of ${pages}`);
    expect(pdf).toContain(`Page ${pages} of ${pages}`);
    checkXref(pdf);
  });
  it('keeps non-ASCII names from breaking the PDF',()=>{
    const pdf=reportPdf(make({cats:[{id:'x',name:'Café – food',type:'spending',planned:1000}],used:{}}));
    expect(pdf).toContain('Caf? - food');
    checkXref(pdf);
  });
});
