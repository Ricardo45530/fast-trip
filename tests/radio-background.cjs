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
function mount(role,native,eligible=()=>true,sharedStorage=new Map(),asyncRemoval=false){
 const fields=new Map(), root={querySelector(s){if(!fields.has(s))fields.set(s,el());return fields.get(s);}};
 const w={AudioContext,FastTripLocation:native};const handlers={};const calls=[],tokens=[],joins=[],intervals=[];let failNext=false,denyMic=false,finishRemoval=null;
 const sandbox={window:w,sessionStorage:{getItem:k=>sharedStorage.get(k)??null,setItem:(k,v)=>sharedStorage.set(k,v),removeItem:k=>sharedStorage.delete(k)},document:{createElement:el,hidden:false,addEventListener(){}},navigator:{onLine:true,mediaDevices:{async getUserMedia(){if(denyMic)throw Object.assign(new Error('permission'),{name:'NotAllowedError'});const track={stopped:false,stop(){this.stopped=true;}};tracks.push(track);return {getTracks:()=>[track]};}}},crypto,btoa,atob,addEventListener(name,fn){handlers[name]=fn;},setInterval(fn,ms){intervals.push({fn,ms});},setTimeout,clearTimeout};
 vm.runInNewContext(script,sandbox);
 const client={async rpc(name,args){assert.equal(name,'ft_radio_live_peers');calls.push(args.p_op);tokens.push(args.p_token);return {data:{active:true,peers:[{id:role==='admin'?'driver':'admin',topic,label:role==='admin'?'QRZ 001':'Administración'}]}};},channel(t,opts){assert.equal(opts.config.private,true);return {on(type,event,cb){callbacks.set(role,cb);return this;},subscribe(cb){joins.push(t);if(failNext){failNext=false;cb('CHANNEL_ERROR');}else cb('SUBSCRIBED');return this;},async send(msg){frames.push(msg);callbacks.get(role==='admin'?'driver':'admin')?.({payload:msg.payload});return 'ok';}};},removeChannel(){if(asyncRemoval)return new Promise(resolve=>{finishRemoval=resolve;});}};
 const api=w.FTRadio({root,role,getClient:()=>client,eligible});return {api,handlers,calls,tokens,joins,intervals,navigator:sandbox.navigator,failNext:()=>{failNext=true;},target:root.querySelector('[data-radio-target]').children[0],mic:root.querySelector('[data-radio-mic]'),sound:root.querySelector('[data-radio-sound]'),status:root.querySelector('[data-radio-status]'),micCheck:root.querySelector('[data-radio-mic-check]'),denyMic:v=>{denyMic=v;},finishRemoval:()=>finishRemoval?.()};
}
const settle=()=>new Promise(r=>setImmediate(r));
(async()=>{let onDuty=false;const inactive=mount('driver',undefined,()=>onDuty);await settle();assert.equal(inactive.mic.disabled,true);assert(inactive.status.textContent.includes('Inicia tu jornada'));assert(!inactive.calls.includes('poll'));await inactive.api.activateSound();assert(inactive.sound.textContent.includes('habilitado'));onDuty=true;await inactive.api.poll();assert.equal(inactive.mic.disabled,false);await inactive.api.close();
const driverHtml=fs.readFileSync(require('path').join(__dirname,'../conductor/index.html'),'utf8');assert(!/id="ftRadioMount"[^>]*\bhidden\b/.test(driverHtml));assert(!driverHtml.includes('#ftRadioMount:not(.ft-radio-open)'));assert(!driverHtml.includes("$('ftRadioMount').hidden"));assert(driverHtml.includes('aria-controls="ftRadioMount"'));assert(driverHtml.includes('id="ftQuickRadio"'));assert(driverHtml.includes('ft-radio.js?v=9'));
const driver=mount('driver'), admin=mount('admin');await settle();assert.equal(driver.mic.disabled,false);const before=admin.target.rebuilds;admin.target.value='driver';admin.target.onchange();await admin.api.poll();assert.equal(admin.target.rebuilds,before);assert.equal(admin.target.value,'driver');admin.sound.onclick();await settle();driver.mic.onclick();await settle();assert(driver.mic.textContent.includes('Al aire'));processors[0].onaudioprocess({inputBuffer:{sampleRate:8000,getChannelData:()=>new Float32Array(2048).fill(.1)}});assert.equal(frames.length,1);assert.equal(frames[0].payload.data.length,4268);assert.equal(plays.length,1);assert(!('persist' in frames[0]));driver.mic.onclick();assert.equal(frames.length,1);assert(tracks[0].stopped);
admin.mic.onclick();await settle();assert(admin.mic.textContent.includes('Al aire'));
processors[1].onaudioprocess({inputBuffer:{sampleRate:8000,getChannelData:()=>new Float32Array(2048).fill(.2)}});
assert.equal(frames.length,2);assert.equal(plays.length,2);admin.mic.onclick();assert(tracks[1].stopped);
await driver.api.close();await admin.api.close();
const storage=new Map(), web=mount('driver',undefined,()=>true,storage);await settle();const firstToken=web.tokens[0];assert(firstToken);
web.navigator.onLine=false;web.handlers.offline();assert(web.mic.disabled);assert(!web.calls.includes('close'));
web.navigator.onLine=true;web.failNext();web.handlers.online();await settle();assert(!web.mic.disabled);assert(web.mic.textContent.includes('Reconectar canal'));assert.equal(web.tokens.at(-1),firstToken);
await web.api.poll();assert(!web.mic.disabled);assert.equal(web.tokens.at(-1),firstToken);
web.handlers.pagehide();assert(!web.calls.includes('close'));
const reloaded=mount('driver',undefined,()=>true,storage);await settle();assert.equal(reloaded.tokens[0],firstToken);assert(!reloaded.mic.disabled);
await reloaded.api.close();assert(reloaded.calls.includes('close'));assert.equal(storage.size,0);
const native={radioRunning:()=>true,radioReady:()=>true,radioConnect(){},radioTalking(){}};const bg=mount('driver',native);await settle();bg.handlers.pagehide();await bg.api.poll();assert(!bg.calls.includes('close'));await bg.api.close();const micProbe=mount('driver');await settle();micProbe.denyMic(true);micProbe.micCheck.onclick();await settle();assert(micProbe.status.textContent.includes('Permiso de micrófono denegado'));micProbe.denyMic(false);micProbe.micCheck.onclick();await settle();assert(micProbe.micCheck.textContent.includes('habilitado'));assert(tracks.at(-1).stopped);await micProbe.api.close();
const pending=mount('driver',native,()=>true,new Map(),true);await settle();pending.navigator.onLine=false;pending.handlers.offline();pending.navigator.onLine=true;pending.handlers.online();await settle();assert.equal(pending.joins.length,1,'do not reuse channel before removal resolves');assert(!pending.mic.disabled);assert(pending.mic.textContent.includes('Reconectar canal'));pending.mic.onclick();await settle();assert.equal(pending.joins.length,1);pending.finishRemoval();await settle();assert.equal(pending.joins.length,2);assert(!pending.mic.disabled);await pending.api.close();pending.finishRemoval();
let nativeState='idle',nativeStarts=0,nativeStops=0;
const nativeMic={radioRunning:()=>true,radioReady:()=>true,radioConnect(){},radioTalking(){},radioStartTransmission(){nativeStarts++;nativeState='opening';return nativeState;},radioTransmissionState:()=>nativeState,radioStopTransmission(){nativeStops++;nativeState='idle';}};
const direct=mount('driver',nativeMic);await settle();direct.mic.onclick();assert.equal(nativeStarts,1);assert(direct.mic.textContent.includes('Abriendo'));nativeState='talking';direct.intervals.find(i=>i.ms===250).fn();assert(direct.mic.textContent.includes('Al aire'));direct.mic.onclick();assert.equal(nativeStops,1);assert(!direct.api.isTalking());direct.mic.onclick();nativeState='talking';direct.intervals.find(i=>i.ms===250).fn();direct.handlers.pagehide();assert.equal(nativeStops,2);assert(!direct.api.isTalking());await direct.api.close();
console.log('PASS: native microphone start, visible state, explicit stop, pagehide stop.');
console.log('PASS: bidirectional voice, mic permission denial/retry/release, deferred channel teardown, reconnection, same token on reload, explicit close.');})().catch(e=>{console.error(e);process.exit(1);});
