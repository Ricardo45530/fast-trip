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
  const margin=Math.round(w*.035),size=Math.max(16,Math.round(w*.045)),padX=Math.round(size*.55),padY=Math.round(size*.36);
  ctx.font='bold '+size+'px Arial, sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';
  const boxW=Math.ceil(ctx.measureText(code).width)+2*padX,boxH=size+2*padY;
  const x=Math.max(margin,w-margin-boxW),y=h-margin-boxH,r=Math.min(8,Math.round(size*.2));
  ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+boxW-r,y);ctx.quadraticCurveTo(x+boxW,y,x+boxW,y+r);ctx.lineTo(x+boxW,y+boxH-r);ctx.quadraticCurveTo(x+boxW,y+boxH,x+boxW-r,y+boxH);ctx.lineTo(x+r,y+boxH);ctx.quadraticCurveTo(x,y+boxH,x,y+boxH-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
  ctx.fillStyle='rgba(10,10,10,.86)';ctx.fill();ctx.strokeStyle='#d8b45d';ctx.lineWidth=Math.max(1,Math.round(w*.002));ctx.stroke();
  ctx.fillStyle='#f7d789';ctx.fillText(code,x+padX,y+boxH/2);
  return canvas.toDataURL('image/jpeg',.94);
 }
 window.FTVehiclePhotoCode={assignedCode,stamp};
})();
