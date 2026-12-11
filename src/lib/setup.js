// F-152: one setup checklist. Every step can be skipped and finished later; the dashboard and the
// Alerts list show whatever is still open. Data that arrives later (accounts, income, funds, partner)
// finishes a step automatically, so the checklist never asks for something already done.
import {FUND_IDS} from './funds';

export const SETUP_STEPS=[
  {id:'midMonth',label:'Already spent this period',detail:'Enter what was spent before you started so Remaining is right.',modal:'open'},
  {id:'income',label:'Income sources',detail:'Add salary and other expected income.',go:'income'},
  {id:'accounts',label:'Accounts',detail:'Add cash, bank and savings balances.',go:'accounts'},
  {id:'funds',label:'Fund opening balances',detail:'Enter what Savings, Housing and Bike already hold.',go:'funds'},
  {id:'partner',label:'Invite your partner',detail:'Share the household with a lifetime invite code.',go:'settings'},
  {id:'plan',label:'Review the budget plan',detail:'Check the categories and planned amounts.',go:'plan',manual:true},
];

export function setupRows({setup={},members=[],sources=[],accounts=[],funds={}}={}){
  const marked=setup||{};
  const auto={
    midMonth:marked.midMonth==='done',
    income:(sources||[]).length>0,
    accounts:(accounts||[]).filter(a=>!a.archived).length>0,
    funds:FUND_IDS.some(id=>funds?.[id]?.openingSet),
    partner:(members||[]).length>1,
    plan:false,
  };
  return SETUP_STEPS.map(s=>{
    const done=!!auto[s.id]||marked[s.id]==='done';
    const state=done?'done':marked[s.id]==='skipped'?'skipped':'todo';
    return {...s,state,automatic:!!auto[s.id]};
  });
}

export const openSetup=step=>step?.modal?{modal:step.modal}:{go:step?.go};
export const unfinishedSetup=rows=>(rows||[]).filter(s=>s.state!=='done');
export const setupSummary=rows=>{
  const open=unfinishedSetup(rows);
  return {open:open.length,skipped:open.filter(s=>s.state==='skipped').length,todo:open.filter(s=>s.state==='todo').length,
    text:open.length?`${open.length} setup step${open.length===1?'':'s'} still to finish`:'Setup complete'};
};
