// Run: npm run test:rules (needs Java + Firebase emulator). I.4, I.22
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {readFileSync} from 'fs';
import {doc,getDoc,setDoc,updateDoc,deleteDoc,writeBatch,arrayUnion,Timestamp} from 'firebase/firestore';
import {beforeAll,afterAll,beforeEach,describe,it} from 'vitest';
let env;
beforeAll(async()=>{env=await initializeTestEnvironment({projectId:'fb-test',firestore:{rules:readFileSync('firestore.rules','utf8'),host:'127.0.0.1',port:8080}});});
afterAll(()=>env.cleanup());
beforeEach(async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();
  await setDoc(doc(d,'households/h1'),{members:['a'],name:'x'});
  await setDoc(doc(d,'households/h1/expenses/e1'),{amount:5});
  await setDoc(doc(d,'invites/h1_good'),{hid:'h1',used:false,revoked:false,expiresAt:Timestamp.fromMillis(Date.now()+864e5)});
  await setDoc(doc(d,'invites/h1_old'),{hid:'h1',used:false,revoked:false,expiresAt:Timestamp.fromMillis(Date.now()-1000)});
  await setDoc(doc(d,'invites/h1_rev'),{hid:'h1',used:false,revoked:true,expiresAt:Timestamp.fromMillis(Date.now()+864e5)});});});
const join=(uid,secret)=>{const d=env.authenticatedContext(uid).firestore(),b=writeBatch(d);
  b.set(doc(d,'households/h1/joins',uid),{secret});b.update(doc(d,'households/h1'),{members:arrayUnion(uid)});b.update(doc(d,'invites/h1_'+secret),{used:true,usedBy:uid});return b.commit();};
describe('household access',()=>{
  it('member reads/writes',async()=>{const d=env.authenticatedContext('a').firestore();await assertSucceeds(getDoc(doc(d,'households/h1/expenses/e1')));await assertSucceeds(setDoc(doc(d,'households/h1/expenses/e2'),{amount:1}));});
  it('non-member and anonymous rejected (read+write)',async()=>{for(const c of [env.authenticatedContext('z'),env.unauthenticatedContext()]){const d=c.firestore();await assertFails(getDoc(doc(d,'households/h1/expenses/e1')));await assertFails(setDoc(doc(d,'households/h1/expenses/e9'),{amount:1}));}});
  it('hard delete of expense rejected',async()=>{await assertFails(deleteDoc(doc(env.authenticatedContext('a').firestore(),'households/h1/expenses/e1')));});
  it('history is append-only',async()=>{const d=env.authenticatedContext('a').firestore();await assertSucceeds(setDoc(doc(d,'households/h1/history/x'),{by:'a'}));await assertFails(updateDoc(doc(d,'households/h1/history/x'),{by:'a',n:1}));await assertFails(deleteDoc(doc(d,'households/h1/history/x')));});
});
describe('invites',()=>{
  it('valid invite joins',async()=>{await assertSucceeds(join('b','good'));});
  it('used invite cannot be reused',async()=>{await join('b','good');await assertFails(join('c','good'));});
  it('expired invite rejected',async()=>{await assertFails(join('b','old'));});
  it('revoked invite rejected',async()=>{await assertFails(join('b','rev'));});
  it('cannot add self without invite',async()=>{const d=env.authenticatedContext('z').firestore();await assertFails(updateDoc(doc(d,'households/h1'),{members:arrayUnion('z')}));});
});

describe('household doc (member list is protected)',()=>{
  it('member can update settings',async()=>{const d=env.authenticatedContext('a').firestore();await assertSucceeds(updateDoc(doc(d,'households/h1'),{startDay:25,lastPeriod:'2026-12-25','setup.midMonth':'done'}));});
  it('member cannot add a third person or change members',async()=>{const d=env.authenticatedContext('a').firestore();await assertFails(updateDoc(doc(d,'households/h1'),{members:arrayUnion('z')}));await assertFails(updateDoc(doc(d,'households/h1'),{members:['z']}));});
  it('non-member cannot update settings or replace members',async()=>{const d=env.authenticatedContext('z').firestore();await assertFails(updateDoc(doc(d,'households/h1'),{startDay:5}));await assertFails(updateDoc(doc(d,'households/h1'),{members:['z']}));});
  it('third person cannot join once two members exist even with a fresh invite',async()=>{await join('b','good');await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'invites/h1_two'),{hid:'h1',used:false,revoked:false,expiresAt:Timestamp.fromMillis(Date.now()+864e5)}));await assertFails(join('c','two'));});
});
describe('periods, devices, categories',()=>{
  it('member writes period plan snapshot, category and device docs',async()=>{const d=env.authenticatedContext('a').firestore();
    await assertSucceeds(setDoc(doc(d,'households/h1/periods/2026-12-01'),{plan:{x:{planned:1}}},{merge:true}));
    await assertSucceeds(setDoc(doc(d,'households/h1/categories/c1'),{name:'n',planned:1,subs:[],order:0}));
    await assertSucceeds(setDoc(doc(d,'households/h1/devices/dev1'),{uid:'a',name:'Phone'}));
    await assertSucceeds(updateDoc(doc(d,'households/h1/devices/dev1'),{revoked:true}));});
  it('non-member cannot read or write them',async()=>{const d=env.authenticatedContext('z').firestore();
    for(const path of ['periods/2026-12-01','categories/c1','devices/dev1']){await assertFails(setDoc(doc(d,'households/h1/'+path),{x:1}));await assertFails(getDoc(doc(d,'households/h1/'+path)));}});
});

describe('F-181 expense revision guard',()=>{
  const edit=(uid,id,data)=>updateDoc(doc(env.authenticatedContext(uid).firestore(),'households/h1/expenses/'+id),data);
  it('update must bump rev by exactly 1 (legacy entries without rev count as 0)',async()=>{await assertSucceeds(edit('a','e1',{amount:6,rev:1}));});
  it('stale or missing rev is rejected',async()=>{await assertFails(edit('a','e1',{amount:6}));await assertFails(edit('a','e1',{amount:6,rev:0}));await assertFails(edit('a','e1',{amount:6,rev:2}));});
  it('second edit from a stale copy is rejected after the first succeeded',async()=>{await assertSucceeds(edit('a','e1',{amount:6,rev:1}));await assertFails(edit('a','e1',{amount:7,rev:1}));await assertSucceeds(edit('a','e1',{amount:7,rev:2}));});
  it('non-member cannot update even with a correct rev',async()=>{await assertFails(edit('z','e1',{amount:6,rev:1}));});
  it('create is unaffected',async()=>{await assertSucceeds(setDoc(doc(env.authenticatedContext('a').firestore(),'households/h1/expenses/new1'),{amount:1,rev:0}));});
});

describe('Phase 1b collections',()=>{
  const A=()=>env.authenticatedContext('a').firestore(),Z=()=>env.authenticatedContext('z').firestore();
  it('member can write income, template, list items and pawns; non-member cannot',async()=>{
    for(const path of ['incomeSources/s1','incomeReceipts/r1','templateItems/t1','lists/l1','lists/l1/items/i1','pawns/p1']){
      await assertSucceeds(setDoc(doc(A(),'households/h1/'+path),{x:1}));await assertFails(setDoc(doc(Z(),'households/h1/'+path),{x:1}));await assertFails(getDoc(doc(Z(),'households/h1/'+path)));}});
  it('income receipts and pawns are never hard-deleted',async()=>{
    await assertSucceeds(setDoc(doc(A(),'households/h1/incomeReceipts/r1'),{x:1}));await assertFails(deleteDoc(doc(A(),'households/h1/incomeReceipts/r1')));
    await assertSucceeds(setDoc(doc(A(),'households/h1/pawns/p1'),{x:1}));await assertFails(deleteDoc(doc(A(),'households/h1/pawns/p1')));});
  it('pawn renewal history is append-only (a second renewal with the same id is refused)',async()=>{
    const r=doc(A(),'households/h1/pawns/p1/renewals/p1_2026-12-20');await assertSucceeds(setDoc(r,{interestPaid:5}));await assertFails(setDoc(r,{interestPaid:6}));await assertFails(deleteDoc(r));await assertFails(setDoc(doc(Z(),'households/h1/pawns/p1/renewals/zz'),{x:1}));});
  it('backup records can be added and read but not changed',async()=>{
    const b=doc(A(),'households/h1/backups/b1');await assertSucceeds(setDoc(b,{verified:true}));await assertSucceeds(getDoc(b));await assertFails(updateDoc(b,{verified:false}));await assertFails(deleteDoc(b));await assertFails(setDoc(doc(Z(),'households/h1/backups/b2'),{x:1}));});
  it('a ticked shopping item cannot be created twice (fixed expense id + rev rule)',async()=>{
    const e='households/h1/expenses/shop-i1';await assertSucceeds(setDoc(doc(A(),e),{amount:5,rev:0}));await assertFails(setDoc(doc(A(),e),{amount:5,rev:0}));await assertSucceeds(setDoc(doc(A(),e),{amount:5,rev:1,deleted:true}));});
  it('restore: a user may create a household for themselves marked restoring, then fill and reveal it',async()=>{
    const d=env.authenticatedContext('r').firestore(),b=writeBatch(d);b.set(doc(d,'households/new1'),{members:['r'],restoring:true});await assertSucceeds(b.commit());
    await assertSucceeds(setDoc(doc(d,'households/new1/expenses/e1'),{amount:1,rev:3}));await assertSucceeds(updateDoc(doc(d,'households/new1'),{restoring:false}));
    await assertFails(getDoc(doc(env.authenticatedContext('z').firestore(),'households/new1')));});
});
describe('Phase 2 rules (F-61, F-76, F-133, F-172, F-176)',()=>{
  const A=()=>env.authenticatedContext('a').firestore(),Z=()=>env.authenticatedContext('z').firestore();
  it('a fund balance can never be written below zero; a non-member cannot touch funds',async()=>{
    const f=doc(A(),'households/h1/funds/bike');await assertSucceeds(setDoc(f,{balance:100,n:1}));await assertSucceeds(updateDoc(f,{balance:0,n:2}));
    await assertFails(updateDoc(f,{balance:-1,n:3}));await assertFails(setDoc(doc(A(),'households/h1/funds/new'),{balance:-5}));await assertFails(deleteDoc(f));
    await assertFails(setDoc(doc(Z(),'households/h1/funds/bike'),{balance:5}));await assertFails(getDoc(doc(Z(),'households/h1/funds/bike')));});
  it('fund ledger entries are append-only, signed by the writer, never zero or fractional',async()=>{
    const l=doc(A(),'households/h1/funds/bike/ledger/e1');await assertSucceeds(setDoc(l,{by:'a',amount:500}));await assertFails(updateDoc(l,{amount:600}));await assertFails(deleteDoc(l));
    await assertFails(setDoc(doc(A(),'households/h1/funds/bike/ledger/e2'),{by:'b',amount:5}));await assertFails(setDoc(doc(A(),'households/h1/funds/bike/ledger/e3'),{by:'a',amount:0}));
    await assertFails(setDoc(doc(A(),'households/h1/funds/bike/ledger/e4'),{by:'a',amount:1.5}));await assertFails(setDoc(doc(Z(),'households/h1/funds/bike/ledger/e5'),{by:'z',amount:5}));});
  it('reconciliations and refunds are append-only; refunds must be positive',async()=>{
    const r=doc(A(),'households/h1/reconciliations/r1');await assertSucceeds(setDoc(r,{by:'a',diff:-5}));await assertFails(updateDoc(r,{diff:0}));await assertFails(deleteDoc(r));
    const f=doc(A(),'households/h1/refunds/f1');await assertSucceeds(setDoc(f,{by:'a',amount:10}));await assertFails(updateDoc(f,{amount:20}));await assertFails(deleteDoc(f));await assertFails(setDoc(doc(A(),'households/h1/refunds/f2'),{by:'a',amount:0}));});
  it('accounts and contributions: members only, never hard-deleted; account moves are append-only',async()=>{
    for(const p of ['accounts/a1','contributions/c1']){await assertSucceeds(setDoc(doc(A(),'households/h1/'+p),{x:1}));await assertFails(deleteDoc(doc(A(),'households/h1/'+p)));await assertFails(setDoc(doc(Z(),'households/h1/'+p),{x:2}));}
    const m=doc(A(),'households/h1/accountMoves/m1');await assertSucceeds(setDoc(m,{amount:5}));await assertFails(updateDoc(m,{amount:6}));await assertFails(deleteDoc(m));});
});


describe('Phase 3 and 5b rules (debts, bills, documents, receipts)',()=>{
  const A=()=>env.authenticatedContext('a').firestore(),Z=()=>env.authenticatedContext('z').firestore(),U=()=>env.unauthenticatedContext().firestore();
  const P=p=>'households/h1/'+p;
  it('debts: members create and update; non-members and anonymous cannot read or write; never hard-deleted',async()=>{
    const d=doc(A(),P('debts/d1'));await assertSucceeds(setDoc(d,{name:'Loan',total:1000}));await assertSucceeds(updateDoc(d,{total:900}));await assertSucceeds(getDoc(d));
    await assertFails(deleteDoc(d));
    for(const db of [Z(),U()]){await assertFails(getDoc(doc(db,P('debts/d1'))));await assertFails(updateDoc(doc(db,P('debts/d1')),{total:1}));await assertFails(setDoc(doc(db,P('debts/d2')),{total:5}));}});
  it('debt payments: must be signed by the writer and positive',async()=>{
    await assertSucceeds(setDoc(doc(A(),P('debtPayments/p1')),{by:'a',amount:100,voided:false}));
    await assertFails(setDoc(doc(A(),P('debtPayments/p2')),{by:'b',amount:100,voided:false}));
    await assertFails(setDoc(doc(A(),P('debtPayments/p3')),{by:'a',amount:0,voided:false}));
    await assertFails(setDoc(doc(A(),P('debtPayments/p4')),{by:'a',amount:-5,voided:false}));
    await assertFails(setDoc(doc(Z(),P('debtPayments/p5')),{by:'z',amount:5,voided:false}));await assertFails(getDoc(doc(Z(),P('debtPayments/p1'))));});
  it('debt payments: the only allowed change is voiding, the amount stays, a voided payment cannot be changed again, no hard delete',async()=>{
    const p=doc(A(),P('debtPayments/p1'));await assertSucceeds(setDoc(p,{by:'a',amount:100,voided:false}));
    await assertFails(updateDoc(p,{amount:200}));                       // edit amount only
    await assertFails(updateDoc(p,{voided:true,amount:200}));           // void and change amount together
    await assertFails(deleteDoc(p));
    await assertSucceeds(updateDoc(p,{voided:true,voidReason:'typo'}));
    await assertFails(updateDoc(p,{voided:false}));                     // cannot un-void
    await assertFails(updateDoc(p,{voidReason:'changed'}));             // voided is final
    await assertFails(updateDoc(doc(Z(),P('debtPayments/p1')),{voided:true}));});
  it('bills, billMonths, documents and receipts: members only, never hard-deleted',async()=>{
    for(const c of ['bills/b1','billMonths/b1_2026-12','documents/doc1','receipts/r1']){
      const r=doc(A(),P(c));await assertSucceeds(setDoc(r,{x:1}));await assertSucceeds(updateDoc(r,{x:2}));await assertSucceeds(getDoc(r));await assertFails(deleteDoc(r));
      await assertFails(setDoc(doc(Z(),P(c)),{x:3}));await assertFails(getDoc(doc(Z(),P(c))));await assertFails(getDoc(doc(U(),P(c))));}});
});

describe('requirement-named rules (F-02, F-05, F-160, F-170, F-186)',()=>{
  const db=uid=>env.authenticatedContext(uid).firestore();
  it('F-02/F-160 the second user joins once; a used or revoked code is refused',async()=>{
    await assertFails(join('b','rev'));await assertSucceeds(join('b','good'));await assertFails(join('c','good'));});
  it('F-160 only a member can revoke a code before use',async()=>{
    await assertFails(updateDoc(doc(db('z'),'invites/h1_good'),{revoked:true}));
    await assertSucceeds(updateDoc(doc(db('a'),'invites/h1_good'),{revoked:true}));await assertFails(join('b','good'));});
  it('F-05 the joiner has the same access as the creator; a stranger has none',async()=>{
    await join('b','good');
    for(const uid of ['a','b']){await assertSucceeds(setDoc(doc(db(uid),`households/h1/categories/${uid}`),{planned:1}));await assertSucceeds(updateDoc(doc(db(uid),'households/h1'),{name:uid}));}
    await assertFails(getDoc(doc(db('z'),'households/h1/categories/a')));});
  it('F-170 resubmitting the same transaction id cannot create it twice',async()=>{
    const e=doc(db('a'),'households/h1/expenses/tx1');await assertSucceeds(setDoc(e,{amount:5,rev:0}));await assertFails(setDoc(e,{amount:5,rev:0}));});
  it('F-186 neither member can edit or delete a history entry',async()=>{
    await join('b','good');await assertSucceeds(setDoc(doc(db('a'),'households/h1/history/k'),{by:'a'}));
    for(const uid of ['a','b']){await assertFails(updateDoc(doc(db(uid),'households/h1/history/k'),{reason:'x'}));await assertFails(deleteDoc(doc(db(uid),'households/h1/history/k')));}});
});
