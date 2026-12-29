/* FAST TRIP: animated highlights on the actual golden arc and lower flare.
 * Corporate master images remain static; no identity, plate or garment is altered. */
(()=>{
'use strict';
function goldBandMask(data,w,h){
 const cut=Math.min(h,Math.ceil(w*.38)),counts=new Float32Array(cut),spans=new Float32Array(cut),gold=new Uint8ClampedArray(w*cut);
 for(let y=0;y<cut;y++){let left=w,right=-1;for(let x=0;x<w;x++){
  const i=y*w+x,k=i*4,r=data[k],g=data[k+1],b=data[k+2];
  const strength=Math.max(0,Math.min(1,(Math.min(r-b,g-b)-9)/32))*Math.max(0,Math.min(1,(r-75)/65));
  if(strength>.14){gold[i]=Math.round(255*strength);counts[y]++;left=Math.min(left,x);right=Math.max(right,x);}
 }spans[y]=right>=0?right-left+1:0;}
 let peak=-1,best=-1;const span=Math.max(2,Math.round(w*.014));
 const mainLimit=Math.min(cut-1,Math.ceil(w*.235));
 for(let y=4;y<=mainLimit;y++){let sum=0;for(let j=Math.max(0,y-span);j<=Math.min(mainLimit,y+span);j++)sum+=counts[j];if(sum>best){best=sum;peak=y;}}
 if(peak<0||best<w*.18)return null;
 // The largest dense gold band is the wordmark. The thin bands on either side are the arc and the flare.
 let p=peak;for(let y=Math.max(0,peak-span);y<=Math.min(mainLimit,peak+span);y++)if(counts[y]>counts[p])p=y;
 const threshold=Math.max(3,counts[p]*.22);
 let first=p,last=p;while(first>0&&counts[first-1]>=threshold)first--;while(last+1<=mainLimit&&counts[last+1]>=threshold)last++;
 const arcEnd=Math.max(0,first-1),flareStart=Math.min(cut,last+Math.max(4,Math.round(w*.042))),flareEnd=Math.min(cut,last+Math.ceil(w*.103));
 // Find the first gold flare row with a broad horizontal span, then keep a narrow band around it.
 let flare=-1,flareScore=0;for(let y=flareStart;y<flareEnd;y++){const score=spans[y]*Math.min(counts[y],w*.18);if(score>flareScore&&spans[y]>w*.19){flareScore=score;flare=y;}}
 const out=new Uint8ClampedArray(w*h*4);let pixels=0;
 for(let y=0;y<cut;y++){
  const arc=y<arcEnd&&y>=Math.max(0,arcEnd-Math.ceil(w*.10)),lower=flare>=0&&Math.abs(y-flare)<=Math.max(2,Math.ceil(w*.014));
  if(!arc&&!lower)continue;
  for(let x=0;x<w;x++){const i=y*w+x,k=i*4,a=gold[i];if(!a)continue;out[k]=out[k+1]=out[k+2]=255;out[k+3]=a;pixels++;}
 }
 return pixels>8?{data:out,arcEnd,flare,first,last,pixels}:null;
}
const selector='img[data-ft-corporate]';
const records=new Map();let queued=false;
const resize=typeof ResizeObserver==='function'?new ResizeObserver(()=>schedule()):null;
function align(rec){
 const {img,wrap,light}=rec;
 if(!img.isConnected){resize?.unobserve(img);wrap.remove();records.delete(img);return;}
 const r=img.getBoundingClientRect(),wr=wrap.getBoundingClientRect(),iw=img.naturalWidth,ih=img.naturalHeight;
 if(!iw||!ih||!r.width||!r.height||img.hidden||!rec.mask){light.hidden=true;return;}
 const style=getComputedStyle(img),scale=Math.min(r.width/iw,r.height/ih),w=iw*scale,h=ih*scale;
 // All corporate image slots use contain or natural aspect ratio.
 light.style.left=(r.left-wr.left+(r.width-w)/2)+'px';light.style.top=(r.top-wr.top+(r.height-h)/2)+'px';light.style.width=w+'px';light.style.height=h+'px';
 light.hidden=false;
}
function makeMask(rec){
 const img=rec.img;if(!img.complete||!img.naturalWidth||!img.naturalHeight){rec.mask=false;align(rec);return;}
 try{
  const w=Math.min(320,img.naturalWidth),h=Math.round(w*img.naturalHeight/img.naturalWidth),c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,w,h);const rgba=ctx.getImageData(0,0,w,h),mask=goldBandMask(rgba.data,w,h);
  if(!mask){rec.mask=false;align(rec);return;}
  rgba.data.set(mask.data);ctx.putImageData(rgba,0,0);const uri='url("'+c.toDataURL('image/png')+'")';
  rec.light.style.maskImage=uri;rec.light.style.webkitMaskImage=uri;rec.mask=true;align(rec);
 }catch{rec.mask=false;align(rec);}
}
function decorate(img){
 if(records.has(img)||!img.parentNode)return;
 const wrap=document.createElement('span');wrap.className='ft-photo-wrap';
 img.parentNode.insertBefore(wrap,img);wrap.append(img);
 const light=document.createElement('span');light.className='ft-photo-glint';light.setAttribute('aria-hidden','true');light.hidden=true;wrap.append(light);
 const rec={img,wrap,light,mask:false};records.set(img,rec);img.addEventListener('load',()=>makeMask(rec));img.addEventListener('error',()=>{rec.mask=false;align(rec);});resize?.observe(img);
 if(img.complete)makeMask(rec);
}
function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;for(const rec of records.values())align(rec);document.querySelectorAll(selector).forEach(decorate);});}
if(typeof document!=='undefined'){
 const init=()=>{schedule();new MutationObserver(changes=>{if(changes.some(m=>m.type==='childList'||m.target.matches?.(selector)))schedule();}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['src','hidden','class','style']});};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
 window.addEventListener('resize',schedule,{passive:true});
}
if(typeof module!=='undefined'&&module.exports)module.exports={goldBandMask};
})();
