// F-04: per-device app lock. The PIN never leaves the phone; only a salted PBKDF2 hash is stored locally.
const K='fb.pin.v1',hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
export const validPin=p=>/^\d{4,6}$/.test(p);
export async function hashPin(pin,salt){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-256'},k,256));
}
const read=()=>{try{return JSON.parse(localStorage.getItem(K)||'null');}catch{return null;}};
export const hasPin=()=>!!read();
export async function setPin(pin){
  if(!validPin(pin))throw new Error('PIN must be 4 to 6 digits');
  const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
  localStorage.setItem(K,JSON.stringify({salt,hash:await hashPin(pin,salt)}));
}
export async function checkPin(pin){const r=read();return !!r&&(await hashPin(pin,r.salt))===r.hash;}
// Removing the PIN also removes fingerprint unlock: the PIN is its fallback and its gate.
export const clearPin=()=>{try{localStorage.removeItem(K);localStorage.removeItem('fb.bio.v1');}catch{}};
// After this many wrong tries in a row the pad waits; escalates so guessing 10,000 PINs is impractical.
export const lockoutSeconds=fails=>fails<5?0:Math.min(900,30*2**(Math.floor(fails/5)-1));

// Failed-attempt counter is persisted so reloading the page does not reset the lockout.
const FK='fb.pin.fails';
export const loadFails=()=>{try{return JSON.parse(localStorage.getItem(FK)||'{"n":0,"until":0}');}catch{return {n:0,until:0};}};
export const saveFails=f=>{try{f.n?localStorage.setItem(FK,JSON.stringify(f)):localStorage.removeItem(FK);}catch{}};
