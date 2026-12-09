// F-179: explicit period start/end, Asia/Colombo. Dates are YYYY-MM-DD strings.
const TZ='Asia/Colombo',pad=n=>String(n).padStart(2,'0');
export const todayColombo=()=>new Intl.DateTimeFormat('en-CA',{timeZone:TZ}).format(new Date());
const dim=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
export function periodFor(date,startDay=1){
  let [y,m,d]=date.split('-').map(Number);
  if(d<startDay){m--;if(m<1){m=12;y--;}}
  const start=`${y}-${pad(m)}-${pad(Math.min(startDay,dim(y,m)))}`;
  let ny=y,nm=m+1;if(nm>12){nm=1;ny++;}
  const next=Date.UTC(ny,nm-1,Math.min(startDay,dim(ny,nm)));
  const end=new Date(next-864e5).toISOString().slice(0,10);
  return {id:start,start,end,label:`${y}-${pad(m)}`};
}
export const daysLeft=(date,p)=>Math.max(1,Math.round((Date.parse(p.end)-Date.parse(date))/864e5)+1);
