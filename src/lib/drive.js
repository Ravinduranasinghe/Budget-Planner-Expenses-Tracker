import {reauthenticateWithPopup,GoogleAuthProvider} from 'firebase/auth';
import {auth,driveProvider} from '../firebase';
import {makeBackup,verifyBackup,csvFiles,SCHEMA} from './backup';
const API='https://www.googleapis.com',FOLDER='Family Budget Backups';
let tok=null,exp=0;
// Must be called from a tap (it opens Google's consent popup). Re-authenticates the SAME account, never switches user.
export async function driveToken(){
  if(tok&&Date.now()<exp)return tok;
  const r=await reauthenticateWithPopup(auth.currentUser,driveProvider),c=GoogleAuthProvider.credentialFromResult(r);
  if(!c?.accessToken)throw new Error('Google did not give Drive access');
  tok=c.accessToken;exp=Date.now()+50*60e3;return tok;
}
async function call(url,token,opts={}){
  const r=await fetch(url,{...opts,headers:{Authorization:`Bearer ${token}`,...(opts.headers||{})}});
  if(!r.ok){const t=await r.text().catch(()=>'');throw new Error(r.status===403&&/accessNotConfigured|has not been used/i.test(t)?'Google Drive API is not enabled for this Firebase project (see README)':`Drive error ${r.status}`);}
  return r;
}
export async function folderId(token){
  const q=encodeURIComponent(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const f=(await (await call(`${API}/drive/v3/files?q=${q}&fields=files(id)&spaces=drive`,token)).json()).files[0];
  if(f)return f.id;
  return (await (await call(`${API}/drive/v3/files?fields=id`,token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:FOLDER,mimeType:'application/vnd.google-apps.folder'})})).json()).id;
}
export async function upload(token,{name,mime,body,parent,props}){
  const B='fb'+crypto.randomUUID().replace(/-/g,''),meta=JSON.stringify({name,parents:[parent],...(props?{appProperties:props}:{})});
  const payload=`--${B}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${B}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${body}\r\n--${B}--`;
  return (await (await call(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime`,token,{method:'POST',headers:{'Content-Type':`multipart/related; boundary=${B}`},body:payload})).json());
}
export const download=async(token,id)=>(await call(`${API}/drive/v3/files/${id}?alt=media`,token)).text();
export async function listBackups(token){
  const parent=await folderId(token),q=encodeURIComponent(`'${parent}' in parents and trashed=false and name contains '.json'`);
  return (await (await call(`${API}/drive/v3/files?q=${q}&orderBy=createdTime%20desc&pageSize=30&fields=files(id,name,createdTime,appProperties)`,token)).json()).files||[];
}
// F-92/F-182: upload the JSON, download it again and compare checksum and record counts. Only then is it "verified".
// The older verified files are never deleted, so the last known-good backup always survives a failed run.
export async function backupToDrive(data,onStep=()=>{}){
  onStep('Preparing');const b=await makeBackup(data),token=await driveToken(),parent=await folderId(token);
  onStep('Uploading');const f=await upload(token,{name:`${b.name}.json`,mime:'application/json',body:b.body,parent,props:{kind:'family-budget-backup',checksum:b.checksum,schema:String(SCHEMA)}});
  onStep('Verifying');const back=await download(token,f.id),v=await verifyBackup(back,{checksum:b.checksum,counts:b.counts});
  if(!v.ok)return {verified:false,error:v.reason,driveFileId:f.id,checksum:b.checksum,counts:b.counts};
  let csvOk=true;
  try{onStep('Saving CSV copies');for(const [n,csv] of Object.entries(csvFiles(data)))await upload(token,{name:`${b.name}-${n}`,mime:'text/csv',body:csv,parent});}catch{csvOk=false;}
  return {verified:true,csvOk,driveFileId:f.id,checksum:b.checksum,counts:b.counts,schema:SCHEMA,fileName:f.name};
}
// F-93: fetch one backup, check it against the checksum saved on the file, and return it for the preview screen.
export async function loadBackup(file){
  const token=await driveToken(),text=await download(token,file.id),v=await verifyBackup(text,{checksum:file.appProperties?.checksum});
  return v.ok?{ok:true,parsed:v.parsed}:{ok:false,reason:v.reason};
}
// F-205: photos and PDFs go to the signed-in user's own Drive; only the file id is stored in the app.
export const uploadDocument=file=>uploadTo('Family Budget Documents',file,file.name);
// F-37: receipt photos, in their own folder of the signed-in user's Drive.
export const uploadReceipt=(blob,name)=>uploadTo('Family Budget Receipts',blob,name);
async function uploadTo(name,file,fileName){
  const token=await driveToken(); // token first: the consent popup needs the tap
  const q=encodeURIComponent(`name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const found=(await (await call(`${API}/drive/v3/files?q=${q}&fields=files(id)&spaces=drive`,token)).json()).files[0];
  const parent=found?.id||(await (await call(`${API}/drive/v3/files?fields=id`,token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,mimeType:'application/vnd.google-apps.folder'})})).json()).id;
  const B='fb'+crypto.randomUUID().replace(/-/g,''),meta=JSON.stringify({name:fileName,parents:[parent]});
  const body=new Blob([`--${B}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${B}\r\nContent-Type: ${file.type||'application/octet-stream'}\r\n\r\n`,file,`\r\n--${B}--`]);
  return (await (await call(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id`,token,{method:'POST',headers:{'Content-Type':`multipart/related; boundary=${B}`},body})).json()).id;
}
