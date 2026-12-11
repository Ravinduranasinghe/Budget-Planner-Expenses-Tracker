import React from 'react';
import {reportFailure,isWriteFailure} from '../lib/sync';
import {round2} from '../lib/money';
export const Sheet=({title,onClose,children})=><div className="sheet" onClick={onClose}><div onClick={e=>e.stopPropagation()}>{title&&<h2>{title}</h2>}{children}</div></div>;
export const Seg=({value,onChange,options})=><div className="seg">{options.map(([v,l])=><button key={v} className={value===v?'on':''} onClick={()=>onChange(v)}>{l}</button>)}</div>;
// Writes may stay queued offline, so never await them to close a form; surface failures instead.
// F-180: a write the server refuses (permissions, offline timeout) also reaches the sync banner, not only a popup.
export const fire=(p,retry)=>{
  const id=globalThis.crypto?.randomUUID?.()||`w-${Date.now()}-${Math.random()}`;
  const run=()=>{
    let q;
    try{q=typeof p==='function'?p():p;}catch(e){q=Promise.reject(e);}
    return Promise.resolve(q).catch(e=>{
      alert('Not saved: '+e.message);
      if(isWriteFailure(e))reportFailure(id,e,retry||(typeof p==='function'?run:undefined));
    });
  };
  return run();
};
// F-180: shared handler for screens that await a write (funds, accounts, bills, debts, documents).
// Business validation still only shows a message; a refused write also joins the sync retry banner.
export const saveError=(e,text)=>{
  if(isWriteFailure(e))reportFailure(globalThis.crypto?.randomUUID?.()||`w-${Date.now()}-${Math.random()}`,e);
  alert(text||e?.message||'Not saved');
};
export const whole=v=>Math.max(0,Math.round(+v||0));
export const digits=s=>s.replace(/\D/g,'');
// F-101: plain expenses, income and shopping prices may carry cents. `cash` is `whole` that keeps them.
export const cash=v=>Math.max(0,round2(v));
export {cleanAmount} from '../lib/money';
// F-181: a rejected edit means the other phone changed the entry first.
export const conflictMsg=e=>e?.code==='permission-denied'?'This entry was changed on the other phone, so your change was not saved. Reopen it to see the latest version.':(e?.message||'Not saved');
