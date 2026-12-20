import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {X509Certificate,createPublicKey,verify} from "node:crypto";
import {Buffer} from "node:buffer";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const allowed=new Set(["https://ricardo45530.github.io","https://fasttripecuador.com","https://www.fasttripecuador.com"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(message:string):never{throw new Error(message);}
function bytes(s:string){return Buffer.from(s,"base64");}
function check(r:any){if(r.error)throw new Error("No se pudo completar la operación.");return r.data;}
type ASN={cls:number;tag:number;value:Uint8Array;children:ASN[]};
function der(b:Uint8Array):ASN {let pos=0;function read(end:number,depth:number):ASN{if(depth>24||pos>=end)fail("Certificado inválido");let first=b[pos++],tag=first&31;if(tag===31){tag=0;let n=0,v;do{if(pos>=end||++n>5)fail("Etiqueta inválida");v=b[pos++];tag=tag*128+(v&127);}while(v&128);}if(pos>=end)fail("Longitud inválida");let size=b[pos++];if(size&128){let n=size&127;if(!n||n>4||pos+n>end)fail("Longitud inválida");size=0;while(n--)size=size*256+b[pos++];}let start=pos,stop=pos+size;if(stop>end||stop<pos)fail("Certificado inválido");let children:ASN[]=[];if(first&32){while(pos<stop)children.push(read(stop,depth+1));}else pos=stop;return{cls:first>>6,tag,value:b.subarray(start,stop),children};}const result=read(b.length,0);if(pos!==b.length)fail("Certificado inválido");return result;}
const int=(n?:ASN)=>{if(!n||n.value.length>6||!n.value.length)return -1;let result=0;for(const x of n.value)result=result*256+x;return result;};
const tag=(n:ASN,id:number)=>n.children.find(c=>c.cls===2&&c.tag===id);
const value=(n:ASN,id:number)=>tag(n,id)?.children[0];
const eq=(x:Uint8Array,y:Uint8Array)=>Buffer.from(x).equals(Buffer.from(y));
let cache:{until:number,roots:X509Certificate[],rev:any}|null=null;
async function trust(){if(cache&&cache.until>Date.now())return cache;
 const [a,b]=await Promise.all([fetch("https://android.googleapis.com/attestation/root",{signal:AbortSignal.timeout(8000)}),fetch("https://android.googleapis.com/attestation/status",{signal:AbortSignal.timeout(8000)})]);if(!a.ok||!b.ok)fail("No se pudo confirmar la seguridad del dispositivo; intenta más tarde.");
 const roots=(await a.json() as string[]).flatMap(s=>{try{return [new X509Certificate(s)]}catch{return []}});const rev=(await b.json()).entries;if(!roots.length||!rev)fail("No se pudo confirmar la seguridad del dispositivo.");
 cache={until:Date.now()+300000,roots,rev};return cache;
}
async function attest(chain:string[],nonce:string){
 if(!Array.isArray(chain)||chain.length<2||chain.length>8||chain.some(s=>typeof s!=="string"||s.length>30000))fail("Certificación Android inválida");
 const cs=chain.map(s=>new X509Certificate(bytes(s))), {roots,rev}=await trust(), end=cs[cs.length-1];
 const root=roots.find(r=>eq(end.raw,r.raw)|| (end.checkIssued(r)&&end.verify(r.publicKey)));if(!root)fail("Teléfono sin certificación de seguridad compatible");
 const now=Date.now();const used=eq(end.raw,root.raw)?cs:[...cs,root];
 for(let i=0;i<used.length;i++){const c=used[i];const serial=c.serialNumber.toLowerCase().replace(/^0+/,"");if(rev[serial]||rev[c.serialNumber.toLowerCase()])fail("Certificación del dispositivo revocada");if(now<Date.parse(c.validFrom)||now>Date.parse(c.validTo))fail("Certificación del dispositivo vencida");if(i+1<used.length){const parent=used[i+1];if(!parent.ca||!c.checkIssued(parent)||!c.verify(parent.publicKey))fail("Cadena de certificación inválida");}}
 // KeyDescription OID 1.3.6.1.4.1.11129.2.1.17. Trust the first attestation from the root, never an injected leaf.
 const oid="2b06010401d679020111";let found:ASN|null=null,foundAt=-1;
 for(let i=used.length-1;i>=0;i--){const tbs=der(used[i].raw).children[0];const ext=tag(tbs,3)?.children[0]?.children||[];const e=ext.find(x=>Buffer.from(x.children[0]?.value||[]).toString("hex")===oid);if(e){found=der(e.children[e.children.length-1].value);foundAt=i;break;}}
 if(!found||foundAt!==0)fail("No se pudo certificar la clave biométrica");
 const k=found.children;if(k.length!==8||![1,2].includes(int(k[1]))||![1,2].includes(int(k[3]))||!eq(k[4].value,Buffer.from(nonce,"utf8")))fail("Certificación no vinculada a esta solicitud");
 const hw=k[7],sw=k[6],rootOfTrust=value(hw,704), purpose=value(hw,1), digest=value(hw,5), padding=value(hw,6);
 if(!purpose?.children.some(x=>int(x)===2)||int(value(hw,2))!==1||int(value(hw,3))<2048||!digest?.children.some(x=>int(x)===4)||!padding?.children.some(x=>int(x)===5)||int(value(hw,702))!==0||tag(hw,503)||tag(sw,503)||int(value(hw,504))!==2||(tag(hw,505)&&int(value(hw,505))!==0)||tag(sw,505)||!rootOfTrust||rootOfTrust.children[1]?.value[0]!==255||int(rootOfTrust.children[2])!==0)fail("El teléfono no permite biometría fuerte por operación con arranque verificado");
 const app=value(sw,709)||value(hw,709);if(!app)fail("No se pudo certificar la aplicación");
 const appId=der(app.value),packages=appId.children[0]?.children||[];
 if(!packages.some(p=>new TextDecoder().decode(p.children[0].value)==="com.fasttrip.conductor"))fail("Aplicación no autorizada");
 return {key:cs[0].publicKey.export({type:"spki",format:"der"}).toString("base64"),serials:used.map(c=>c.serialNumber.toLowerCase().replace(/^0+/,""))};
}
function validSignature(key:string,nonce:string,signature:string){if(typeof signature!=="string"||signature.length>2000)return false;return verify("sha256",Buffer.from(nonce,"utf8"),createPublicKey({key:bytes(key),type:"spki",format:"der"}),bytes(signature));}
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"",headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Origin":allowed.has(origin)?origin:"https://ricardo45530.github.io","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
 const res=(v:any,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST"||(origin&&!allowed.has(origin)))return res({error:"Solicitud no autorizada"},403);
 try{
  const jwt=req.headers.get("authorization")?.replace(/^Bearer /i,"");if(!jwt)return res({error:"Inicia sesión"},401);
  const {data:{user},error}=await db.auth.getUser(jwt);if(error||!user)return res({error:"Sesión inválida"},401);
  const claims=JSON.parse(Buffer.from(jwt.split(".")[1],"base64url").toString());const sid=claims.session_id;if(!uuid.test(sid||"")||check(await db.rpc("ft_device_session_active",{p_user:user.id,p_session:sid}))!==true)return res({error:"Sesión inválida"},401);
  const p=check(await db.from("profiles").select("role,status").eq("id",user.id).maybeSingle());if(p?.status!=="approved"||!["admin","driver"].includes(p.role))return res({error:"Acceso no autorizado"},403);
  const body=await req.text();if(body.length>260000)return res({error:"Solicitud demasiado grande"},413);const b=JSON.parse(body);
  if(p.role==="admin"){
   if(b.op==="list"){const rows=check(await db.from("ft_driver_devices").select("id,driver_id,code,status,created_at,approved_at").in("status",["pending","approved"]).order("created_at",{ascending:false}).limit(200));const ids=[...new Set(rows.map((x:any)=>x.driver_id))];const profiles=ids.length?check(await db.from("profiles").select("id,full_name").in("id",ids)):[];return res({devices:rows.map((x:any)=>({...x,label:profiles.find((q:any)=>q.id===x.driver_id)?.full_name||"Conductor"}))});}
   if(b.op==="review"&&uuid.test(b.device_id||"")&&typeof b.approve==="boolean"){if(b.approve){const d=check(await db.from("ft_driver_devices").select("code,status").eq("id",b.device_id).maybeSingle());if(d?.status!=="pending"||typeof b.code!=="string"||d.code!==b.code)fail("Código de autorización incorrecto");}const ok=check(await db.rpc("ft_device_admin_review",{p_device:b.device_id,p_admin:user.id,p_approve:b.approve}));return res({ok});}
   return res({error:"Operación inválida"},400);
  }
  if(user.app_metadata?.fast_trip_play_test)return res({error:"No disponible en pruebas"},403);
  if(b.op==="status"){const devices=check(await db.from("ft_driver_devices").select("id,code,status,created_at,approved_at").eq("driver_id",user.id).order("created_at",{ascending:false}).limit(20));return res({devices});}
  if(b.op==="challenge"){
   if(!["register","verify"].includes(b.purpose))fail("Operación inválida");
   const prev=check(await db.from("ft_device_challenges").select("created_at").eq("driver_id",user.id).maybeSingle());if(prev&&Date.now()-Date.parse(prev.created_at)<3500)fail("Espera unos segundos antes de volver a intentar");
   let deviceId=crypto.randomUUID();if(b.purpose==="verify"){if(!uuid.test(b.device_id||""))fail("Teléfono inválido");const d=check(await db.from("ft_driver_devices").select("id,status").eq("id",b.device_id).eq("driver_id",user.id).maybeSingle());if(d?.status!=="approved")fail("El teléfono no está autorizado");deviceId=d.id;}
   const id=crypto.randomUUID(),nonce=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
   check(await db.from("ft_device_challenges").upsert({driver_id:user.id,id,auth_session:sid,device_id:deviceId,purpose:b.purpose,nonce,created_at:new Date().toISOString(),expires_at:new Date(Date.now()+120000).toISOString()}));
   return res({id,device_id:deviceId,nonce});
  }
  if(b.op==="finish"){
   if(!uuid.test(b.id||""))fail("Solicitud inválida");const challenge=check(await db.from("ft_device_challenges").select("*").eq("driver_id",user.id).eq("id",b.id).eq("auth_session",sid).maybeSingle());if(!challenge||Date.parse(challenge.expires_at)<=Date.now())fail("La solicitud venció; intenta de nuevo");
   let key:string,serials:string[]=[];
   if(challenge.purpose==="register"){const a=await attest(b.chain,challenge.nonce);key=a.key;serials=a.serials;}
   else {const d=check(await db.from("ft_driver_devices").select("public_key,status,attestation_serials").eq("id",challenge.device_id).eq("driver_id",user.id).maybeSingle());if(d?.status!=="approved")fail("Teléfono no autorizado");const rev=(await trust()).rev;if(d.attestation_serials.some((s:string)=>rev[s]))fail("Certificación revocada");key=d.public_key;}
   if(!validSignature(key,challenge.nonce,b.signature))fail("No se validó la biometría");
   const consumed=check(await db.from("ft_device_challenges").delete().eq("driver_id",user.id).eq("id",challenge.id).eq("auth_session",sid).gt("expires_at",new Date().toISOString()).select("id").maybeSingle());if(!consumed)fail("Solicitud ya utilizada");
   if(challenge.purpose==="register"){const code=String(100000+(crypto.getRandomValues(new Uint32Array(1))[0]%900000));check(await db.from("ft_driver_devices").insert({id:challenge.device_id,driver_id:user.id,public_key:key,attestation_serials:serials,code,status:"pending"}));return res({pending:true,code,device_id:challenge.device_id});}
   check(await db.from("ft_device_shift_proofs").upsert({driver_id:user.id,device_id:challenge.device_id,auth_session:sid,expires_at:new Date(Date.now()+90000).toISOString()}));return res({verified:true});
  }
  return res({error:"Operación inválida"},400);
 }catch(e){return res({error:e instanceof Error?e.message:"No se pudo verificar"},400);}
});
