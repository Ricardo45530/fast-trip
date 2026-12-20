// Staged only; deploy after Meta approves fast_trip_codigo_acceso and billing is operational.
// Auth is public only for the passwordless entry point; no privileged data leaves the server.
import {createClient} from 'npm:@supabase/supabase-js@2.49.1';
const url=Deno.env.get('SUPABASE_URL')!, key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, anon=Deno.env.get('SUPABASE_ANON_KEY')!;
const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const allowed=new Set(['https://ricardo45530.github.io','https://fasttripecuador.com','https://www.fasttripecuador.com']);
const digits=()=>{let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=4294000000);return String(n%1000000).padStart(6,'0');};
const hash=async(id:string,code:string)=>{const secret=Deno.env.get('FT_OTP_HMAC_SECRET');if(!secret||secret.length<32)throw Error('not_configured');const h=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',h,new TextEncoder().encode(id+':'+code))),x=>x.toString(16).padStart(2,'0')).join('');};
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'',cors={'Access-Control-Allow-Origin':allowed.has(origin)?origin:'https://ricardo45530.github.io','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin','Cache-Control':'no-store'};
 const out=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method!=='POST')return out({error:'Método no permitido'},405);
 if(!Deno.env.get('FT_OTP_ENABLED')||Deno.env.get('FT_OTP_ENABLED')!=='true')return out({error:'Acceso por código aún no disponible'},503);
 try{
  const raw=await req.text();if(raw.length>1200)return out({error:'Solicitud inválida'},400);
  const b=JSON.parse(raw);if(!['driver','passenger'].includes(b.role))return out({error:'Solicitud inválida'},400);
  if(b.op==='start'){
   const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
   if(email.length>254||!email.includes('@'))return out({error:'Correo inválido'},400);
   const id=crypto.randomUUID(),code=digits(), digest=await hash(id,code);
   const result=await db.rpc('ft_wa_login_start',{p_email:email,p_role:b.role,p_id:id,p_digest:digest});
   if(result.error)return out({error:'No se pudo iniciar el acceso'},503);
   if(result.data){
    const token=Deno.env.get('META_WHATSAPP_ACCESS_TOKEN');if(!token)return out({error:'Servicio no disponible'},503);
    const msg={messaging_product:'whatsapp',recipient_type:'individual',to:result.data,type:'template',template:{name:'fast_trip_codigo_acceso',language:{code:'es'},components:[{type:'body',parameters:[{type:'text',text:code}]},{type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:code}]}]}};
    const r=await fetch('https://graph.facebook.com/v27.0/1346453718561081/messages',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(msg),signal:AbortSignal.timeout(12000)});
    const j=await r.json();if(r.ok&&j.messages?.[0]?.id){const saved=await db.from('ft_whatsapp_login_challenges').update({sent_at:new Date().toISOString()}).eq('id',id);if(saved.error)return out({error:'No se pudo iniciar el acceso'},503);}
    else return out({error:'No se pudo enviar el código. Intenta más tarde.'},503);
   }
   return out({challenge:id,message:'Si tu cuenta está aprobada, recibirás el código en tu WhatsApp registrado.'});
  }
  if(b.op==='verify'){
   if(typeof b.challenge!=='string'||!/^[-0-9a-f]{36}$/.test(b.challenge)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))return out({error:'Código inválido'},400);
   const v=await db.rpc('ft_wa_login_verify',{p_id:b.challenge,p_digest:await hash(b.challenge,b.code),p_role:b.role}).maybeSingle();
   if(v.error)return out({error:'No se pudo verificar'},503);
   if(!v.data)return out({error:'Código incorrecto o vencido'},400);
   const link=await db.auth.admin.generateLink({type:'magiclink',email:v.data.email});
   const token=link.data?.properties?.hashed_token;
   if(link.error||link.data?.user?.id!==v.data.account_id||!token)return out({error:'No se pudo iniciar sesión'},503);
   const client=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
   const verified=await client.auth.verifyOtp({type:'magiclink',token_hash:token});
   const session=verified.data?.session;
   if(verified.error||!session||verified.data.user?.id!==v.data.account_id)return out({error:'No se pudo iniciar sesión'},503);
   const part=session.access_token.split('.')[1];const decoded=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')));
   if(!decoded.session_id)return out({error:'No se pudo iniciar sesión'},503);
   const saved=await db.from('ft_whatsapp_login_sessions').insert({session_id:decoded.session_id,user_id:v.data.account_id});
   if(saved.error){await client.auth.signOut();return out({error:'No se pudo iniciar sesión'},503);}
   return out({access_token:session.access_token,refresh_token:session.refresh_token});
  }
  return out({error:'Solicitud inválida'},400);
 }catch{return out({error:'Servicio temporalmente no disponible'},503);}
});
