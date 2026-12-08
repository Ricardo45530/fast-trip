package ec.fasttrip.update;

import java.net.MalformedURLException;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class ReleaseChannel {
    static final String REPOSITORY = "Ricardo45530/fast-trip";
    private static final Pattern VERSION = Pattern.compile("(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})");
    final String role;
    final String asset;

    private ReleaseChannel(String role, String asset) {
        this.role = role;
        this.asset = asset;
    }

    static ReleaseChannel forPackage(String packageName) {
        return switch (packageName) {
            case "com.fasttrip.conductor" -> new ReleaseChannel("conductor", "FAST-TRIP-Conductor.apk");
            case "com.fasttrip.pasajeros" -> new ReleaseChannel("pasajeros", "FAST-TRIP-Pasajeros.apk");
            default -> throw new IllegalArgumentException("Paquete FAST TRIP desconocido");
        };
    }

    URL apkUrl(String version) throws MalformedURLException {
        if (number(version) < 0) throw new MalformedURLException("Versión inválida");
        return new URL("https://github.com/" + REPOSITORY + "/releases/download/"
                + role + "-v" + version + "/" + asset);
    }

    static long number(String version) {
        Matcher match = VERSION.matcher(version == null ? "" : version);
        if (!match.matches()) return -1;
        long major = Long.parseLong(match.group(1));
        long minor = Long.parseLong(match.group(2));
        long patch = Long.parseLong(match.group(3));
        return (major * 1_000_000L + minor) * 1_000_000L + patch;
    }
}
