'use strict';
const SUPABASE_URL='https://ftiuzwwshcocvkvtdngm.supabase.co';
const SUPABASE_KEY='sb_publishable_JNcWc4KR76hOSqe9mvs9Tw_Vu4XOicE';
const REDIRECT_URL='https://ricardo45530.github.io/fast-trip/pasajeros/';
const $=id=>document.getElementById(id);
const message=(id,text)=>$(id).textContent=text;
const ACTIVE=['pending','offered','accepted','in_progress'];
const STATUS={pending:'Buscando conductor',offered:'Esperando confirmación',accepted:'Conductor asignado',in_progress:'En camino a tu destino',completed:'Viaje completado',cancelled:'Viaje cancelado',rejected:'Solicitud rechazada',no_driver:'Sin conductor disponible'};
const MONEY=new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'});
let teenRequests=[];
let journeyKey='';
let submittingTrip=false;
let client,currentUser=null,profile=null,recovering=false,trips=[],cancelRequests=[],loading=false,poll=null,pickup=null,action=null,lastRender='',activeScreen='welcome';
function screen(id){document.body.classList.toggle('ft-passenger-operational',id==='tripPanel');if(id!=='registration')passengerFlow.stopCamera();if(id==='registration'&&!passengerExperience.hasAcceptedTerms())id='terms';activeScreen=id;for(const name of ['welcome','terms','access','activate','registration','registrationPending','guide','daroWelcome','reset','tripPanel','playTest'])$(name)?.classList.toggle('hidden',name!==id);window.scrollTo(0,0);}
function tab(id){document.querySelectorAll('.tab-content').forEach(x=>x.classList.toggle('hidden',x.id!==id));document.querySelectorAll('[data-tab]').forEach(x=>{if(x.dataset.tab===id)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});if(id==='history')for(const view of tripTracking.values())updateTripTracking(view);}
function whatsapp(text){return 'https://wa.me/593963171259?text='+encodeURIComponent(text);}
function errorText(error){if(!navigator.onLine)return 'Sin conexión. Revisa tu señal e intenta nuevamente.';if(error?.code==='23505')return 'Esta solicitud ya está registrada. Actualiza el estado antes de intentar otra vez.';return 'No pudimos completar la operación. Intenta nuevamente o contacta a DARO.';}
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function link(text,url){const a=node('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function button(text,run,cls){const b=node('button',text,cls);b.type='button';b.onclick=run;return b;}
function connection(){ $('connection').classList.toggle('hidden',navigator.onLine); }
let nativePassengerTrip=null,nativePassengerStarting=false;
async function syncNativePassengerTrip(journey){const bridge=window.FastTripPassenger;if(!bridge)return;if(!journey){bridge.stop();nativePassengerTrip=null;return;}if(document.hidden||nativePassengerStarting||(nativePassengerTrip===journey.id&&bridge.running()))return;nativePassengerStarting=true;const uid=currentUser?.id;try{const session=await client.auth.getSession();if(currentUser?.id===uid&&session.data?.session&&trips.some(t=>t.id===journey.id&&ACTIVE.includes(t.status))){bridge.start(session.data.session.access_token,SUPABASE_KEY,journey.id);nativePassengerTrip=journey.id;}}finally{nativePassengerStarting=false;}}
function stopPolling(){window.FastTripPassenger?.stop();nativePassengerTrip=null;const photo=$('passengerCorporatePhoto');if(photo){photo.hidden=true;photo.removeAttribute('src');}if(poll)clearInterval(poll);poll=null;trips=[];cancelRequests=[];lastRender='';journeyKey='';clearTripTracking();$('tripHistory').replaceChildren();}
async function checkPassenger(showWelcome=false){
 const {data,error}=await client.auth.getUser();
 if(error||!data?.user){currentUser=null;stopPolling();screen('access');return false;}
 const p=await client.from('profiles').select('id,full_name,phone,role,status').eq('id',data.user.id).maybeSingle();
 if(p.error){message('accessMessage',errorText(p.error));screen('access');return false;}
 if(p.data?.role!=='passenger'||p.data?.status!=='approved'){currentUser=null;stopPolling();if(playTest&&data.user.app_metadata?.fast_trip_play_test==='passenger'){playTest.showStatus(p.data?.status);return false;}screen('access');message('accessMessage','Tu cuenta necesita la aprobación de Administración. Comunícate con DARO para revisar tu registro.');return false;}
 currentUser=data.user;profile=p.data;
 const isPlayTest=currentUser.app_metadata?.fast_trip_play_test==='passenger';
 $('testPassengerBanner')?.classList.toggle('hidden',!isPlayTest);
 passengerExperience.markReturning();if(passengerExperience.sessionUser!==currentUser.id){passengerExperience.sessionUser=currentUser.id;passengerExperience.nextLandscape();}
 message('greeting','HOLA, '+(profile.full_name||'PASAJERO').split(' ')[0].toUpperCase());
 message('profileName',profile.full_name);message('profilePhone',profile.phone||'Teléfono por confirmar con DARO');
 const photo=$('passengerCorporatePhoto');if(photo){photo.hidden=true;photo.removeAttribute('src');if(!isPlayTest){const uid=currentUser.id;void client.from('ft_passenger_brand_photos').select('image_data_url').eq('passenger_id',uid).maybeSingle().then(r=>{if(currentUser?.id===uid&&!r.error&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.data?.image_data_url||'')){photo.src=r.data.image_data_url;photo.hidden=false;}}).catch(()=>{});}}
 if(showWelcome&&!isPlayTest)window.showFastTripWelcome?.();
 if(!await passengerFlow.afterApprovedLogin({skipGuide:isPlayTest}))return false;screen('tripPanel');if(!poll)poll=setInterval(()=>{if(activeScreen==='tripPanel'&&(!document.hidden||!window.FastTripPassenger?.running()))void loadTrips();},tripRefreshInterval());return true;
}
function tripRefreshInterval(){return 5000;}
function setAssignedTripAppearance(trip){
 const panel=$('tripPanel'),season=$('ft-season'),header=document.querySelector('main>header'),scenery=$('scenery');
 const assigned=!!trip&&['accepted','in_progress'].includes(trip.status);
 panel.classList.toggle('ft-assigned',assigned);
 if(assigned&&header&&season&&season.previousElementSibling!==header)header.after(season);
 else if(!assigned&&season&&scenery&&season.nextElementSibling!==scenery)scenery.before(season);
 const heading=panel.querySelector('.section-heading h1');if(heading)heading.textContent=trip?.status==='in_progress'?'En camino a tu destino':'¿A dónde vamos?';
}
async function loadTrips(){
 if(!currentUser||loading)return;loading=true;
 try{
 const uid=currentUser.id;
 const [t,c,teen,rated,fees]=await Promise.all([
 client.from('trips').select('id,passenger_id,driver_id,vehicle_id,origin_text,destination_text,destination_address,destination_reference,destination_confirmed_at,pet_declared,cargo_declared,travel_items_detail,driver_cancellation_reason,driver_cancelled_at,company_fee_amount,payment_method,payment_confirmed_at,payment_received_amount,card_dispatch_authorized_at,service_type,status,created_at,updated_at,total_amount,started_at,completed_at,arrived_at,estimated_arrival_at,eta_updated_at,pickup_lat,pickup_lng,destination_lat,destination_lng,pickup_google_expires_at,destination_google_expires_at').eq('passenger_id',uid).order('created_at',{ascending:false}).limit(30),
 client.from('trip_cancellation_requests').select('id,trip_id,status,created_at').eq('requester_id',uid).order('created_at',{ascending:false}).limit(60),
 client.from('adolescent_trip_requests').select('id,origin_text,destination_text,status,authorization_expires_at').eq('passenger_id',uid).in('status',['awaiting_guardian','authorized']).gt('authorization_expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(5),client.from('trip_ratings').select('trip_id').eq('rater_id',uid),client.from('passenger_company_fees').select('id,source_trip_id,applied_trip_id,amount,reason,status').eq('passenger_id',uid).in('status',['pending','assigned','awaiting_collection']).order('created_at')
 ]);
 if(currentUser?.id!==uid)return;
 if(t.error)throw t.error;
 if(teen.error)throw teen.error;teenRequests=teen.data||[];trips=(t.data||[]).map(x=>({...x,already_rated:!rated.error&&rated.data.some(r=>r.trip_id===x.id)}));cancelRequests=c.data||[];if(!fees.error){const pending=fees.data.filter(x=>x.status==='pending'),due=fees.data.filter(x=>x.status==='awaiting_collection');message('companyFeeNotice',pending.length?'Cargo de USD 1,00 para el próximo viaje. '+pending[0].reason:due.length?'Tienes '+due.length+' cargo(s) pendiente(s) de depósito a FAST TRIP. Consulta a DARO.':'');}await passengerFlow.refreshEta(trips);if(await passengerFlow.processTrips(trips))return;
 message('syncStatus',c.error?'Viajes actualizados. No se pudieron consultar las cancelaciones.':'Actualizado a las '+new Date().toLocaleTimeString('es-EC',{hour:'2-digit',minute:'2-digit'})+' · se actualiza cada '+tripRefreshInterval()/1000+' segundos');
 const journey=trips.find(t=>ACTIVE.includes(t.status));void syncNativePassengerTrip(journey).catch(()=>{});const newJourneyKey=journey?journey.id+':'+journey.status:'';if(newJourneyKey&&newJourneyKey!==journeyKey){tab('history');window.scrollTo(0,0);}const previousJourney=journeyKey;journeyKey=newJourneyKey;$('tripPanel').classList.toggle('ft-journey-active',!!journey);const details=$('ftPassengerDetails');if(!journey)details.open=true;else if(newJourneyKey!==previousJourney)details.open=false;$('ftPassengerDetailsLabel').textContent=journey?.status==='accepted'?'Conductor, unidad y PIN':journey?'Detalles del viaje':'Mis viajes';$('ftPassengerQuick').hidden=!journey;$('ftPassengerShare').hidden=!journey||!['accepted','in_progress'].includes(journey.status);setAssignedTripAppearance(journey);const signature=JSON.stringify([trips,cancelRequests,teenRequests]);if(signature!==lastRender){lastRender=signature;renderTrips();}
 await refreshTripTracking();
 const active=trips.some(x=>ACTIVE.includes(x.status));$('sendBtn').disabled=active||submittingTrip;
 if(active)message('tripMessage','Ya tienes una solicitud activa. Consulta su estado en Mis viajes.');
 }catch(e){message('syncStatus',errorText(e)+' Se conserva la última información disponible.');}finally{loading=false;}
}
$('ftPassengerHelp').onclick=()=>{const t=trips.find(t=>ACTIVE.includes(t.status));if(t)openAction('panic',t);};
$('ftPassengerShare').onclick=()=>{const t=trips.find(t=>ACTIVE.includes(t.status));if(t){const card=$('tripHistory').querySelector('.ft-assignment-card');if(card)shareTrip(t,card);}};
function renderTrips(){
 const root=$('tripHistory');const activeTrip=trips.find(t=>ACTIVE.includes(t.status));for(const [id,view] of tripTracking){if(id!==activeTrip?.id){view.map.clear();tripTracking.delete(id);}}$('ftPassengerJourney').hidden=!activeTrip;root.replaceChildren();
 for(const request of teenRequests){const card=node('article',undefined,'card');card.append(node('h3','Solicitud de adolescente'),node('p',request.origin_text+' → '+request.destination_text),node('p',request.status==='authorized'?'Autorización recibida. Pendiente de verificación de Administración.':'Pendiente de autorización del representante por WhatsApp.'),node('p','Referencia: '+request.id,'fine'));root.append(card);}
 if(!trips.length&&!teenRequests.length){root.append(node('p','Tu próximo destino te espera. Aquí aparecerán tus viajes.','empty'));return;}
 for(const t of trips){
 const assigned=t.id===activeTrip?.id&&['accepted','in_progress'].includes(t.status);const card=node('article',undefined,'card trip-card'+(assigned?' ft-assignment-card':''));const summary=assigned?node('div',undefined,'ft-trip-summary'):card;if(assigned)card.append(summary);summary.append(node('span',STATUS[t.status]||'Actualizando estado','badge'));
 const route=node('p',t.origin_text,'trip-route');route.append(node('span','↳ '+[...new Set([t.destination_text,t.destination_address,t.destination_reference].filter(Boolean))].join(' · ')));summary.append(route);if(t.destination_confirmed_at)summary.append(node('p','Destino confirmado. El servicio finaliza en ese punto.','fine'));
 if(t.pet_declared!==null&&t.cargo_declared!==null)summary.append(node('p','Mascota: '+(t.pet_declared?'Sí':'No')+' · Carga: '+(t.cargo_declared?'Sí':'No')+(t.travel_items_detail?' · '+t.travel_items_detail:''),'fine'));if(t.status==='cancelled'&&t.driver_cancellation_reason)summary.append(node('p','Viaje cancelado. '+t.driver_cancellation_reason+' Puedes solicitar un nuevo viaje con los datos correctos o consultar a DARO.','message'));
 summary.append(node('p',t.service_type+' · '+new Date(t.created_at).toLocaleString('es-EC',{dateStyle:'medium',timeStyle:'short'}),'fine'));
 summary.append(node('p',t.total_amount==null?'Tarifa por confirmar con FAST TRIP':'Tarifa registrada: '+MONEY.format(Number(t.total_amount)),'fine ft-trip-fare'));
 const actions=node('div',undefined,'trip-actions');
 const paymentLabels={cash:'Efectivo al conductor',transfer:'Transferencia a la cuenta del conductor',card:'Tarjeta por FAST TRIP'};summary.append(node('p','Método de pago: '+(paymentLabels[t.payment_method]||'Por confirmar'),'fine ft-trip-payment'));
 if(t.payment_confirmed_at)summary.append(node('p','Pago verificado: '+MONEY.format(Number(t.payment_received_amount)),'fine'));
 if(t.payment_method==='card'&&ACTIVE.includes(t.status)){summary.append(node('p',t.card_dispatch_authorized_at?'Central gestiona el cobro oficial de la tarjeta. No pagues al conductor con tarjeta.':'Esperando autorización del canal de cobro FAST TRIP. Aún no se ha efectuado ningún cobro.','message'));actions.append(link('Consultar pago con tarjeta a Central',whatsapp('Hola DARO, deseo gestionar pago con tarjeta para el viaje '+t.id+'.')));}
 if(t.payment_method==='transfer'&&['accepted','in_progress'].includes(t.status)){const bank=node('p','Consultando cuenta registrada del conductor…','fine');summary.append(bank);void client.rpc('ft_trip_bank_details',{p_trip:t.id}).then(r=>{if(!r.error&&r.data)bank.textContent='Transferir únicamente a: '+r.data.bank_name+' · '+r.data.holder+' · Cuenta '+r.data.account_type+' '+r.data.account_number+'. El conductor verificará el ingreso antes de finalizar.';else bank.textContent='Cuenta bancaria no disponible. Consulta a DARO antes de transferir.';}).catch(()=>{bank.textContent='No se pudo consultar la cuenta. No transfieras sin comprobar los datos.';});}
 if(Number(t.company_fee_amount)>0){summary.append(node('p','Cargo a favor de FAST TRIP: '+MONEY.format(Number(t.company_fee_amount))+' · No corresponde al conductor.','message'));if(t.total_amount!=null)summary.append(node('p','Total con cargo: '+MONEY.format(Number(t.total_amount)+Number(t.company_fee_amount)),'fine'));actions.append(link('Consultar pago a FAST TRIP',whatsapp('Hola DARO, deseo pagar el cargo de USD 1,00 de mi viaje '+t.id+'. Por favor indícame la cuenta oficial.')));}
 if(ACTIVE.includes(t.status)){
  const pending=cancelRequests.find(c=>c.trip_id===t.id&&c.status==='pending');
  if(pending)summary.append(node('p','Cancelación pendiente de aprobación. El viaje sigue activo.','message'));
  else actions.append(button('Solicitar cancelación',()=>openAction('cancel',t),'ft-action-cancel'));
  const decision=cancelRequests.find(c=>c.trip_id===t.id&&c.status==='rejected');if(decision&&!pending)summary.append(node('p','Administración rechazó la cancelación anterior. Contacta a DARO.','fine'));
  actions.append(button('Pedir asistencia',()=>openAction('panic',t),'danger ft-action-help'));
  const daro=link('Hablar con DARO',whatsapp('Hola DARO, necesito ayuda con el viaje '+t.id+'.'));daro.className='ft-action-daro';actions.append(daro);
 }
 if(t.id===activeTrip?.id)addTripTracking(t);
 if(['accepted','in_progress'].includes(t.status)){
  actions.append(button('Compartir viaje',()=>shareTrip(t,card),'ft-action-share'));
 }
 if(t.status==='completed'&&t.driver_id&&!t.already_rated)actions.append(button('Calificar viaje',()=>openAction('rating',t)));
 card.append(actions);root.append(card);void passengerFlow.decorateTrip(t,card);
 }
}
const tripTracking = new Map();
function clearTripTracking(){
 for(const view of tripTracking.values())view.map.clear();
 tripTracking.clear();$('ftPassengerJourney').hidden=true;$('ftPassengerQuick').hidden=true;$('ftPassengerDetails').open=true;$('tripPanel').classList.remove('ft-journey-active');setAssignedTripAppearance(null);
}
function addTripTracking(trip){
 if(typeof liveTripMap==='undefined')return;
 const canvas=$('ftPassengerMap'),note=$('ftPassengerMapNote');
 $('ftPassengerJourney').hidden=false;
 $('ftPassengerJourneyTitle').textContent=(trip.arrived_at&&trip.status==='accepted'?'Tu conductor ha llegado':STATUS[trip.status]||'Tu viaje')+(trip.total_amount!=null?' · '+MONEY.format(Number(trip.total_amount)):'');
 let view=tripTracking.get(trip.id);
 if(!view){view={trip,map:liveTripMap.create(canvas,{defaultCenter:[-2.17,-79.92],showStopLabels:true}),note,lastPoint:null,trail:[]};tripTracking.set(trip.id,view);}
 else {if(view.trip.driver_id!==trip.driver_id){view.lastPoint=null;view.trail=[];}view.trip=trip;}
 updateTripTracking(view);
}
function updateTripTracking(view, failed=false){
 const {trip,map,note,lastPoint}=view;
 const active=['accepted','in_progress'].includes(trip.status);
 const vehicle=active&&lastPoint ? tripMaps.coordinates(lastPoint.latitude,lastPoint.longitude) : null;
 const fresh=Boolean(vehicle&&!failed&&liveTripMap.isFresh(lastPoint.recorded_at));
 map.update({
  vehicle, fresh, status:trip.status, trail:active?view.trail:[],
  pickupLabel:String(trip.origin_text||'Punto de recogida').slice(0,80),destinationLabel:String(trip.destination_text||'Destino del viaje').slice(0,80),
  pickup:trip.status!=='in_progress'&&!trip.pickup_google_expires_at
   ? tripMaps.coordinates(trip.pickup_lat,trip.pickup_lng) : null,
  destination:!trip.destination_google_expires_at
   ? tripMaps.coordinates(trip.destination_lat,trip.destination_lng) : null
 });
 const stops=trip.status==='in_progress'?'Naranja: destino.':'Azul: recogida · Naranja: destino.';
 const status=vehicle
  ? (fresh?'Dorado: vehículo · Actualizado a las ':'Gris: última ubicación · ') + new Date(lastPoint.recorded_at).toLocaleTimeString('es-EC')
  : active?'Esperando la ubicación del conductor.':'Buscando un conductor cercano.';
 const eta=Date.parse(trip.estimated_arrival_at), updated=Date.parse(trip.eta_updated_at);
 const etaText=trip.status==='in_progress'&&Number.isFinite(eta)&&eta>=Date.now()&&Date.now()-updated<120000?' · Llegada estimada: '+Math.ceil((eta-Date.now())/60000)+' min':'';
 note.textContent=stops+' '+status+etaText+(view.trail?.length>=2?' · Línea dorada: rastro GPS registrado.':'')+(failed?' No se pudo actualizar.':'');
}
async function refreshTripTracking(){
 const active=[...tripTracking.values()].filter(({trip})=>['accepted','in_progress'].includes(trip.status));
 await Promise.all(active.map(async view=>{
  const result=await client.from('trip_gps_points').select('latitude,longitude,recorded_at').eq('trip_id',view.trip.id).eq('driver_id',view.trip.driver_id).order('recorded_at',{ascending:false}).limit(60);
  if(tripTracking.get(view.trip.id)!==view)return;
  if(!result.error){view.lastPoint=result.data?.[0]??null;view.trail=(result.data||[]).slice().reverse().map(p=>tripMaps.coordinates(p.latitude,p.longitude)).filter(Boolean);}
  updateTripTracking(view, Boolean(result.error));
 }));
}
async function shareTrip(t,card){try{await passengerFlow.share(t);}catch(e){message('syncStatus',e.message||errorText(e));}}
function openAction(type,trip){
 action={type,trip};message('actionMessage','');$('actionText').value='';$('ratingField').classList.toggle('hidden',type!=='rating');$('actionText').required=type==='cancel';$('actionText').minLength=type==='cancel'?5:0;
 const copy={cancel:['Solicitar cancelación','Administración debe aprobar la solicitud. Mientras tanto, tu viaje permanece activo.','Motivo de cancelación','Solicitar aprobación'],panic:['¿Necesitas asistencia urgente?','La alerta se registra en Administración. Para atención inmediata, contacta también a DARO. En una emergencia real puedes llamar al ECU 911.','¿Qué sucede? (opcional)','Enviar alerta a Administración'],rating:['¿Cómo estuvo tu viaje?','Tu calificación individual y comentario los revisa Administración.','Comentario (opcional)','Enviar calificación']}[type];
 message('actionTitle',copy[0]);message('actionDescription',copy[1]);message('actionLabel',copy[2]);message('actionSubmit',copy[3]);$('actionSubmit').disabled=false;$('actionDialog').showModal();
}
$('actionForm').onsubmit=async e=>{
 e.preventDefault();if(!action||!currentUser)return;const btn=$('actionSubmit');btn.disabled=true;
 try{
 const {trip,type}=action;const text=$('actionText').value.trim();let r;
 if(type==='cancel'){if(text.length<5){message('actionMessage','Escribe un motivo de al menos 5 caracteres.');return;}r=await client.from('trip_cancellation_requests').insert({trip_id:trip.id,requester_id:currentUser.id,requester_role:'passenger',reason:text});}
 else if(type==='panic')r=await client.from('security_incidents').insert({trip_id:trip.id,incident_type:'passenger_panic',status:'open',description:text||'Pasajero solicita asistencia urgente desde su app.'});
 else r=await client.from('trip_ratings').insert({trip_id:trip.id,rater_id:currentUser.id,rated_user_id:trip.driver_id,score:Number($('rating').value),comment:text||null});
 if(r.error)throw r.error;
 if(type==='panic'){message('actionMessage','Alerta registrada en Administración.');const a=link('Contactar a DARO ahora por WhatsApp ↗',whatsapp('URGENTE DARO: necesito asistencia en el viaje '+trip.id+'. '+text));a.className='daro';$('actionMessage').append(a);}
 else message('actionMessage',type==='cancel'?'Solicitud registrada. Espera la decisión de Administración.':'Gracias. Tu calificación fue registrada.');
 btn.disabled=true;await loadTrips();
 }catch(err){message('actionMessage',errorText(err));btn.disabled=false;}
};
$('actionClose').onclick=()=>$('actionDialog').close();
$('actionText').addEventListener('input',()=>{if(action?.type==='cancel'&&$('actionText').value.trim().length>=5)$('actionSubmit').disabled=false;});
let locationRequest=0;
$('locateBtn').onclick=()=>{
 if(!navigator.geolocation){message('locationStatus','Este dispositivo no permite compartir ubicación. Escribe la dirección.');return;}
 const request=++locationRequest,uid=currentUser?.id,btn=$('locateBtn'),originField=$('origin'),previous=originField.value;
 pickup=null;passengerFlow.clearPickupSearch();
 btn.disabled=true;btn.textContent='Obteniendo ubicación…';message('locationStatus','Buscando tu posición GPS. Permite el acceso a la ubicación si Android lo solicita.');
 const finish=()=>{if(request===locationRequest){btn.disabled=false;btn.textContent='⌖ Usar mi ubicación actual';}};
 const success=async p=>{
  if(request!==locationRequest||currentUser?.id!==uid)return finish();
  const coords=tripMaps.coordinates(p.coords.latitude,p.coords.longitude);
  if(!coords){finish();message('locationStatus','La ubicación recibida no es válida. Intenta nuevamente.');return;}
  pickup={...coords,accuracy:Number.isFinite(p.coords.accuracy)?Math.round(p.coords.accuracy):null};
  passengerFlow.clearPickupSearch();
  passengerFlow.showPickupGPS(pickup);
  const accuracy=pickup.accuracy===null?'':' Precisión aproximada: '+pickup.accuracy+' m.';
  const status='GPS conectado · punto de recogida adjunto.'+accuracy+(pickup.accuracy>150?' La señal es poco precisa; verifica el punto en el mapa.':'');
  const fallback='Punto GPS ('+coords.lat.toFixed(5)+', '+coords.lng.toFixed(5)+')';
  const unchanged=originField.value===previous;
  // No se pierde una referencia escrita por el pasajero mientras se obtiene el GPS.
  if(unchanged&&!previous.trim())originField.value=fallback;
  const initial=originField.value;
  pickup.gpsFallback=fallback;
  pickup.addressPending=true;
  message('locationStatus',status+' Buscando la dirección de recogida…');
  finish();
  const address=await passengerFlow.resolveGPSAddress(coords);
  if(request!==locationRequest||currentUser?.id!==uid||pickup?.lat!==coords.lat||pickup?.lng!==coords.lng)return;
  pickup.addressPending=false;
  if(address){
   pickup.label=address;
   if(unchanged&&originField.value===initial)originField.value=address;
   message('locationStatus',status+' Dirección aproximada encontrada. Confirma la calle y añade número o referencia si es necesario.');
  }else{
   message('locationStatus',status+' No se encontró la dirección de la calle. Añade una referencia al punto GPS antes de solicitar.');
  }
 };
 const failure=e=>{
  if(request!==locationRequest)return;
  finish();
  if(e?.code===1){message('locationStatus','Permiso de ubicación denegado. En Android: Ajustes → Aplicaciones → FAST TRIP Pasajeros → Permisos → Ubicación precisa.');return;}
  if(e?.code===3){message('locationStatus','GPS tardando en responder. Activa Ubicación y vuelve a pulsar Usar mi ubicación actual.');return;}
  message('locationStatus','No se pudo obtener la ubicación. Activa el GPS o escribe tu dirección de recogida.');
 };
 navigator.geolocation.getCurrentPosition(success,failure,{enableHighAccuracy:true,timeout:20000,maximumAge:0});
};
$('tripForm').addEventListener('invalid',e=>{const field=e.target;const names={origin:'dirección de recogida',destination:'destino',destinationReference:'referencia exacta de llegada',tripPet:'si llevas mascota',tripCargo:'si llevas carga',tripItemsDetail:'detalle de mascota o carga',tripPayment:'método de pago'};if(names[field.id])message('tripMessage','Falta completar: '+names[field.id]+'. La solicitud aún no se ha enviado.');},true);
$('tripForm').onsubmit=async e=>{
 e.preventDefault();
 if(!client||!currentUser||submittingTrip)return;
 const uid=currentUser.id,btn=$('sendBtn');
 submittingTrip=true;btn.disabled=true;message('tripMessage','Comprobando la solicitud…');
 try{
 await loadTrips();if(currentUser?.id!==uid)return;
 const origin=$('origin').value.trim(),destination=$('destination').value.trim(),destinationReference=$('destinationReference').value.trim();
 const pet=$('tripPet').value,cargo=$('tripCargo').value,itemsDetail=$('tripItemsDetail').value.trim();
 if(!['yes','no'].includes(pet)||!['yes','no'].includes(cargo)){message('tripMessage','Indica si viajas con mascota o carga.');return;}
 if((pet==='yes'||cargo==='yes')&&itemsDetail.length<3){message('tripMessage','Describe la mascota o carga que llevarás.');$('tripItemsDetail').focus();return;}
 if($('service').value==='Encomiendas'&&cargo!=='yes'){message('tripMessage','Indica la encomienda o carga que llevarás.');return;}
 if(destinationReference.length<3){message('tripMessage','Indica una referencia exacta de llegada.');$('destinationReference').focus();return;}
 if(pickup?.addressPending){message('tripMessage','Espera un momento mientras buscamos la dirección de recogida.');return;}
 if(pickup?.gpsFallback&&origin===pickup.gpsFallback&&!pickup.label){message('tripMessage','Añade una referencia de recogida al punto GPS antes de solicitar.');$('origin').focus();return;}
 if(!origin||!destination||origin.toLowerCase()===destination.toLowerCase()){message('tripMessage','Indica origen y destino diferentes.');return;}
 const active=await client.from('trips').select('id').eq('passenger_id',uid).in('status',ACTIVE).limit(1);
 if(active.error)throw active.error;if(active.data?.length){message('tripMessage','Ya tienes un viaje activo. Consulta Mis viajes.');await loadTrips();tab('history');return;}
 const p=await client.from('profiles').select('role,status').eq('id',uid).single();if(p.error||p.data.role!=='passenger'||p.data.status!=='approved'){currentUser=null;stopPolling();screen('access');message('accessMessage','Tu cuenta necesita aprobación de Administración.');return;}
 const [destinationPoint,pickupPoint]=await Promise.all([passengerFlow.findDestination(),passengerFlow.findPickup()]);
 if(currentUser?.id!==uid)return;
 if(!destinationPoint||destinationPoint.text!==destination||$('destination').value.trim()!==destination){
  message('tripMessage','Solicitud aún no enviada. Elige un destino de los resultados o ubícalo en el mapa y vuelve a solicitar.');$('destinationLookupStatus').scrollIntoView({block:'center',behavior:'smooth'});
  return;
 }
 if($('origin').value.trim()!==origin||!pickupPoint){
  message('tripMessage','Solicitud aún no enviada. Confirma la recogida con GPS o elige una dirección y vuelve a solicitar.');$('locationStatus').scrollIntoView({block:'center',behavior:'smooth'});
  return;
 }
 const safety=await client.rpc('ft_trip_safety_route',{p_pickup:[origin,pickupPoint?.label].filter(Boolean).join(' '),p_destination:[destination,destinationPoint?.label,destinationReference].filter(Boolean).join(' ')});
 if(safety.error)throw safety.error;
 if(safety.data==='blocked'){message('tripMessage','Por seguridad FAST TRIP no permite recoger pasajeros en esta zona restringida. Elige otro punto de recogida.');return;}
 if(safety.data==='warning'&&!confirm('La recogida o el destino presenta una advertencia de seguridad. El conductor puede aceptar o rechazar voluntariamente. No se garantiza la ausencia de riesgo. ¿Enviar solicitud?'))return;
 const exactDestination=[...new Set([destination,destinationPoint?.label,destinationReference].filter(Boolean))].join(' · ');
 if(!confirm('¿Quieres confirmar que ese es tu destino?\n\n'+exactDestination+'\n\nLa unidad finalizará el viaje en el punto indicado en el mapa. No podrá continuar a otro destino con esta solicitud.')){message('tripMessage','Revisa o corrige tu destino antes de solicitar el viaje.');return;}
 const feeCheck=await client.from('passenger_company_fees').select('amount,reason').eq('passenger_id',uid).eq('status','pending').order('created_at').limit(1);if(feeCheck.error)throw feeCheck.error;
 const pendingFee=feeCheck.data?.[0];let feeAck=false;if(pendingFee){feeAck=confirm('Cargo pendiente de FAST TRIP: USD 1,00.\n\n'+pendingFee.reason+'\n\nEste valor es adicional a la tarifa del conductor y se paga a FAST TRIP. ¿Confirmas la solicitud con este cargo?');if(!feeAck){message('tripMessage','Solicitud no enviada. Puedes solicitar revisión a DARO.');return;}}
 const method=$('tripPayment').value;if(!['cash','transfer','card'].includes(method)){message('tripMessage','Selecciona efectivo, tarjeta o transferencia.');return;}
 if(method==='card'&&!confirm('El pago por tarjeta lo gestiona exclusivamente Central FAST TRIP. Debes esperar la autorización del canal de cobro oficial antes de recibir conductor. ¿Continuar?'))return;
 const payload={payment_method:method,company_fee_acknowledged:feeAck,pet_declared:pet==='yes',cargo_declared:cargo==='yes',travel_items_detail:pet==='yes'||cargo==='yes'?itemsDetail:null,pickup_address:pickupPoint?.label||origin,destination_address:destinationPoint?.label||destination,destination_reference:destinationReference,destination_confirmed_at:new Date().toISOString(),destination_lat:destinationPoint.lat,destination_lng:destinationPoint.lng,passenger_id:uid,origin_text:origin,destination_text:destination,service_type:$('service').value,notes:$('notes').value.trim()||null,status:'pending'};
 if(pickupPoint){payload.pickup_lat=pickupPoint.lat;payload.pickup_lng=pickupPoint.lng;}
 const googlePickup=pickupPoint?.provider==='google',googleDestination=destinationPoint.provider==='google';
 if(googlePickup)payload.pickup_google_expires_at=new Date().toISOString();
 if(googleDestination)payload.destination_google_expires_at=new Date().toISOString();
 const guardian=await client.rpc('passenger_guardian_status');if(guardian.error)throw guardian.error;
 if(guardian.data?.is_adolescent){const r=await client.rpc('request_adolescent_trip_with_payment',{p_method:method,p_fee_ack:feeAck,p_google_pickup:googlePickup,p_google_destination:googleDestination,p_pet:payload.pet_declared,p_cargo:payload.cargo_declared,p_detail:payload.travel_items_detail,p_origin:[origin,pickupPoint?.label].filter(Boolean).join(' · '),p_destination:exactDestination,p_service:payload.service_type,p_destination_lat:destinationPoint.lat,p_destination_lng:destinationPoint.lng,p_pickup_lat:pickupPoint?.lat??null,p_pickup_lng:pickupPoint?.lng??null});if(r.error)throw r.error;$('tripForm').reset();passengerFlow.clearDestination();pickup=null;passengerFlow.clearPickupSearch();message('tripMessage','Solicitud registrada. Tu representante debe autorizar este viaje por WhatsApp y Administración debe verificarlo antes de buscar conductor.');await loadTrips();tab('history');return;}
 let hours;
 if(payload.service_type==='Viaje por hora'){const raw=prompt('¿Cuántas horas necesitas el servicio? (1 a 24)','1');if(raw===null)return;hours=Number(raw);if(!Number.isInteger(hours)||hours<1||hours>24){message('tripMessage','Ingresa un número entero de horas entre 1 y 24.');return;}}
 message('tripMessage','Calculando la tarifa por carretera…');
 const quote=await client.functions.invoke('passenger-routing',{body:{action:'fare_quote',service:payload.service_type,cargo:payload.cargo_declared,hours,google_maps:tripMaps.googleMapConfigured,pickup_lat:payload.pickup_lat,pickup_lng:payload.pickup_lng,destination_lat:payload.destination_lat,destination_lng:payload.destination_lng,origin:[origin,payload.pickup_address].join(' · '),destination:exactDestination}});
 const q=quote.data;
 if(quote.error||!q?.id||!Number.isFinite(Number(q.total_amount))||Number(q.total_amount)<=0||Date.parse(q.valid_until)<=Date.now()){message('tripMessage','No se pudo calcular la tarifa por carretera. No se ha enviado la solicitud. Intenta nuevamente.');return;}
 if(currentUser?.id!==uid||$('origin').value.trim()!==origin||$('destination').value.trim()!==destination||$('destinationReference').value.trim()!==destinationReference||$('service').value!==payload.service_type||$('tripPayment').value!==method||$('tripCargo').value!==cargo||$('tripPet').value!==pet||$('tripItemsDetail').value.trim()!==itemsDetail){message('tripMessage','Los datos cambiaron. Confirma de nuevo para calcular la tarifa correcta.');return;}
 const extra=Number(pendingFee?.amount||0),amount=Number(q.total_amount);
 const detail='Tarifa del viaje: '+MONEY.format(amount)+'\nDistancia por carretera: '+Number(q.distance_km).toFixed(2)+' km'+(hours?'\nHoras contratadas: '+hours:'')+(extra>0?'\nCargo FAST TRIP: '+MONEY.format(extra)+'\nTotal: '+MONEY.format(amount+extra):'')+'\nNo incluye espera adicional ni peajes. '+(method==='card'?'Central confirmará las condiciones del cobro con tarjeta. ':'')+'\n¿Confirmas este viaje por el valor indicado?';
 if(!confirm(detail)){message('tripMessage','No se envió el viaje. Puedes modificar la solicitud.');return;}
 payload.fare_quote_id=q.id;
 message('tripMessage','Enviando solicitud con tarifa '+MONEY.format(amount)+'…');const r=await client.from('trips').insert(payload).select('id').single();if(r.error||!r.data?.id)throw r.error||Error('El servidor no confirmó la solicitud. Revisa Mis viajes antes de volver a enviarla.');passengerExperience.nextLandscape();
 $('tripForm').reset();passengerFlow.clearDestination();pickup=null;passengerFlow.clearPickupSearch();message('tripMessage','Solicitud enviada. Espera la confirmación de un conductor.');await loadTrips();tab('history');
 }catch(err){message('tripMessage','No se pudo confirmar el envío. '+errorText(err)+' Revisa Mis viajes antes de reintentar.');}finally{submittingTrip=false;btn.disabled=trips.some(t=>ACTIVE.includes(t.status));}
};
$('registrationForm').onsubmit=passengerFlow.submitRegistration;
$('loginForm').onsubmit=async e=>{
 e.preventDefault();if(!client){message('accessMessage','No se pudo conectar. Recarga la app e intenta nuevamente.');return;}$('loginSubmit').disabled=true;message('accessMessage','Verificando tu cuenta…');
 try{const r=await client.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});$('password').value='';if(r.error){message('accessMessage',r.error.code==='email_not_confirmed'?'Tu acceso aún no está confirmado. Abre el último enlace de activación que recibiste por WhatsApp o solicita uno nuevo a Administración.':'No pudimos iniciar sesión. Revisa tus datos o elige «Recuperar o crear contraseña».');return;}message('accessMessage','');passengerFlow.loggedIn(r.data.user);if(await checkPassenger(true))await loadTrips();}catch(err){message('accessMessage',errorText(err));}finally{$('loginSubmit').disabled=false;}
};
async function passwordLink(email, button, statusId){
 if(!client){message(statusId,'No se pudo conectar. Vuelve a abrir la app e inténtalo de nuevo.');return;}
 const address=email.value.trim().toLowerCase();
 if(!address||!email.checkValidity()){message(statusId,'Escribe un correo electrónico válido.');email.focus();return;}
 button.disabled=true;
 message(statusId,'Solicitando enlace seguro…');
 try{
  const result=await client.auth.resetPasswordForEmail(address,{redirectTo:REDIRECT_URL});
  if(result.error)throw result.error;
  message(statusId,'Si tu correo tiene una cuenta, recibirás un enlace para configurar tu contraseña. Revisa también el correo no deseado.');
 }catch(error){
  message(statusId,error.status===429?'Espera unos minutos antes de pedir otro enlace.':errorText(error));
 }finally{button.disabled=false;}
}
let activationToken=null, activationClient=null, activationVerified=false;
const ACTIVATION_KEY='ft-passenger-pending-activation';
function clearActivationToken(){try{sessionStorage.removeItem(ACTIVATION_KEY);}catch{}}
function saveActivationToken(token){try{sessionStorage.setItem(ACTIVATION_KEY,JSON.stringify({token,until:Date.now()+30*60*1000}));}catch{}}
function restoreActivationToken(){try{const saved=JSON.parse(sessionStorage.getItem(ACTIVATION_KEY)||'null');if(saved?.until>Date.now()&&/^[0-9a-f]{56,64}$/.test(saved.token))return saved.token;clearActivationToken();}catch{}return null;}
function offerActivationRecovery(text){$('activationForm').classList.add('hidden');$('activationRecovery')?.classList.remove('hidden');message('activationMessage',text);}
$('activationForm').onsubmit=async event=>{
 event.preventDefault();
 if(!activationClient||(!activationToken&&!activationVerified))return;
 const form=event.currentTarget, button=form.querySelector('button');
 const password=$('activationPassword').value;
 if(password.length<8||password!==$('activationConfirmation').value){
  message('activationMessage','Las contraseñas deben coincidir y tener al menos 8 caracteres.');
  return;
 }
 button.disabled=true;
 message('activationMessage','Guardando tu contraseña…');
 try{
  if(!activationVerified){
   const verification=await activationClient.auth.verifyOtp({token_hash:activationToken,type:'recovery'});
   if(verification.error)throw verification.error;
   if(!verification.data?.session)throw new Error('No se pudo comprobar el acceso.');
   activationVerified=true;
   activationToken=null;
   clearActivationToken();
  }
  const saved=await activationClient.auth.updateUser({password});
  if(saved.error)throw saved.error;
  $('email').value=saved.data.user?.email||'';
  activationVerified=false;
  form.reset();
  screen('access');
  message('accessMessage','Contraseña guardada. Ya puedes iniciar sesión.');
  await activationClient.auth.signOut({scope:'local'});
 }catch(error){
  if(error.code==='otp_expired'||error.code==='otp_disabled'){
   activationToken=null;
   clearActivationToken();
   offerActivationRecovery('Este enlace venció o ya se usó. Solicita un nuevo enlace o recupera tu contraseña.');
  }else{
   message('activationMessage',error.code==='weak_password'?error.message:errorText(error));
  }
 }finally{button.disabled=false;}
};
function showPasswordSetup(session){
 message('resetEmail',session.user.email||'');
 screen('reset');
}
$('resetForm').onsubmit=async event=>{
 event.preventDefault();if(!client||!recovering)return;
 const form=event.currentTarget;
 const password=$('newPassword').value, confirmation=$('confirmPassword').value;
 if(password.length<8||password!==confirmation){message('resetMessage','Las contraseñas deben coincidir y tener al menos 8 caracteres.');return;}
 const button=form.querySelector('button');
 button.disabled=true;
 try{
  const result=await client.auth.updateUser({password});
  if(result.error)throw result.error;
  $('email').value=result.data.user?.email||'';
  await client.auth.signOut({scope:'local'});
  recovering=false;
  history.replaceState({},'',location.pathname);
  form.reset();
  message('resetMessage','');
  screen('access');
  message('accessMessage','Contraseña guardada. Ya puedes iniciar sesión.');
 }catch(error){message('resetMessage',errorText(error));}finally{button.disabled=false;}
};
$('suggestionForm').onsubmit=async e=>{
 e.preventDefault();if(!client||!currentUser)return;const btn=e.target.querySelector('button'),text=$('suggestion').value.trim();if(text.length<5){message('suggestionMessage','Escribe al menos 5 caracteres.');return;}btn.disabled=true;
 try{const r=await client.from('suggestions').insert({user_id:currentUser.id,role:'passenger',message:text});if(r.error)throw r.error;e.target.reset();message('suggestionMessage','Gracias. Tu mensaje quedó registrado en Administración.');}catch(err){message('suggestionMessage',errorText(err));}finally{btn.disabled=false;}
};
$('startBtn').onclick=async()=>{screen('access');if(client&&await checkPassenger())await loadTrips();};
const playTest = window.mountFastTripPlayTest?.({
 role: 'passenger', getClient: () => client, show: screen, back: () => screen('access'),
 onLogin: async () => { if (await checkPassenger()) await loadTrips(); }
});
$('registerBtn').onclick=$('welcomeRegister').onclick=async()=>{
 const regular=()=>screen(passengerExperience.hasAcceptedTerms()?'registration':'terms');
 if(!playTest)return regular();
 try{await playTest.open(regular);}catch(e){screen('access');message('accessMessage',e.message);}
};
$('acceptTerms').onclick=()=>{passengerExperience.acceptTerms();message('termsMessage','');screen('registration');};
$('declineTerms').onclick=()=>{message('termsMessage','Has elegido no aceptar. Para iniciar tu solicitud necesitas aceptar las condiciones. Puedes volver o contactar a DARO si tienes dudas.');};
$('showPassword').onclick=()=>{const show=$('password').type==='password';$('password').type=show?'text':'password';message('showPassword',show?'Ocultar':'Ver');$('showPassword').setAttribute('aria-pressed',String(show));$('showPassword').setAttribute('aria-label',show?'Ocultar contraseña':'Mostrar contraseña');};
$('recoverBtn').onclick=()=>passwordLink($('email'),$('recoverBtn'),'accessMessage');$('refreshBtn').onclick=()=>loadTrips();
$('logoutBtn').onclick=async()=>{if(!client)return;const r=await client.auth.signOut();if(r.error){message('syncStatus',errorText(r.error));return;}passengerFlow.reset();currentUser=null;profile=null;pickup=null;passengerExperience.sessionUser=null;stopPolling();screen('access');};
for(const a of document.querySelectorAll('[data-wa]')){a.href=whatsapp(a.dataset.wa);a.target='_blank';a.rel='noopener noreferrer';}
for(const b of document.querySelectorAll('[data-screen]'))b.onclick=()=>{if(activeScreen==='activate'){clearActivationToken();activationToken=null;}screen(b.dataset.screen);};
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>{tab(b.dataset.tab);if(b.dataset.tab==='history')void loadTrips();};
window.addEventListener('online',()=>{connection();if(currentUser)void loadTrips();});window.addEventListener('offline',connection);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&currentUser)void loadTrips();});
async function init(){
 const h=new URLSearchParams(location.hash.slice(1)),q=new URLSearchParams(location.search);
 const initialScreen=q.has('activar')?'activate':passengerExperience.isReturning()?'access':'welcome';
 screen(initialScreen);
 connection();
 if(!window.supabase){message('connection','No se pudo conectar con FAST TRIP. Revisa tu conexión y vuelve a abrir la app.');$('connection').classList.remove('hidden');return;}
 if(initialScreen!=='activate')clearActivationToken();
 const isPlayTestLink=q.has('prueba');
 const passwordLinkError=h.has('error_code')||q.has('error_code');
 recovering=['recovery','invite'].includes(h.get('type'))&&h.has('access_token')&&h.has('refresh_token');
 const auth={persistSession:true,autoRefreshToken:true,detectSessionInUrl:true};
 if(isPlayTestLink)auth.storageKey='fast-trip-google-play-passenger-session';
 client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth});
 if(initialScreen==='activate'){
  const token=h.has('clave')?h.get('clave'):restoreActivationToken();
  if(token&&/^[0-9a-f]{56,64}$/.test(token)){
   activationToken=token;
   if(h.has('clave'))saveActivationToken(token);
   activationClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{
    storageKey:'fast-trip-passenger-activation',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false
   }});
   history.replaceState({},'',location.pathname+location.search);
  }else{
   clearActivationToken();
   offerActivationRecovery('Abre el enlace personal que recibiste por WhatsApp. Si ya no funciona, solicita otro o recupera tu contraseña.');
  }
  return;
 }
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='TOKEN_REFRESHED'&&session){window.FastTripPassenger?.refresh(session.access_token);}
  if(event==='PASSWORD_RECOVERY'&&session){recovering=true;showPasswordSetup(session);}
  else if(event==='SIGNED_OUT'){passengerFlow.reset();currentUser=null;stopPolling();screen('access');}
 });
 const result=await client.auth.getSession();
 if(recovering&&activeScreen==='reset')return;
 if(recovering&&result.data?.session?.access_token===h.get('access_token')){showPasswordSetup(result.data.session);return;}
 if(recovering||passwordLinkError){
  recovering=false;
  history.replaceState({},'',location.pathname);
  screen('access');
  message('accessMessage','Este enlace venció o ya se usó. Si tu cuenta está activa, puedes recuperar tu contraseña aquí.');
  return;
 }
 const syncPlayTest=playTest?.syncEntry();
 if(isPlayTestLink&&await syncPlayTest)return;
 if(isPlayTestLink&&!result.data?.session){await playTest.open(()=>screen('access'));return;}
 if(result.data?.session){
  if(await checkPassenger())await loadTrips();
 }else if(q.has('registro')&&!isPlayTestLink){
  await $('registerBtn').onclick();
 }
}
init().catch(()=>{screen(passengerExperience.isReturning()?'access':'welcome');message('connection','No se pudo iniciar la app. Revisa tu conexión y vuelve a abrirla.');$('connection').classList.remove('hidden');});

