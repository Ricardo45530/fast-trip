/* FAST TRIP | Process vehicle cutouts on-device. U²-Netp (Apache-2.0), Qin et al. */
(function(){
'use strict';
const RUNTIME='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const MODEL='https://huggingface.co/nfa04/u2netp-onnx/resolve/main/u2netp.onnx';
const HASH='309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8';
const N=320;let sessionPromise=null;let queue=Promise.resolve();
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function loadRuntime(){if(window.ort)return Promise.resolve();return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=RUNTIME+'ort.min.js';s.crossOrigin='anonymous';s.onload=resolve;s.onerror=()=>{s.remove();reject(new Error('No se pudo iniciar el recorte automático. Revisa tu conexión.'));};document.head.append(s);});}
function getSession(){if(!sessionPromise)sessionPromise=(async()=>{
 await loadRuntime();const ort=window.ort;ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=RUNTIME;
 const response=await fetch(MODEL,{credentials:'omit'});if(!response.ok)throw new Error('No se pudo descargar el modelo de recorte.');
 const bytes=await response.arrayBuffer();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==HASH)throw new Error('No se pudo verificar el modelo de recorte.');
 return ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
 })().catch(e=>{sessionPromise=null;throw e;});return sessionPromise;}
function fillInterior(mask){const visited=new Uint8Array(N*N),stack=new Int32Array(N*N);let end=0,start=0;const add=(i)=>{if(!visited[i]&&mask[i]<.45){visited[i]=1;stack[end++]=i;}};
 for(let x=0;x<N;x++){add(x);add((N-1)*N+x);}for(let y=0;y<N;y++){add(y*N);add(y*N+N-1);}
 while(start<end){const i=stack[start++],x=i%N;if(x>0)add(i-1);if(x<N-1)add(i+1);if(i>=N)add(i-N);if(i<N*(N-1))add(i+N);}
 // Keep internal vehicle details, especially plate and glass, from the original.
 for(let i=0;i<mask.length;i++)if(!visited[i]&&mask[i]<.45)mask[i]=1;
 return mask;}
async function render(blob){
 const bitmap=await createImageBitmap(blob);
 try{
  const session=await getSession(),sample=canvas(N,N),ctx=sample.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0,N,N);
  const rgb=ctx.getImageData(0,0,N,N).data;let peak=1;for(let i=0;i<rgb.length;i+=4)peak=Math.max(peak,rgb[i],rgb[i+1],rgb[i+2]);
  const data=new Float32Array(3*N*N),mean=[.485,.456,.406],sd=[.229,.224,.225];for(let c=0;c<3;c++)for(let i=0;i<N*N;i++)data[c*N*N+i]=(rgb[i*4+c]/peak-mean[c])/sd[c];
  const input=new window.ort.Tensor('float32',data,[1,3,N,N]);const out=await session.run({[session.inputNames[0]]:input});const values=out[session.outputNames[0]].data;if(values.length!==N*N)throw new Error('Resultado de recorte no reconocido.');
  let min=Infinity,max=-Infinity;for(const v of values){min=Math.min(min,v);max=Math.max(max,v);}if(!Number.isFinite(min)||max-min<.05)throw new Error('No se detectó una unidad claramente visible.');
  const mask=fillInterior(Float32Array.from(values,v=>(v-min)/(max-min)));
  let left=N,top=N,right=0,bottom=0,solid=0;
  const mc=canvas(N,N),mctx=mc.getContext('2d'),img=mctx.createImageData(N,N);
  for(let i=0;i<N*N;i++){const v=mask[i],x=i%N,y=Math.floor(i/N);if(v>.55){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);solid++;}img.data[i*4+3]=Math.round(Math.max(0,Math.min(1,(v-.12)/.70))*255);}
  if(solid<N*N*.10||solid>N*N*.88||right-left<N*.3||bottom-top<N*.22||left<2||right>N-3||top<2||bottom>N-3)throw new Error('Fotografía no apta para el recorte. Toma otra mostrando el vehículo completo y dejando espacio alrededor.');
  mctx.putImageData(img,0,0);
  const cut=canvas(bitmap.width,bitmap.height),cctx=cut.getContext('2d');cctx.drawImage(bitmap,0,0);cctx.globalCompositeOperation='destination-in';cctx.drawImage(mc,0,0,cut.width,cut.height);
  const W=900,H=1200,result=canvas(W,H),g=result.getContext('2d');
  const bg=g.createRadialGradient(W/2,650,50,W/2,650,770);bg.addColorStop(0,'#39352f');bg.addColorStop(.65,'#171719');bg.addColorStop(1,'#080809');g.fillStyle=bg;g.fillRect(0,0,W,H);
  const floor=g.createLinearGradient(0,850,0,H);floor.addColorStop(0,'#302b28');floor.addColorStop(1,'#111113');g.fillStyle=floor;g.fillRect(0,850,W,350);
  g.save();g.shadowColor='#edb64b';g.shadowBlur=18;g.fillStyle='#e6b650';g.fillRect(0,846,W,3);g.restore();
  g.textAlign='center';g.font='italic 900 85px Arial, sans-serif';const gold=g.createLinearGradient(0,65,0,155);gold.addColorStop(0,'#fff0b0');gold.addColorStop(.5,'#c08a2e');gold.addColorStop(1,'#f2d28a');g.fillStyle=gold;g.fillText('FAST',W*.31,155);const silver=g.createLinearGradient(0,65,0,155);silver.addColorStop(0,'#fff');silver.addColorStop(.5,'#aaa');silver.addColorStop(1,'#e7e7e7');g.fillStyle=silver;g.fillText('TRIP',W*.68,155);
  g.font='italic 25px Arial, sans-serif';g.fillStyle='#eee9e2';g.fillText('LO HACEMOS DIFERENTE',W/2,202);
  const sx=Math.max(0,Math.floor((left-5)*cut.width/N)),sy=Math.max(0,Math.floor((top-5)*cut.height/N)),ex=Math.min(cut.width,Math.ceil((right+6)*cut.width/N)),ey=Math.min(cut.height,Math.ceil((bottom+6)*cut.height/N));const sw=ex-sx,sh=ey-sy,scale=Math.min(820/sw,770/sh),dw=sw*scale,dh=sh*scale;
  g.save();g.fillStyle='rgba(0,0,0,.65)';g.filter='blur(20px)';g.beginPath();g.ellipse(W/2,1000,dw*.46,34,0,0,Math.PI*2);g.fill();g.restore();
  g.drawImage(cut,sx,sy,sw,sh,(W-dw)/2,1000-dh,dw,dh);
  return result.toDataURL('image/jpeg',.88);
 }finally{bitmap.close();}
}
// Portraits need a narrower, anti-aliased boundary than vehicles: retain the
// opaque interior, contract uncertain contours and remove original background
// colour from partially transparent edge pixels without generating facial pixels.
function portraitAlpha(mask,w=N,h=N){
 const out=new Uint8ClampedArray(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,v=mask[i];let low=v;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   const xx=x+dx,yy=y+dy;if(xx>=0&&xx<w&&yy>=0&&yy<h)low=Math.min(low,mask[yy*w+xx]);
  }
  const refined=.68*v+.32*low,t=Math.max(0,Math.min(1,(refined-.32)/.50));
  out[i]=Math.round(255*t*t*(3-2*t));
 }
 return out;
}
function cleanPortraitPixels(pixels,matte,w,h){
 const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
 const step=Math.max(1,Math.round(Math.max(w,h)/N));
 const original=new Uint8ClampedArray(pixels);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,k=i*4,a=matte[k+3];pixels[k+3]=Math.round(original[k+3]*a/255);
  if(a===0||a>=250)continue;
  let best=-1;for(let radius=1;radius<=4&&best<0;radius++){
   for(const [dx,dy] of dirs){const xx=x+dx*radius*step,yy=y+dy*radius*step;
    if(xx<0||xx>=w||yy<0||yy>=h)continue;const j=(yy*w+xx)*4;
    if(matte[j+3]>=250&&original[j+3]>=250){best=j;break;}
   }
  }
  if(best>=0){const blend=Math.min(1,.75*(1-a/255)+.18);for(let c=0;c<3;c++)pixels[k+c]=Math.round(original[k+c]*(1-blend)+original[best+c]*blend);}
 }
 return pixels;
}
async function renderPortrait(blob,uniform=true){
 const bitmap=await createImageBitmap(blob);
 try {
  const session=await getSession(),sample=canvas(N,N),ctx=sample.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0,N,N);
  const rgb=ctx.getImageData(0,0,N,N).data;let peak=1;for(let i=0;i<rgb.length;i+=4)peak=Math.max(peak,rgb[i],rgb[i+1],rgb[i+2]);
  const data=new Float32Array(3*N*N),mean=[.485,.456,.406],sd=[.229,.224,.225];for(let c=0;c<3;c++)for(let i=0;i<N*N;i++)data[c*N*N+i]=(rgb[i*4+c]/peak-mean[c])/sd[c];
  const input=new window.ort.Tensor('float32',data,[1,3,N,N]),out=await session.run({[session.inputNames[0]]:input}),values=out[session.outputNames[0]].data;
  if(values.length!==N*N)throw Error('No se pudo reconocer el retrato.');
  let min=Infinity,max=-Infinity;for(const v of values){min=Math.min(min,v);max=Math.max(max,v);}if(!Number.isFinite(min)||max-min<.05)throw Error('No se detectó una persona con claridad.');
  const mask=fillInterior(Float32Array.from(values,v=>(v-min)/(max-min))),alpha=portraitAlpha(mask);
  let left=N,top=N,right=0,bottom=0,solid=0;const mc=canvas(N,N),mctx=mc.getContext('2d'),img=mctx.createImageData(N,N);
  for(let i=0;i<N*N;i++){const v=mask[i],x=i%N,y=Math.floor(i/N);if(v>.55){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);solid++;}img.data[i*4+3]=alpha[i];}
  if(uniform&&(solid<N*N*.14||solid>N*N*.86||right-left<N*.32||bottom-top<N*.48||top<3))throw Error('Toma una selfie frontal que incluya la cabeza completa, hombros y pecho con camisa negra de cuello abotonado.');
  if(!uniform&&(solid<N*N*.08||solid>N*N*.95||right-left<N*.20||bottom-top<N*.25))throw Error('No se detectó el rostro y la silueta de la selfie con suficiente claridad. Revisa la foto original.');
  mctx.putImageData(img,0,0);
  const cut=canvas(bitmap.width,bitmap.height),cctx=cut.getContext('2d',{willReadFrequently:true});cctx.drawImage(bitmap,0,0);const precise=canvas(cut.width,cut.height),pc=precise.getContext('2d',{willReadFrequently:true});pc.imageSmoothingQuality='high';pc.drawImage(mc,0,0,cut.width,cut.height);const rgba=cctx.getImageData(0,0,cut.width,cut.height),matte=pc.getImageData(0,0,cut.width,cut.height);cleanPortraitPixels(rgba.data,matte.data,cut.width,cut.height);cctx.putImageData(rgba,0,0);
  const W=900,H=1200,result=canvas(W,H),g=result.getContext('2d');
  const bg=g.createRadialGradient(W/2,650,70,W/2,650,740);bg.addColorStop(0,'#777577');bg.addColorStop(.62,'#28282b');bg.addColorStop(1,'#0a0a0b');g.fillStyle=bg;g.fillRect(0,0,W,H);
  g.save();g.shadowColor='#e9b54f';g.shadowBlur=18;g.fillStyle='#dcb452';g.fillRect(0,665,W,3);g.restore();
  g.textAlign='center';g.font='italic 900 83px Arial,sans-serif';const gold=g.createLinearGradient(0,65,0,155);gold.addColorStop(0,'#fff1b5');gold.addColorStop(.5,'#a87824');gold.addColorStop(1,'#e9c56e');g.fillStyle=gold;g.fillText('FAST',W*.31,150);const silver=g.createLinearGradient(0,65,0,155);silver.addColorStop(0,'#fff');silver.addColorStop(.5,'#a2a2a2');silver.addColorStop(1,'#eee');g.fillStyle=silver;g.fillText('TRIP',W*.68,150);g.font='italic 24px Arial,sans-serif';g.fillStyle='#eee9e2';g.fillText('LO HACEMOS DIFERENTE',W/2,196);
  // Portrait uses the original real head and shirt pixels. The gold motif is a graphic added only low on the shirt.
  const sx=Math.max(0,Math.floor((left-3)*cut.width/N)),sy=Math.max(0,Math.floor((top-3)*cut.height/N)),ex=Math.min(cut.width,Math.ceil((right+4)*cut.width/N)),ey=Math.min(cut.height,Math.ceil((bottom+4)*cut.height/N));
  const sw=ex-sx,sh=ey-sy,scale=Math.min(W/sw,975/sh),dw=sw*scale,dh=sh*scale,dx=(W-dw)/2,dy=H-dh;
  const person=canvas(W,H),pg=person.getContext('2d');pg.drawImage(cut,sx,sy,sw,sh,dx,dy,dw,dh);g.drawImage(person,0,0);
  if(!uniform)return result.toDataURL('image/jpeg',.88);
  const motif=canvas(W,H),mg=motif.getContext('2d');const topStripe=dy+dh*.73,bottomStripe=H;const leftStripe=dx+dw*.79,stripeWidth=Math.max(5,Math.round(dw*.014));const stripes=mg.createLinearGradient(leftStripe,0,leftStripe+stripeWidth*3,0);stripes.addColorStop(0,'#9a681a');stripes.addColorStop(.35,'#fce29a');stripes.addColorStop(.65,'#d4a44a');stripes.addColorStop(1,'#ae7c24');mg.fillStyle=stripes;mg.fillRect(leftStripe,topStripe,stripeWidth,bottomStripe-topStripe);mg.fillRect(leftStripe+stripeWidth*1.8,topStripe,stripeWidth,bottomStripe-topStripe);
  const size=Math.max(16,Math.round(dw*.042));mg.font='italic 900 '+size+'px Arial,sans-serif';mg.textBaseline='middle';const textY=dy+dh*.80,textX=dx+dw*.17;mg.fillStyle='#e7bd5c';mg.fillText('FAST',textX,textY);mg.fillStyle='#e6e6e6';mg.fillText(' TRIP',textX+mg.measureText('FAST').width,textY);
  mg.globalCompositeOperation='destination-in';mg.drawImage(person,0,0);g.drawImage(motif,0,0);
  return result.toDataURL('image/jpeg',.88);
 }finally{bitmap.close();}
}
window.FTVehicleBrand={create(blob){const task=queue.then(()=>render(blob));queue=task.catch(()=>{});return task;},createPortrait(blob){const task=queue.then(()=>renderPortrait(blob,true));queue=task.catch(()=>{});return task;},createPassengerPortrait(blob){const task=queue.then(()=>renderPortrait(blob,false));queue=task.catch(()=>{});return task;}};
})();
