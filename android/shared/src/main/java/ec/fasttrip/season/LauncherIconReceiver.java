package ec.fasttrip.season;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

public final class LauncherIconReceiver extends BroadcastReceiver {
    private static final ZoneId GUAYAQUIL = ZoneId.of("America/Guayaquil");
    private static final String LAUNCHER_PREFIX = ".launcher.";

    @Override
    public void onReceive(Context context, Intent intent) {
        refresh(context);
    }

    public static void refresh(Context context) {
        LocalDate today = LocalDate.now(GUAYAQUIL);
        updateLauncher(context, HolidayIcon.forDate(today));

        // Android can defer inexact alarms while idle. Opening the app also refreshes the icon.
        AlarmManager alarmManager = context.getSystemService(AlarmManager.class);
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0,
                new Intent(context, LauncherIconReceiver.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long midnight = today.plusDays(1).atStartOfDay(GUAYAQUIL).toInstant().toEpochMilli();
        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, midnight, alarm);
    }

    private static void updateLauncher(Context context, HolidayIcon activeIcon) {
        PackageManager packages = context.getPackageManager();
        String applicationId = context.getPackageName();
        int flags = PackageManager.DONT_KILL_APP;
        List<PackageManager.ComponentEnabledSetting> changes = new ArrayList<>();

        // Enable the replacement first on Android versions without atomic component changes.
        setIcon(packages, applicationId, activeIcon, true, flags, changes);
        for (HolidayIcon icon : HolidayIcon.values()) {
            if (icon != activeIcon) setIcon(packages, applicationId, icon, false, flags, changes);
        }

        if (Build.VERSION.SDK_INT >= 33 && !changes.isEmpty()) {
            packages.setComponentEnabledSettings(changes);
        }
    }

    private static void setIcon(PackageManager packages, String applicationId, HolidayIcon icon,
            boolean enabled, int flags, List<PackageManager.ComponentEnabledSetting> changes) {
        ComponentName component = new ComponentName(applicationId, applicationId + LAUNCHER_PREFIX + icon.name());
        int setting = packages.getComponentEnabledSetting(component);
        boolean currentlyEnabled = setting == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                ? icon == HolidayIcon.Standard : setting == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        if (currentlyEnabled == enabled) return;

        int newSetting = enabled ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
        if (Build.VERSION.SDK_INT >= 33) {
            changes.add(new PackageManager.ComponentEnabledSetting(component, newSetting, flags));
        } else {
            packages.setComponentEnabledSetting(component, newSetting, flags);
        }
    }
}
