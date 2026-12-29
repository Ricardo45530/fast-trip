const assert=require('node:assert/strict');
const {goldBandMask}=require('../assets/ft-photo-glint.js');
const w=320,h=400,pixels=new Uint8ClampedArray(w*h*4);
function band(x0,x1,y0,y1){for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const i=(y*w+x)*4;pixels.set([220,175,34,255],i);}}
band(100,210,16,19);band(44,170,35,50);band(72,248,68,70);band(85,190,133,210);
const mask=goldBandMask(pixels,w,h);
assert.ok(mask);const a=(x,y)=>mask.data[(y*w+x)*4+3];
assert.ok(a(140,17)>0,'arc');assert.ok(a(140,69)>0,'lower flare');assert.equal(a(140,42),0,'letters');assert.equal(a(140,150),0,'portrait');
assert.equal(goldBandMask(new Uint8ClampedArray(w*h*4),w,h),null);
console.log('Corporate photo glint mask: OK');