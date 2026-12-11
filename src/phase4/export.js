// Phase 4h: the monthly report exported as CSV and PDF (Requirements v2.6, F-94).
// Pure functions only: the Reports screen passes the records it already loaded, and gets back text.
// The PDF is written by hand so the app stays dependency-free and works offline.
import {cell} from '../lib/backup';
import {fmt} from '../lib/money';

const num=v=>Number.isFinite(v)?v:0;
const sum=(list,key)=>list.reduce((s,x)=>s+num(x[key]),0);
const TYPE={fixed:'Fixed',spending:'Spending',fund:'Fund'};
const byDate=(a,b)=>String(a.date).localeCompare(String(b.date))||String(a.label).localeCompare(String(b.label));

// One plain object both exporters read, so the CSV and the PDF can never disagree.
export function monthlyReport({period=null,cats=[],used={},receipts=[],bills=[],pendingContrib=0,generated='',title='Monthly report',medical=null}={}){
  const rows=(cats||[]).filter(c=>c&&!c.archived).map(c=>({
    id:c.id,name:String(c.name||c.id),type:c.type||'spending',
    planned:num(c.planned),spent:num(used[c.id]),left:num(c.planned)-num(used[c.id]),
  }));
  const consumption=rows.filter(r=>r.type==='spending'||r.type==='fixed');
  const funds=rows.filter(r=>r.type==='fund');
  const income=(receipts||[]).filter(r=>r&&!r.deleted).map(r=>({
    date:String(r.date||''),label:String(r.label||r.sourceId||'Income'),amount:num(r.amount),by:String(r.byName||''),
  })).sort(byDate);
  const billRows=(bills||[]).filter(r=>r&&r.due).map(r=>({
    name:String(r.bill?.name||r.name||'Bill'),due:String(r.due),
    amount:num(r.amount),paid:num(r.paid),left:num(r.left),state:String(r.state||''),
  })).sort((a,b)=>a.due.localeCompare(b.due)||a.name.localeCompare(b.name));
  const plan=sum(consumption,'planned'),spent=sum(consumption,'spent');
  return {
    title,
    period:{id:String(period?.id||''),label:String(period?.label||''),start:String(period?.start||''),end:String(period?.end||'')},
    generated:String(generated||''),
    summary:{
      income:sum(income,'amount'),plan,spent,left:plan-spent,overBy:Math.max(0,spent-plan),
      fundPlan:sum(funds,'planned'),fundSpent:sum(funds,'spent'),
      pendingContributions:num(pendingContrib),billsOutstanding:sum(billRows,'left'),
    },
    categories:rows.filter(r=>r.planned!==0||r.spent!==0),
    bills:billRows,
    income,
    medical:medical||{rows:[],byTag:{},total:0},
  };
}

// CSV: sections with their own columns. Amounts are raw whole rupees so a spreadsheet can total them;
// `cell` from the backup code stops a category name from being run as a formula.
export function reportCsv(r){
  const line=vals=>vals.map(cell).join(',');
  const out=[];
  out.push(line([r.title,r.period.label||r.period.id]));
  out.push(line(['Period',`${r.period.start} to ${r.period.end}`]));
  out.push(line(['Generated',r.generated]));
  out.push('');
  out.push(line(['Summary']));
  out.push(line(['Item','Amount (Rs.)']));
  out.push(line(['Income received',r.summary.income]));
  out.push(line(['Consumption plan',r.summary.plan]));
  out.push(line(['Consumption spent',r.summary.spent]));
  out.push(line(['Remaining',r.summary.left]));
  if(r.summary.overBy>0)out.push(line(['Over the plan by',r.summary.overBy]));
  out.push(line(['Fund contributions planned',r.summary.fundPlan]));
  out.push(line(['Fund contributions spent',r.summary.fundSpent]));
  out.push(line(['Pending contributions',r.summary.pendingContributions]));
  out.push(line(['Bills outstanding',r.summary.billsOutstanding]));
  out.push('');
  out.push(line(['Categories']));
  out.push(line(['Category','Type','Plan (Rs.)','Spent (Rs.)','Remaining (Rs.)']));
  for(const c of r.categories)out.push(line([c.name,TYPE[c.type]||c.type,c.planned,c.spent,c.left]));
  if(r.categories.length===0)out.push(line(['None recorded']));
  out.push('');
  out.push(line(['Bills this period']));
  out.push(line(['Bill','Due','Amount (Rs.)','Paid (Rs.)','Outstanding (Rs.)','State']));
  for(const b of r.bills)out.push(line([b.name,b.due,b.amount,b.paid,b.left,b.state]));
  if(r.bills.length===0)out.push(line(['None due in this period']));
  out.push('');
  out.push(line(['Medical and emergency spending (paid from a fund, no plan line)']));
  out.push(line(['Date','Tag','Funding source','Reason','Amount (Rs.)']));
  for(const m of r.medical.rows)out.push(line([m.date,m.tag,m.source,m.reason,m.amount]));
  if(r.medical.rows.length===0)out.push(line(['None this period']));
  else out.push(line(['Total','','','',r.medical.total]));
  out.push('');
  out.push(line(['Income received']));
  out.push(line(['Date','Source','Amount (Rs.)','Recorded by']));
  for(const x of r.income)out.push(line([x.date,x.label,x.amount,x.by]));
  if(r.income.length===0)out.push(line(['None recorded']));
  return out.join('\r\n')+'\r\n';
}

// ---- PDF ----
// A small PDF 1.4 writer: Helvetica text, automatic pages and a real xref table. ASCII only.
const W=595,H=842,M=42;
const REPL={'\u2013':'-','\u2014':'-','\u2022':'-','\u00b7':'-','\u2018':"'",'\u2019':"'",'\u201c':'"','\u201d':'"','\u00a0':' ','\u20ac':'EUR','\u00a3':'GBP'};
const ascii=s=>String(s??'').replace(/[^\x20-\x7E]/g,c=>REPL[c]??'?');
const esc=s=>ascii(s).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
const clip=(s,n)=>{const t=ascii(s);return t.length>n?t.slice(0,Math.max(0,n-3))+'...':t;};
const tw=(s,size)=>ascii(s).length*size*.5;
const text=(x,y,size,font,s)=>`BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${esc(s)}) Tj ET`;
function row(left,right){
  const r=clip(right,58),rw=tw(r,9.5);
  const maxLeft=Math.max(16,Math.floor((W-2*M-rw-14)/(9.5*.5)));
  return {type:'row',left:clip(left,maxLeft),right:r};
}

function blocksOf(r){
  const s=r.summary,b=[];
  b.push({type:'title',text:r.title});
  b.push({type:'meta',text:`${r.period.label||r.period.id}  ${r.period.start} to ${r.period.end}`});
  b.push({type:'meta',text:`Generated ${r.generated}`});
  b.push({type:'section',text:'Summary'});
  b.push(row('Income received',fmt(s.income)));
  b.push(row('Consumption plan',fmt(s.plan)));
  b.push(row('Consumption spent',fmt(s.spent)));
  b.push(row(s.left<0?'Over the plan':'Remaining',fmt(Math.abs(s.left))));
  b.push(row('Fund contributions (plan / spent)',`${fmt(s.fundPlan)} / ${fmt(s.fundSpent)}`));
  b.push(row('Pending contributions',fmt(s.pendingContributions)));
  b.push(row('Bills outstanding',fmt(s.billsOutstanding)));
  b.push({type:'section',text:'Categories'});
  if(r.categories.length===0)b.push(row('None recorded',''));
  for(const c of r.categories)b.push(row(`${c.name} (${TYPE[c.type]||c.type})`,`Plan ${fmt(c.planned)}  Spent ${fmt(c.spent)}  Left ${fmt(c.left)}`));
  b.push({type:'section',text:'Bills this period'});
  if(r.bills.length===0)b.push(row('None due in this period',''));
  for(const x of r.bills)b.push(row(`${x.name}  due ${x.due}  ${x.state}`,`${fmt(x.amount)}  paid ${fmt(x.paid)}  left ${fmt(x.left)}`));
  b.push({type:'section',text:'Medical and emergency spending'});
  if(r.medical.rows.length===0)b.push(row('None this period',''));
  for(const m of r.medical.rows)b.push(row(`${m.date}  ${m.tag}  from ${m.source}${m.reason?`  ${m.reason}`:''}`,fmt(m.amount)));
  if(r.medical.rows.length)b.push(row('Total',fmt(r.medical.total)));
  b.push({type:'section',text:'Income received'});
  if(r.income.length===0)b.push(row('None recorded',''));
  for(const x of r.income)b.push(row(`${x.date}  ${x.label}${x.by?`  (${x.by})`:''}`,fmt(x.amount)));
  b.push({type:'note',text:'Generated from the records in the app. Nothing was changed or uploaded.'});
  return b;
}

function layout(blocks){
  const pages=[];let cur=[],y=H-M;
  const push=()=>{if(cur.length)pages.push(cur);cur=[];y=H-M;};
  const ensure=h=>{if(y-h<M+28)push();};
  for(const b of blocks){
    if(b.type==='title'){ensure(36);cur.push(text(M,y,18,'F2',b.text));y-=26;}
    else if(b.type==='meta'){ensure(16);cur.push(text(M,y,9,'F1',b.text));y-=13;}
    else if(b.type==='section'){ensure(34);y-=8;cur.push(text(M,y,12,'F2',b.text));y-=18;}
    else if(b.type==='row'){ensure(18);cur.push(text(M,y,9.5,'F1',b.left));if(b.right)cur.push(text(W-M-tw(b.right,9.5),y,9.5,'F1',b.right));y-=15;}
    else if(b.type==='note'){ensure(20);y-=6;cur.push(text(M,y,8.5,'F1',b.text));y-=12;}
  }
  if(cur.length)pages.push(cur);
  if(pages.length===0)pages.push(['']);
  const total=pages.length;
  pages.forEach((p,i)=>p.push(text(M,24,8,'F1',`Page ${i+1} of ${total}  Family Budget & Expense Tracker`)));
  return pages;
}

function assemble(pages){
  const objects=[],n=pages.length,pageStart=3,contentStart=pageStart+n,font1=contentStart+2*n,font2=font1+1;
  objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
  objects[2]=`<< /Type /Pages /Kids [${pages.map((_,i)=>`${pageStart+i} 0 R`).join(' ')}] /Count ${n} >>`;
  pages.forEach((lines,i)=>{
    const content=lines.join('\n');
    objects[pageStart+i]=`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${font1} 0 R /F2 ${font2} 0 R >> >> /Contents ${contentStart+i} 0 R >>`;
    objects[contentStart+i]=`<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  objects[font1]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[font2]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  let body='%PDF-1.4\n';const offsets=[];
  for(let i=1;i<objects.length;i++){offsets[i]=body.length;body+=`${i} 0 obj\n${objects[i]}\nendobj\n`;}
  const xref=body.length;
  body+=`xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for(let i=1;i<objects.length;i++)body+=`${String(offsets[i]).padStart(10,'0')} 00000 n \n`;
  body+=`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return body;
}

export const reportPdf=r=>assemble(layout(blocksOf(r)));
