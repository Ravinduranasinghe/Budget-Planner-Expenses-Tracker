// F-205 documents and F-206 pawn valuation. Pure logic.
import {diffDays} from './dates';
export const DOC_KINDS=[['ticket','Pawn ticket'],['lease','Lease agreement'],['insurance','Insurance policy'],['warranty','Warranty'],['other','Other']];
export const MAX_FILE=5*1024*1024;
export const driveLink=id=>`https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
export const expiring=(docs,today,days=30)=>docs.filter(d=>!d.removed&&d.expiry&&diffDays(d.expiry,today)<=days).sort((a,b)=>a.expiry.localeCompare(b.expiry));
// Loan-to-value: what it costs to redeem compared with what the item is worth. Flagged from 90%.
export function loanToValue(owed,value){
  if(!(value>0))return null;
  const pct=Math.round(owed*100/value);return {pct,high:pct>=90};
}
