// F-80, F-81, F-86, F-185: read a bill on the phone itself. The image never leaves the device here.
const BASE=()=>new URL('ocr',document.baseURI).href;
export async function fingerprint(file){const b=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}
// Compressed JPEG with the long edge at most `max` pixels; grey and higher contrast for reading.
export async function toJpeg(file,{max=2000,grey=false,quality=0.85}={}){
  const img=await createImageBitmap(file,{imageOrientation:'from-image'}),k=Math.min(1,max/Math.max(img.width,img.height));
  const c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);if(grey)g.filter='grayscale(1) contrast(1.3)';g.drawImage(img,0,0,c.width,c.height);img.close?.();
  return new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(new Error('Could not read this image')),'image/jpeg',quality));
}
export async function readText(file,{sinhala=false,onProgress=()=>{}}={}){
  const {createWorker}=(await import('tesseract.js')).default;
  const base=BASE(),image=await toJpeg(file,{grey:true,quality:0.95});
  const worker=await createWorker(sinhala?['eng','sin']:'eng',1,{workerPath:`${base}/worker.min.js`,corePath:base,langPath:base,workerBlobURL:false,
    logger:m=>m.status==='recognizing text'&&onProgress(Math.round(m.progress*100))});
  try{
    await worker.setParameters({preserve_interword_spaces:'1',tessedit_pageseg_mode:'4'});
    const {data}=await worker.recognize(image,{rotateAuto:true});
    return {text:data.text,confidence:Math.round(data.confidence)};
  }finally{await worker.terminate();}
}
