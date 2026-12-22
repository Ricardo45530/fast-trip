package ec.fasttrip.pasajeros;

import android.app.*;
import android.content.*;
import android.os.*;
import android.content.pm.ServiceInfo;
import ec.fasttrip.background.TripMonitor;

public class PassengerTripService extends Service {
 public static final String START="ec.fasttrip.passenger.START",STOP="ec.fasttrip.passenger.STOP",REFRESH="ec.fasttrip.passenger.REFRESH";
 private static final String CHANNEL="fasttrip_passenger_trip";
 private static volatile boolean running=false;
 public static boolean running(){return running;}
 private TripMonitor monitor;
 @Override public IBinder onBind(Intent i){return null;}
 @Override public int onStartCommand(Intent i,int flags,int startId){
  if(i==null||STOP.equals(i.getAction())){stopSelf();return START_NOT_STICKY;}
  if(REFRESH.equals(i.getAction())){if(monitor!=null)monitor.refresh(i.getStringExtra("token"));return START_NOT_STICKY;}
  try{
   NotificationManager nm=getSystemService(NotificationManager.class);
   if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Seguimiento de viaje FAST TRIP",NotificationManager.IMPORTANCE_LOW));
   PendingIntent open=PendingIntent.getActivity(this,81,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
   PendingIntent stop=PendingIntent.getService(this,82,new Intent(this,PassengerTripService.class).setAction(STOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
   Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);
   b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("FAST TRIP · Seguimiento de viaje").setContentText("Recibiendo cambios del viaje en segundo plano.").setOngoing(true).setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(open).addAction(android.R.drawable.ic_menu_close_clear_cancel,"Detener seguimiento",stop);
   if(Build.VERSION.SDK_INT>=29)startForeground(105,b.build(),ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);else startForeground(105,b.build());
   if(monitor==null)monitor=new TripMonitor(this,MainActivity.class,false,()->new Handler(Looper.getMainLooper()).post(this::stopSelf));
   if(!monitor.configure(i.getStringExtra("token"),i.getStringExtra("apiKey"),i.getStringExtra("tripId"))){stopSelf();return START_NOT_STICKY;}
   running=true;monitor.start();
  }catch(Exception e){stopSelf();}
  return START_NOT_STICKY;
 }
 @Override public void onTimeout(int startId,int fgsType){stopSelf();}
 @Override public void onDestroy(){running=false;if(monitor!=null)monitor.stop();stopForeground(true);super.onDestroy();}
}
