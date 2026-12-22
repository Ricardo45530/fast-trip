package ec.fasttrip.update;

import android.app.Activity;

public final class DirectUpdates {
    private DirectUpdates() {}
    public static void resume(Activity activity) {}
    public static boolean requestInstall(Activity activity) { return false; }
    public static void pause() {}
}
