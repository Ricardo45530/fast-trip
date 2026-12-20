/* FAST TRIP: refresco automático de recursos públicos; nunca guarda datos de cuentas. */
(()=>{
"use strict";
const CHECK_MS=60000, QUIET_MS=20000;
const baseline=new Map();let running=false, changed=false, lastInput=0, lastCheck=0, reloadScheduled=false;
const dirty=new WeakSet();
const visible=el=>!!el&&el.isConnected&&!el.closest('[hidden],.hidden')&&el.getClientRects().length>0;
document.addEventListener('input',e=>{const el=e.target;if(el?.matches?.('input,textarea,select')){dirty.add(el);lastInput=Date.now();}},true);
document.addEventListener('change',e=>{const el=e.target;if(el?.matches?.('input,textarea,select')){dirty.add(el);lastInput=Date.now();}},true);
document.addEventListener('reset',e=>{for(const el of e.target.querySelectorAll('input,textarea,select'))dirty.delete(el);},true);
const resourceSet=()=>{
 const out=new Set([new URL('./index.html',location.href).href]);
 const add=value=>{if(!value)return;try{const url=new URL(value,location.href);if(url.origin!==location.origin||!(/\.(?:js|css|html|webmanifest|png|jpg|jpeg|webp|svg|woff2)$/i.test(url.pathname)))return;url.hash='';out.add(url.href);}catch{}};
 document.querySelectorAll('script[src],link[rel="stylesheet"][href],link[rel="manifest"][href],img[src]').forEach(el=>add(el.src||el.href));
 for(const r of performance.getEntriesByType('resource'))if(['script','link','css','img'].includes(r.initiatorType))add(r.name);
 return Array.from(out).slice(0,40);
};
async function fingerprint(url){
 const response=await fetch(url,{method:'HEAD',cache:'no-store',credentials:'same-origin'});
 if(!response.ok)throw Error('resource unavailable');
 const etag=response.headers.get('etag'), modified=response.headers.get('last-modified'),size=response.headers.get('content-length');
 if(etag||modified)return [etag||'',modified||'',size||''].join('|');
 // Static public text files only: if HEAD lacks headers, compare content.
 if(!/\.(?:html|js|css|webmanifest)$/i.test(new URL(url).pathname))return null;
 const body=await fetch(url,{cache:'no-store',credentials:'same-origin'});
 if(!body.ok)throw Error('resource unavailable');
 const bytes=await body.arrayBuffer();
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function safe(){
 if(document.hidden||!navigator.onLine||document.querySelector('dialog[open]')||Date.now()-lastInput<QUIET_MS)return false;
 const focused=document.activeElement;if(focused?.matches?.('input,textarea,select,[contenteditable=true]'))return false;
 for(const el of document.querySelectorAll('input,textarea,select'))if(dirty.has(el)&&visible(el)&&el.type!=='button'&&el.type!=='submit'&&((el.type==='checkbox'||el.type==='radio')?el.checked:!!el.value))return false;
 try{return typeof window.ftCanAutoRefresh==='function'&&await window.ftCanAutoRefresh()===true;}catch{return false;}
}
async function apply(){
 if(!changed||reloadScheduled||!await safe()||document.hidden||Date.now()-lastInput<QUIET_MS)return;
 reloadScheduled=true;
 const url=new URL(location.href);
 url.searchParams.set('ft_reload',Date.now().toString(36));
 // Preserve the existing auth/storage session; ignore recovery flows in the safety callback.
 location.replace(url.href);
}
async function check(force=false){
 if(running||document.hidden||!navigator.onLine)return;
 if(changed){await apply();return;}
 if(!force&&Date.now()-lastCheck<CHECK_MS)return;
 running=true;lastCheck=Date.now();
 try{
  const resources=resourceSet();for(let i=0;i<resources.length;i+=6)await Promise.allSettled(resources.slice(i,i+6).map(async url=>{
   const hash=await fingerprint(url);if(hash===null)return;
   if(baseline.has(url)&&baseline.get(url)!==hash)changed=true;
   baseline.set(url,hash);
  }));
 }finally{running=false;}
 await apply();
}
window.ftAutomaticRefresh=()=>void check(true);
if(document.readyState==='complete')void check(true);else window.addEventListener('load',()=>void check(true),{once:true});
setInterval(()=>void check(false),CHECK_MS);
setInterval(()=>{if(changed)void apply();},5000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check(true);});
window.addEventListener('online',()=>void check(true));
window.addEventListener('pageshow',()=>void check(true));
})();
