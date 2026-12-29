package ec.fasttrip.update;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.Manifest;
import android.app.AlertDialog;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import java.lang.ref.WeakReference;
import android.provider.Settings;
import android.widget.Toast;

import java.net.MalformedURLException;
import java.util.concurrent.TimeUnit;

public final class DirectUpdates {
    private static final int UPDATE_JOB = 8391;
    private static final int CHECK_JOB = 8392, INSTALL_JOB = 8393, AUTO_JOB = 8394;
    private static WeakReference<Activity> visibleActivity = new WeakReference<>(null);
    static volatile boolean appVisible;
    private static boolean dialogVisible;
    private static final Handler handler = new Handler(Looper.getMainLooper());
    private static final long FOREGROUND_MS = TimeUnit.MINUTES.toMillis(3);
    private static final Runnable foregroundCheck = new Runnable() {
        @Override public void run() {
            Activity a = visibleActivity.get();
            if (!appVisible || a == null || a.isFinishing()) return;
            requestCheck(a);
            showAvailable(a);
            handler.postDelayed(this, FOREGROUND_MS);
        }
    };

    private DirectUpdates() {}

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("direct_updates", Context.MODE_PRIVATE);
    }

    public static void resume(Activity activity) {
        appVisible = true;
        visibleActivity = new WeakReference<>(activity);
        handler.removeCallbacks(foregroundCheck);
        handler.postDelayed(foregroundCheck, FOREGROUND_MS);
        SharedPreferences prefs = preferences(activity);
        JobScheduler scheduler = activity.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(UPDATE_JOB) == null || !prefs.getBoolean("schedule_v3", false)) {
            prefs.edit().putBoolean("schedule_v3", true).apply();
            scheduler.schedule(new JobInfo.Builder(UPDATE_JOB, new ComponentName(activity, DirectUpdateJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .setPeriodic(TimeUnit.MINUTES.toMillis(15))
                    .build());
        }

        if (dialogVisible || journeyActive(activity)) { requestCheck(activity); notifyAvailable(activity, preferences(activity).getString("confirmation_version","")); return; }
        if (Build.VERSION.SDK_INT >= 28 && activity.getPackageManager().canRequestPackageInstalls() && System.currentTimeMillis() < prefs.getLong("requested_install_until", 0)) {
            prefs.edit().remove("requested_install_until").apply();
            schedule(activity, INSTALL_JOB, "install");
            return;
        }
        requestCheck(activity);
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()
                && System.currentTimeMillis()-prefs.getLong("permission_notice_at",0)>TimeUnit.DAYS.toMillis(1)) {
            prefs.edit().putLong("permission_notice_at", System.currentTimeMillis()).apply();
            show(activity, new AlertDialog.Builder(activity)
                    .setTitle("Actualizaciones automáticas de FAST TRIP")
                    .setMessage("Autoriza a FAST TRIP a instalar sus actualizaciones firmadas. Android puede pedirte confirmar una actualización.")
                    .setNegativeButton("Ahora no", null)
                    .setPositiveButton("Abrir ajustes", (dialog, button) -> activity.startActivity(
                            new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.fromParts("package", activity.getPackageName(), null)))));
            return;
        }

        showAvailable(activity);
    }

    private static void requestCheck(Activity a) {
        SharedPreferences prefs = preferences(a);
        long now = System.currentTimeMillis();
        if (now - prefs.getLong("last_check_requested_v3", 0) >= FOREGROUND_MS) {
            prefs.edit().putLong("last_check_requested_v3", now).apply();
            schedule(a, CHECK_JOB, "check");
        }
    }

    // The caller has selected its own role's official update link. The job selects
    // the release exclusively from the installed package and checks its signature.
    public static boolean requestInstall(Activity activity) {
        if (Build.VERSION.SDK_INT < 28) return false;
        if (journeyActive(activity)) {
            Toast.makeText(activity, "Actualiza al finalizar tu viaje o jornada.", Toast.LENGTH_LONG).show();
            return true;
        }
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            preferences(activity).edit().putLong("requested_install_until", System.currentTimeMillis()+TimeUnit.MINUTES.toMillis(5)).apply();
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.fromParts("package", activity.getPackageName(), null)));
            return true;
        }
        preferences(activity).edit().remove("requested_install_until").apply();
        schedule(activity, INSTALL_JOB, "install");
        Toast.makeText(activity, "Comprobando la actualización de " + activity.getApplicationInfo().loadLabel(activity.getPackageManager()), Toast.LENGTH_LONG).show();
        return true;
    }

    private static void showAvailable(Activity activity) {
        if(dialogVisible||activity.isFinishing()||!appVisible||journeyActive(activity))return;
        SharedPreferences prefs=preferences(activity);
        String version = prefs.getString("confirmation_version", "");
        if (version.equals(prefs.getString("notice_version", "")) && System.currentTimeMillis() < prefs.getLong("notice_until", 0)) return;
        try {
            String current = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName;
            if (ReleaseChannel.number(version) <= ReleaseChannel.number(current)) return;
            if (Build.VERSION.SDK_INT < 28) {
                Uri legacy=Uri.parse(ReleaseChannel.forPackage(activity.getPackageName()).apkUrl(version).toString());
                show(activity,new AlertDialog.Builder(activity).setTitle("Actualización de FAST TRIP").setMessage("Esta versión antigua de Android necesita confirmar la instalación desde el navegador.").setNegativeButton("Después",null).setPositiveButton("Actualizar",(d,b)->activity.startActivity(new Intent(Intent.ACTION_VIEW,legacy))));return;
            }
            show(activity, new AlertDialog.Builder(activity)
                    .setTitle("Actualización de "+activity.getApplicationInfo().loadLabel(activity.getPackageManager())+" disponible")
                    .setMessage("La versión "+version+" está disponible. FAST TRIP descargará e instalará el archivo firmado; Android puede solicitar confirmación. Actualiza cuando no estés atendiendo un viaje.")
                    .setNegativeButton("Después", (dialog, button) -> prefs.edit().putString("notice_version", version).putLong("notice_until", System.currentTimeMillis()+TimeUnit.MINUTES.toMillis(15)).apply())
                    .setPositiveButton("Actualizar", (dialog, button) -> requestInstall(activity)));
        } catch (PackageManager.NameNotFoundException | MalformedURLException ignored) {
            // The running package and a version from the official feed should always be present.
        }
    }

    static void updateAvailable(Context context,String version) {
        notifyAvailable(context,version);
        Activity a=visibleActivity.get(); if(a!=null&&appVisible&&!a.isFinishing())a.runOnUiThread(()->showAvailable(a));
    }
    static void notifyAvailable(Context context,String version){
        try {
            String current=context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionName;
            if(ReleaseChannel.number(version)<=ReleaseChannel.number(current))return;
            if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return;
            NotificationManager nm=context.getSystemService(NotificationManager.class);
            if(nm==null||!nm.areNotificationsEnabled())return;
            String channel="fasttrip_updates";
            if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(new NotificationChannel(channel,"Actualizaciones FAST TRIP",NotificationManager.IMPORTANCE_DEFAULT));
            Intent launch=context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            if(launch==null)return;
            PendingIntent open=PendingIntent.getActivity(context,8394,launch,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(context,channel):new Notification.Builder(context);
            nm.notify(8394,b.setSmallIcon(context.getApplicationInfo().icon).setContentTitle("FAST TRIP · Actualización "+version)
             .setContentText("Se instalará automáticamente cuando no estés en viaje o jornada.").setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).build());
        }catch(Exception ignored){}
    }
    static boolean launchInstaller(Intent intent) { Activity a=visibleActivity.get(); if(a==null||!appVisible||a.isFinishing()||intent==null)return false; a.runOnUiThread(()->{try{a.startActivity(intent);}catch(Exception ignored){}});return true; }
    static boolean journeyActive(Context context) {
        String service;
        if ("com.fasttrip.conductor".equals(context.getPackageName())) service = "ec.fasttrip.conductor.JourneyLocationService";
        else if ("com.fasttrip.pasajeros".equals(context.getPackageName())) service = "ec.fasttrip.pasajeros.PassengerTripService";
        else return true;
        try { return Boolean.TRUE.equals(Class.forName(service).getMethod("running").invoke(null)); } catch(Exception e) { return true; }
    }
    private static void schedule(Context c,int id,String mode) {
        PersistableBundle extra=new PersistableBundle();extra.putString("mode",mode);
        JobScheduler scheduler=c.getSystemService(JobScheduler.class);
        scheduler.schedule(new JobInfo.Builder(id,new ComponentName(c,DirectUpdateJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setExtras(extra).build());
    }
    private static void show(Activity activity, AlertDialog.Builder builder) {
        dialogVisible = true;
        AlertDialog dialog = builder.create();
        dialog.setOnDismissListener(ignored -> dialogVisible = false);
        dialog.show();
    }

    public static void pause() {
        appVisible = false;
        handler.removeCallbacks(foregroundCheck);
        Activity a=visibleActivity.get();if(a!=null&&!journeyActive(a)){
            PersistableBundle extra=new PersistableBundle();extra.putString("mode","background");
            a.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(AUTO_JOB,new ComponentName(a,DirectUpdateJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(20000).setExtras(extra).build());
        }
    }
}
