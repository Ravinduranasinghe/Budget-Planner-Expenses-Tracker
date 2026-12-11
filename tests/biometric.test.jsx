// F-04 fingerprint unlock: a fake phone authenticator signs with real WebCrypto keys, so the signature checks are exercised for real.
import React from 'react';
import {describe,it,expect,beforeEach,vi} from 'vitest';
import {renderToStaticMarkup as html} from 'react-dom/server';
import {enableBiometric,unlockWithBiometric,hasBiometric,clearBiometric,verifyAssertion,derToRaw,b64u,unb64u} from '../src/lib/biometric.js';
import {setPin,clearPin,hasPin} from '../src/lib/pin.js';
import Lock from '../src/screens/Lock.jsx';

let store;
beforeEach(()=>{store={};globalThis.localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};});
const RP='user.github.io',ORIGIN='https://user.github.io',enc=new TextEncoder();
const sha=async d=>new Uint8Array(await crypto.subtle.digest('SHA-256',d));
const cat=(...a)=>{const o=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;a.forEach(x=>{o.set(x,i);i+=x.length;});return o;};
const toDer=raw=>{const enc1=v=>{let i=0;while(i<v.length-1&&v[i]===0)i++;v=v.slice(i);if(v[0]&0x80)v=cat(new Uint8Array([0]),v);return cat(new Uint8Array([2,v.length]),v);};const r=enc1(raw.slice(0,32)),s=enc1(raw.slice(32));return cat(new Uint8Array([0x30,r.length+s.length]),r,s);};

// A fake phone. flags: 0x05 = present + verified. opts let a test misbehave.
async function phone(o={}){
  const alg=o.alg||-7;
  const kp=alg===-7?await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
    :await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const spki=new Uint8Array(await crypto.subtle.exportKey('spki',kp.publicKey)),rawId=crypto.getRandomValues(new Uint8Array(16));
  const sign=async data=>alg===-7?toDer(new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},kp.privateKey,data))):new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',kp.privateKey,data));
  const seen={create:null,get:null};
  const credentials={
    async create(x){seen.create=x;return {rawId:rawId.buffer,response:{getPublicKey:o.noKey?undefined:()=>spki.buffer,getPublicKeyAlgorithm:()=>alg}};},
    async get(x){seen.get=x;if(o.cancel){const e=new Error('cancelled');e.name='NotAllowedError';throw e;}
      const ch=o.fixedChallenge||x.publicKey.challenge;
      const cd=enc.encode(JSON.stringify({type:'webauthn.get',challenge:b64u(ch),origin:o.origin||ORIGIN}));
      const ad=cat(await sha(enc.encode(o.rpId||RP)),new Uint8Array([o.flags??0x05,0,0,0,1]));
      let sig=await sign(cat(ad,await sha(cd)));if(o.tamper){sig=sig.slice();sig[sig.length-1]^=1;}
      return {response:{clientDataJSON:cd.buffer,authenticatorData:ad.buffer,signature:sig.buffer}};}
  };
  return {credentials,seen,spki,alg,rawId,sign};
}
const dep=p=>({credentials:p.credentials,rpId:RP,origin:ORIGIN});

describe('helpers',()=>{
  it('base64url round-trips',()=>{const b=crypto.getRandomValues(new Uint8Array(37));expect([...unb64u(b64u(b))]).toEqual([...b]);});
  it('derToRaw converts DER signatures, including short and padded integers',()=>{
    for(let i=0;i<30;i++){const raw=crypto.getRandomValues(new Uint8Array(64));if(i===0)raw.fill(0,0,5);if(i===1)raw[32]=0;if(i===2)raw[0]=0xff;expect([...derToRaw(toDer(raw))]).toEqual([...raw]);}
    expect(()=>derToRaw(new Uint8Array([1,2,3]))).toThrow();
  });
});
describe('enable and unlock',()=>{
  it('registers a platform credential that requires user verification, checks it once, then stores only public data',async()=>{
    const p=await phone();await enableBiometric(dep(p));
    const o=p.seen.create.publicKey;
    expect(o.authenticatorSelection).toMatchObject({authenticatorAttachment:'platform',userVerification:'required',residentKey:'discouraged'});
    expect(o.rp.id).toBe(RP);expect(p.seen.get.publicKey.userVerification).toBe('required');
    expect(hasBiometric()).toBe(true);
    const saved=JSON.parse(store['fb.bio.v1']);expect(Object.keys(saved).sort()).toEqual(['alg','id','spki']);
    expect(saved.id).toBe(b64u(p.rawId));expect(p.seen.get.publicKey.allowCredentials[0].id).toBeInstanceOf(Uint8Array);
  });
  it('unlocks with a good assertion, ES256 and RS256, using a fresh challenge each time',async()=>{
    for(const alg of [-7,-257]){store={};const p=await phone({alg});await enableBiometric(dep(p));
      expect(await unlockWithBiometric(dep(p))).toBe(true);const c1=[...p.seen.get.publicKey.challenge];
      expect(await unlockWithBiometric(dep(p))).toBe(true);expect([...p.seen.get.publicKey.challenge]).not.toEqual(c1);}
  });
  it('enabling is refused, and nothing is stored, when the check fails or the phone gives no key',async()=>{
    for(const o of [{flags:0x01},{flags:0x04},{tamper:true},{origin:'https://evil.example'},{rpId:'evil.example'},{cancel:true}]){
      store={};const p=await phone(o);await expect(enableBiometric(dep(p))).rejects.toBeTruthy();expect(hasBiometric()).toBe(false);}
    store={};await expect(enableBiometric(dep(await phone({noKey:true})))).rejects.toThrow(/usable key/);expect(hasBiometric()).toBe(false);
    await expect(enableBiometric({credentials:null,rpId:RP,origin:ORIGIN})).rejects.toThrow(/cannot use/);
  });
  it('unlock returns false (never throws) with no setup, when cancelled, or when the credential API errors',async()=>{
    expect(await unlockWithBiometric()).toBe(false);
    const p=await phone();await enableBiometric(dep(p));
    expect(await unlockWithBiometric({...dep(p),credentials:{get:async()=>{throw new Error('x');}}})).toBe(false);
    expect(await unlockWithBiometric({...dep(p),credentials:{get:async()=>null}})).toBe(false);
  });
  it('a different phone key, tampered signature, wrong challenge, wrong origin, wrong site or missing UV all fail verification',async()=>{
    const p=await phone();await enableBiometric(dep(p));const rec=JSON.parse(store['fb.bio.v1']);
    // a valid assertion from a different phone key must not verify against the enrolled key
    {const other=await phone(),ch=crypto.getRandomValues(new Uint8Array(32)),a=(await other.credentials.get({publicKey:{challenge:ch}})).response;
      expect(await verifyAssertion({rec,challenge:ch,rpId:RP,origin:ORIGIN,assertion:a})).toBe(false);}
    // enrolled key, then break one thing at a time
    const q=await phone();const spki=b64u(q.spki),rec2={id:'x',spki,alg:-7},ch=crypto.getRandomValues(new Uint8Array(32));
    const mk=async o=>{const z={...q};const cd=enc.encode(JSON.stringify({type:o.type||'webauthn.get',challenge:b64u(o.ch||ch),origin:o.origin||ORIGIN}));
      const ad=cat(await sha(enc.encode(o.rp||RP)),new Uint8Array([o.flags??0x05,0,0,0,1]));let sig=await q.sign(cat(ad,await sha(cd)));if(o.tamper){sig=sig.slice();sig[10]^=1;}
      return {clientDataJSON:cd.buffer,authenticatorData:ad.buffer,signature:sig.buffer};};
    const v=async o=>verifyAssertion({rec:rec2,challenge:ch,rpId:RP,origin:ORIGIN,assertion:await mk(o)});
    expect(await v({})).toBe(true);
    expect(await v({tamper:true})).toBe(false);expect(await v({ch:new Uint8Array(32)})).toBe(false);expect(await v({origin:'https://evil.example'})).toBe(false);
    expect(await v({rp:'evil.example'})).toBe(false);expect(await v({flags:0x01})).toBe(false);expect(await v({flags:0x04})).toBe(false);expect(await v({type:'webauthn.create'})).toBe(false);
    expect(await verifyAssertion({rec:{...rec2,alg:-8},challenge:ch,rpId:RP,origin:ORIGIN,assertion:await mk({})})).toBe(false);
    expect(await verifyAssertion({rec:rec2,challenge:ch,rpId:RP,origin:ORIGIN,assertion:{}})).toBe(false);
  });
});
describe('PIN and fingerprint together',()=>{
  it('removing the PIN removes fingerprint unlock; clearBiometric leaves the PIN',async()=>{
    await setPin('4821');const p=await phone();await enableBiometric(dep(p));expect(hasBiometric()).toBe(true);
    clearBiometric();expect(hasBiometric()).toBe(false);expect(hasPin()).toBe(true);
    await enableBiometric(dep(p));clearPin();expect(hasPin()).toBe(false);expect(hasBiometric()).toBe(false);
  });
});
describe('Lock screen',()=>{
  it('always shows the PIN pad; shows the fingerprint button only when fingerprint unlock is on',async()=>{
    expect(html(<Lock onUnlock={()=>{}} onForgot={()=>{}}/>)).not.toContain('Use fingerprint');
    const p=await phone();await enableBiometric(dep(p));
    const out=html(<Lock onUnlock={()=>{}} onForgot={()=>{}}/>);expect(out).toContain('Use fingerprint');expect(out).toContain('aria-label="PIN"');expect(out).toContain('Forgot PIN');
  });
});
