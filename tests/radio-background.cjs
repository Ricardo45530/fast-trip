const fs=require('fs'), vm=require('vm'), assert=require('assert'), crypto=require('crypto');
const script=fs.readFileSync(require('path').join(__dirname,'../assets/ft-radio.js'),'utf8');
const topic='ft-radio-live:'+crypto.randomUUID()+':'+crypto.randomUUID();
const nodes=new Map(), frames=[], callbacks=new Map(), plays=[], tracks=[];
function el(){return {style:{},children:[],value:'',setAttribute(){},append(n){this.children.push(n);},replaceChildren(){this.children=[];this.rebuilds=(this.rebuilds||0)+1;},get options(){return this.children;}};}
class AudioContext {
 constructor(){this.state='running';this.currentTime=0;this.destination={};}
 async resume(){}
 createMediaStreamSource(){return {connect(){},disconnect(){}};}
 createScriptProcessor(){const p={connect(){},disconnect(){}};this.processor=p;processors.push(p);return p;}
 createGain(){return {gain:{},connect(){},disconnect(){}};}
 createBuffer(c,n){const a=new Float32Array(n);return {getChannelData:()=>a};}
 createBufferSource(){return {connect(){},disconnect(){},start(t){plays.push(t);},stop(){}};}
}
const processors=[];
function mount(role,native,eligible=()=>true){
 const fields=new Map(), root={querySelector(s){if(!fields.has(s))fields.set(s,el());return fields.get(s);}};
 const w={AudioContext,FastTripLocation:native};const handlers={};const calls=[];
 const sandbox={window:w,document:{createElement:el,hidden:false,addEventListener(){}},navigator:{onLine:true,mediaDevices:{async getUserMedia(){const track={stopped:false,stop(){this.stopped=true;}};tracks.push(track);return {getTracks:()=>[track]};}}},crypto,btoa,atob,addEventListener(name,fn){handlers[name]=fn;},setInterval(){},setTimeout,clearTimeout};
 vm.runInNewContext(script,sandbox);
 const client={async rpc(name,args){assert.equal(name,'ft_radio_live_peers');calls.push(args.p_op);return {data:{active:true,peers:[{id:role==='admin'?'driver':'admin',topic,label:role==='admin'?'QRZ 001':'Administración'}]}};},channel(t,opts){assert.equal(opts.config.private,true);return {on(type,event,cb){callbacks.set(role,cb);return this;},subscribe(cb){cb('SUBSCRIBED');return this;},async send(msg){frames.push(msg);callbacks.get(role==='admin'?'driver':'admin')?.({payload:msg.payload});return 'ok';}};},removeChannel(){}};
 const api=w.FTRadio({root,role,getClient:()=>client,eligible});return {api,handlers,calls,target:root.querySelector('[data-radio-target]').children[0],mic:root.querySelector('[data-radio-mic]'),sound:root.querySelector('[data-radio-sound]'),status:root.querySelector('[data-radio-status]')};
}
const settle=()=>new Promise(r=>setImmediate(r));
(async()=>{let onDuty=false;const inactive=mount('driver',undefined,()=>onDuty);await settle();assert.equal(inactive.mic.disabled,true);assert(inactive.status.textContent.includes('Inicia tu jornada'));assert(!inactive.calls.includes('poll'));await inactive.api.activateSound();assert(inactive.sound.textContent.includes('habilitado'));onDuty=true;await inactive.api.poll();assert.equal(inactive.mic.disabled,false);await inactive.api.close();
const driverHtml=fs.readFileSync(require('path').join(__dirname,'../conductor/index.html'),'utf8');assert(!/id="ftRadioMount"[^>]*\bhidden\b/.test(driverHtml));assert(!driverHtml.includes('#ftRadioMount:not(.ft-radio-open)'));assert(!driverHtml.includes("$('ftRadioMount').hidden"));assert(driverHtml.includes('aria-controls="ftRadioMount"'));
const driver=mount('driver'), admin=mount('admin');await settle();assert.equal(driver.mic.disabled,false);const before=admin.target.rebuilds;admin.target.value='driver';admin.target.onchange();await admin.api.poll();assert.equal(admin.target.rebuilds,before);assert.equal(admin.target.value,'driver');admin.sound.onclick();await settle();driver.mic.onclick();await settle();assert(driver.mic.textContent.includes('Al aire'));processors[0].onaudioprocess({inputBuffer:{sampleRate:8000,getChannelData:()=>new Float32Array(2048).fill(.1)}});assert.equal(frames.length,1);assert.equal(frames[0].payload.data.length,4268);assert.equal(plays.length,1);assert(!('persist' in frames[0]));driver.mic.onclick();assert.equal(frames.length,1);assert(tracks[0].stopped);await driver.api.close();await admin.api.close();const native={radioRunning:()=>true,radioReady:()=>true,radioConnect(){},radioTalking(){}};const bg=mount('driver',native);await settle();bg.handlers.pagehide();await bg.api.poll();assert(!bg.calls.includes('close'));await bg.api.close();console.log('PASS: audio frame transmitted and played before stop, microphone released, no final recording.');})().catch(e=>{console.error(e);process.exit(1);});
