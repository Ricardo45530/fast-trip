'use strict';
const passengerFlow=(()=>{
 const el=id=>document.getElementById(id);
 let stream=null,selfie='',photoConsent=null,preferences=null,preferencesUser=null,sessionStarted=0,expiryTimer=null,latestNotice=null,weather=null,weatherLoaded=0,weatherAudioUrl=null,weatherLoading=null,weatherSpeech=null,destinationPoint=null;
 let screenLightEnabled=true,capturing=false,preparingPhoto=false,submittingRegistration=false;
 const screenLight=document.createElement('div');screenLight.id='selfieScreenLight';screenLight.hidden=true;screenLight.setAttribute('aria-hidden','true');screenLight.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#fff;pointer-events:none';document.body.append(screenLight);
 const lightToggle=document.createElement('button');lightToggle.id='selfieLightToggle';lightToggle.type='button';lightToggle.className='outline';lightToggle.textContent='Luz para selfie: activada';lightToggle.setAttribute('aria-pressed','true');el('takePhoto').after(lightToggle);
 lightToggle.onclick=()=>{screenLightEnabled=!screenLightEnabled;lightToggle.setAttribute('aria-pressed',String(screenLightEnabled));lightToggle.textContent='Luz para selfie: '+(screenLightEnabled?'activada':'desactivada');};
 const playedAudio=new Audio();
 const storage={get(key,fallback=null){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}},set(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}};
 const phone=value=>{let n=String(value||'').replace(/[\s()+.-]/g,'');if(/^09\d{8}$/.test(n))n='593'+n.slice(1);if(!/^[1-9]\d{7,14}$/.test(n))throw new Error('Revisa los números. Usa 09xxxxxxxx para Ecuador o el código de país para otros destinos.');return n;};
 function registrationNotice(text,focusId){message('registrationMessage',text);const status=el('registrationMessage');status.scrollIntoView?.({block:'center',behavior:'smooth'});if(focusId)el(focusId)?.focus?.({preventScroll:true});}
 function stopCamera(){screenLight.hidden=true;if(stream)for(const track of stream.getTracks())track.stop();stream=null;el('selfieCamera').srcObject=null;el('selfieCamera').classList.add('hidden');}
 async function takePhoto(){
  if(capturing||submittingRegistration||preparingPhoto)return;
  if(stream){
   const video=el('selfieCamera');if(!video.videoWidth){message('selfieStatus','La cámara todavía se está preparando. Intenta capturar de nuevo.');return;}
   capturing=true;el('takePhoto').disabled=true;lightToggle.disabled=true;const captureStream=stream;
   try{
   if(screenLightEnabled){screenLight.hidden=false;message('selfieStatus','Iluminando el rostro…');await new Promise(resolve=>setTimeout(resolve,450));}
   if(stream!==captureStream||!video.videoWidth)return;
   const canvas=document.createElement('canvas'),scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
   let quality=.85;do{selfie=canvas.toDataURL('image/jpeg',quality);quality-=.1;}while(selfie.length>200000&&quality>.3);
   stopCamera();if(selfie.length>200000){selfie='';message('selfieStatus','La foto es demasiado grande. Vuelve a tomarla.');return;}
   photoConsent=null;el('selfiePreview').src=selfie;el('selfiePreview').classList.remove('hidden');el('approvePhoto').classList.remove('hidden');el('approvePhoto').disabled=false;el('approvePhoto').setAttribute('aria-pressed','false');el('approvePhoto').textContent='Aprobar esta foto para enviar';el('takePhoto').textContent='Volver a tomar foto';message('selfieStatus','Revisa la selfie. Todavía no se ha enviado.');return;
   }catch(e){selfie='';photoConsent=null;stopCamera();message('selfieStatus','No se pudo capturar la selfie. Vuelve a tomarla.');}
   finally{screenLight.hidden=true;capturing=false;el('takePhoto').disabled=false;lightToggle.disabled=false;}
   return;
  }
  if(!navigator.mediaDevices?.getUserMedia){message('selfieStatus','Esta versión no permite abrir la cámara. Actualiza la app o abre el registro en tu navegador.');el('cameraBrowserFallback').classList.remove('hidden');return;}
  el('takePhoto').disabled=true;message('selfieStatus','Solicitando acceso a la cámara frontal…');
  try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:720},height:{ideal:960}},audio:false});selfie='';photoConsent=null;el('selfiePreview').classList.add('hidden');el('approvePhoto').classList.add('hidden');el('selfieCamera').classList.remove('hidden');el('selfieCamera').srcObject=stream;await el('selfieCamera').play();el('takePhoto').textContent='Capturar selfie';message('selfieStatus','Mira a la cámara y pulsa «Capturar selfie».');}catch(e){stopCamera();message('selfieStatus','No se pudo abrir la cámara. Revisa el permiso o actualiza la app. También puedes abrir este registro en tu navegador.');el('cameraBrowserFallback').classList.remove('hidden');}finally{el('takePhoto').disabled=false;}
 }
 el('takePhoto').onclick=takePhoto;
 const photoFile=document.createElement('input');photoFile.type='file';photoFile.accept='image/*';photoFile.hidden=true;photoFile.id='registrationPhotoFile';
 const fileButton=document.createElement('button');fileButton.type='button';fileButton.className='outline';fileButton.textContent='Cargar archivo de foto';el('takePhoto').after(photoFile,fileButton);
 fileButton.onclick=()=>photoFile.click();
 photoFile.onchange=async()=>{const f=photoFile.files?.[0];if(!f||submittingRegistration)return;preparingPhoto=true;stopCamera();selfie='';photoConsent=null;el('approvePhoto').classList.add('hidden');try{if((f.type&&!/^image\//.test(f.type))||f.size>25*1024*1024)throw Error('Elige una foto de hasta 25 MB. Si el formato no es compatible, usa Tomar foto.');const url=URL.createObjectURL(f);try{const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas'),scale=Math.min(1,720/Math.max(img.width,img.height));canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);let quality=.85;do{selfie=canvas.toDataURL('image/jpeg',quality);quality-=.1;}while(selfie.length>200000&&quality>.2);}finally{URL.revokeObjectURL(url);}if(!/^data:image\/jpeg;base64,\/9j\//.test(selfie)||selfie.length>200000){selfie='';throw Error('No se pudo preparar la foto. Prueba otra imagen.');}el('selfiePreview').src=selfie;el('selfiePreview').classList.remove('hidden');const approve=el('approvePhoto');approve.classList.remove('hidden');approve.disabled=false;approve.textContent='Aprobar esta foto para enviar';approve.setAttribute('aria-pressed','false');message('selfieStatus','Revisa y aprueba tu foto.');}catch(e){message('selfieStatus',e.message);el('selfiePreview').classList.add('hidden');}finally{preparingPhoto=false;photoFile.value='';}};
 el('approvePhoto').onclick=()=>{if(!selfie)return;photoConsent=new Date().toISOString();el('approvePhoto').setAttribute('aria-pressed','true');el('approvePhoto').textContent='Foto aprobada para enviar ✓';el('approvePhoto').disabled=true;message('selfieStatus','Foto aprobada. Se adjuntará cuando envíes tu solicitud.');};
 const registrationKind=el('registrationKind');
 registrationKind.onchange=()=>{
  const teen=registrationKind.value==='adolescent';el('guardianRegistration').classList.toggle('hidden',!teen);
  for(const id of ['guardianName','guardianPhone','guardianRegistrationConsent'])el(id).required=teen;
 };
 async function submitRegistration(event){
  event.preventDefault();const form=event.currentTarget;if(submittingRegistration)return;if(!client)return registrationNotice('No se pudo conectar. Revisa tu conexión e intenta nuevamente.');
  if(preparingPhoto||capturing)return registrationNotice('Espera a que termine de prepararse la foto.');
  if(!selfie)return registrationNotice('Falta tu selfie. Pulsa Tomar foto o Cargar archivo de foto.','takePhoto');
  if(!photoConsent)return registrationNotice('Falta confirmar la selfie. Pulsa Aprobar esta foto para enviar.','approvePhoto');
  const consent=passengerExperience.termsReceipt();if(!consent.acceptedAt||consent.version!=='2026-11-11'){message('termsMessage','Acepta los términos vigentes para completar el registro.');screen('terms');return;}
  const btn=el('registrationSubmit');submittingRegistration=true;btn.disabled=true;message('registrationMessage','Enviando solicitud a Administración…');
  try{
   const f=new FormData(form),payload={};for(const k of ['full_name','national_id','phone','email','address'])payload[k]=String(f.get(k)||'').trim();
   if(payload.full_name.split(/\s+/).length<2)throw new Error('Escribe tus nombres y apellidos completos.');
   if(payload.national_id.length<6)throw new Error('Revisa el número de cédula: debe tener al menos 6 caracteres.');
   if(payload.address.length<8)throw new Error('Completa tu dirección exacta con al menos 8 caracteres.');
   payload.phone=phone(payload.phone);payload.registration_kind=el('registrationKind').value;
   if(payload.registration_kind==='adolescent'){
    payload.guardian_name=el('guardianName').value.trim();payload.guardian_phone=phone(el('guardianPhone').value);payload.guardian_relationship=el('guardianRelationship').value;
    if(payload.guardian_name.split(/\s+/).length<2||!el('guardianRegistrationConsent').checked)throw new Error('El representante debe completar sus datos y aceptar gestionar el registro.');
    if(payload.guardian_phone===payload.phone)throw new Error('Registra el WhatsApp del representante y el teléfono del adolescente por separado.');
    payload.guardian_registration_accepted_at=new Date().toISOString();
   }
   payload.email=payload.email.toLowerCase();payload.city='Guayaquil';payload.selfie_data_url=selfie;payload.terms_version=consent.version;payload.terms_accepted_at=consent.acceptedAt;payload.photo_approved_at=photoConsent;
   for(const [id,key] of [['idFrontDoc','id_front_document'],['idBackDoc','id_back_document']]){
    const file=el(id)?.files?.[0];if(!file)continue;
    const label=id==='idFrontDoc'?'Cédula anverso':'Cédula reverso';
    if(file.size===0)throw new Error(label+': el archivo está vacío.');
    if(file.type.startsWith('image/')&&file.size<=25*1024*1024){
      const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(img.width,img.height));canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));const g=canvas.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(img,0,0,canvas.width,canvas.height);let data='',quality=.9;do{data=canvas.toDataURL('image/jpeg',quality);quality-=.1;}while(data.length>1398200&&quality>.3);if(data.length>1398200||!data.startsWith('data:image/jpeg;base64,'))throw Error('Foto demasiado grande');payload[key]=data;}catch{throw Error(label+': no se pudo preparar la imagen. Usa una foto JPG clara o un PDF de hasta 1 MB.');}finally{URL.revokeObjectURL(url);}
    }else if(file.type==='application/pdf'&&file.size<=1048576){
      payload[key]=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('No se pudo leer '+label+'.'));reader.readAsDataURL(file);});
    }else throw new Error(label+': adjunta una imagen de hasta 25 MB o un PDF de hasta 1 MB.');
   }
   // Retry the same in-memory submission with the same key, rather than creating duplicates.
   const signature=JSON.stringify(payload);if(submitRegistration.signature!==signature){submitRegistration.key=crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(Number(c)^crypto.getRandomValues(new Uint8Array(1))[0]&15>>Number(c)/4).toString(16));submitRegistration.signature=signature;}payload.request_key=submitRegistration.key;
   const submissionClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{storageKey:'fasttrip.registration.anon',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
   const result=await submissionClient.from('passenger_registration_requests').insert(payload);
   if(result.error)throw result.error;
   form.reset();registrationKind.onchange();selfie='';photoConsent=null;stopCamera();el('selfiePreview').removeAttribute('src');el('selfiePreview').classList.add('hidden');el('approvePhoto').classList.add('hidden');el('takePhoto').textContent='Tomar foto';
   const receipt=document.getElementById('registrationReceipt');if(receipt)receipt.textContent='Solicitud recibida por Administración. Referencia: '+payload.request_key.slice(-8).toUpperCase();screen('registrationPending');
   submitRegistration.signature=null;submitRegistration.key=null;
  }catch(e){const detail=e.code==='23505'?'Ya existe una solicitud con esos datos o esta referencia. Consulta a Administración antes de repetirla.':e.code==='23514'?'Revisa los datos, los documentos y la fotografía.':e.code==='42501'?'El servidor rechazó la solicitud. Contacta a DARO.':e.message||errorText(e);registrationNotice('No se confirmó el envío: '+detail);}finally{submittingRegistration=false;btn.disabled=false;}
 }
 function contactPayload(prefix){const result={},numbers=[];for(let i=1;i<=3;i++){result['contact_'+i+'_name']=el(prefix+i+'Name').value.trim();const n=phone(el(prefix+i+'Phone').value);if(numbers.includes(n))throw new Error('Registra tres números de contacto diferentes.');numbers.push(n);result['contact_'+i+'_phone']=n;}return result;}
 function fillContacts(prefix){for(let i=1;i<=3;i++){el(prefix+i+'Name').value=preferences?.['contact_'+i+'_name']||'';el(prefix+i+'Phone').value=preferences?.['contact_'+i+'_phone']||'';}}
 async function savePreferences(values){if(!currentUser)throw new Error('Vuelve a iniciar sesión.');const r=await client.from('passenger_preferences').upsert({user_id:currentUser.id,...values},{onConflict:'user_id'});if(r.error)throw r.error;preferences={...preferences,...values,user_id:currentUser.id};}
 async function afterApprovedLogin({skipGuide=false}={}){
  if(preferencesUser!==currentUser.id){const r=await client.from('passenger_preferences').select('*').eq('user_id',currentUser.id).maybeSingle();if(r.error)throw r.error;preferences=r.data||{};preferencesUser=currentUser.id;sessionStarted=storage.get('fasttrip.session.'+currentUser.id,0)||Date.parse(currentUser.last_sign_in_at)||Date.now();}
  updateMuteLabel();
  if(!skipGuide&&!preferences.guide_accepted_at){fillContacts('guideContact');screen('guide');return false;}
  if(!skipGuide&&!preferences.welcome_seen_at){screen('daroWelcome');el('daroWelcomeVideo').muted=!!preferences.voice_muted;return false;}
  void loadWeather();return true;
 }
 el('guideForm').onsubmit=async event=>{event.preventDefault();const btn=el('guideSubmit');btn.disabled=true;try{if(!el('guideConsent').checked)throw new Error('Lee y acepta las indicaciones antes de continuar.');await savePreferences({...contactPayload('guideContact'),guide_accepted_at:new Date().toISOString()});screen('daroWelcome');el('daroWelcomeVideo').muted=!!preferences.voice_muted;}catch(e){message('guideMessage',e.message||errorText(e));}finally{btn.disabled=false;}};
 el('finishWelcome').onclick=async()=>{el('finishWelcome').disabled=true;try{await savePreferences({welcome_seen_at:new Date().toISOString()});el('daroWelcomeVideo').pause();if(await checkPassenger())await loadTrips();}catch(e){message('welcomeMessage',errorText(e));}finally{el('finishWelcome').disabled=false;}};
 el('editContacts').onclick=()=>{fillContacts('editContact');message('contactsMessage','');el('contactsDialog').showModal();};
 el('closeContacts').onclick=()=>el('contactsDialog').close();
 el('contactsForm').onsubmit=async event=>{event.preventDefault();const b=event.currentTarget.querySelector('button');b.disabled=true;try{await savePreferences(contactPayload('editContact'));el('contactsDialog').close();}catch(e){message('contactsMessage',e.message||errorText(e));}finally{b.disabled=false;}};
 async function share(trip){
  const root=el('shareContacts');root.replaceChildren();
  const shareResult=await client.rpc('create_trip_share_link',{p_trip_id:trip.id});
  if(shareResult.error||typeof shareResult.data!=='string')throw new Error('No se pudo crear el enlace de seguimiento. Intenta nuevamente.');
  const detail=tripDetails.get(trip.id);let text='Seguimiento en tiempo real: '+shareResult.data+'\n'+'Estoy viajando con FAST TRIP. Recogida: '+trip.origin_text+'. Destino: '+trip.destination_text+'. Estado al compartir: '+(STATUS[trip.status]||trip.status)+'. Referencia: '+trip.id+'.';
  if(detail)text+=' Conductor: '+(detail.driver_name||'Por confirmar')+'. Unidad: '+(detail.unit_number||'Por confirmar')+'. Placa: '+(detail.plate||'Por confirmar')+'.';text+=' Central DARO: 0963171259.';
  for(let i=1;i<=3;i++){const n=preferences?.['contact_'+i+'_phone'];if(!n)continue;const a=document.createElement('a');a.className='outline';a.textContent='Compartir con '+(preferences['contact_'+i+'_name']||'Contacto '+i);a.href='https://wa.me/'+n+'?text='+encodeURIComponent(text);a.target='_blank';a.rel='noopener noreferrer';root.append(a);}
  if(!root.children.length){const p=document.createElement('p');p.textContent='Registra tus contactos de confianza en Mi cuenta.';root.append(p);}el('shareDialog').showModal();
 }
 el('closeShare').onclick=()=>el('shareDialog').close();
 function updateMuteLabel(){el('toggleVoice').textContent=preferences?.voice_muted?'Activar voz':'Silenciar voz';el('toggleVoice').setAttribute('aria-pressed',String(!!preferences?.voice_muted));}
 el('toggleVoice').onclick=async()=>{const muted=!preferences?.voice_muted;playedAudio.pause();stopWeatherSpeech();el('daroWelcomeVideo').muted=muted;try{await savePreferences({voice_muted:muted});updateMuteLabel();}catch(e){message('weatherMessage','No se pudo guardar tu preferencia. Intenta nuevamente.');}};
 async function play(source,explicit=false){if(preferences?.voice_muted&&!explicit)return;stopWeatherSpeech();playedAudio.pause();playedAudio.src=source;try{await playedAudio.play();}catch{message('weatherMessage','Pulsa «Escuchar» para permitir el audio en este dispositivo.');}}
 function notice(text,audioFile,eventKey){latestNotice={text,audioFile,eventKey};message('tripNoticeText',text);el('tripNotice').classList.remove('hidden');if(eventKey&&window.FastTripPassenger?.announce){window.FastTripPassenger.announce(eventKey,text);return;}if(eventKey){window.FTTripVoice?.announce(eventKey,text,audioFile?'./media/'+audioFile:null);return;}if(audioFile)void play('./media/'+audioFile);}
 el('replayNotice').onclick=()=>{if(latestNotice)window.FTTripVoice?.replay(latestNotice.text,latestNotice.audioFile?'./media/'+latestNotice.audioFile:null);};
 function stopWeatherSpeech(){
  if(weatherSpeech){weatherSpeech=null;window.speechSynthesis.cancel();}
 }
 function prepareWeatherAudio(base64){
  if(weatherAudioUrl)URL.revokeObjectURL(weatherAudioUrl);
  weatherAudioUrl=null;
  if(!base64)return;
  try{
   const data=Uint8Array.from(atob(base64),character=>character.charCodeAt(0));
   weatherAudioUrl=URL.createObjectURL(new Blob([data],{type:'audio/mpeg'}));
  }catch{/* Use the device voice if the recording cannot be decoded. */}
 }
 function loadWeather(){
  if(!client||!currentUser||Date.now()-weatherLoaded<1800000)return;
  if(weatherLoading)return weatherLoading;
  const userId=currentUser.id;
  const request=Promise.resolve().then(async()=>{
   try{
    const result=await client.functions.invoke('daro-weather',{body:{}});
    if(currentUser?.id!==userId||weatherLoading!==request)return;
    if(result.error||!result.data?.text||!result.data?.generated_at)throw new Error('Sin pronóstico');
    weather=result.data;
    weatherLoaded=Date.now();
    prepareWeatherAudio(weather.audio_base64);
    message('weatherText',weather.text);
    message('weatherUpdated','Guayaquil · actualizado '+new Date(weather.generated_at).toLocaleString('es-EC',{timeZone:'America/Guayaquil',dateStyle:'short',timeStyle:'short'}));
    message('weatherMessage','');
   }catch{
    if(currentUser?.id!==userId||weatherLoading!==request)return;
    weather=null;
    prepareWeatherAudio(null);
    message('weatherText','El pronóstico no está disponible en este momento. Puedes continuar con tu viaje.');
    message('weatherUpdated','');
   }
  });
  weatherLoading=request;
  void request.finally(()=>{if(weatherLoading===request)weatherLoading=null;});
  return request;
 }
 function speakWeather(text){
  const synth=window.speechSynthesis,Utterance=window.SpeechSynthesisUtterance;
  if(!synth||!Utterance)return false;
  const speech=new Utterance(text);
  speech.lang='es-EC';
  speech.rate=.9;
  const voices=synth.getVoices();
  const voice=voices.find(item=>item.lang.toLowerCase()==='es-ec')||
    voices.find(item=>item.lang.toLowerCase().startsWith('es'));
  if(voice){speech.voice=voice;speech.lang=voice.lang;}
  speech.onend=()=>{if(weatherSpeech===speech)weatherSpeech=null;};
  speech.onerror=()=>{
   if(weatherSpeech!==speech)return;
   weatherSpeech=null;
   message('weatherMessage','No se pudo reproducir la voz. Puedes leer el pronóstico en pantalla.');
  };
  try{weatherSpeech=speech;synth.speak(speech);return true;}
  catch{weatherSpeech=null;return false;}
 }
 el('listenWeather').onclick=async()=>{
  if(!weather){
   message('weatherMessage','Buscando el pronóstico de Guayaquil…');
   await loadWeather();
   message('weatherMessage',weather?'Pronóstico listo. Pulsa «Escuchar a DARO».':'El pronóstico no está disponible en este momento.');
   return;
  }
  const button=el('listenWeather');
  const {text}=weather;
  button.disabled=true;
  playedAudio.pause();
  stopWeatherSpeech();
  message('weatherMessage','');
  try{
   if(weatherAudioUrl){
    playedAudio.src=weatherAudioUrl;
    try{await playedAudio.play();return;}catch{/* Try the device voice. */}
   }
   if(!speakWeather(text))message('weatherMessage','No se pudo reproducir la voz. Puedes leer el pronóstico en pantalla.');
  }finally{button.disabled=false;}
 };
 const tripDetails=new Map();
 async function decorateTrip(trip,card){
  if(!['accepted','in_progress'].includes(trip.status))return;
  try{
   if(!tripDetails.has(trip.id)){const r=await client.rpc('passenger_trip_details',{p_trip_id:trip.id});if(!r.error&&r.data)tripDetails.set(trip.id,r.data);}
   const info=tripDetails.get(trip.id);if(info){const p=document.createElement('p');p.className='fine';p.textContent='Conductor: '+(info.driver_name||'Por confirmar')+' · Unidad: '+(info.unit_number||'Por confirmar')+' · Placa: '+(info.plate||'Por confirmar');card.append(p);}
   if(trip.driver_id&&currentUser?.id===trip.passenger_id){
    const result=await client.from('ft_driver_brand_photos').select('image_data_url').eq('driver_id',trip.driver_id).maybeSingle();
    if(!card.isConnected||currentUser?.id!==trip.passenger_id)return;
    if(!result.error&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(result.data?.image_data_url||'')){
     const section=document.createElement('div');section.style.cssText='margin:12px 0';
     const title=document.createElement('strong');title.textContent='Tu conductor FAST TRIP';section.append(title);
     const img=document.createElement('img');img.src=result.data.image_data_url;img.alt='Retrato corporativo del conductor asignado';img.style.cssText='display:block;width:100%;max-width:260px;max-height:380px;object-fit:contain;border-radius:8px;margin:8px 0';section.append(img);
     const note=document.createElement('p');note.className='fine';note.textContent='Retrato corporativo con fondo y uniforme de presentación. Verifica los datos y la unidad antes de abordar.';section.append(note);
     card.append(section);
    }
   }
   if(trip.vehicle_id&&currentUser?.id===trip.passenger_id){
    const section=document.createElement('div');section.style.cssText='margin:12px 0';const title=document.createElement('strong');title.textContent='Tu unidad FAST TRIP';section.append(title);card.append(section);
    const result=await client.from('ft_vehicle_brand_photos').select('view_name,image_data_url').eq('vehicle_id',trip.vehicle_id);
    if(!card.isConnected||currentUser?.id!==trip.passenger_id)return;
    const photos=result.error?[]:(result.data||[]).filter(p=>/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.image_data_url||''));
    if(photos.length!==2||!window.FTVehiclePhotoCode?.assignedCode(info?.unit_number)){const note=document.createElement('p');note.className='fine';note.textContent='Fotografías corporativas no disponibles. Verifica la placa y consulta a DARO si lo necesitas.';section.append(note);}
    else {const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px';section.append(grid);
     for(const slot of ['front','rear']){const p=photos.find(x=>x.view_name===slot);if(!p)continue;const figure=document.createElement('figure');figure.style.cssText='margin:0;min-width:0';const img=document.createElement('img');img.alt=(slot==='front'?'Vista frontal de tu unidad':'Vista posterior de tu unidad')+' · '+info.unit_number;void window.FTVehiclePhotoCode.stamp(p.image_data_url,info.unit_number).then(src=>{if(card.isConnected&&currentUser?.id===trip.passenger_id)img.src=src;}).catch(()=>{img.alt='No se pudo mostrar la fotografía con el código QRZ.';});img.style.cssText='display:block;width:100%;object-fit:contain;border-radius:8px;background:#111';const expand=document.createElement('button');expand.type='button';expand.className='quiet';expand.textContent=slot==='front'?'Ampliar frontal':'Ampliar posterior';expand.onclick=()=>{const open=figure.style.gridColumn==='1 / -1';figure.style.gridColumn=open?'':'1 / -1';expand.textContent=open?(slot==='front'?'Ampliar frontal':'Ampliar posterior'):'Reducir foto';};figure.append(img,expand);grid.append(figure);}
    }
   }
   if(trip.status==='accepted'){const r=await client.rpc('passenger_boarding_pin',{p_trip_id:trip.id});if(!r.error&&r.data){const p=document.createElement('p');p.className='boarding-pin';p.textContent='PIN de abordaje: '+r.data;card.append(p);}}
  }catch{}
 }
 async function processTrips(list){
  if(!currentUser)return;
  const key='fasttrip.events.'+currentUser.id,seen=storage.get(key,{}),now=Date.now();
  for(const trip of list){
   if(trip.status==='cancelled'&&trip.driver_cancellation_reason&&!seen[trip.id+':driver-cancelled']){notice('Viaje cancelado. '+trip.driver_cancellation_reason+' Corrige la información antes de solicitar otro viaje.',null,trip.id+':cancelled');seen[trip.id+':driver-cancelled']=true;}
   if(['cancelled','rejected','no_driver'].includes(trip.status)&&now-Date.parse(trip.updated_at)<120000&&!seen[trip.id+':cancelled']&&!trip.driver_cancellation_reason){notice('Tu solicitud ha cambiado de estado. Consulta FAST TRIP.',null,trip.id+':cancelled');seen[trip.id+':cancelled']=true;}
   if(trip.status==='accepted'&&!seen[trip.id+':accepted']){notice('Tu viaje ha sido aceptado. Tu conductor FAST TRIP va en camino. Revisa la placa y tu PIN de abordaje.','daro-asignado.mp3',trip.id+':accepted');seen[trip.id+':accepted']=true;}
   if(trip.arrived_at&&trip.status==='accepted'&&!seen[trip.id+':arrived']){notice('Tu unidad FAST TRIP ha llegado. Verifica la unidad, usa el cinturón y entrega tu PIN para iniciar.','daro-llegada.mp3',trip.id+':arrived');seen[trip.id+':arrived']=true;}
   if(trip.status==='accepted'&&trip.arrived_at&&now-Date.parse(trip.arrived_at)>=240000&&now-Date.parse(trip.arrived_at)<300000&&!seen[trip.id+':wait-minute']){notice('Queda un minuto de los cinco minutos de espera gratuita. Después se aplicará la tarifa de espera.',null,trip.id+':wait-minute');seen[trip.id+':wait-minute']=true;}
   if(trip.status==='in_progress'&&!seen[trip.id+':started']){notice('Tu viaje ha comenzado. Mantén el cinturón abrochado y disfruta del camino.','daro-inicio.mp3',trip.id+':started');seen[trip.id+':started']=true;}
   const eta=Date.parse(trip.estimated_arrival_at);
   if(trip.status==='in_progress'&&now-Date.parse(trip.eta_updated_at)<90000&&Number.isFinite(eta)&&eta-now<=120000&&eta-now>=-120000&&!seen[trip.id+':belongings']){notice('Estamos cerca de tu destino. Revisa que lleves tu teléfono, documentos, equipaje y todas tus pertenencias.','daro-pertenencias.mp3',trip.id+':belongings');seen[trip.id+':belongings']=true;}
   if(trip.status==='completed'&&Date.parse(trip.completed_at)>=sessionStarted&&!seen[trip.id+':completed']){notice('Tu viaje ha finalizado. Revisa tus pertenencias. Gracias por viajar con FAST TRIP. Déjanos tu calificación.','daro-final.mp3',trip.id+':completed');seen[trip.id+':completed']=true;}
  }
  const keys=Object.keys(seen);if(keys.length>300)for(const k of keys.slice(0,keys.length-300))delete seen[k];storage.set(key,seen);
  if(expiryTimer)clearTimeout(expiryTimer);expiryTimer=null;
  if(list.some(t=>ACTIVE.includes(t.status)))return false;
  const completed=list.filter(t=>t.status==='completed'&&Date.parse(t.completed_at)>=sessionStarted).map(t=>Date.parse(t.completed_at));if(!completed.length)return false;
  const deadline=Math.max(...completed)+15*60000;
  if(now>=deadline){await expireSession();return true;}
  expiryTimer=setTimeout(()=>{if(currentUser)void loadTrips();},Math.min(deadline-now+250,2147483647));return false;
 }
 async function expireSession(){if(!client||!currentUser)return;playedAudio.pause();const r=await client.auth.signOut({scope:'local'});if(r.error){message('syncStatus','No se pudo cerrar la sesión. Se volverá a intentar.');return;}reset();currentUser=null;profile=null;stopPolling();screen('access');message('accessMessage','Tu sesión se cerró 15 minutos después de finalizar el viaje. Ingresa para solicitar otro.');}
 function loggedIn(user){sessionStarted=Date.now();storage.set('fasttrip.session.'+user.id,sessionStarted);preferences=null;preferencesUser=null;}
 function reset(){stopCamera();pickup=null;clearPickupSearch();originInput.value='';clearDestination();destinationInput.value='';if(expiryTimer)clearTimeout(expiryTimer);expiryTimer=null;preferences=null;preferencesUser=null;sessionStarted=0;playedAudio.pause();tripDetails.clear();weather=null;weatherLoaded=0;weatherLoading=null;stopWeatherSpeech();prepareWeatherAudio(null);el('daroWelcomeVideo').pause();el('tripNotice').classList.add('hidden');}
 const destinationInput=el('destination'),destinationResults=el('destinationResults');
 let destinationMap=null,destinationMarker=null,destinationSearch=null,googleDestinationMap=null,googleDestinationMarker=null;
 const destinationText=()=>destinationInput.value.trim();
 function showDestinationMap(){
  if(!window.L)return false;
  el('destinationMap').classList.remove('hidden');
  if(!destinationMap){
   destinationMap=window.L.map('destinationMap').setView(pickup?[pickup.lat,pickup.lng]:[-2.1962,-79.8862],13);
   window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19}).addTo(destinationMap);
   destinationMap.on('click',({latlng})=>setDestination(latlng,destinationText(),'Destino ajustado en el mapa.'));
  }
  setTimeout(()=>destinationMap.invalidateSize(),0);
  return true;
 }
 const mapTarget=el('destinationMap');
 el('osmAttribution').classList.toggle('hidden',tripMaps.googleMapConfigured);
 el('googleAttribution').classList.toggle('hidden',!tripMaps.googleMapConfigured);
 async function showGoogleDestination(point, text){
  const maps=await tripMaps.loadGoogleMaps();
  if(destinationText()!==text||mapTarget.classList.contains('hidden'))return;
  const center=point||{lat:-2.1962,lng:-79.8862};
  if(!googleDestinationMap){
   googleDestinationMap=new maps.Map(mapTarget,{center,zoom:point?16:13,streetViewControl:false,mapTypeControl:false});
   googleDestinationMap.addListener('click',event=>{
    if(event.latLng&&destinationText().length>=3)setDestination(event.latLng.toJSON(),destinationText(),'Destino ajustado en el mapa.','google');
   });
  }
  if(point){
   googleDestinationMap.setCenter(center);
   googleDestinationMap.setZoom(16);
   if(googleDestinationMarker)googleDestinationMarker.setPosition(center);
   else googleDestinationMarker=new maps.Marker({map:googleDestinationMap,position:center});
   googleDestinationMarker.setMap(googleDestinationMap);
  }
 }
 function displayGoogleMap(point,text){
  mapTarget.classList.remove('hidden');
  showGoogleDestination(point,text).catch(()=>{
   if(destinationText()===text){
    mapTarget.classList.add('hidden');
    if(!point)message('destinationLookupStatus','No se pudo cargar Google Maps. Revisa tu conexión.');
   }
  });
 }
 function setDestination({lat,lng},text,status,provider='osm'){
  destinationPoint={lat,lng,text,provider};
  destinationSearch=null;
  destinationResults.replaceChildren();
  el('adjustDestination').classList.remove('hidden');
  message('destinationLookupStatus',status);
  if(tripMaps.googleMapConfigured){
   displayGoogleMap(destinationPoint,text);
  }else if(showDestinationMap()){
   destinationMap.setView([lat,lng],16);
   if(destinationMarker)destinationMarker.setLatLng([lat,lng]);
   else destinationMarker=window.L.marker([lat,lng]).addTo(destinationMap);
  }
  return destinationPoint;
 }
 el('adjustDestination').onclick=()=>{
  const text=destinationText();
  if(text.length<3)return;
  if(tripMaps.googleMapConfigured){
   displayGoogleMap(tripDestination(),text);
   message('destinationLookupStatus','Toca el mapa para ajustar el punto del destino.');
  }else if(showDestinationMap())message('destinationLookupStatus','Toca el mapa para ajustar el punto del destino.');
  else message('destinationLookupStatus','No se pudo cargar el mapa. Revisa tu conexión.');
 };
 const normalizePlace=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 function addAttribution(target,places,provider){
  if(provider!=='google')return;
  const names=places.flatMap(place=>(place.attributions||[]).map(attribution=>attribution.provider)).filter(Boolean);
  const label=document.createElement('p');
  label.className='fine';
  label.textContent=['Google Maps',...new Set(names)].join(' · ');
  label.setAttribute('translate','no');
  target.append(label);
 }
 const nativeGeoPending=new Map();
 window.ftNativeGeocodeResult=(id,results)=>{const pending=nativeGeoPending.get(id);if(!pending)return;nativeGeoPending.delete(id);clearTimeout(pending.timer);pending.resolve(Array.isArray(results)?results:[]);};
 function nativeGeocode(query,point=null){
  const bridge=window.FastTripPassenger;
  if(!bridge||(point?typeof bridge.reverseGeocode!=='function':typeof bridge.searchGeocode!=='function'))return Promise.resolve([]);
  return new Promise(resolve=>{
   const id=crypto.randomUUID();
   const timer=setTimeout(()=>{nativeGeoPending.delete(id);resolve([]);},8500);
   nativeGeoPending.set(id,{resolve,timer});
   try{if(point)bridge.reverseGeocode(id,point.lat,point.lng);else bridge.searchGeocode(id,query);}catch{clearTimeout(timer);nativeGeoPending.delete(id);resolve([]);}
  });
 }
 async function resolveGPSAddress(point){
  const native=nativeGeocode('',point).then(results=>typeof results[0]?.label==='string'?results[0].label.trim():'').catch(()=>'');
  const server=(async()=>{
   try{
    const {data,error}=await client.functions.invoke('passenger-routing',{body:{action:'reverse_pickup',lat:point.lat,lng:point.lng}});
    return !error&&typeof data?.label==='string'?data.label.trim():'';
   }catch{return '';}
  })();
  // La primera dirección válida gana; un servicio vacío no cancela al otro.
  return new Promise(resolve=>{
   let remaining=2,settled=false;
   const timer=setTimeout(()=>{settled=true;resolve('');},10000);
   for(const task of [native,server])task.then(label=>{
    if(settled)return;
    if(label||--remaining===0){settled=true;clearTimeout(timer);resolve(label.slice(0,250));}
   },()=>{if(!settled&&--remaining===0){settled=true;clearTimeout(timer);resolve('');}});
  });
 }
 async function searchPlaces(text, field){
  const native=await nativeGeocode(text);
  if(native.length)return {provider:'android',results:native.filter(place=>tripMaps.coordinates(place.lat,place.lng)&&typeof place.label==='string')};
  const {data,error}=await client.functions.invoke('passenger-routing',{body:{action:'search_destination',query:text,field,google_maps:tripMaps.googleMapConfigured}});
  if(error||!Array.isArray(data?.results))throw new Error('Búsqueda no disponible');
  return {provider:data.provider,results:data.results.filter(place=>tripMaps.coordinates(place.lat,place.lng)&&typeof place.label==='string')};
 }
 function exactPlace(text,results){
  const query=normalizePlace(text);
  const exact=results.filter(place=>[place.name,place.street].some(name=>{
   if(typeof name!=='string'||!name)return false;
   const prefix=normalizePlace(name);
   return prefix&&(query===prefix||(query.startsWith(prefix+' ')&&normalizePlace(place.label).includes(query.slice(prefix.length+1))));
  }));
  const first=exact[0];
  return first&&exact.every(place=>Math.hypot(place.lat-first.lat,place.lng-first.lng)<.001)?first:null;
 }
 function renderPlaceOptions(target,places,provider,select){
  for(const place of places){
   const button=document.createElement('button');
   button.type='button';button.className='outline';button.textContent=place.label;
   button.onclick=()=>select(place);
   target.append(button);
  }
  addAttribution(target,places,provider);
 }
 let pickupSearch=null,pickupPlace=null,pickupMap=null,pickupPin=null,pickupAccuracy=null;
 const originInput=el('origin'),pickupResults=el('pickupResults');
 function showPickupGPS(point){
  const root=el('pickupMap');if(!root||!window.L)return;
  root.classList.remove('hidden');
  if(!pickupMap){pickupMap=window.L.map(root).setView([point.lat,point.lng],17);window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19}).addTo(pickupMap);}
  if(pickupPin)pickupPin.setLatLng([point.lat,point.lng]);else pickupPin=window.L.marker([point.lat,point.lng]).addTo(pickupMap);
  if(pickupAccuracy){pickupMap.removeLayer(pickupAccuracy);pickupAccuracy=null;}
  if(Number.isFinite(point.accuracy)&&point.accuracy>0)pickupAccuracy=window.L.circle([point.lat,point.lng],{radius:point.accuracy,color:'#e6be5d',fillOpacity:.13}).addTo(pickupMap);
  setTimeout(()=>{pickupMap.invalidateSize();pickupMap.setView([point.lat,point.lng],17);},0);
 }
 function clearPickupSearch(){
  pickupSearch=null;pickupPlace=null;pickupResults.replaceChildren();
  if(!pickup){message('locationStatus','');el('pickupMap')?.classList.add('hidden');}
 }
 function findPickup(){
  const text=originInput.value.trim();
  if(pickup||!client||!currentUser||text.length<3)return Promise.resolve(pickup);
  if(pickupPlace?.text===text)return Promise.resolve(pickupPlace);
  if(pickupSearch?.text===text)return pickupSearch.promise;
  const search={text,promise:null};
  pickupSearch=search;
  const select=(place,provider)=>{
   pickupPlace={lat:place.lat,lng:place.lng,text,provider,label:place.label};
   pickupSearch=null;pickupResults.replaceChildren();addAttribution(pickupResults,[place],provider);
   message('locationStatus',place.label);
   return pickupPlace;
  };
  message('locationStatus','Buscando la recogida…');
  search.promise=(async()=>{
   try{
    const {results,provider}=await searchPlaces(text,'pickup');
    if(pickupSearch!==search||originInput.value.trim()!==text||pickup)return pickup;
    const match=provider==='android'?null:exactPlace(text,results);
    if(match)return select(match,provider);
    renderPlaceOptions(pickupResults,results,provider,place=>select(place,provider));
    message('locationStatus',results.length?'Elige el lugar de recogida.':'No encontramos la recogida. Añade el sector o usa tu ubicación actual.');
    return null;
   }catch{
    if(pickupSearch===search){pickupSearch=null;message('locationStatus','No se pudo buscar la recogida. Intenta de nuevo o usa tu ubicación actual.');}
    return null;
   }
  })();
  return search.promise;
 }
 originInput.addEventListener('input',clearPickupSearch);
 originInput.addEventListener('change',()=>{void findPickup();});
 function findDestination(){
  const text=destinationText();
  if(!client||!currentUser||text.length<3)return Promise.resolve(null);
  if(tripDestination())return Promise.resolve(destinationPoint);
  if(destinationSearch?.text===text)return destinationSearch.promise;
  const search={text,promise:null};
  destinationSearch=search;
  message('destinationLookupStatus','Buscando el destino…');
  search.promise=(async()=>{
   try{
    const {results,provider}=await searchPlaces(text,'destination');
    if(destinationSearch!==search||destinationText()!==text)return null;
    const match=provider==='android'?null:exactPlace(text,results);
    const select=place=>{
     const point=setDestination(place,text,place.label,provider);point.label=place.label;
     addAttribution(destinationResults,[place],provider);
     return point;
    };
    if(match)return select(match);
    el('adjustDestination').classList.remove('hidden');
    if(!results.length){
     if(!tripMaps.googleMapConfigured)showDestinationMap();
     message('destinationLookupStatus','No encontramos esa dirección. Toca el mapa para elegir el destino exacto o añade el sector.');
    }else{
     message('destinationLookupStatus',results.length===1?'¿Es este tu destino?':'Elige la dirección que corresponde a tu destino.');
     renderPlaceOptions(destinationResults,results,provider,select);
    }
    return null;
   }catch{
    if(destinationSearch!==search||destinationText()!==text)return null;
    destinationSearch=null;
    el('adjustDestination').classList.remove('hidden');
    if(!tripMaps.googleMapConfigured)showDestinationMap();
    message('destinationLookupStatus','El buscador no responde. Toca el mapa para elegir el destino exacto; tu ubicación GPS de recogida se conserva.');
    return null;
   }
  })();
  return search.promise;
 }
 destinationInput.addEventListener('input',clearDestination);
 destinationInput.addEventListener('change',()=>{void findDestination();});
 let lastEtaCheck=0;
 async function refreshEta(list){const trip=list.find(t=>t.status==='in_progress');if(!trip||Date.now()-lastEtaCheck<60000)return;lastEtaCheck=Date.now();try{const r=await client.functions.invoke('passenger-routing',{body:{action:'eta',trip_id:trip.id,google_maps:tripMaps.googleMapConfigured}});if(!r.error){trip.estimated_arrival_at=r.data?.estimated_arrival_at||null;if(r.data?.eta_updated_at)trip.eta_updated_at=r.data.eta_updated_at;}}catch{}}
 function tripDestination(){return destinationPoint?.text===destinationText()?destinationPoint:null;}
 function clearDestination(){
  destinationPoint=null;destinationSearch=null;destinationResults.replaceChildren();
  el('adjustDestination').classList.add('hidden');el('destinationMap').classList.add('hidden');
  if(destinationMarker){destinationMap.removeLayer(destinationMarker);destinationMarker=null;}
  if(googleDestinationMarker)googleDestinationMarker.setMap(null);
  message('destinationLookupStatus','');
 }
 return {showPickupGPS,resolveGPSAddress,refreshEta,findDestination,clearDestination,findPickup,clearPickupSearch,submitRegistration,afterApprovedLogin,share,decorateTrip,processTrips,loggedIn,reset,stopCamera,loadWeather,phone};
})();

