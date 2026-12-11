// F-33: tags on ordinary expenses. Stored as a `tags` array of short lowercase words (shopping items and fund draws keep their own single `tag`).
export const MAX_TAGS=5,MAX_LEN=20;
export const normTag=s=>String(s??'').trim().replace(/^#+/,'').replace(/\s+/g,'-').toLowerCase().slice(0,MAX_LEN);
// "School, #trip  school" -> ['school','trip']; duplicates and blanks dropped, at most MAX_TAGS kept.
export function parseTags(text){
  const out=[];
  for(const part of (Array.isArray(text)?text:String(text??'').split(/[,;\n]+|\s+(?=#)/))){
    const t=normTag(part);if(t&&!out.includes(t))out.push(t);if(out.length>=MAX_TAGS)break;
  }
  return out;
}
export const tagsText=t=>(t||[]).join(', ');
// Tags in use, most used first (ties alphabetical). Deleted entries do not count.
export function tagCounts(expenses){
  const m=new Map();
  for(const x of expenses||[]){if(x.deleted)continue;for(const t of x.tags||[])m.set(t,(m.get(t)||0)+1);}
  return [...m].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1)).map(([tag,count])=>({tag,count}));
}
export const hasTag=(x,t)=>!t||(x.tags||[]).includes(t);
