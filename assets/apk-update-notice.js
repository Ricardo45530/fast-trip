const notice=document.querySelector("[data-apk-update-notice]");
if(notice&&/Android/i.test(navigator.userAgent)){
 const role=notice.dataset.apkUpdateNotice.startsWith("conductor")?"conductor":"pasajeros";
 const asset=role==="conductor"?"FAST-TRIP-Conductor.apk":"FAST-TRIP-Pasajeros.apk";
 const link=notice.querySelector("a"),title=notice.querySelector("strong"),copy=notice.querySelector("p");
 const split=v=>/^\d+\.\d+\.\d+$/.test(v||"")?v.split(".").map(Number):null;
 const newer=(a,b)=>{const x=split(a),y=split(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;};
 let installed="";try{installed=window.FastTripAppVersion?.installed?.()||"";}catch{}
 const display=(version,url)=>{
  if(installed&&(!newer(version,installed)||document.querySelector('[data-disconnect]:not([hidden])')))return;
  const key="fast-trip:apk-update:"+role+"-"+version;
  if(!installed){try{if(localStorage.getItem(key)==="dismissed")return;}catch{}}
  link.href=url;title.textContent="FAST TRIP "+(role==="conductor"?"Conductor":"Pasajeros")+" "+(version==="release"?"":version);
  copy.textContent=installed?"Actualización disponible. Instala sobre tu aplicación actual sin desinstalarla. Android puede pedir confirmación.":"Instala la versión oficial una vez para recibir las próximas actualizaciones desde la propia aplicación.";
  notice.hidden=false;notice.querySelector("button").onclick=()=>{notice.hidden=true;try{localStorage.setItem(key,"dismissed");}catch{}};
 };
 fetch("https://api.github.com/repos/Ricardo45530/fast-trip/releases?per_page=30",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error("No disponible");return r.json();}).then(releases=>{
  const options=releases.filter(r=>!r.draft&&!r.prerelease&&new RegExp("^"+role+"-v\\d+\\.\\d+\\.\\d+$").test(r.tag_name)&&r.assets?.some(a=>a.name===asset&&a.state==="uploaded")).sort((a,b)=>b.tag_name.localeCompare(a.tag_name,undefined,{numeric:true}));
  const latest=options[0];if(!latest)throw Error("Versión no encontrada");const version=latest.tag_name.slice(role.length+2);display(version,"https://github.com/Ricardo45530/fast-trip/releases/download/"+latest.tag_name+"/"+asset);
 }).catch(()=>{if(role==="conductor")display("1.0.14","https://github.com/Ricardo45530/fast-trip/releases/download/conductor-v1.0.14/FAST-TRIP-Conductor.apk");else if(!installed)display("release","https://github.com/Ricardo45530/fast-trip/releases");});
}
