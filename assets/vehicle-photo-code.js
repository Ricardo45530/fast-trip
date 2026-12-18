/* Stamp the current assigned QRZ on corporate vehicle photos at display time.
   The master corporate image stays code-free so reassigned units never carry stale QRZ. */
(function(){
 'use strict';
 function assignedCode(value){const code=String(value||'').trim().toUpperCase();return /^QRZ\s+\d{3,}$/.test(code)?code.replace(/\s+/g,' '):'';}
 async function stamp(source,value){
  const code=assignedCode(value);if(!code)return source;
  const image=new Image();image.src=source;await image.decode();
  if(!image.naturalWidth||!image.naturalHeight)throw Error('Fotografía inválida');
  const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('No se pudo aplicar el QRZ');
  const w=canvas.width,h=canvas.height;ctx.drawImage(image,0,0,w,h);
  // Metallic, frameless typography inspired by FAST TRIP's gold/silver wordmark.
  const margin=Math.round(w*.04);let size=Math.max(18,Math.round(w*.14));
  const digits=code.slice(4);
  const applyFont=()=>{ctx.font='italic 900 '+size+'px "Arial Black", Arial, sans-serif';};applyFont();
  const total=ctx.measureText('QRZ').width+ctx.measureText(digits).width+size*.35;
  if(total>w*.74){size=Math.floor(size*w*.74/total);applyFont();}
  const gap=Math.round(size*.26);
  ctx.textAlign='left';ctx.textBaseline='alphabetic';
  const qrWidth=ctx.measureText('QRZ').width,numberWidth=ctx.measureText(digits).width;
  const x=w-margin-qrWidth-gap-numberWidth-size*.09,y=h-margin;
  function metallic(stops){
   const gradient=ctx.createLinearGradient(0,y-size,0,y+size*.11);
   for(const [offset,color] of stops)gradient.addColorStop(offset,color);return gradient;
  }
  ctx.shadowColor='rgba(0,0,0,.74)';ctx.shadowBlur=Math.max(2,size*.08);ctx.shadowOffsetX=1;ctx.shadowOffsetY=Math.max(1,size*.045);
  ctx.fillStyle=metallic([[0,'#fff7d7'],[.19,'#ffe29a'],[.38,'#c18b32'],[.52,'#8c5c17'],[.63,'#ffe4a1'],[.82,'#d4a54d'],[1,'#9e6a19']]);
  ctx.fillText('QRZ',x,y);
  ctx.fillStyle=metallic([[0,'#fff'],[.24,'#e9e9e9'],[.40,'#a4a6a8'],[.53,'#6c6d70'],[.66,'#f5f5f5'],[.85,'#c1c3c5'],[1,'#8d9092']]);
  ctx.fillText(digits,x+qrWidth+gap,y);
  return canvas.toDataURL('image/jpeg',.94);
 }
 window.FTVehiclePhotoCode={assignedCode,stamp};
})();
