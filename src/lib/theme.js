// F-100: light / dark / follow system. Stored per device (a phone may be dark while the other is light).
const K='fb.theme';
export const getTheme=()=>{try{return localStorage.getItem(K)||'system';}catch{return 'system';}};
export function applyTheme(t){
  document.documentElement.dataset.theme=t==='system'?'':t;
  const dark=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',dark?'#0b1012':'#0f766e');
}
export function setTheme(t){try{localStorage.setItem(K,t);}catch{}applyTheme(t);}
