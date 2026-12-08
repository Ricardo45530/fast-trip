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
import android.provider.Settings;

import java.net.MalformedURLException;
import java.util.concurrent.TimeUnit;

public final class DirectUpdates {
    private static final int UPDATE_JOB = 8391;
    static volatile boolean appVisible;
    private static boolean dialogVisible;

    private DirectUpdates() {}

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("direct_updates", Context.MODE_PRIVATE);
    }

    public static void resume(Activity activity) {
        appVisible = true;
        if (dialogVisible) return;
        SharedPreferences prefs = preferences(activity);
        JobScheduler scheduler = activity.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(UPDATE_JOB) == null) {
            scheduler.schedule(new JobInfo.Builder(UPDATE_JOB, new ComponentName(activity, DirectUpdateJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                    .setRequiresDeviceIdle(true)
                    .setPersisted(true)
                    .setPeriodic(TimeUnit.DAYS.toMillis(1))
                    .build());
        }

        if (Build.VERSION.SDK_INT >= 31 && !activity.getPackageManager().canRequestPackageInstalls()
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

        String version = prefs.getString("confirmation_version", "");
        if (version.equals(prefs.getString("notice_version", ""))) return;
        try {
            String current = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName;
            if (ReleaseChannel.number(version) <= ReleaseChannel.number(current)) return;
            Uri url = Uri.parse(ReleaseChannel.forPackage(activity.getPackageName()).apkUrl(version).toString());
            show(activity, new AlertDialog.Builder(activity)
                    .setTitle("Actualización de FAST TRIP disponible")
                    .setMessage("Android requiere tu intervención para instalar esta versión.")
                    .setNegativeButton("Después", (dialog, button) -> prefs.edit().putString("notice_version", version).apply())
                    .setPositiveButton("Actualizar", (dialog, button) -> activity.startActivity(new Intent(Intent.ACTION_VIEW, url))));
        } catch (PackageManager.NameNotFoundException | MalformedURLException ignored) {
            // The running package and a version from the official feed should always be present.
        }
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
