// F-200: one-tap favourites for repeated expenses, created from the Add form or from an expense already in history.
// Pure helpers only. A preset is {name, amount, categoryId, subId, method}; tapping one fills the Add form.
export const NAME_MAX=30;
const same=(a,b)=>a.amount===b.amount&&a.categoryId===b.categoryId&&(a.subId||null)===(b.subId||null)&&a.method===b.method;
// An ordinary expense can become a preset; fund draws, contributions, opening entries, bill and debt payments cannot
// (their category or amount is not something you would pick again from the Add form).
export const canMakePreset=e=>!!e&&!e.deleted&&!e.opening&&!e.fundId&&!e.contribution&&!e.billKey&&!e.reserve&&!e.debtPayment&&!!e.categoryId&&e.categoryId!=='funded'&&Number.isInteger(e.amount)&&e.amount>0&&!!e.method;
// The note is the best name ("Bus fare"); then the merchant; then the category.
export const suggestPresetName=(e,catName='')=>String(e?.note||e?.merchant||catName||'').trim().slice(0,NAME_MAX);
export function presetFromExpense(e,name){
  const n=String(name||'').trim().slice(0,NAME_MAX);
  if(!n)return {ok:false,error:'Give the preset a name'};
  if(!canMakePreset(e))return {ok:false,error:'This kind of entry cannot be a preset'};
  return {ok:true,preset:{name:n,amount:e.amount,categoryId:e.categoryId,subId:e.subId||null,method:e.method}};
}
// The same amount, line and method is already a favourite: tell the person instead of adding a second chip.
export const findSamePreset=(presets=[],p)=>presets.find(x=>same(x,{...p,subId:p.subId||null}))||null;
