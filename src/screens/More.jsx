import React from 'react';
export default function More({onGo,badge}){
  const items=[['pawn','Pawn loans','Renewal dates, renew and redeem, calendar file'],['plan','Plan','Categories, sub-categories, amounts'],['history','Adjustment history','Every change, who and why'],['backup','Backup and export','Drive backup, restore, download a copy'],['settings','Settings','Theme, period, payment methods, PIN, devices']];
  return <>{items.map(([v,t,d])=><button key={v} className="ghost" style={{textAlign:'left',margin:'6px 0',display:'block'}} onClick={()=>onGo(v)}><b>{t}</b>{badge?.[v]?<span className="dot" style={{position:'static',marginLeft:8,display:'inline-block',background:'var(--over)',color:'var(--bg)',borderRadius:99,padding:'0 8px'}}>{badge[v]}</span>:null}<br/><span className="mu">{d}</span></button>)}</>;
}
