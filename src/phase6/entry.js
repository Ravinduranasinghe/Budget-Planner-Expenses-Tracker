// F-38: turn "500 bus fare" (typed or spoken) into a draft. Pure logic; the draft is always reviewed before saving.
import {round2} from '../lib/money';
const KEYWORDS=[['transport',/\b(bus|train|taxi|tuk|three ?wheel|pickme|uber|petrol|diesel|fuel)\b/i],['food',/\b(lunch|dinner|breakfast|tea|coffee|snacks?|bakery|restaurant|kottu|short eats?)\b/i],
  ['essentials',/\b(rice|grocer(y|ies)|vegetables?|milk|soap|sugar|keells|cargills|gas)\b/i],['fixed',/\b(electricity|water bill|internet|rent|reload|dialog|mobitel)\b/i],['misc',/\b(gift|medicine|pharmacy|doctor)\b/i]];
const words=s=>String(s||'').toLowerCase().split(/[^a-z0-9඀-෿]+/).filter(w=>w.length>2);
export function parseAmount(text){
  const m=String(text).match(/(?:\b(?:rs|lkr)\.?\s*)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(k\b|thousand\b)?\s*(?:rupees?\b|\/[-=])?/i);
  if(!m)return null;
  const n=round2(parseFloat(m[1].replace(/,/g,'')+(m[2]||''))*(m[3]?1000:1));
  return n>0&&n<1e9?{amount:n,match:m[0]}:null;
}
// Category: what you chose for the same words before, then a category or sub-category name, then common words.
export function guessCategory(note,cats=[],expenses=[]){
  const want=words(note),live=cats.filter(c=>!c.archived);
  if(!want.length)return {categoryId:'',subId:''};
  const before=expenses.find(e=>!e.deleted&&!e.opening&&live.some(c=>c.id===e.categoryId)&&words(e.note).join(' ')===want.join(' '));
  if(before)return {categoryId:before.categoryId,subId:before.subId||''};
  for(const c of live){const s=(c.subs||[]).find(s=>!s.archived&&words(s.name).some(w=>want.includes(w)));if(s)return {categoryId:c.id,subId:s.id};}
  const named=live.find(c=>words(c.name).some(w=>want.includes(w)));
  if(named)return {categoryId:named.id,subId:''};
  const hit=KEYWORDS.find(([id,re])=>re.test(note)&&live.some(c=>c.id===id));
  return {categoryId:hit?hit[0]:'',subId:''};
}
export function parseQuickEntry(text,cats=[],expenses=[]){
  const a=parseAmount(text),note=(a?String(text).replace(a.match,' '):String(text)).replace(/\b(rupees?|rs|lkr)\b\.?/gi,' ').replace(/^\s*(for|on)\b/i,'').replace(/\s+/g,' ').trim().replace(/\s+(for|on)$/i,'').replace(/[.,]+$/,'');
  return {amount:a?a.amount:null,note,...guessCategory(note,cats,expenses)};
}
