// F-04: fingerprint (or face) unlock for this phone, using WebAuthn with the phone's own authenticator.
// There is no server on the free plan, so everything is checked on the phone: setup stores the credential id and public key,
// and every unlock checks the authenticator's signature over a fresh random challenge against that key, with user
// verification required. The PIN stays as the fallback and the only way to switch this on. Nothing here leaves the phone.
const K='fb.bio.v1';
const enc=new TextEncoder();
export const b64u=b=>{const u=new Uint8Array(b);let s='';u.forEach(x=>s+=String.fromCharCode(x));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
export const unb64u=s=>{const t=String(s).replace(/-/g,'+').replace(/_/g,'/'),p=t+'='.repeat((4-t.length%4)%4),r=atob(p),u=new Uint8Array(r.length);for(let i=0;i<r.length;i++)u[i]=r.charCodeAt(i);return u;};
const concat=(...a)=>{const o=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;a.forEach(x=>{o.set(x,i);i+=x.length;});return o;};
const sha256=async d=>new Uint8Array(await crypto.subtle.digest('SHA-256',d));
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);

const read=()=>{try{return JSON.parse(localStorage.getItem(K)||'null');}catch{return null;}};
export const hasBiometric=()=>!!read();
export const clearBiometric=()=>{try{localStorage.removeItem(K);}catch{}};
export async function biometricSupported(){
  try{return !!(globalThis.PublicKeyCredential&&globalThis.isSecureContext!==false&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());}catch{return false;}
}

// ECDSA signatures from WebAuthn are DER encoded; WebCrypto wants the raw r||s form.
export function derToRaw(der,size=32){
  const d=new Uint8Array(der);let i=0;
  if(d[i++]!==0x30)throw new Error('bad signature');
  let l=d[i++];if(l&0x80)i+=l&0x7f;
  const int=()=>{if(d[i++]!==0x02)throw new Error('bad signature');const n=d[i++];let v=d.slice(i,i+n);i+=n;while(v.length>size&&v[0]===0)v=v.slice(1);if(v.length>size)throw new Error('bad signature');const o=new Uint8Array(size);o.set(v,size-v.length);return o;};
  const r=int(),s=int();return concat(r,s);
}

// Checks one assertion. Returns true only if every check passes.
export async function verifyAssertion({rec,challenge,rpId,origin,assertion}){
  try{
    const cd=new Uint8Array(assertion.clientDataJSON),ad=new Uint8Array(assertion.authenticatorData),sig=new Uint8Array(assertion.signature);
    const c=JSON.parse(new TextDecoder().decode(cd));
    if(c.type!=='webauthn.get'||c.challenge!==b64u(challenge)||c.origin!==origin)return false;
    if(ad.length<37||!same(ad.slice(0,32),await sha256(enc.encode(rpId))))return false;
    if(!(ad[32]&0x01)||!(ad[32]&0x04))return false;            // user present and user verified
    const data=concat(ad,await sha256(cd)),spki=unb64u(rec.spki);
    if(rec.alg===-7){
      const k=await crypto.subtle.importKey('spki',spki,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
      return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},k,derToRaw(sig),data);
    }
    if(rec.alg===-257){
      const k=await crypto.subtle.importKey('spki',spki,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
      return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',k,sig,data);
    }
    return false;
  }catch{return false;}
}

const env=o=>({credentials:o?.credentials||globalThis.navigator?.credentials,rpId:o?.rpId||globalThis.location?.hostname,origin:o?.origin||globalThis.location?.origin});
const ask=async({credentials,rpId,origin},rec)=>{
  const challenge=crypto.getRandomValues(new Uint8Array(32));
  const cred=await credentials.get({publicKey:{challenge,rpId,timeout:60000,userVerification:'required',allowCredentials:[{type:'public-key',id:unb64u(rec.id)}]}});
  if(!cred)return false;
  const r=cred.response;
  return verifyAssertion({rec,challenge,rpId,origin,assertion:{clientDataJSON:r.clientDataJSON,authenticatorData:r.authenticatorData,signature:r.signature}});
};

// Switch on: register a credential, then prove it works with one unlock before saving it.
export async function enableBiometric(o){
  const e=env(o);if(!e.credentials)throw new Error('This browser cannot use fingerprint unlock');
  const cred=await e.credentials.create({publicKey:{
    rp:{name:'Family Budget',id:e.rpId},user:{id:crypto.getRandomValues(new Uint8Array(16)),name:'family-budget-this-phone',displayName:'This phone'},
    challenge:crypto.getRandomValues(new Uint8Array(32)),pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
    authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'discouraged'},attestation:'none',timeout:60000}});
  const r=cred?.response,spki=r?.getPublicKey?.(),alg=r?.getPublicKeyAlgorithm?.();
  if(!spki||(alg!==-7&&alg!==-257))throw new Error('This phone did not give a usable key. Keep using the PIN.');
  const rec={id:b64u(cred.rawId),spki:b64u(spki),alg};
  if(!(await ask(e,rec)))throw new Error('The fingerprint check did not pass, so it was not turned on.');
  localStorage.setItem(K,JSON.stringify(rec));
}
// Unlock: true only when the authenticator verified the user and the signature checks out. Never throws.
export async function unlockWithBiometric(o){
  const rec=read();if(!rec)return false;
  try{return await ask(env(o),rec);}catch{return false;}
}
