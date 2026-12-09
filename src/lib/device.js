// F-161: a stable per-browser id plus a readable name for the device list.
const K='fb.device';let mem;
export function deviceInfo(){
  let id;try{id=localStorage.getItem(K);}catch{}
  if(!id){id=mem||crypto.randomUUID();mem=id;try{localStorage.setItem(K,id);}catch{}}
  return {id,name:deviceName(navigator.userAgent||'')};
}
export const resetDevice=()=>{mem=undefined;try{localStorage.removeItem(K);}catch{}};
export function deviceName(ua){
  const os=/iPhone/.test(ua)?'iPhone':/iPad/.test(ua)?'iPad':/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':/Mac/.test(ua)?'Mac':/Linux/.test(ua)?'Linux':'Device';
  const br=/Edg\//.test(ua)?'Edge':/Firefox\//.test(ua)?'Firefox':/(Chrome|CriOS)\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'Browser';
  return `${os} · ${br}`;
}
