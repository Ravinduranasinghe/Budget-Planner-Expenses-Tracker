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
