// F-101: Rs. 1,234 for whole rupees; cents only when there are cents (Rs. 1,234.50).
// Amounts are stored as rupees and may carry up to 2 decimals on plain expenses, income and shopping.
// Account, fund, debt, bill and pawn amounts stay whole rupees (see README, "Decimals").

// Rounds to 2 decimals the way people count money (1.005 -> 1.01), and never returns -0 or NaN.
export function round2(n){
  const x=Number(n);if(!Number.isFinite(x))return 0;
  const a=Math.abs(x),s=String(a);
  const r=s.includes('e')?Math.round(a*100)/100:Number(Math.round(Number(s+'e2'))+'e-2');
  return x<0&&r?-r:r;
}
export const hasCents=n=>!Number.isInteger(round2(n));
export const fmt=n=>{
  const r=round2(n);
  return 'Rs. '+(Number.isInteger(r)?r.toLocaleString('en-US'):r.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}));
};
// Text typed into an amount box: digits and one point, at most 2 decimals.
export const cleanAmount=s=>{
  const t=String(s).replace(/[^\d.]/g,''),i=t.indexOf('.');
  return i<0?t:t.slice(0,i+1)+t.slice(i+1).replace(/\./g,'').slice(0,2);
};
// The big keypad: `a` is what has been typed so far, `k` the key pressed. Returns the new text.
export function keypadPress(a,k,max=9){
  if(k==='⌫')return a.slice(0,-1);
  if(k==='.')return a.includes('.')?a:(a===''?'0':a)+'.';
  let s=a+k;const i=s.indexOf('.');
  if(i<0)s=s.replace(/^0+/,'');
  else{
    const dec=s.slice(i+1);if(dec.length>2)return a;
    s=(s.slice(0,i).replace(/^0+/,'')||'0')+'.'+dec;
  }
  return s.slice(0,max);
}
