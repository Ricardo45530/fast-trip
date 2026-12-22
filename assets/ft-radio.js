/* FAST TRIP Radio: tocar para hablar; mensajes breves privados, no grabación continua. */
(() => {
'use strict';
window.FTRadio = function mount({root,role,getClient,eligible}) {
 if(!root) return;
 const el=(tag,txt)=>{const node=document.createElement(tag);if(txt)node.textContent=txt;return node;};
 root.innerHTML='<h3>🎙 FAST TRIP Radio</h3><p data-radio-status role="status">Radio desconectada</p><div data-radio-target></div><label style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-radio-urgent style="width:20px;margin:0"> Comunicación prioritaria</label><button type="button" data-radio-mic style="touch-action:manipulation;user-select:none;min-height:64px;background:#e6be5d;color:#111;font-weight:bold" disabled>🎙 Toca para hablar</button><button type="button" class="secondary" data-radio-sound>Activar sonido de radio</button><p data-radio-incoming aria-live="polite"></p><audio data-radio-audio controls hidden preload="none" style="width:100%"></audio><p class="note">Toca para hablar y vuelve a tocar para enviar. Envío automático a los 8 segundos. Usa la radio únicamente con el vehículo detenido o manos libres compatibles. No sustituye el botón de emergencia.</p>';
 const q=s=>root.querySelector('[data-radio-'+s+']'), status=q('status'), mic=q('mic'), audio=q('audio'), urgent=q('urgent'), sound=q('sound'), incoming=q('incoming');
 const target=el('select');target.setAttribute('aria-label','Destinatario de radio');root.querySelector('[data-radio-target]').append(target);
 if(role==='driver'){target.hidden=true;root.querySelector('[data-radio-target]').append(el('p','Canal: Administración'));}
 let token=null, busy=false, authorized=false, central=false, stream=null, recorder=null, held=false, generation=0, sending=false, timeout=null, recordingStart=0, destination=null, priority=false, seen=new Set(), queue=[], lastURL=null, soundOn=false, pageClosed=false, current=null, beepContext=null, checkingMic=false, micVerified=false, permissionRun=0, microphoneIssue='';
 const can=()=>!pageClosed&&navigator.onLine&&eligible()&&!!getClient();
 function setStatus(text){status.textContent=text;}
 function refreshButton(){mic.disabled=!authorized||!can()||sending||checkingMic||(!held&&(role==='admin'?!target.value:!central));}
 function microphoneError(err){
  if(['NotAllowedError','PermissionDeniedError','SecurityError'].includes(err?.name))return 'Permiso de micrófono denegado. Actívalo en Ajustes → Aplicaciones → FAST TRIP → Permisos → Micrófono.';
  if(['NotReadableError','TrackStartError','AbortError'].includes(err?.name))return 'Micrófono ocupado o no disponible. Cierra otras aplicaciones que lo utilicen y comprueba el acceso al micrófono en Ajustes.';
  if(['NotFoundError','DevicesNotFoundError'].includes(err?.name))return 'No se detecta ningún micrófono en el dispositivo.';
  return 'No se pudo acceder al micrófono. Revisa los permisos y vuelve a intentar.';
 }
 function openMicrophone(){return navigator.mediaDevices.getUserMedia({audio:true,video:false});}
 async function requestMicrophonePermission(){
  if(micVerified||checkingMic||held||sending||!can()||document.hidden)return;
  if(!navigator.mediaDevices?.getUserMedia){microphoneIssue='Este dispositivo no permite acceder al micrófono.';setStatus(microphoneIssue);return;}
  checkingMic=true;refreshButton();setStatus('Solicitando permiso de micrófono…');
  const run=++permissionRun;let input;
  try{
   input=await openMicrophone();
   if(run!==permissionRun||!can())return;
   if(!input.getAudioTracks().some(track=>track.readyState==='live'))throw new Error('No audio track');
   micVerified=true;microphoneIssue='';setStatus('Micrófono habilitado. Toca para hablar.');
  }catch(err){
   if(run===permissionRun&&can()){micVerified=false;microphoneIssue=microphoneError(err);setStatus(microphoneIssue);}
  }finally{
   if(input)input.getTracks().forEach(track=>track.stop());
   checkingMic=false;refreshButton();
  }
 }
 async function rpc(op,extra={},key=token){if(!key||!getClient())return null;const x=await getClient().rpc('ft_radio_action',{p_token:key,p_op:op,...extra});if(x.error)throw Error(x.error.message);return x.data;}
 function releaseStream(){if(stream){for(const track of stream.getTracks())track.stop();stream=null;}}
 function stopRecording(cancel=false){
  const active=held||recorder;held=false;clearTimeout(timeout);
  if(cancel){generation++;sending=false;}
  if(recorder&&recorder.state!=='inactive'){if(!cancel)sending=true;try{recorder.stop();}catch{sending=false;}}
  releaseStream(); recorder=null;refreshButton();
  if(active){mic.textContent='🎙 Toca para hablar';mic.setAttribute('aria-pressed','false');if(cancel)setStatus('Grabación cancelada · no se envió audio.');}
 }
 function resetAudio(){audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true;if(lastURL)URL.revokeObjectURL(lastURL);lastURL=null;current=null;queue=[];incoming.textContent='';}
 async function close(){const old=token;token=null;authorized=false;central=false;permissionRun++;micVerified=false;microphoneIssue='';stopRecording(true);resetAudio();seen.clear();refreshButton();setStatus('Radio desconectada');if(old)try{await rpc('close',{},old);}catch{}}
 function playNext(){if(current||!queue.length||!authorized||!can())return;current=queue.shift();if(Date.now()-Date.parse(current.created_at)>45000){current=null;playNext();return;}try{
  const raw=atob(current.audio),bytes=Uint8Array.from(raw,x=>x.charCodeAt(0));if(lastURL)URL.revokeObjectURL(lastURL);
  lastURL=URL.createObjectURL(new Blob([bytes],{type:current.mime}));audio.src=lastURL;audio.hidden=false;
  incoming.textContent=(current.urgent?'🔴 Prioritario · ':'🔊 ')+current.sender_label;
  if(soundOn&&beepContext?.state==='running'){try{const tone=beepContext.createOscillator(),gain=beepContext.createGain();tone.frequency.value=current.urgent?880:520;gain.gain.value=0.04;tone.connect(gain);gain.connect(beepContext.destination);tone.start();tone.stop(beepContext.currentTime+0.15);}catch{}} 
  if(soundOn)audio.play().catch(()=>{incoming.textContent+=' · Toca reproducir para escuchar';});
 }catch{current=null;playNext();}}
 audio.onended=()=>{current=null;audio.hidden=true;playNext();};
 audio.onerror=()=>{current=null;audio.hidden=true;incoming.textContent='No se pudo reproducir el audio';playNext();};
 sound.onclick=()=>{soundOn=true;try{const Context=window.AudioContext||window.webkitAudioContext;if(Context){beepContext=beepContext||new Context();void beepContext.resume().catch(()=>{});}}catch{}sound.textContent='Sonido habilitado';if(current)audio.play().catch(()=>{incoming.textContent='Toca reproducir para escuchar';});else playNext();};
 function updateTargets(drivers){if(role!=='admin')return;const prev=target.value;target.replaceChildren();const blank=el('option','Selecciona destinatario');blank.value='';target.append(blank);if(drivers.length){const all=el('option','Toda la flota conectada ('+drivers.length+')');all.value='all';target.append(all);}
  for(const d of drivers){const o=el('option',d.label||'Conductor');o.value=d.id;target.append(o);}
  if([...target.options].some(o=>o.value===prev))target.value=prev;
 }
 target.onchange=()=>{if(!held)refreshButton();};
 async function poll(){
  if(busy)return;if(!can()){if(token)await close();return;}busy=true;
  try{if(!token)token=crypto.randomUUID();const key=token;const data=await rpc('poll',{p_seen:[...seen].slice(-150)},key);
   if(key!==token||!can())return;
   if(!data?.active){authorized=false;stopRecording(true);resetAudio();setStatus('Radio no habilitada · verifica jornada o sesión');return;}
   authorized=true;central=!!data.central;updateTargets(data.drivers||[]);if(!held&&!sending&&!checkingMic)setStatus(microphoneIssue|| (role==='admin'?'Radio activa · '+(data.drivers||[]).length+' conductores conectados':central?'Radio activa · Administración conectada':'Radio activa · esperando Administración'));
   const fresh=(data.incoming||[]).filter(x=>!seen.has(x.id));for(const v of fresh){seen.add(v.id);queue.push(v);}while(seen.size>150)seen.delete(seen.values().next().value);queue.sort((a,b)=>Number(b.urgent)-Number(a.urgent)||Date.parse(a.created_at)-Date.parse(b.created_at));playNext();
  }catch(e){authorized=false;stopRecording(true);resetAudio();setStatus('Radio sin conexión · reintentando');}finally{busy=false;refreshButton();}
 }
 function toBase64(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob);});}
 async function start(e){
  if(held||sending||checkingMic||!authorized||!can()||document.hidden)return;
  if(role==='admin'&&!target.value){setStatus('Selecciona un conductor o toda la flota');return;}
  if(role==='driver'&&!central){setStatus('Administración no está conectada');return;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setStatus('Este dispositivo no permite grabar audio desde la radio');return;}
  e.preventDefault();held=true;destination=target.value;priority=urgent.checked;const run=++generation;const key=token;mic.textContent='🎙 Preparando micrófono… · toca para cancelar';mic.setAttribute('aria-pressed','true');setStatus('Solicitando permiso de micrófono…');
  try{const input=await openMicrophone();if(!held||generation!==run||!can()||key!==token){input.getTracks().forEach(t=>t.stop());return;}
   stream=input;micVerified=true;microphoneIssue='';const formats=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'];const mime=formats.find(x=>MediaRecorder.isTypeSupported(x));if(!mime)throw Error('Formato de audio no compatible');
   const rec=new MediaRecorder(stream,{mimeType:mime,audioBitsPerSecond:24000});recorder=rec;const chunks=[];const dest=destination,flag=priority;recordingStart=Date.now();
   rec.ondataavailable=x=>{if(x.data.size)chunks.push(x.data);};
   rec.onstop=async()=>{if(run!==generation||key!==token||!can()||!authorized){sending=false;refreshButton();return;}if(Date.now()-recordingStart<180){sending=false;setStatus('Audio demasiado breve. Toca para hablar e inténtalo otra vez.');refreshButton();return;}
    sending=true;refreshButton();setStatus('Enviando comunicación…');
    try{const blob=new Blob(chunks,{type:rec.mimeType||mime});if(blob.size>250000||!blob.size)throw Error('Audio demasiado grande o vacío');const data=await toBase64(blob);if(run!==generation||key!==token||!can())return;
     const result=await rpc('send',{p_target:dest||null,p_audio:data,p_mime:rec.mimeType||mime,p_urgent:flag},key);if(key!==token||!can())return;
     setStatus(result?.sent?'Comunicación enviada · '+result.count+' destino(s)':result?.message||'No se autorizó la transmisión');
    }catch(err){if(key===token)setStatus('No se envió: '+err.message);}finally{sending=false;refreshButton();}
   };
   rec.onerror=()=>{stopRecording(true);setStatus('Error del micrófono');};
   rec.start();mic.textContent='🔴 Grabando · toca para enviar';setStatus('Grabando audio · máximo 8 segundos');timeout=setTimeout(()=>stopRecording(false),8000);
  }catch(err){if(run!==generation||key!==token)return;stopRecording(true);micVerified=false;microphoneIssue=microphoneError(err);setStatus(microphoneIssue);refreshButton();}
 }
 mic.setAttribute('aria-pressed','false');
 mic.onclick=e=>{if(held){e.preventDefault();stopRecording(!recorder);}else if(!sending&&!checkingMic)void start(e);};
 mic.onkeydown=e=>{if(e.repeat&&(e.key===' '||e.key==='Enter'))e.preventDefault();};
 addEventListener('pagehide',()=>{pageClosed=true;void close();});addEventListener('pageshow',()=>{pageClosed=false;void poll();});addEventListener('offline',()=>{void close();});addEventListener('online',()=>{void poll();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopRecording(true);else void poll();});
 setInterval(poll,2500);void poll();
 return {poll,close,requestMicrophonePermission,cancelRecording:()=>stopRecording(true)};
};
})();