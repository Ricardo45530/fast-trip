/* Route and trip details remain in the same form; no data or validation is bypassed. */
(()=> {
 const $=id=>document.getElementById(id), form=$('tripForm');
 if(!form)return;
 const route=$('ftTripRouteStep'), options=$('ftTripOptionsStep'), next=$('ftTripNext'), back=$('ftTripBack'), send=$('sendBtn');
 function show(step){const first=step===1;route.hidden=!first;options.hidden=first;next.hidden=!first;back.hidden=first;send.hidden=first;$('ftStepLabel').textContent=first?'1 de 2 · Ruta':'2 de 2 · Detalles y pago';(first?route:options).scrollTop=0;}
 function advance(){for(const e of route.querySelectorAll('input,select,textarea'))if(e.willValidate&&!e.checkValidity()){e.reportValidity();return;}show(2);}
 next.onclick=advance;back.onclick=()=>show(1);
 form.addEventListener('invalid',e=>{if(route.contains(e.target))show(1);else if(options.contains(e.target))show(2);},true);
 form.addEventListener('keydown',e=>{if(e.key==='Enter'&&!route.hidden&&e.target.matches('input,select')&&!e.defaultPrevented){e.preventDefault();advance();}});
 form.addEventListener('reset',()=>queueMicrotask(()=>show(1)));
 show(1);
})();
