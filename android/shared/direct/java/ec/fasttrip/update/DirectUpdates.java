package ec.fasttrip.update;

import android.app.Activity;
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
import android.os.PersistableBundle;
import java.lang.ref.WeakReference;
import android.provider.Settings;

import java.net.MalformedURLException;
import java.util.concurrent.TimeUnit;

public final class DirectUpdates {
    private static final int UPDATE_JOB = 8391;
    private static final int CHECK_JOB = 8392, INSTALL_JOB = 8393;
    private static WeakReference<Activity> visibleActivity = new WeakReference<>(null);
    static volatile boolean appVisible;
    private static boolean dialogVisible;

    private DirectUpdates() {}

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("direct_updates", Context.MODE_PRIVATE);
    }

    public static void resume(Activity activity) {
        appVisible = true;
        visibleActivity = new WeakReference<>(activity);
        if (dialogVisible) return;
        SharedPreferences prefs = preferences(activity);
        JobScheduler scheduler = activity.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(UPDATE_JOB) == null || !prefs.getBoolean("schedule_v2", false)) {
            prefs.edit().putBoolean("schedule_v2", true).apply();
            scheduler.schedule(new JobInfo.Builder(UPDATE_JOB, new ComponentName(activity, DirectUpdateJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                    .setRequiresDeviceIdle(true)
                    .setPersisted(true)
                    .setPeriodic(TimeUnit.HOURS.toMillis(4))
                    .build());
        }

        if (System.currentTimeMillis()-prefs.getLong("last_check_requested",0)>TimeUnit.MINUTES.toMillis(20)) {
            prefs.edit().putLong("last_check_requested",System.currentTimeMillis()).apply();
            schedule(activity,CHECK_JOB,"check");
        }
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()
                && !prefs.getBoolean("permission_explained", false)) {
            prefs.edit().putBoolean("permission_explained", true).apply();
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

    private static void showAvailable(Activity activity) {
        if(dialogVisible||activity.isFinishing()||!appVisible||driverJourneyActive(activity))return;
        SharedPreferences prefs=preferences(activity);
        String version = prefs.getString("confirmation_version", "");
        if (version.equals(prefs.getString("notice_version", ""))) return;
        try {
            String current = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName;
            if (ReleaseChannel.number(version) <= ReleaseChannel.number(current)) return;
            if (Build.VERSION.SDK_INT < 28) {
                Uri legacy=Uri.parse(ReleaseChannel.forPackage(activity.getPackageName()).apkUrl(version).toString());
                show(activity,new AlertDialog.Builder(activity).setTitle("Actualización de FAST TRIP").setMessage("Esta versión antigua de Android necesita confirmar la instalación desde el navegador.").setNegativeButton("Después",null).setPositiveButton("Actualizar",(d,b)->activity.startActivity(new Intent(Intent.ACTION_VIEW,legacy))));return;
            }
            show(activity, new AlertDialog.Builder(activity)
                    .setTitle("Actualización de FAST TRIP disponible")
                    .setMessage("La versión "+version+" está disponible. FAST TRIP descargará e instalará el archivo firmado; Android puede solicitar confirmación. Actualiza cuando no estés atendiendo un viaje.")
                    .setNegativeButton("Después", (dialog, button) -> prefs.edit().putString("notice_version", version).apply())
                    .setPositiveButton("Actualizar", (dialog, button) -> { if(!activity.getPackageManager().canRequestPackageInstalls()) { activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.fromParts("package",activity.getPackageName(),null))); } else { schedule(activity,INSTALL_JOB,"install"); } }));
        } catch (PackageManager.NameNotFoundException | MalformedURLException ignored) {
            // The running package and a version from the official feed should always be present.
        }
    }

    static void updateAvailable() { Activity a=visibleActivity.get(); if(a!=null&&appVisible&&!a.isFinishing())a.runOnUiThread(()->showAvailable(a)); }
    static boolean launchInstaller(Intent intent) { Activity a=visibleActivity.get(); if(a==null||!appVisible||a.isFinishing()||intent==null)return false; a.runOnUiThread(()->{try{a.startActivity(intent);}catch(Exception ignored){}});return true; }
    static boolean driverJourneyActive(Context context) {
        if(!"com.fasttrip.conductor".equals(context.getPackageName())) return false;
        try { return Boolean.TRUE.equals(Class.forName("ec.fasttrip.conductor.JourneyLocationService").getMethod("running").invoke(null)); } catch(Exception e) { return true; }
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
    }
}
