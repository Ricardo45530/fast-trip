package ec.fasttrip.conductor;

import android.Manifest;
import ec.fasttrip.background.TripMonitor;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.location.*;
import android.os.*;
import org.json.JSONObject;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

public class JourneyLocationService extends Service implements LocationListener {
 public static final String START="ec.fasttrip.conductor.LOCATION_START", STOP="ec.fasttrip.conductor.LOCATION_STOP", REFRESH="ec.fasttrip.conductor.LOCATION_REFRESH";
 private static final String CHANNEL="fasttrip_journey_location";
 private static volatile boolean running=false,pausedByUser=false;
 private static volatile JourneyRadio radio;
 public static final String RADIO_CONNECT="ec.fasttrip.conductor.RADIO_CONNECT", RADIO_STOP="ec.fasttrip.conductor.RADIO_STOP";
 public static boolean radioRunning(){JourneyRadio r=radio;return r!=null&&r.running();}
 public static String radioIdentity(){JourneyRadio r=radio;return r==null?"":r.identity();}
 public static boolean radioReady(){JourneyRadio r=radio;return r!=null&&r.ready();}
 public static String radioStartTransmission(boolean urgent){JourneyRadio r=radio;return r==null?"channel":r.startTransmission(urgent);}
 public static String radioTransmissionState(){JourneyRadio r=radio;return r==null?"channel":r.transmissionState();}
 public static void radioStopTransmission(){JourneyRadio r=radio;if(r!=null)r.stopTransmission();}
 public static void radioTalking(boolean active){JourneyRadio r=radio;if(r!=null)r.talking(active);}
 private void stopRadio(){JourneyRadio r=radio;radio=null;if(r!=null)r.stop();}
 public static boolean pausedByUser(){return pausedByUser;}
 public static void clearManualPause(){pausedByUser=false;}
 public static boolean running(){return running;}
 private volatile String token,apiKey;
 private LocationManager manager;
 private TripMonitor monitor;
 private final ExecutorService network=Executors.newSingleThreadExecutor();
 private long lastSent=0;
 private boolean busy=false;
 @Override public IBinder onBind(Intent intent){return null;}
 @Override public int onStartCommand(Intent intent,int flags,int id){
  if(intent==null||STOP.equals(intent.getAction())){if(intent!=null)pausedByUser=true;stopSelf();return START_NOT_STICKY;}
  if(RADIO_STOP.equals(intent.getAction())){stopRadio();return START_NOT_STICKY;}
  if(RADIO_CONNECT.equals(intent.getAction())){String radioId=intent.getStringExtra("radioToken");if(running&&token!=null&&apiKey!=null&&radioId!=null&&radioId.matches("[0-9a-f-]{36}")){if(radio==null||!radio.matches(radioId)){stopRadio();radio=new JourneyRadio(token,apiKey,radioId);radio.start();}else radio.refresh(token);}return START_NOT_STICKY;}
  if(REFRESH.equals(intent.getAction())){if(running){token=intent.getStringExtra("token");if(monitor!=null)monitor.refresh(token);if(radio!=null)radio.refresh(token);}else stopSelf();return START_NOT_STICKY;}
  token=intent.getStringExtra("token");apiKey=intent.getStringExtra("apiKey");
  if(token==null||apiKey==null){stopSelf();return START_NOT_STICKY;}
  if(running){if(monitor!=null)monitor.refresh(token);if(radio!=null)radio.refresh(token);return START_NOT_STICKY;}
  if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED){stopSelf();return START_NOT_STICKY;}
  try{
   NotificationManager nm=getSystemService(NotificationManager.class);
   if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(new NotificationChannel(CHANNEL,"GPS de jornada FAST TRIP",NotificationManager.IMPORTANCE_LOW));
   int pendingFlags=PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE;
   PendingIntent stop=PendingIntent.getService(this,71,new Intent(this,JourneyLocationService.class).setAction(STOP),pendingFlags);
   PendingIntent open=PendingIntent.getActivity(this,72,new Intent(this,MainActivity.class),pendingFlags);
   Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);
   b.setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("FAST TRIP · GPS de jornada").setContentText("GPS, avisos y radio durante tu jornada.").setOngoing(true).setContentIntent(open).addAction(android.R.drawable.ic_menu_close_clear_cancel,"Detener GPS",stop);
   if(Build.VERSION.SDK_INT>=29)startForeground(104,b.build(),android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION|android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);else startForeground(104,b.build());
   manager=(LocationManager)getSystemService(LOCATION_SERVICE);
   boolean fine=checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;
   boolean any=false;
   if(fine&&manager.isProviderEnabled(LocationManager.GPS_PROVIDER)){manager.requestLocationUpdates(LocationManager.GPS_PROVIDER,12000,0,this);any=true;}
   if(manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)){manager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER,12000,0,this);any=true;}
   if(!any){stopSelf();return START_NOT_STICKY;}running=true;
   monitor=new TripMonitor(this,MainActivity.class,true,()->new Handler(Looper.getMainLooper()).post(this::stopSelf));
   if(!monitor.configure(token,apiKey,null)){stopSelf();return START_NOT_STICKY;}monitor.start();
  }catch(Exception e){stopSelf();}
  return START_NOT_STICKY;
 }
 @Override public void onLocationChanged(Location loc){
  if(!running||busy||SystemClock.elapsedRealtime()-lastSent<12000)return;
  lastSent=SystemClock.elapsedRealtime();busy=true;
  final String access=token,key=apiKey;
  try {network.execute(()->{
   HttpURLConnection conn=null;boolean stop=false;
   try{
    conn=(HttpURLConnection)new URL("https://ftiuzwwshcocvkvtdngm.supabase.co/rest/v1/rpc/ft_record_driver_position").openConnection();
    conn.setRequestMethod("POST");conn.setConnectTimeout(10000);conn.setReadTimeout(10000);conn.setDoOutput(true);
    conn.setRequestProperty("apikey",key);conn.setRequestProperty("Authorization","Bearer "+access);conn.setRequestProperty("Content-Type","application/json");
    JSONObject json=new JSONObject().put("p_lat",loc.getLatitude()).put("p_lng",loc.getLongitude()).put("p_accuracy",loc.hasAccuracy()?Math.min(10000,loc.getAccuracy()):JSONObject.NULL);
    try(OutputStream out=conn.getOutputStream()){out.write(json.toString().getBytes(StandardCharsets.UTF_8));}
    int status=conn.getResponseCode();
    if(status==401||status==403)stop=true;
    if(status>=200&&status<300){try(BufferedReader in=new BufferedReader(new InputStreamReader(conn.getInputStream(),StandardCharsets.UTF_8))){stop="false".equals(in.readLine());}}
   }catch(Exception ignored){}finally{if(conn!=null)conn.disconnect();final boolean shouldStop=stop;new Handler(Looper.getMainLooper()).post(()->{busy=false;if(shouldStop)stopSelf();});}
  });}catch(RejectedExecutionException ignored){busy=false;}
 }
 @Override public void onProviderEnabled(String p){}
 @Override public void onProviderDisabled(String p){}
 @Override public void onStatusChanged(String p,int s,Bundle e){}
 @Override public void onDestroy(){running=false;stopRadio();token=null;apiKey=null;if(manager!=null)manager.removeUpdates(this);network.shutdownNow();if(monitor!=null)monitor.stop();stopForeground(true);super.onDestroy();}
}
