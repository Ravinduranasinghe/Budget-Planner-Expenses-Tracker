// F-197: reminders at chosen intervals. Stored on the household document (members may already update it, no rules change).
//   reminderDays: days-before steps for pawn renewals, document expiry and the calendar-file alarms (default 30, 14, 7, 1)
//   billLeadDays: how many days before its due date a bill shows as "due" (default 3)
// Critical pawn and bill reminders still appear inside the app every time it opens, whatever the steps are.
export const DEFAULT_REMINDER_DAYS=[30,14,7,1];
export const DEFAULT_BILL_LEAD=3;
export const MAX_STEPS=6,MAX_DAY=90,MAX_BILL_LEAD=14;
// "30, 14 7;1" or [30,14,7,1] -> {ok,days:[30,14,7,1]} (largest first, no repeats) or {ok:false,error}.
export function parseReminderDays(input){
  const parts=Array.isArray(input)?input:String(input??'').split(/[\s,;]+/).filter(Boolean);
  if(!parts.length)return {ok:false,error:'Enter at least one number of days, for example 30, 14, 7, 1'};
  const out=[];
  for(const p of parts){
    const n=Number(p);
    if(!Number.isInteger(n)||n<1||n>MAX_DAY)return {ok:false,error:`"${p}" is not a whole number of days from 1 to ${MAX_DAY}`};
    if(!out.includes(n))out.push(n);
  }
  if(out.length>MAX_STEPS)return {ok:false,error:`Use at most ${MAX_STEPS} reminder steps`};
  return {ok:true,days:out.sort((a,b)=>b-a)};
}
export const validBillLead=n=>Number.isInteger(n)&&n>=0&&n<=MAX_BILL_LEAD;
// Always a usable, sorted list, even if the stored value is missing or damaged.
export const reminderDaysOf=H=>{const r=parseReminderDays(H?.reminderDays);return r.ok?r.days:DEFAULT_REMINDER_DAYS;};
export const billLeadOf=H=>validBillLead(H?.billLeadDays)?H.billLeadDays:DEFAULT_BILL_LEAD;
export const reminderWindow=steps=>Math.max(...(steps?.length?steps:DEFAULT_REMINDER_DAYS));
export const describeSteps=steps=>`${steps.join(', ')} day${steps.length===1&&steps[0]===1?'':'s'} before`;
