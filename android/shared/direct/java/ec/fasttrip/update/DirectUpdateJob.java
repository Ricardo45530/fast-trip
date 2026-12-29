package ec.fasttrip.update;

import android.app.PendingIntent;
import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

public final class DirectUpdateJob extends JobService {
    static final String EXTRA_VERSION = "fasttrip.update.version";
    private static final long MAX_APK_BYTES = 20 * 1024 * 1024;
    private volatile Thread worker;
    private static final java.util.concurrent.atomic.AtomicBoolean CHECKING = new java.util.concurrent.atomic.AtomicBoolean(false);

    @Override
    public boolean onStartJob(JobParameters params) {
        final String mode=params.getExtras().getString("mode", "background");
        if(!CHECKING.compareAndSet(false,true)){
            if(!"install".equals(mode))return false;
            // An explicit update must not be dropped if an automatic check is running.
            new android.os.Handler(android.os.Looper.getMainLooper()).post(()->jobFinished(params,true));
            return true;
        }
        worker = new Thread(() -> {
            try {
                checkForUpdate(mode);
            } catch (IOException | JSONException | PackageManager.NameNotFoundException | RuntimeException error) {
                Log.w("FastTripUpdate", "No se pudo completar la comprobación de actualización", error);
            } finally {
                CHECKING.set(false);
                if (worker == Thread.currentThread()) jobFinished(params, false);
            }
        }, "fast-trip-update");
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        Thread running = worker;
        worker = null;
        if (running != null) running.interrupt();
        return true;
    }

    private void checkForUpdate(String mode) throws IOException, JSONException, PackageManager.NameNotFoundException {
        boolean explicit="install".equals(mode), checkOnly="check".equals(mode);
        if (!explicit&&!checkOnly&&(DirectUpdates.appVisible||DirectUpdates.journeyActive(this))) return;
        PackageManager packages = getPackageManager();
        PackageInfo installed = packages.getPackageInfo(getPackageName(), 0);
        ReleaseChannel channel = ReleaseChannel.forPackage(getPackageName());
        String version = findNewVersion(channel, installed.versionName);
        if (version == null) return;
        if (checkOnly || Build.VERSION.SDK_INT < 28 || !packages.canRequestPackageInstalls()) {
            DirectUpdates.preferences(this).edit().putString("confirmation_version", version).apply();
            DirectUpdates.updateAvailable(this,version);
            return;
        }

        File file = File.createTempFile("fast-trip-update-", ".apk", getCacheDir());
        try {
            try (OutputStream output = new FileOutputStream(file)) {
                transfer(channel.apkUrl(version), output, MAX_APK_BYTES);
            }
            PackageInfo archive = packages.getPackageArchiveInfo(file.getAbsolutePath(),
                    PackageManager.GET_SIGNING_CERTIFICATES);
            PackageInfo current = packages.getPackageInfo(getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (archive == null || !getPackageName().equals(archive.packageName)
                    || !version.equals(archive.versionName) || archive.getLongVersionCode() <= current.getLongVersionCode()
                    || !sameSigners(current, archive)) {
                throw new IOException("El APK no coincide con la versión o la firma instalada");
            }
            if ((explicit||!DirectUpdates.appVisible) && !DirectUpdates.journeyActive(this) && !Thread.currentThread().isInterrupted()) install(file, version,explicit);
        } finally {
            file.delete();
        }
    }

    private static boolean sameSigners(PackageInfo current, PackageInfo archive) {
        if (current.signingInfo == null || archive.signingInfo == null) return false;
        Signature[] expected = current.signingInfo.getApkContentsSigners();
        Signature[] received = archive.signingInfo.getApkContentsSigners();
        return expected != null && expected.length == 1 && Arrays.equals(expected, received);
    }

    private String findNewVersion(ReleaseChannel channel, String installed) throws IOException, JSONException {
        try {
            ByteArrayOutputStream feed = new ByteArrayOutputStream();
            transfer(new URL("https://raw.githubusercontent.com/"+ReleaseChannel.REPOSITORY+"/ft-update-feed/updates/"+channel.role+".json"),feed,4096);
            JSONObject release=new JSONObject(new String(feed.toByteArray(),StandardCharsets.UTF_8));
            String v=release.optString("version");
            if(channel.role.equals(release.optString("role")) && ReleaseChannel.number(v)>ReleaseChannel.number(installed))return v;
            if(channel.role.equals(release.optString("role")) && ReleaseChannel.number(v)==ReleaseChannel.number(installed))return null;
        } catch(IOException|JSONException ignored) { /* fall back to the public release list */ }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        transfer(new URL("https://api.github.com/repos/" + ReleaseChannel.REPOSITORY + "/releases?per_page=30"),
                output, 1024 * 1024);
        JSONArray releases = new JSONArray(new String(output.toByteArray(), StandardCharsets.UTF_8));
        long highest = ReleaseChannel.number(installed);
        String newest = null;
        String prefix = channel.role + "-v";
        for (int i = 0; i < releases.length(); i++) {
            JSONObject release = releases.getJSONObject(i);
            String tag = release.optString("tag_name");
            if (release.optBoolean("draft") || release.optBoolean("prerelease") || !tag.startsWith(prefix)) continue;
            String version = tag.substring(prefix.length());
            long number = ReleaseChannel.number(version);
            if (number > highest && hasApk(release.getJSONArray("assets"), channel.asset)) {
                highest = number;
                newest = version;
            }
        }
        return newest;
    }

    private static boolean hasApk(JSONArray assets, String expectedName) throws JSONException {
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            if (expectedName.equals(asset.optString("name")) && "uploaded".equals(asset.optString("state"))) return true;
        }
        return false;
    }

    private static void transfer(URL url, OutputStream output, long maxBytes) throws IOException {
        for (int redirects = 0; redirects <= 3; redirects++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || (!"github.com".equals(host) && !"api.github.com".equals(host) && !"raw.githubusercontent.com".equals(host)
                    && !"release-assets.githubusercontent.com".equals(host) && !"objects.githubusercontent.com".equals(host))) {
                throw new IOException("Origen de descarga no autorizado");
            }
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15_000);
                connection.setReadTimeout(15_000);
                connection.setRequestProperty("User-Agent", "FAST-TRIP-Android-Updates");
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Redirección de descarga incompleta");
                    url = new URL(url, location);
                    continue;
                }
                if (status != 200) throw new IOException("El servidor de actualizaciones respondió " + status);
                try (InputStream input = connection.getInputStream()) {
                    copy(input, output, maxBytes);
                }
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Demasiadas redirecciones de descarga");
    }

    private static void copy(InputStream input, OutputStream output, long limit) throws IOException {
        byte[] buffer = new byte[16 * 1024];
        long bytes = 0;
        int count;
        while ((count = input.read(buffer)) != -1) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
            bytes += count;
            if (bytes > limit) throw new IOException("El archivo de actualización excede el límite");
            output.write(buffer, 0, count);
        }
    }

    private void install(File file, String version, boolean explicit) throws IOException {
        PackageInstaller installer = getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(getPackageName());
        params.setSize(file.length());
        if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(params);
        boolean committed = false;
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream input = new FileInputStream(file);
                 OutputStream output = session.openWrite("base.apk", 0, file.length())) {
                copy(input, output, MAX_APK_BYTES);
                session.fsync(output);
            }
            if ((!explicit&&DirectUpdates.appVisible)||DirectUpdates.journeyActive(this)||Thread.currentThread().isInterrupted()) return;
            Intent result = new Intent(this, UpdateResultReceiver.class).putExtra(EXTRA_VERSION, version).putExtra("explicit",explicit);
            PendingIntent callback = PendingIntent.getBroadcast(this, id, result,
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0));
            session.commit(callback.getIntentSender());
            committed = true;
        } finally {
            if (!committed) installer.abandonSession(id);
        }
    }
}
