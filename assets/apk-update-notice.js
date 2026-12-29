/* Role-specific signed APK notifications; never interrupt an active trip. */
(()=>{
const native=window.FastTripAppVersion;
const role=location.pathname.match(/\/(pasajeros|conductor)(?:\/|$)/)?.[1];
if(!role||(!native&&!/Android/i.test(navigator.userAgent)))return;
let installed="";try{installed=native?.installed?.()||"";}catch{}
if(!installed)return;
const fallback={conductor:"1.0.22",pasajeros:"1.0.18"}[role];
const asset=role==="conductor"?"FAST-TRIP-Conductor.apk":"FAST-TRIP-Pasajeros.apk";
const label=role==="conductor"?"Conductor":"Pasajeros";
const parts=v=>/^\d+\.\d+\.\d+$/.test(v||"")?v.split(".").map(Number):null;
function newer(a,b){const x=parts(a),y=parts(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;}
let latest=fallback,busy=false,lastCheck=0;
const box=document.createElement("aside");box.className="ft-apk-update ft-apk-compact";box.hidden=true;box.setAttribute("aria-label","Actualización FAST TRIP");box.innerHTML='<strong role="status"></strong><a class="ft-apk-link">Actualizar</a>';
document.querySelector("main")?.prepend(box);
const status=box.querySelector("strong"),link=box.querySelector("a");
const url=v=>"https://github.com/Ricardo45530/fast-trip/releases/download/"+role+"-v"+v+"/"+asset;
async function display(){
 if(!newer(latest,installed)){box.hidden=true;return;}
 let safe=false;try{safe=typeof window.ftCanAutoRefresh==="function"&&await window.ftCanAutoRefresh();}catch{}
 box.hidden=false;status.textContent="⬆ "+label+" "+latest+" disponible";
 link.href=url(latest);link.textContent=safe?"Actualizar":"Al finalizar";
 link.onclick=e=>{if(!safe){e.preventDefault();status.textContent="Actualización lista · finaliza tu viaje o jornada";}};
}
async function check(force=false){
 if(document.hidden||busy)return;busy=true;
 try{
  if(force||Date.now()-lastCheck>=180000){
   lastCheck=Date.now();
   try{
    const r=await fetch("https://raw.githubusercontent.com/Ricardo45530/fast-trip/ft-update-feed/updates/"+role+".json",{cache:"no-store"});
    if(!r.ok)throw Error("feed");const v=await r.json();if(v.role!==role||!parts(v.version))throw Error("role");
    if(newer(v.version,latest))latest=v.version;
   }catch{
    try{const r=await fetch("https://api.github.com/repos/Ricardo45530/fast-trip/releases?per_page=30",{cache:"no-store"});if(!r.ok)throw Error("releases");for(const release of await r.json()){if(release.draft||release.prerelease||!release.tag_name?.startsWith(role+"-v")||!release.assets?.some(a=>a.name===asset&&a.state==="uploaded"))continue;const v=release.tag_name.slice(role.length+2);if(newer(v,latest))latest=v;}}catch{}
   }
  }
  await display();
 }finally{busy=false;}
}
void check(true);setInterval(()=>void check(),30000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void check();});
window.addEventListener("online",()=>void check(true));
window.addEventListener("pageshow",()=>void check());
})();
