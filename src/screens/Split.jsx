import React,{useState} from 'react';
import {addSplit} from '../data2';
import {fmt} from '../lib/money';
import {splitCheck} from '../lib/funds';
import {digits,whole,fire} from './ui';

// Split payment: one purchase (one receipt, one payment) placed in several categories. The lines must add up to the total.
export default function Split({hid,user,startDay,today,cats,methods,accounts,onDone}){
  const [total,setTotal]=useState(''),[lines,setLines]=useState([{categoryId:'',amount:''},{categoryId:'',amount:''}]),[date,setDate]=useState(today),[m,setM]=useState(methods[0]),[store,setStore]=useState(''),[ac,setAc]=useState('');
  const ls=lines.map(l=>({...l,amount:whole(l.amount)})),chk=splitCheck(whole(total),ls);
  const set=(i,k,v)=>setLines(lines.map((l,j)=>j===i?{...l,[k]:v}:l));
  return <>
    <p className="mu">Use this when one payment covers several categories, for example groceries and snacks on one bill.</p>
    <input inputMode="numeric" placeholder="Total paid (Rs.)" value={total} onChange={e=>setTotal(digits(e.target.value))}/>
    {lines.map((l,i)=><div key={i} className="card"><select aria-label={`Category for line ${i+1}`} value={l.categoryId} onChange={e=>set(i,'categoryId',e.target.value)}><option value="">Category</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <input inputMode="numeric" aria-label={`Amount for line ${i+1}`} placeholder="Amount" value={l.amount} onChange={e=>set(i,'amount',digits(e.target.value))}/></div>)}
    <button className="ghost" onClick={()=>setLines([...lines,{categoryId:'',amount:''}])}>+ Add line</button>
    <input placeholder="Store or note" value={store} onChange={e=>setStore(e.target.value)}/>
    <input type="date" aria-label="Date" value={date} onChange={e=>setDate(e.target.value)}/>
    <select aria-label="Payment method" value={m} onChange={e=>setM(e.target.value)}>{methods.map(x=><option key={x}>{x}</option>)}</select>
    {accounts.length>0&&<select aria-label="Paid from account" value={ac} onChange={e=>setAc(e.target.value)}><option value="">Account (optional)</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}
    {chk.msg&&<p className="warnbox" role="status">{chk.msg.replace(/^(\d+)/,n=>fmt(+n))}</p>}
    <button disabled={!chk.ok} onClick={()=>{fire(addSplit(hid,user,startDay,{id:crypto.randomUUID(),date,method:m,merchant:store,total:whole(total),accountId:ac||null,lines:ls}));onDone();}}>Save split</button>
  </>;
}
