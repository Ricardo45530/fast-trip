package ec.fasttrip.background;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;
import org.json.*;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Read-only background trip updates using the signed-in user's JWT and existing RLS. */
public final class TripMonitor {
 public static volatile boolean foreground=false;
 private static final String BASE="https://ftiuzwwshcocvkvtdngm.supabase.co/rest/v1/";
 private static final String CHANNEL="fasttrip_trip_updates";
 private final Context context;
 private final Class<?> activity;
 private final boolean driver;
 private final Runnable finished;
 private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
 private final Map<String,String> seen=new HashMap<>();
 private volatile String token,key,tripId,uid;
 private volatile boolean closed=false;
 private boolean started=false;
 public TripMonitor(Context context,Class<?> activity,boolean driver,Runnable finished){
  this.context=context.getApplicationContext();this.activity=activity;this.driver=driver;this.finished=finished;
 }
 public synchronized boolean configure(String token,String key,String tripId){
  String id=subject(token);
  if(id==null||key==null||key.length()>4096||(!driver&&!validId(tripId)))return false;
  if(uid!=null&&!uid.equals(id))return false;
  this.uid=id;this.token=token;this.key=key;this.tripId=tripId;
  return true;
 }
 public void refresh(String token){if(Objects.equals(uid,subject(token)))this.token=token;}
 public synchronized void start(){if(!started&&!closed){started=true;worker.scheduleWithFixedDelay(this::poll,0,5,TimeUnit.SECONDS);}}
 public synchronized void stop(){closed=true;token=null;key=null;worker.shutdownNow();}
 private static boolean validId(String id){return id!=null&&id.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");}
 private static String subject(String jwt){
  try{if(jwt==null||jwt.length()>16384)return null;String[] p=jwt.split("\\.");if(p.length!=3)return null;
   String id=new JSONObject(new String(Base64.decode(p[1],Base64.URL_SAFE|Base64.NO_WRAP|Base64.NO_PADDING),StandardCharsets.UTF_8)).optString("sub");
   return validId(id)?id:null;
  }catch(Exception e){return null;}
 }
 private void notifyUpdate(String message,int id){
  if(closed||foreground)return;
  if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return;
  NotificationManager nm=context.getSystemService(NotificationManager.class);
  if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Avisos de viaje FAST TRIP",NotificationManager.IMPORTANCE_HIGH));
  PendingIntent open=PendingIntent.getActivity(context,901,new Intent(context,activity).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
  Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(context,CHANNEL):new Notification.Builder(context);
  b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("FAST TRIP").setContentText(message).setContentIntent(open).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE);
  if(Build.VERSION.SDK_INT<26)b.setDefaults(Notification.DEFAULT_ALL).setPriority(Notification.PRIORITY_HIGH);
  nm.notify(id,b.build());
 }
 private static final String WAIT="Queda un minuto de los cinco minutos de espera gratuita. Después se aplicará la tarifa de espera.";
 private boolean lastFreeMinute(JSONObject r){
  try{String arrival=r.optString("arrived_at","");if(arrival.isEmpty()||r.isNull("arrived_at"))return false;
   long age=System.currentTimeMillis()-java.time.OffsetDateTime.parse(arrival.replace(" ","T")).toInstant().toEpochMilli();return age>=240000&&age<300000;
  }catch(Exception e){return false;}
 }
 private void say(JSONObject r,String event,String text){TripAudio.announce(context,r.optString("id")+":"+event,text);}
 private String route(JSONObject r){String origin=r.optString("origin_text",""),destination=r.optString("destination_text","");return " Recogida: "+origin+". Destino: "+destination+".";}
 private String passengerName(String trip,String access,String api){
  HttpURLConnection c=null;
  try{c=(HttpURLConnection)new URL(BASE+"rpc/ft_driver_passenger_name").openConnection();c.setRequestMethod("POST");c.setDoOutput(true);c.setConnectTimeout(5000);c.setReadTimeout(5000);
   c.setRequestProperty("apikey",api);c.setRequestProperty("Authorization","Bearer "+access);c.setRequestProperty("Content-Type","application/json");
   try(OutputStream out=c.getOutputStream()){out.write(new JSONObject().put("p_trip_id",trip).toString().getBytes(StandardCharsets.UTF_8));}
   if(c.getResponseCode()!=200)return "";
   try(BufferedReader reader=new BufferedReader(new InputStreamReader(c.getInputStream(),StandardCharsets.UTF_8))){Object value=new JSONTokener(reader.readLine()).nextValue();return value instanceof String?(String)value:"";}
  }catch(Exception ex){return "";}finally{if(c!=null)c.disconnect();}
 }
 private void poll(){
  if(closed||token==null)return;
  String own=uid,t=tripId,access=token,api=key;
  HttpURLConnection c=null;
  try{
   String recent=java.time.Instant.ofEpochMilli(System.currentTimeMillis()-120000).toString();
   String filter=driver?"or=(and(status.eq.pending,driver_id.is.null),and(driver_id.eq."+own+",status.in.(accepted,in_progress)),and(driver_id.eq."+own+",status.in.(cancelled,completed),updated_at.gte."+recent+"))":"id=eq."+t+"&passenger_id=eq."+own;
   c=(HttpURLConnection)new URL(BASE+"trips?select=id,status,arrived_at,origin_text,destination_text&"+filter+"&limit=50").openConnection();
   c.setConnectTimeout(8000);c.setReadTimeout(8000);c.setRequestProperty("apikey",api);c.setRequestProperty("Authorization","Bearer "+access);
   int code=c.getResponseCode();
   if(code==401||code==403){if(Objects.equals(access,token)){notifyUpdate("Vuelve a FAST TRIP para renovar tu sesión.",905);finished.run();}return;}
   if(code!=200)return;
   StringBuilder body=new StringBuilder();try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),StandardCharsets.UTF_8))){String line;while((line=r.readLine())!=null){body.append(line);if(body.length()>100000)return;}}
   JSONArray rows=new JSONArray(body.toString());
   if(closed||!Objects.equals(own,uid)||!Objects.equals(t,tripId))return;
   Set<String> current=new HashSet<>();boolean terminal=false;
   for(int i=0;i<rows.length();i++){
    JSONObject r=rows.getJSONObject(i);String id=r.optString("id"),status=r.optString("status");
    if(!validId(id))continue;current.add(id);String sig=status+":"+r.optString("arrived_at","");String prior=seen.put(id,sig);
    if(!Objects.equals(prior,sig)){
     String msg=null;
     if(driver){if("pending".equals(status))msg="Nueva solicitud cercana. Abre Conductor para responder.";else if("accepted".equals(status))msg="Tienes un viaje asignado. Abre Conductor.";}
     else if("accepted".equals(status))msg=r.isNull("arrived_at")?"Tu conductor ha sido asignado.":"Tu conductor ha llegado.";
     else if("in_progress".equals(status))msg="Tu viaje está en curso.";
     else if("completed".equals(status))msg="Tu viaje ha finalizado.";
     else if("cancelled".equals(status)||"rejected".equals(status)||"no_driver".equals(status))msg="Tu solicitud cambió de estado. Abre Pasajeros.";
     if(msg!=null)notifyUpdate(msg,1000+(id.hashCode()&0x3fff));
     if(driver){
      if("pending".equals(status))say(r,"offer","FAST TRIP. Nueva solicitud de viaje."+route(r));
      if("accepted".equals(status)){String name=passengerName(id,access,api);if(!name.isEmpty())say(r,"assigned","Viaje aceptado. Pasajero: "+name+"."+route(r));}
      if("accepted".equals(status)&&!r.isNull("arrived_at"))say(r,"arrived","Llegada registrada. Comienzan los cinco minutos de espera gratuita.");
      if("in_progress".equals(status))say(r,"started","Viaje iniciado. Continúa hacia el destino confirmado.");
      if("completed".equals(status))say(r,"completed","Viaje finalizado. Gracias por conducir con FAST TRIP.");
      if("cancelled".equals(status))say(r,"cancelled","Se ha cancelado el viaje. Consulta FAST TRIP.");
     }else{
      if("accepted".equals(status)){say(r,"accepted","Tu viaje ha sido aceptado. Tu conductor FAST TRIP va en camino.");if(!r.isNull("arrived_at"))say(r,"arrived","Tu unidad FAST TRIP ha llegado. Verifica la placa y el PIN de abordaje.");}
      else if("in_progress".equals(status))say(r,"started","Tu viaje ha comenzado. Mantén tu cinturón abrochado.");
      else if("completed".equals(status))say(r,"completed","Tu viaje ha finalizado. Gracias por viajar con FAST TRIP. Déjanos tu calificación.");
      else if("cancelled".equals(status)||"rejected".equals(status)||"no_driver".equals(status))say(r,"cancelled","Tu solicitud ha cambiado de estado. Consulta FAST TRIP.");
     }
    }
    if("accepted".equals(status)&&lastFreeMinute(r))say(r,"wait-minute",WAIT);
    if(!driver&&!Arrays.asList("pending","offered","accepted","in_progress").contains(status))terminal=true;
   }
   seen.keySet().retainAll(current);
   if(!driver&&(terminal||rows.length()==0)){if(terminal)new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(finished,12000);else finished.run();}
  }catch(Exception ignored){}finally{if(c!=null)c.disconnect();}
 }
}
