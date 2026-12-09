import React from 'react';
export const Sheet=({title,onClose,children})=><div className="sheet" onClick={onClose}><div onClick={e=>e.stopPropagation()}>{title&&<h2>{title}</h2>}{children}</div></div>;
export const Seg=({value,onChange,options})=><div className="seg">{options.map(([v,l])=><button key={v} className={value===v?'on':''} onClick={()=>onChange(v)}>{l}</button>)}</div>;
// Writes may stay queued offline, so never await them to close a form; surface failures instead.
export const fire=p=>Promise.resolve(p).catch(e=>alert('Not saved: '+e.message));
export const whole=v=>Math.max(0,Math.round(+v||0));
export const digits=s=>s.replace(/\D/g,'');
// F-181: a rejected edit means the other phone changed the entry first.
export const conflictMsg=e=>e?.code==='permission-denied'?'This entry was changed on the other phone, so your change was not saved. Reopen it to see the latest version.':(e?.message||'Not saved');
