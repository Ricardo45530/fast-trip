/* FAST TRIP Radio: live half-duplex voice, ephemeral private Broadcast, no audio recordings. */
(() => {
'use strict';
window.FTRadio=function mount({root,role,getClient,eligible,onStatus}){
 if(!root)return;
 const el=(tag,txt)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;return n;};
 root.innerHTML='<h3>🎙 FAST TRIP Radio en vivo</h3><p data-radio-status role="status">Radio desconectada</p><div data-radio-target></div><label style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-radio-urgent style="width:20px;margin:0"> Comunicación prioritaria</label><button type="button" data-radio-mic style="touch-action:manipulation;min-height:64px;background:#e6be5d;color:#111;font-weight:bold" aria-pressed="false" disabled>🎙 Toca para hablar en vivo</button><button type="button" class="secondary" data-radio-sound>Activar sonido de radio</button><button type="button" class="secondary" data-radio-retry>Reconectar radio</button><p data-radio-incoming aria-live="polite"></p><p class="note">Toca para hablar y vuelve a tocar para cerrar el micrófono. Tu voz se escucha en directo, no se guarda. Usa la radio con el vehículo detenido o manos libres compatibles. No sustituye al SOS.</p>';
 if(role==='driver'){root.innerHTML+='<button type="button" class="secondary" data-radio-mic-check>Verificar permiso del micrófono</button>';root.querySelector('h3').textContent='🎙 FAST Radio · Walkie-talkie';}
 const q=s=>root.querySelector('[data-radio-'+s+']'),status=q('status'),mic=q('mic'),sound=q('sound'),retry=q('retry'),urgent=q('urgent'),incoming=q('incoming');
 const micCheck=role==='driver'?q('mic-check'):null;
 const target=el('select');target.setAttribute('aria-label','Destinatario de radio');q('target').append(target);
 if(role==='driver'){target.hidden=true;q('target').append(el('p','Canal: Administración'));}
 let nativeTx=false,nativeTxStarted=0,probeGeneration=0,probeTimer=null,diagLoaded=false,diagChain=Promise.resolve();let token=null,authorized=false,pollBusy=false,lastPoll=0,pageClosed=false,checking=false,permissionVerified=false,issue='',wanted=false,talking=false,run=0,stream=null,source=null,processor=null,mute=null,ctx=null,soundOn=false,timer=null,turnId=null,seq=0,tx=[],rx=null,rxTimer=null,playAt=0;
 const peers=new Map(),playing=new Set(),removing=new Map();
 const radioKey='ft.radio.live.token.'+role;let targetSignature='',selectedTarget='';
 const native=()=>role==='driver'?window.FastTripLocation:null;
 const nativeRunning=()=>{try{return !!native()?.radioRunning?.();}catch{return false;}};
 const nativeTxSupported=()=>typeof native()?.radioStartTransmission==='function';
 const nativeTxReady=()=>nativeTxSupported()&&nativeReady();
 const nativeReady=()=>{try{return !!native()?.radioReady?.();}catch{return false;}};
 function storedToken(){try{const id=native()?.radioIdentity?.();if(/^[0-9a-f-]{36}$/.test(id||''))return id;const v=sessionStorage.getItem(radioKey);if(/^[0-9a-f-]{36}$/.test(v||''))return v;}catch{}return null;}
 function rememberToken(v){try{if(v)sessionStorage.setItem(radioKey,v);else sessionStorage.removeItem(radioKey);}catch{}}
 function nativeTalking(v){try{native()?.radioTalking?.(v);}catch{}}
 const RATE=8000,FRAME=1600;
 const hasSession=()=>eligible()&&!!getClient();
 const can=()=>!pageClosed&&navigator.onLine&&hasSession();
 const active=()=>authorized&&can()&&Date.now()-lastPoll<(role==='admin'&&!wanted?75000:10000);
 const diagnostic=stage=>{
  if(role!=='driver'||!token||!getClient())return;
  const key=token;let version='web';try{version=window.FastTripAppVersion?.installed?.()||'web';}catch{}
  if(!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version))version='web';
  // Only bounded states and installed version; never voice or recording.
  diagChain=diagChain.catch(()=>{}).then(()=>getClient()?.rpc('ft_radio_diagnostic',{p_token:key,p_stage:stage,p_version:version})).catch(()=>{});
 };
 const canNative=()=>role==='driver'&&can()&&nativeTxReady();
 const setStatus=t=>{status.textContent=t;try{onStatus?.(t);}catch{}};
 const choices=()=>[...peers.values()].filter(p=>p.ready&&(role==='driver'||target.value==='all'||target.value===p.id));
 function refresh(){
  const txReady=canNative()||active()&&choices().length>0;
  const canRetry=role==='driver'&&can()&&!checking;
  mic.disabled=role==='driver'?false:!wanted&&(checking||!txReady);
  retry.disabled=wanted||checking||!hasSession()||!navigator.onLine;
  if(micCheck){micCheck.disabled=wanted||checking||!hasSession();micCheck.textContent=checking?'Comprobando micrófono…':permissionVerified?'Micrófono habilitado · comprobar nuevamente':'Verificar permiso del micrófono';}
  target.disabled=wanted;urgent.disabled=wanted;
  if(!wanted){mic.textContent=role!=='driver'?'🎙 Toca para hablar en vivo':checking?'🎙 Cancelar comprobación':txReady?'🎙 Toca para hablar en vivo':!hasSession()?'🎙 FAST Radio · inicia tu jornada':canRetry?'↻ Reconectar canal para hablar':'🎙 FAST Radio · sin Internet';mic.style.background='#e6be5d';mic.style.color='#111';mic.setAttribute('aria-pressed','false');}
 }
 function errText(e){if(['NotAllowedError','SecurityError'].includes(e?.name))return 'Permiso de micrófono denegado. Habilítalo en Ajustes de la aplicación.';
  if(['NotReadableError','TrackStartError','AbortError'].includes(e?.name))return 'Micrófono ocupado o no disponible. Cierra otras aplicaciones que lo usen.';
  return 'No se pudo activar el audio de radio. Vuelve a intentarlo.';}
 async function unlock(){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Audio no compatible');ctx??=new C();await ctx.resume();soundOn=ctx.state==='running';sound.textContent=soundOn?'Sonido habilitado':'Activar sonido de radio';}
 function activateSound(){return unlock().catch(e=>setStatus(errText(e)));}
 // Restored sessions may not have a new audio context yet. Unlock on the first real gesture.
 function gesture(e){if(e.isTrusted&&can()&&!wanted&&!nativeReady()&&(!soundOn||ctx?.state!=='running'))void activateSound();}
 document.addEventListener('pointerup',gesture,{passive:true});
 document.addEventListener('keydown',gesture,{passive:true});
 sound.onclick=()=>{void activateSound();};
 retry.onclick=()=>{issue='';void activateSound();for(const p of [...peers.values()])if(!p.ready)dropPeer(p);void poll();};
 if(micCheck)micCheck.onclick=()=>{permissionVerified=false;issue='';void activateSound();void requestMicrophonePermission();};
 function clearPlayback(){for(const b of playing){try{b.stop();}catch{}}playing.clear();playAt=0;rx=null;clearTimeout(rxTimer);incoming.textContent='';}
 function dropPeer(p){
  peers.delete(p.topic);p.ready=false;
  // Realtime may reuse the same channel object until removeChannel settles.
  // Wait for teardown before creating another subscription for this topic.
  try{const result=getClient()?.removeChannel(p.channel);if(result&&typeof result.then==='function'){
   const pending=Promise.resolve(result).catch(()=>{}).finally(()=>{if(removing.get(p.topic)===pending){removing.delete(p.topic);if(can())void poll();}});removing.set(p.topic,pending);
  }}catch{}if(rx?.topic===p.topic)clearPlayback();
 }
 function stop(notice='Canal libre'){
  if(wanted&&notice==='Canal libre')diagnostic('stopped');
  ++run;wanted=false;talking=false;if(nativeTx){nativeTx=false;try{native()?.radioStopTransmission?.();}catch{}}nativeTalking(false);clearTimeout(timer);timer=null;
  if(processor){processor.onaudioprocess=null;try{processor.disconnect();}catch{}processor=null;}
  if(source){try{source.disconnect();}catch{}source=null;}
  if(mute){try{mute.disconnect();}catch{}mute=null;}
  if(stream){for(const track of stream.getTracks())track.stop();stream=null;}
  tx=[];turnId=null;refresh();if(notice)setStatus(notice);
 }
 function updateTargets(){
  if(role!=='admin')return;const list=[...peers.values()].filter(p=>p.ready).sort((a,b)=>a.label.localeCompare(b.label));const signature=JSON.stringify(list.map(p=>[p.id,p.label]));if(signature===targetSignature)return;targetSignature=signature;const previous=target.value||selectedTarget;target.replaceChildren();
  const blank=el('option','Selecciona destinatario');blank.value='';target.append(blank);
  if(list.length){const all=el('option','Toda la flota conectada ('+list.length+')');all.value='all';target.append(all);}
  for(const p of list){const o=el('option',p.label);o.value=p.id;target.append(o);}
  if([...target.options].some(o=>o.value===previous)&&previous)target.value=previous;else if(!previous&&list.length===1)target.value=list[0].id;else target.value='';
 }
 function offlineStatus(){return role==='driver'?(!navigator.onLine?'Radio sin Internet · reconexión automática':!eligible()?'Inicia tu jornada para usar FAST Radio':'Radio conectando…'):'Radio desconectada';}
 function idleStatus(){if(!wanted&&!checking){const connected=[...peers.values()].some(p=>p.ready);setStatus(issue||(active()?(nativeTxReady()||choices().length)?'Radio en vivo · canal disponible':connected?'Radio en vivo · selecciona destinatario':(peers.size||removing.size)?(role==='driver'&&nativeReady()?'Recepción activa · reconectando canal para hablar…':'Radio conectada · estableciendo canal de voz…'):role==='driver'?'Administración no conectada a la radio':'Radio conectada · esperando conductores':offlineStatus()));}}
 function validTopic(s){return typeof s==='string'&&/^ft-radio-live:[0-9a-f-]{36}:[0-9a-f-]{36}$/.test(s);}
 function receive(peer,p){
  if(!active()||!peer.ready||peers.get(peer.topic)!==peer||wanted||!soundOn||!ctx||ctx.state!=='running'||nativeReady())return;
  if(!p||typeof p.turn!=='string'||!/^[a-f0-9-]{36}$/.test(p.turn)||!Number.isSafeInteger(p.seq)||p.seq<0||p.seq>300||typeof p.data!=='string'||p.data.length!==4268)return;
  const now=Date.now(),priority=p.priority===true;
  if(rx&&now-rx.at<850&&(rx.topic!==peer.topic||rx.turn!==p.turn)){if(!priority||rx.priority)return;clearPlayback();}
  if(rx?.topic===peer.topic&&rx?.turn===p.turn&&p.seq<=rx.seq)return;
  let bytes;try{bytes=atob(p.data);}catch{return;}if(bytes.length!==FRAME*2)return;
  if(!rx||rx.topic!==peer.topic||rx.turn!==p.turn){clearPlayback();rx={topic:peer.topic,turn:p.turn,seq:-1,at:now,priority};}
  rx.seq=p.seq;rx.at=now;clearTimeout(rxTimer);rxTimer=setTimeout(()=>{rx=null;incoming.textContent='';},900);
  incoming.textContent=(priority?'🔴 Prioritario · ':'🔊 En vivo · ')+peer.label;
  const t=ctx.currentTime;if(playAt>t+.6)return;
  const b=ctx.createBuffer(1,FRAME,RATE),out=b.getChannelData(0);
  for(let i=0;i<FRAME;i++){let v=bytes.charCodeAt(i*2)|(bytes.charCodeAt(i*2+1)<<8);if(v&32768)v-=65536;out[i]=v/32768;}
  const node=ctx.createBufferSource();node.buffer=b;node.connect(ctx.destination);playing.add(node);node.onended=()=>{playing.delete(node);try{node.disconnect();}catch{}};
  const start=Math.max(t+.07,playAt);node.start(start);playAt=start+FRAME/RATE;
 }
 function syncPeers(list){
  const valid=new Map((list||[]).filter(p=>p&&validTopic(p.topic)&&typeof p.id==='string').map(p=>[p.topic,p]));
  for(const p of [...peers.values()])if(!valid.has(p.topic)||p.failed||(!p.ready&&Date.now()-p.joinAt>12000))dropPeer(p);
  for(const p of valid.values()){
   if(removing.has(p.topic))continue;
   if(peers.has(p.topic)){peers.get(p.topic).label=String(p.label||'Conductor');continue;}
   const entry={...p,label:String(p.label||'Conductor'),ready:false,failed:false,channel:null,joinAt:Date.now()};
   const ch=getClient().channel(p.topic,{config:{private:true,broadcast:{self:false,ack:false}}});
   entry.channel=ch;peers.set(p.topic,entry);
   ch.on('broadcast',{event:'ft_voice'},({payload})=>receive(entry,payload)).subscribe(state=>{
    if(peers.get(entry.topic)!==entry)return;
    entry.ready=state==='SUBSCRIBED';entry.failed=['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(state);
    if(!entry.ready&&wanted&&tx.includes(entry))stop('Canal interrumpido · micrófono cerrado.');
    updateTargets();refresh();idleStatus();
   });
  }
  if(wanted&&!nativeTx&&tx.some(p=>!p.ready||!peers.has(p.topic)))stop('Canal interrumpido · micrófono cerrado.');
  updateTargets();refresh();
 }
 async function rpc(op,key=token){if(!key||!getClient())return null;const r=await getClient().rpc('ft_radio_live_peers',{p_token:key,p_op:op});if(r.error)throw Error(r.error.message);return r.data;}
 async function close(){
  const old=token;token=null;diagLoaded=false;cancelProbe();rememberToken(null);try{native()?.radioStop?.();}catch{}authorized=false;lastPoll=0;stop('Radio desconectada');clearPlayback();
  for(const p of [...peers.values()])dropPeer(p);updateTargets();refresh();permissionVerified=false;issue='';
  if(old)try{await rpc('close',old);}catch{}
 }
 function suspendWeb(){
  authorized=false;lastPoll=0;stop('Radio reconectando…');clearPlayback();
  for(const p of [...peers.values()])dropPeer(p);updateTargets();refresh();
 }
 async function poll(){
  if(pollBusy||pageClosed)return;
  if(!hasSession()){if(token)await close();idleStatus();refresh();return;}
  if(!navigator.onLine){if(authorized||peers.size||wanted)suspendWeb();idleStatus();refresh();return;}pollBusy=true;
  try{
   if(!token){token=storedToken()||crypto.randomUUID();rememberToken(token);}const key=token,data=await rpc('poll',key);
   if(key!==token||!can())return;
   authorized=!!data?.active;lastPoll=authorized?Date.now():0;
   if(!authorized){if(!nativeTx||!canNative())stop('Radio reconectando · verificando jornada y sesión…');clearPlayback();for(const p of [...peers.values()])dropPeer(p);updateTargets();return;}
   if(!diagLoaded){diagLoaded=true;diagnostic('loaded');}syncPeers(data.peers);if(role==='driver'){try{native()?.radioConnect?.(key);if(nativeReady())sound.textContent='Sonido habilitado · radio de jornada';else if(nativeRunning())sound.textContent='Radio de jornada · conectando';}catch{}}idleStatus();
  }catch(e){authorized=false;lastPoll=0;if(!nativeTx||!canNative())stop('Radio sin conexión · reintentando');clearPlayback();for(const p of [...peers.values()])dropPeer(p);updateTargets();}
  finally{pollBusy=false;refresh();}
 }
 function cancelProbe(){++probeGeneration;clearTimeout(probeTimer);probeTimer=null;checking=false;refresh();}
 async function requestMicrophonePermission(){
  if(permissionVerified||checking||wanted||!can()||document.hidden)return;
  if(!navigator.mediaDevices?.getUserMedia){issue='Micrófono no disponible.';setStatus(issue);return;}
  checking=true;refresh();setStatus('Solicitando permiso de micrófono…');let input;const g=++probeGeneration;probeTimer=setTimeout(()=>{if(g===probeGeneration){cancelProbe();issue='La comprobación del micrófono tardó demasiado. Toca el botón para hablar.';setStatus(issue);diagnostic('permission_timeout');}},8000);
  try{input=await navigator.mediaDevices.getUserMedia({audio:true,video:false});if(g!==probeGeneration||!can())return;permissionVerified=true;issue='';setStatus('Micrófono habilitado. Toca para hablar en vivo.');}
  catch(e){if(g===probeGeneration&&can()){permissionVerified=false;issue=errText(e);setStatus(issue);}}
  finally{if(input)input.getTracks().forEach(t=>t.stop());if(g===probeGeneration)cancelProbe();}
 }
 function send(frame){
  if(!wanted||!talking||!active()||document.hidden){stop('Canal cerrado');return;}
  if(!tx.length||tx.some(p=>!p.ready||peers.get(p.topic)!==p)){stop('Canal desconectado');return;}
  let data='';for(let i=0;i<frame.length;i++){const v=frame[i];data+=String.fromCharCode(v&255,(v>>8)&255);}
  const payload={turn:turnId,seq:seq++,priority:urgent.checked,sender:role,data:btoa(data)};if(payload.seq===0)diagnostic('web_frame');
  for(const p of tx){
   try{void p.channel.send({type:'broadcast',event:'ft_voice',payload}).then(result=>{if(result!=='ok'&&wanted&&turnId===payload.turn)stop('Conexión de radio interrumpida');}).catch(()=>{if(wanted&&turnId===payload.turn)stop('Conexión de radio interrumpida');});}
   catch{stop('Conexión de radio interrumpida');return;}
  }
 }
 function nativeState(){
  if(!nativeTx||!wanted)return;
  if(!canNative()||document.hidden){diagnostic('native_channel');stop('Canal interrumpido · micrófono cerrado');return;}
  let state;try{state=native().radioTransmissionState();}catch{state='unavailable';}
  if(!talking&&Date.now()-nativeTxStarted<500&&state!=='talking')return;
  if(state==='talking'){
   if(!talking){diagnostic('native_talking');talking=true;mic.textContent='🔴 Al aire · toca para cerrar';mic.style.background='#a62829';mic.style.color='#fff';setStatus('Transmitiendo voz en directo');}
  }else if(state==='permission'){diagnostic('native_permission');issue='Permite el micrófono y toca nuevamente para hablar.';stop(issue);}
  else if(state==='unavailable'){diagnostic('native_unavailable');issue='Micrófono no disponible. Comprueba el permiso o cierra otras aplicaciones.';stop(issue);}
  else if(state==='channel'){diagnostic('native_channel');stop('Canal no disponible · vuelve a intentar');}
  else if(state==='idle'&&(talking||Date.now()-nativeTxStarted>4000)){diagnostic('native_idle');stop(talking?'Canal libre':'No se abrió el micrófono · vuelve a intentar');}
 }
 function startNative(){
  let state;try{state=native().radioStartTransmission(urgent.checked);}catch{state='unavailable';}
  if(state==='permission'){diagnostic('native_permission');issue='Autoriza el micrófono y toca nuevamente para hablar.';setStatus(issue);return;}
  if(state!=='opening'&&state!=='talking'){diagnostic('native_unavailable');setStatus('No se pudo abrir el micrófono · vuelve a intentar');return;}
  diagnostic('native_opening');nativeTx=true;nativeTxStarted=Date.now();wanted=true;talking=false;issue='';++run;clearPlayback();
  mic.textContent='🎙 Abriendo micrófono… · toca para cancelar';mic.setAttribute('aria-pressed','true');setStatus('Abriendo micrófono de Android…');refresh();
  timer=setTimeout(()=>stop('Canal libre · límite de seguridad alcanzado'),30000);
 }
 async function start(){
  if(wanted||checking||document.hidden)return;
  if(canNative()){startNative();return;}
  if(!active())return;
  tx=choices();if(!tx.length){setStatus('No hay destinatario conectado');return;}
  if(!navigator.mediaDevices?.getUserMedia){diagnostic('no_microphone');setStatus('Micrófono no disponible');return;}
  diagnostic('web_opening');wanted=true;nativeTalking(true);const g=++run;mic.textContent='🎙 Abriendo micrófono… · toca para cancelar';mic.setAttribute('aria-pressed','true');refresh();clearPlayback();
  try{
   // Ask for microphone directly on the button gesture before awaiting audio unlock.
   const inputPromise=navigator.mediaDevices.getUserMedia({audio:true,video:false});
   timer=setTimeout(()=>{if(g===run&&wanted&&!talking){diagnostic('permission_timeout');stop('El micrófono no respondió · toca nuevamente');}},10000);
   const audioPromise=unlock();audioPromise.catch(()=>{});
   const input=await inputPromise;
   try{await audioPromise;}catch(e){input.getTracks().forEach(t=>t.stop());throw e;}
   if(g!==run||!wanted||!active()||document.hidden){input.getTracks().forEach(t=>t.stop());if(g===run)stop('Canal cerrado');return;}
   stream=input;permissionVerified=true;issue='';turnId=crypto.randomUUID();seq=0;
   source=ctx.createMediaStreamSource(stream);processor=ctx.createScriptProcessor(2048,1,1);mute=ctx.createGain();mute.gain.value=0;
   const frame=new Int16Array(FRAME);let pos=0,phase=0,sum=0,count=0;
   processor.onaudioprocess=e=>{
    if(!talking||!wanted||g!==run)return;
    const samples=e.inputBuffer.getChannelData(0),rate=e.inputBuffer.sampleRate;
    for(let i=0;i<samples.length;i++){
     sum+=samples[i];count++;phase+=RATE;
     if(phase>=rate){phase-=rate;const v=Math.max(-1,Math.min(1,sum/count));frame[pos++]=Math.round(v*32767);sum=0;count=0;if(pos===FRAME){send(frame);pos=0;if(!wanted)return;}}
    }
   };
   source.connect(processor);processor.connect(mute);mute.connect(ctx.destination);
   clearTimeout(timer);diagnostic('web_talking');talking=true;mic.textContent='🔴 Al aire · toca para cerrar';mic.style.background='#a62829';mic.style.color='#fff';setStatus('Transmitiendo voz en directo');
   timer=setTimeout(()=>stop('Canal libre · límite de seguridad alcanzado'),30000);
  }catch(e){if(g!==run)return;diagnostic('web_error');permissionVerified=false;issue=errText(e);stop(issue);}
 }
 function toggleTalk(){
  if(wanted){stop();return;}
  diagnostic('press');
  if(checking){diagnostic('checking_cancelled');cancelProbe();}
  if(role==='driver'){
   if(!hasSession()){diagnostic('not_eligible');setStatus('Inicia tu jornada para hablar por FAST Radio');return;}
   if(!navigator.onLine){diagnostic('offline');setStatus('Sin Internet · vuelve a intentar');return;}
  }
  if(canNative()||active()&&choices().length){void start();return;}
  if(role==='driver'&&can()){diagnostic('reconnect');issue='';setStatus('Reconectando canal de transmisión…');void activateSound();for(const p of [...peers.values()])if(!p.ready)dropPeer(p);void poll();}
 }
 mic.onclick=toggleTalk;
 target.onchange=()=>{selectedTarget=target.value;refresh();idleStatus();};
 // Keep the session token across refresh, navigation and network interruptions.
 // Only end the lease when the user actually disconnects or loses authorization.
 addEventListener('pagehide',()=>{pageClosed=true;suspendWeb();});
 addEventListener('pageshow',()=>{pageClosed=false;void poll();});
 addEventListener('offline',()=>{suspendWeb();idleStatus();});
 addEventListener('online',()=>{void poll();});
 addEventListener('focus',()=>{if(!document.hidden)void poll();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){if(wanted)stop('Micrófono cerrado');if(checking)cancelProbe();}else void poll();});
 if(nativeTxSupported())setInterval(nativeState,250);
 setInterval(()=>{if(wanted&&!(nativeTx?canNative():active()))stop('Canal interrumpido');void poll();},2500);
 void poll();
 return {poll,close,toggleTalk,activateSound,requestMicrophonePermission,isTalking:()=>wanted,cancelRecording:()=>{if(wanted)stop('Micrófono cerrado');}};
};
})();
