const notice=document.querySelector("[data-apk-update-notice]");
if(notice&&/Android/i.test(navigator.userAgent)){
 const [role,fallback]=notice.dataset.apkUpdateNotice.split("-");
 const pageRole=location.pathname.match(/\/(pasajeros|conductor)(?:\/|$)/)?.[1];
 if(role!==pageRole||!["pasajeros","conductor"].includes(role)){notice.hidden=true;}else{
 const asset=role==="conductor"?"FAST-TRIP-Conductor.apk":"FAST-TRIP-Pasajeros.apk";
 const link=notice.querySelector("a"),title=notice.querySelector("strong"),copy=notice.querySelector("p");
 const split=v=>/^\d+\.\d+\.\d+$/.test(v||"")?v.split(".").map(Number):null;
 const newer=(a,b)=>{const x=split(a),y=split(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;};
 let installed="";try{installed=window.FastTripAppVersion?.installed?.()||"";}catch{}
 let latest=fallback,lastCheck=0,busy=false;
 const url=v=>"https://github.com/Ricardo45530/fast-trip/releases/download/"+role+"-v"+v+"/"+asset;
 async function display(){
  if(document.hidden||!split(latest)||installed&&!newer(latest,installed)){notice.hidden=true;return;}
  if(installed){
   try{if(typeof window.ftCanAutoRefresh!=="function"||!await window.ftCanAutoRefresh()){notice.hidden=true;return;}}catch{notice.hidden=true;return;}
  }
  const key="fast-trip:apk-update:"+role+"-"+latest;
  try{if(Number(localStorage.getItem(key+"-until"))>Date.now()||(!installed&&localStorage.getItem(key)==="dismissed")){notice.hidden=true;return;}}catch{}
  link.href=url(latest);link.textContent="Actualizar "+(role==="conductor"?"Conductor":"Pasajeros");title.textContent=(installed?"Actualización disponible · ":"FAST TRIP ")+(role==="conductor"?"Conductor":"Pasajeros")+" "+latest;
  copy.textContent=installed?"La app comprueba las nuevas versiones automáticamente. Si Android solicita confirmación, instala sobre la app actual, sin desinstalarla.":"Instala la versión oficial para recibir las próximas actualizaciones desde la propia aplicación.";
  notice.hidden=false;notice.querySelector("button").onclick=()=>{notice.hidden=true;try{if(installed)localStorage.setItem(key+"-until",String(Date.now()+15*60*1000));else localStorage.setItem(key,"dismissed");}catch{}};
 }
 async function check(){
  if(document.hidden||busy)return;busy=true;
  try{
   if(Date.now()-lastCheck>=5*60*1000){
    lastCheck=Date.now();
    try{
     const r=await fetch("https://api.github.com/repos/Ricardo45530/fast-trip/releases?per_page=30",{cache:"no-store"});
     if(!r.ok)throw Error("No disponible");
     const releases=await r.json();
     for(const release of releases){
      if(release.draft||release.prerelease||!release.tag_name?.startsWith(role+"-v")||!release.assets?.some(a=>a.name===asset&&a.state==="uploaded"))continue;
      const v=release.tag_name.slice(role.length+2);if(newer(v,latest))latest=v;
     }
    }catch{}
   }
   await display();
  }finally{busy=false;}
 }
 // El último APK publicado se muestra aunque GitHub limite temporalmente su API.
 void display();void check();
 setInterval(()=>void check(),60000);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)void check();});
 window.addEventListener("online",()=>void check());
 window.addEventListener("pageshow",()=>void check());
}
}
