// Lists requirement IDs (F-nn) in docs/requirements-v2.6.docx that no test file names.
// Usage: npm run req:coverage   (pure Node, no unzip needed)
import {readdirSync,readFileSync} from 'node:fs';
import {inflateRawSync} from 'node:zlib';

function zipEntry(buf,name){
  let e=buf.length-22;while(e>=0&&buf.readUInt32LE(e)!==0x06054b50)e--;
  if(e<0)throw new Error('Not a zip file');
  let p=buf.readUInt32LE(e+16);const n=buf.readUInt16LE(e+10);
  for(let i=0;i<n;i++){
    const method=buf.readUInt16LE(p+10),csize=buf.readUInt32LE(p+20),nl=buf.readUInt16LE(p+28),xl=buf.readUInt16LE(p+30),cl=buf.readUInt16LE(p+32),off=buf.readUInt32LE(p+42);
    if(buf.toString('utf8',p+46,p+46+nl)===name){
      const lh=off+30+buf.readUInt16LE(off+26)+buf.readUInt16LE(off+28),data=buf.subarray(lh,lh+csize);
      return (method===0?data:inflateRawSync(data)).toString('utf8');
    }
    p+=46+nl+xl+cl;
  }
  throw new Error(`${name} not found`);
}

const xml=zipEntry(readFileSync('docs/requirements-v2.6.docx'),'word/document.xml');
const text=xml.replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'');
const ids=[...new Set(text.match(/\bF-\d+/g))].sort((a,b)=>a.slice(2)-b.slice(2));
const named=new Set();
for(const f of readdirSync('tests'))for(const m of readFileSync(`tests/${f}`,'utf8').matchAll(/\bF-?(\d+)/g))named.add(`F-${m[1]}`);
const missing=ids.filter(i=>!named.has(i));
console.log(`${ids.length-missing.length}/${ids.length} requirements named in a test; ${missing.length} not:\n${missing.join(' ')}`);
