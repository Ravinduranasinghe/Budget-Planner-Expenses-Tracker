// Date helpers on YYYY-MM-DD strings (no time zone surprises: everything is UTC arithmetic on calendar dates).
const pad=n=>String(n).padStart(2,'0');
export const dim=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
export const parse=s=>{const [y,m,d]=s.split('-').map(Number);return {y,m,d};};
export const fmtDate=(y,m,d)=>`${y}-${pad(m)}-${pad(d)}`;
export const diffDays=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/864e5); // a - b
export const addDays=(s,n)=>new Date(Date.parse(s)+n*864e5).toISOString().slice(0,10);
export function addMonths(s,n){const {y,m,d}=parse(s);const t=y*12+(m-1)+n,ny=Math.floor(t/12),nm=t%12+1;return fmtDate(ny,nm,Math.min(d,dim(ny,nm)));}
