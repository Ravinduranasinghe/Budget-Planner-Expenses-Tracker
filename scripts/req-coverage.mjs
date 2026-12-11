// Lists requirement IDs (F-nn) in docs/requirements-v2.6.docx that no test file names.
// Usage: npm run req:coverage   (needs `unzip` on PATH)
import {execSync} from 'node:child_process';
import {readdirSync,readFileSync} from 'node:fs';
const xml=execSync('unzip -p docs/requirements-v2.6.docx word/document.xml',{maxBuffer:1<<28}).toString();
const text=xml.replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'');
const ids=[...new Set(text.match(/\bF-\d+/g))].sort((a,b)=>a.slice(2)-b.slice(2));
const named=new Set();
for(const f of readdirSync('tests'))for(const m of readFileSync(`tests/${f}`,'utf8').matchAll(/\bF-?(\d+)/g))named.add(`F-${m[1]}`);
const missing=ids.filter(i=>!named.has(i));
console.log(`${ids.length-missing.length}/${ids.length} requirements named in a test; ${missing.length} not:\n${missing.join(' ')}`);
