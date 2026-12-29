package ec.fasttrip.update;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

public final class UpdateResultReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status != PackageInstaller.STATUS_PENDING_USER_ACTION && status != PackageInstaller.STATUS_FAILURE_BLOCKED) return;
        DirectUpdates.preferences(context).edit()
                .putString("confirmation_version", intent.getStringExtra(DirectUpdateJob.EXTRA_VERSION))
                .apply();
        DirectUpdates.notifyAvailable(context,intent.getStringExtra(DirectUpdateJob.EXTRA_VERSION));
        if(status==PackageInstaller.STATUS_PENDING_USER_ACTION && intent.getBooleanExtra("explicit",false)) {
            Intent confirmation=intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if(DirectUpdates.launchInstaller(confirmation))return;
        }
        int session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
        if (session >= 0) {
            try {
                context.getPackageManager().getPackageInstaller().abandonSession(session);
            } catch (SecurityException ignored) {
                // Android already closed the session.
            }
        }
    }
}
