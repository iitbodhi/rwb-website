package in.roninwb.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.os.Handler;
import android.os.Looper;

import com.google.android.gms.location.CurrentLocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.maps.model.LatLng;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * "Pick a route" (Android Auto Part 2): 2–3 motorcycle routes to the chosen place, from Google's Routes API.
 *
 *  - computeRoutes straight from the phone with the app's Android key (same headers as NavPlaces, no Supabase egress),
 *    travelMode TWO_WHEELER + TRAFFIC_AWARE + alternatives. Google bills it as "Compute Routes Enterprise" (two-wheeler
 *    routing): 7,000 free a month in India (checked 2 Dec 2026), so every call first gets a pass from the RWB server
 *    (setup file 116: 4,000 a month RWB-wide, 15 per rider per day). No pass → the Navigation SDK picks the route.
 *  - Each route comes with a route token. Navigation follows the chosen one (RwbNav: CustomRoutesOptions). The
 *    destination waypoint must be the same in both calls: the place id when there is one, else the point.
 *  - A token is for one start point at one time: older than 30 min, or the rider moved 2 km+ from where it was worked
 *    out → work the routes out again.
 */
final class NavRoutes {
    static final long FRESH_MS = 30 * 60 * 1000L;
    static final float FRESH_M = 2000f;
    static final int MAX = 3;

    static final class Route {
        String token, via, poly, label; long s; int m;
        boolean best = false;                          /* Google's own first choice: directions stay free to follow live traffic */
        int[] fly = new int[0];                        /* where flyovers start: points of poly (RouteWatch) */
        JSONObject json() {
            JSONObject o = new JSONObject();
            try {
                o.put("token", token); o.put("s", s); o.put("m", m);
                if (via != null) o.put("via", via);
                if (poly != null) o.put("poly", poly);
                if (label != null) o.put("label", label);
                if (best) o.put("best", true);
                o.put("text", text(this));
            } catch (Exception ignored) { }
            return o;
        }
    }

    /** "2 h 10 min · 112 km · via NH 10" */
    static String text(Route r) { return dur(r.s) + " · " + km(r.m) + (r.via != null && !r.via.isEmpty() ? " · via " + r.via : ""); }
    static String dur(long s) {
        long min = Math.max(1, Math.round(s / 60.0));
        return min >= 60 ? (min / 60) + " h" + (min % 60 > 0 ? " " + (min % 60) + " min" : "") : min + " min";
    }
    static String km(int m) { return m < 10000 ? String.format(Locale.US, "%.1f km", m / 1000.0) : Math.round(m / 1000.0) + " km"; }

    private static final ExecutorService io = Executors.newSingleThreadExecutor();
    private static final Handler main = new Handler(Looper.getMainLooper());

    /** Routes from (oLat, oLng) to the place. Errors: "key", "net", "none" (no route), "google:<code>…". */
    static void compute(Context c, double oLat, double oLng, NavPlaces.Place to, NavPlaces.Done<List<Route>> done) { compute(c, oLat, oLng, to, false, done); }
    private static volatile boolean noFly = false;   /* Google refused the flyover question (experimental): stop asking */
    /** watch = for a running trip (RouteWatch): an exact line and India's flyovers on it. */
    static void compute(Context c, double oLat, double oLng, NavPlaces.Place to, boolean watch, NavPlaces.Done<List<Route>> done) {
        final Context app = c.getApplicationContext();
        io.execute(() -> {
            List<Route> out = new ArrayList<>(); String err = null;
            try {
                String k = NavPlaces.key(app);
                if (k == null) err = "key";
                else {
                    JSONObject origin = new JSONObject().put("location", new JSONObject().put("latLng",
                        new JSONObject().put("latitude", oLat).put("longitude", oLng)));
                    JSONObject dest = to.id != null ? new JSONObject().put("placeId", to.id)
                        : new JSONObject().put("location", new JSONObject().put("latLng", new JSONObject().put("latitude", to.lat).put("longitude", to.lng)));
                    JSONObject body = new JSONObject().put("origin", origin).put("destination", dest)
                        .put("travelMode", "TWO_WHEELER").put("routingPreference", "TRAFFIC_AWARE")
                        .put("computeAlternativeRoutes", true).put("languageCode", "en-IN").put("regionCode", "in").put("units", "METRIC");
                    final String url = "https://routes.googleapis.com/directions/v2:computeRoutes";
                    String fields = "routes.routeToken,routes.duration,routes.distanceMeters,routes.description,routes.polyline.encodedPolyline,routes.routeLabels";
                    if (watch) body.put("polylineQuality", "HIGH_QUALITY");
                    boolean askFly = watch && !noFly;
                    if (askFly) body.put("extraComputations", new JSONArray().put("FLYOVER_INFO_ON_POLYLINE"));
                    String[] r = NavPlaces.http(app, "POST", url, k, askFly ? fields + ",routes.polylineDetails.flyoverInfo" : fields, body.toString());
                    int code = Integer.parseInt(r[0]);
                    if (askFly && code == 400) {   /* not offered here: the routes without flyovers */
                        noFly = true; body.remove("extraComputations");
                        r = NavPlaces.http(app, "POST", url, k, fields, body.toString());
                        code = Integer.parseInt(r[0]);
                    }
                    if (code <= 0) err = "net";
                    else if (code >= 300) err = "google:" + code + NavPlaces.why(r[1]);
                    else {
                        JSONArray a = new JSONObject(r[1]).optJSONArray("routes");
                        if (a != null) for (int i = 0; i < a.length() && out.size() < MAX; i++) {
                            JSONObject o = a.optJSONObject(i); if (o == null) continue;
                            Route x = new Route();
                            x.token = o.optString("routeToken", null);
                            if (x.token == null || x.token.isEmpty()) continue;
                            x.s = secs(o.optString("duration", "0s"));
                            x.m = o.optInt("distanceMeters", 0);
                            x.via = o.optString("description", "").trim();
                            if (x.via.isEmpty()) x.via = null;
                            JSONObject pl = o.optJSONObject("polyline");
                            x.poly = pl == null ? null : pl.optString("encodedPolyline", null);
                            JSONArray lb = o.optJSONArray("routeLabels");
                            if (lb != null) for (int j = 0; j < lb.length(); j++) if ("DEFAULT_ROUTE".equals(lb.optString(j))) { x.label = "Best route"; x.best = true; }
                            x.fly = flyovers(o.optJSONObject("polylineDetails"));
                            out.add(x);
                        }
                        if (out.isEmpty()) err = "none";
                    }
                }
            } catch (Exception e) { err = "net"; }
            final List<Route> res = out; final String e2 = err;
            main.post(() -> done.done(res, e2));
        });
    }

    private static int[] flyovers(JSONObject det) {
        JSONArray a = det == null ? null : det.optJSONArray("flyoverInfo");
        if (a == null) return new int[0];
        int[] out = new int[a.length()]; int n = 0;
        for (int i = 0; i < a.length(); i++) {
            JSONObject f = a.optJSONObject(i);
            if (f == null || !"EXISTS".equals(f.optString("flyoverPresence"))) continue;
            JSONObject ix = f.optJSONObject("polylinePointIndex");
            if (ix != null) out[n++] = ix.optInt("startIndex", 0);   /* 0 is left out of the answer */
        }
        return java.util.Arrays.copyOf(out, n);
    }

    private static long secs(String d) {
        try { return Math.round(Double.parseDouble(d.replace("s", "").trim())); } catch (Exception e) { return 0; }
    }

    /** Where the phone is now (last fix up to 2 min old, else a fresh one, up to 15 s). null = no permission / no fix. */
    @SuppressLint("MissingPermission")
    static void here(Context c, NavPlaces.Done<Location> done) {
        final Context app = c.getApplicationContext();
        Location known = CarService.here(app);
        if (known != null && (known.getTime() == 0 || System.currentTimeMillis() - known.getTime() < 120000L)) { done.done(known, null); return; }
        boolean ok = app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || app.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!ok) { done.done(null, "here"); return; }
        try {
            CurrentLocationRequest req = new CurrentLocationRequest.Builder().setPriority(Priority.PRIORITY_BALANCED_POWER_ACCURACY)
                .setMaxUpdateAgeMillis(120000L).setDurationMillis(15000L).build();
            LocationServices.getFusedLocationProviderClient(app).getCurrentLocation(req, null)
                .addOnSuccessListener(l -> { if (l != null) CarService.lastKnown = l; done.done(l, l == null ? "here" : null); })
                .addOnFailureListener(e -> done.done(null, "here"));
        } catch (Throwable t) { done.done(null, "here"); }
    }

    /** The route saved with a place can still be used from here (30 min, 2 km). */
    static boolean fresh(NavPlaces.Place p, Location here) {
        if (p == null || p.rtToken == null || System.currentTimeMillis() - p.rtAt > FRESH_MS) return false;
        if (here == null || Double.isNaN(p.rtLat)) return true;
        float[] d = new float[1];
        Location.distanceBetween(here.getLatitude(), here.getLongitude(), p.rtLat, p.rtLng, d);
        return d[0] <= FRESH_M;
    }

    /** Google's encoded polyline → points. */
    static List<LatLng> decode(String s) {
        List<LatLng> out = new ArrayList<>();
        if (s == null) return out;
        int i = 0, lat = 0, lng = 0, n = s.length();
        try {
            while (i < n) {
                int b, shift = 0, res = 0;
                do { b = s.charAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < n);
                lat += (res & 1) != 0 ? ~(res >> 1) : (res >> 1);
                shift = 0; res = 0;
                do { b = s.charAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < n);
                lng += (res & 1) != 0 ? ~(res >> 1) : (res >> 1);
                out.add(new LatLng(lat / 1e5, lng / 1e5));
            }
        } catch (Exception ignored) { }
        return out;
    }

    private NavRoutes() { }
}
