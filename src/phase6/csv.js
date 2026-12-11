// F-95: import expenses from CSV. Pure logic. Reads the app's own expenses.csv and simple "date,amount,category,note,method" files.
import {round2} from '../lib/money';
export function parseCsv(text){
  const rows=[];let row=[],cell='',q=false;const s=String(text).replace(/^﻿/,'');
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(q){if(c==='"'){if(s[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=c;}
    else if(c==='"')q=true;
    else if(c===','){row.push(cell);cell='';}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(cell!==''||row.length){row.push(cell);rows.push(row);}
  return rows.filter(r=>r.some(x=>x.trim()!==''));
}
const ALIAS={date:['date'],amount:['amount','amount (rs.)','amount rs','value'],category:['category'],sub:['sub_category','sub category','sub-category'],note:['note','description','details'],merchant:['merchant','store'],method:['method','payment method'],deleted:['deleted'],opening:['opening'],id:['id']};
export function toDate(v){
  const s=String(v).trim();let m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/),y,mo,d;
  if(m)[,y,mo,d]=m;else{m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);if(!m)return null;[,d,mo,y]=m;} // day before month
  const t=new Date(Date.UTC(+y,mo-1,+d));
  return t.getUTCMonth()===mo-1&&t.getUTCDate()===+d?t.toISOString().slice(0,10):null;
}
// Stable id from what the row says, plus its position among identical rows, so importing the same file again adds nothing.
const hash=s=>{let a=0x811c9dc5,b=0x1000193;for(let i=0;i<s.length;i++){a=Math.imul(a^s.charCodeAt(i),0x01000193);b=Math.imul(b^s.charCodeAt(i),0x85ebca6b);}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');};
export function readImport(text,{today}={}){
  const rows=parseCsv(text);
  if(rows.length<2)return {error:'The file has no rows below the header.',rows:[],bad:[],skipped:0};
  const head=rows[0].map(h=>h.trim().toLowerCase()),col=Object.fromEntries(Object.entries(ALIAS).map(([k,a])=>[k,head.findIndex(h=>a.includes(h))]));
  const missing=['date','amount','category'].filter(k=>col[k]<0);
  if(missing.length)return {error:`Missing column: ${missing.join(', ')}. The first line must name the columns.`,rows:[],bad:[],skipped:0};
  if(rows.length>1001)return {error:'Import at most 1,000 rows at a time.',rows:[],bad:[],skipped:0};
  const out=[],bad=[],seen={};let skipped=0;
  rows.slice(1).forEach((r,i)=>{
    // The app's export puts ' before text that a spreadsheet could run as a formula; take it off again.
    const get=k=>col[k]<0?'':String(r[col[k]]??'').trim().replace(/^'(?=[=+\-@])/,''),line=i+2;
    if(get('deleted').toLowerCase()==='yes'||get('opening').toLowerCase()==='yes'){skipped++;return;}
    const date=toDate(get('date')),amount=round2(Number(get('amount').replace(/,/g,'').replace(/^(rs\.?|lkr)\s*/i,''))),category=get('category');
    const why=!date?'date not understood':today&&date>today?'date is in the future':!(amount>0)?'amount must be above 0':!category?'no category':'';
    if(why){bad.push({line,why});return;}
    const x={line,date,amount,category,sub:get('sub'),note:get('note'),merchant:get('merchant'),method:get('method'),sourceId:get('id')};
    const key=[date,amount,category.toLowerCase(),x.note,x.merchant].join('|');seen[key]=(seen[key]||0)+1;
    out.push({...x,id:`imp-${hash(`${key}|${seen[key]}`)}`});
  });
  return {error:'',rows:out,bad,skipped};
}
export const unknownCategories=(rows,cats)=>{const known=new Set(cats.map(c=>c.name.trim().toLowerCase()));return [...new Set(rows.map(r=>r.category).filter(n=>!known.has(n.toLowerCase())))];};
// Rows ready to write. `map` gives a category id for each unknown name; '' leaves those rows out. `existing`: expense ids already stored.
export function planImport(rows,{cats,map={},existing=new Set(),method='Cash'}){
  const byName=Object.fromEntries(cats.map(c=>[c.name.trim().toLowerCase(),c])),ready=[];let already=0,unmapped=0;
  for(const r of rows){
    if(existing.has(r.id)||(r.sourceId&&existing.has(r.sourceId))){already++;continue;}
    const c=byName[r.category.toLowerCase()]||cats.find(x=>x.id===map[r.category]);
    if(!c){unmapped++;continue;}
    const sub=(c.subs||[]).find(s=>s.name.trim().toLowerCase()===r.sub.toLowerCase());
    ready.push({id:r.id,amount:r.amount,categoryId:c.id,subId:sub?.id||null,date:r.date,note:r.note,merchant:r.merchant,method:r.method||method});
  }
  return {ready,already,unmapped,total:ready.reduce((t,x)=>t+x.amount,0)};
}
