package in.roninwb.twa;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * "Ride to…" (Android Auto Part 1): where a rider wants to go, shared by the phone app and the car screen.
 *
 *  - Search: Google Places API (New) Autocomplete, called straight from the phone with the app's Android key (no
 *    Supabase egress). Every search box first gets a pass from the RWB server (setup file 115, monthly cap);
 *    a pass allows MAX typing requests (counted here) and one pick. Picking a place = one Place Details call that asks
 *    only for its location (ends Google's session, so the typing requests are free).
 *  - Shared text (Share → RWB from Google Maps / WhatsApp) and geo: links: coordinates are read from the text or the
 *    link; Google's short links are followed here (no key, no cost). Only a name with no coordinates needs a search.
 *  - The destination store: SharedPreferences rwb_nav_dest (the place waiting for the bike screen, 6 h) and the last
 *    10 places (rwb_nav_recent), kept on the phone only.
 */
final class NavPlaces {
    static final int MAX = 12;                       /* typing requests per pass (file 115 caps passes) */
    static final long WAIT_MS = 6 * 3600 * 1000L;    /* a destination waits 6 h for the bike screen */
    private static final String DEST = "rwb_nav_dest", RECENT = "rwb_nav_recent";

    static final class Place {
        String name, addr, id; double lat = Double.NaN, lng = Double.NaN; long at; int metres = -1;
        /* the route picked on the phone (Part 2, NavRoutes): its token, words, line, when and from where */
        boolean rtBest;   /* the phone's pick is Google's best route (build 76): not locked, it follows live traffic */
        String rtToken, rtText, rtVia, rtPoly; long rtAt, rtS; int rtM; double rtLat = Double.NaN, rtLng = Double.NaN;
        /* an RWB event's ride plan (Part 3): stops on the way [{name, lat, lng, placeId?}], the event, the card's title */
        JSONArray stops; long event; String title, planAt;
        boolean hasStops() { return stops != null && stops.length() > 0; }
        String planKey() { return event + "|" + (planAt == null ? "" : planAt); }
        String stopName(int i) { JSONObject x = stops == null ? null : stops.optJSONObject(i); return x == null ? "Stop " + (i + 1) : x.optString("name", "Stop " + (i + 1)); }
        String heading() { return title != null && !title.isEmpty() ? title : "Ride to " + name; }
        boolean hasLL() { return !Double.isNaN(lat) && !Double.isNaN(lng); }
        JSONObject json() { return json(true); }
        JSONObject json(boolean withRoute) {
            JSONObject o = new JSONObject();
            try {
                o.put("name", name == null ? "" : name);
                if (addr != null) o.put("addr", addr);
                if (id != null) o.put("placeId", id);
                if (hasLL()) { o.put("lat", lat); o.put("lng", lng); }
                if (at > 0) o.put("at", at);
                if (metres >= 0) o.put("m", metres);
                if (withRoute && hasStops()) o.put("stops", stops);   /* Recent keeps the place only */
                if (withRoute && event > 0) o.put("event", event);
                if (withRoute && title != null) o.put("title", title);
                if (withRoute && planAt != null) o.put("planAt", planAt);
                if (withRoute && rtToken == null && hasStops()) {   /* the RWB team's route (file 121): its words and line */
                    if (rtVia != null) o.put("routeVia", rtVia);
                    if (rtPoly != null) o.put("routePoly", rtPoly);
                }
                if (withRoute && rtToken != null) {
                    o.put("routeToken", rtToken); o.put("routeAt", rtAt);
                    if (rtBest) o.put("routeBest", true);
                    if (rtM > 0) o.put("routeM", rtM);
                    if (rtS > 0) o.put("routeS", rtS);
                    if (rtText != null) o.put("routeText", rtText);
                    if (rtVia != null) o.put("routeVia", rtVia);
                    if (rtPoly != null) o.put("routePoly", rtPoly);
                    if (!Double.isNaN(rtLat)) { o.put("routeLat", rtLat); o.put("routeLng", rtLng); }
                }
            } catch (Exception ignored) { }
            return o;
        }
        static Place from(JSONObject o) {
            if (o == null) return null;
            Place p = new Place();
            p.name = o.optString("name", ""); p.addr = o.optString("addr", null); p.id = o.optString("placeId", null);
            if (p.id != null && p.id.isEmpty()) p.id = null;
            if (p.addr != null && p.addr.isEmpty()) p.addr = null;
            if (o.has("lat") && o.has("lng")) { p.lat = o.optDouble("lat"); p.lng = o.optDouble("lng"); }
            p.at = o.optLong("at", 0);
            p.stops = cleanStops(o.optJSONArray("stops"));
            p.event = o.optLong("event", 0);
            p.title = o.optString("title", null); if (p.title != null && p.title.isEmpty()) p.title = null;
            p.planAt = o.optString("planAt", null);
            String t = o.optString("routeToken", "");
            if (t.isEmpty() && p.stops != null) {
                p.rtVia = o.optString("routeVia", null); if (p.rtVia != null && p.rtVia.isEmpty()) p.rtVia = null;
                p.rtPoly = o.optString("routePoly", null); if (p.rtPoly != null && p.rtPoly.isEmpty()) p.rtPoly = null;
            }
            if (!t.isEmpty()) {
                p.rtToken = t; p.rtAt = o.optLong("routeAt", 0); p.rtBest = o.optBoolean("routeBest", false);
                p.rtM = o.optInt("routeM", 0); p.rtS = o.optLong("routeS", 0);
                p.rtText = o.optString("routeText", null); p.rtVia = o.optString("routeVia", null); p.rtPoly = o.optString("routePoly", null);
                if (o.has("routeLat") && o.has("routeLng")) { p.rtLat = o.optDouble("routeLat"); p.rtLng = o.optDouble("routeLng"); }
            }
            if (p.name.isEmpty()) p.name = "Destination";
            return p;
        }
    }

    /** Stops as the app sends them ({name, lat, lng, placeId | place_id}); bad ones are dropped, at most 8. */
    static final String VIA = "On the RWB route";
    static JSONArray cleanStops(JSONArray a) {
        if (a == null) return null;
        JSONArray out = new JSONArray();
        for (int i = 0; i < a.length() && out.length() < 8; i++) {
            JSONObject x = a.optJSONObject(i); if (x == null) continue;
            double la = x.optDouble("lat"), ln = x.optDouble("lng");
            if (Double.isNaN(la) || Double.isNaN(ln)) continue;
            try {
                JSONObject y = new JSONObject().put("name", x.optString("name", "Stop " + (out.length() + 1))).put("lat", la).put("lng", ln);
                String id = x.optString("placeId", x.optString("place_id", ""));
                if (!id.isEmpty()) y.put("placeId", id);
                if (x.optBoolean("via", false)) y.put("via", true);   /* a point on the team's route (file 121), not a stop */
                if (x.has("h")) y.put("h", x.optInt("h", -1));
                out.put(y);
            } catch (Exception ignored) { }
        }
        return out.length() == 0 ? null : out;
    }

    /** An RWB event's ride plan ({dest, stops}, from the server) as a place with stops. */
    static Place fromPlan(long event, String eventTitle, JSONObject plan) {
        if (plan == null) return null;
        JSONObject d = plan.optJSONObject("dest");
        if (d == null) return null;
        Place p = new Place();
        p.name = d.optString("name", "Destination"); p.addr = d.optString("addr", null);
        p.id = d.optString("place_id", null); if (p.id != null && p.id.isEmpty()) p.id = null;
        p.lat = d.optDouble("lat"); p.lng = d.optDouble("lng");
        if (!p.hasLL()) return null;
        p.event = event;   /* stops were dropped (Bodhi, 2 Dec 2026): the plan is the destination */ p.planAt = plan.optString("at", "");
        p.title = "RWB ride: " + p.name;
        p.at = System.currentTimeMillis();
        /* the team's route (file 121): points on it that every rider's directions pass through */
        JSONObject rt = plan.optJSONObject("route");
        if (rt != null) {
            JSONArray via = rt.optJSONArray("via"), st = new JSONArray();
            if (via != null) for (int i = 0; i < via.length() && i < 3; i++) {
                JSONObject v = via.optJSONObject(i); if (v == null) continue;
                try { st.put(new JSONObject().put("name", VIA).put("lat", v.optDouble("lat")).put("lng", v.optDouble("lng")).put("via", true).put("h", v.optInt("h", -1))); } catch (Exception ignored) { }
            }
            p.stops = cleanStops(st);
            if (p.stops != null) {
                p.rtVia = rt.optString("text", null); if (p.rtVia != null && p.rtVia.isEmpty()) p.rtVia = null;
                p.rtPoly = rt.optString("poly", null); if (p.rtPoly != null && p.rtPoly.isEmpty()) p.rtPoly = null;
            }
        }
        return p;
    }

    /* ---------- the destination store ---------- */
    /** The place waiting for the bike screen (set in the last 6 h), or null. */
    static Place waiting(Context c) {
        try {
            String s = c.getSharedPreferences(DEST, 0).getString("dest", null);
            Place p = s == null ? null : Place.from(new JSONObject(s));
            if (p == null || System.currentTimeMillis() - p.at > WAIT_MS || !p.hasLL()) return null;
            return p;
        } catch (Exception e) { return null; }
    }
    static void setWaiting(Context c, Place p) {
        p.at = System.currentTimeMillis();
        c.getSharedPreferences(DEST, 0).edit().putString("dest", p.json().toString()).apply();
        remember(c, p);
        Runnable r = onDest; if (r != null) main.post(r);
    }
    static void clearWaiting(Context c) { c.getSharedPreferences(DEST, 0).edit().remove("dest").apply(); }
    static volatile Runnable onDest;   /* the car screen, while it shows: a new destination arrived */

    static JSONArray recent(Context c) {
        try { return new JSONArray(c.getSharedPreferences(RECENT, 0).getString("list", "[]")); } catch (Exception e) { return new JSONArray(); }
    }
    static void remember(Context c, Place p) {
        if (p == null || !p.hasLL()) return;
        JSONArray old = recent(c), out = new JSONArray();
        out.put(p.json(false));   /* Recent keeps the place, never a route (tokens go stale) */
        for (int i = 0; i < old.length() && out.length() < 10; i++) {
            Place q = Place.from(old.optJSONObject(i));
            if (q == null || !q.hasLL()) continue;
            boolean same = (p.id != null && p.id.equals(q.id)) || (Math.abs(q.lat - p.lat) < 0.0005 && Math.abs(q.lng - p.lng) < 0.0005);
            if (!same) out.put(q.json(false));
        }
        c.getSharedPreferences(RECENT, 0).edit().putString("list", out.toString()).apply();
    }
    static void forget(Context c, int index) {
        JSONArray old = recent(c), out = new JSONArray();
        for (int i = 0; i < old.length(); i++) if (i != index) out.put(old.opt(i));
        c.getSharedPreferences(RECENT, 0).edit().putString("list", out.toString()).apply();
    }

    /* ---------- saved places (Bodhi, 22 Dec 2026): Home, Work and starred ----------
       The web app owns the list (kept on this phone only, never on a server) and hands us a copy for the bike screen. */
    private static final String SAVED = "rwb_nav_saved";
    static JSONArray saved(Context c) {
        try { return new JSONArray(c.getSharedPreferences(SAVED, 0).getString("list", "[]")); } catch (Exception e) { return new JSONArray(); }
    }
    static void setSaved(Context c, JSONArray a) {
        JSONArray out = new JSONArray();
        for (int i = 0; a != null && i < a.length() && out.length() < 30; i++) {
            JSONObject o = a.optJSONObject(i); Place p = o == null ? null : Place.from(o);
            if (p == null || !p.hasLL()) continue;
            try { out.put(p.json(false).put("kind", o.optString("kind", "star"))); } catch (Exception ignored) { }
        }
        c.getSharedPreferences(SAVED, 0).edit().putString("list", out.toString()).apply();
    }
    static boolean isSaved(JSONArray sv, Place p) {
        for (int i = 0; i < sv.length(); i++) {
            JSONObject o = sv.optJSONObject(i); if (o == null) continue;
            if (Math.abs(o.optDouble("lat", 99) - p.lat) < 0.0005 && Math.abs(o.optDouble("lng", 999) - p.lng) < 0.0005) return true;
        }
        return false;
    }
    /** any word of the name begins with what was typed */
    static boolean starts(String name, String typed) {
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        return n.startsWith(typed) || n.contains(" " + typed);
    }

    /* ---------- Google calls (background thread; answers on the main thread) ---------- */
    private static final ExecutorService io = Executors.newSingleThreadExecutor();
    private static final Handler main = new Handler(Looper.getMainLooper());
    interface Done<T> { void done(T result, String error); }
    private static final Map<String, Integer> used = new HashMap<>();   /* requests per search token */

    static String key(Context c) {
        try {
            ApplicationInfo ai = c.getPackageManager().getApplicationInfo(c.getPackageName(), PackageManager.GET_META_DATA);
            return ai.metaData == null ? null : ai.metaData.getString("com.google.android.geo.API_KEY");
        } catch (Exception e) { return null; }
    }
    /* Every signing certificate the phone reports for this app (current, past, APK signers), as SHA-1 in capitals
       without colons: the form Google wants in X-Android-Cert (checked 2 Dec 2026 against the RWB key). The one Google
       accepts is remembered. */
    private static java.util.List<String> certs;
    private static int certOk = 0;
    @SuppressWarnings("deprecation")
    static java.util.List<String> certs(Context c) {
        if (certs != null) return certs;
        java.util.LinkedHashSet<String> out = new java.util.LinkedHashSet<>();
        PackageManager pm = c.getPackageManager();
        try {
            if (Build.VERSION.SDK_INT >= 28) {
                PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                if (pi.signingInfo != null) {
                    Signature[] h = pi.signingInfo.getSigningCertificateHistory();
                    if (h != null) for (int i = h.length - 1; i >= 0; i--) out.add(sha1(h[i]));
                    Signature[] a = pi.signingInfo.getApkContentsSigners();
                    if (a != null) for (Signature x : a) out.add(sha1(x));
                }
            }
        } catch (Throwable ignored) { }
        try {
            Signature[] old = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES).signatures;
            if (old != null) for (Signature x : old) out.add(sha1(x));
        } catch (Throwable ignored) { }
        out.remove(null);
        return certs = new java.util.ArrayList<>(out);
    }
    private static String sha1(Signature s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-1").digest(s.toByteArray());
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format(Locale.ROOT, "%02X", b));
            return sb.toString();
        } catch (Exception e) { return null; }
    }

    /** Countries riders can search in (Bodhi, 3 Dec 2026: Mustang, Nepal; then "all the popular countries riders ride to"):
     *  India + Nepal, Bhutan, Bangladesh, Sri Lanka, Myanmar, Thailand, Laos, Vietnam, Cambodia, Malaysia, Singapore, Indonesia.
     *  Google allows up to 15 codes; 2 left. */
    static final JSONArray REGIONS = new JSONArray();
    static { for (String r : new String[] { "in", "np", "bt", "bd", "lk", "mm", "th", "la", "vn", "kh", "my", "sg", "id" }) REGIONS.put(r); }

    private static final java.util.concurrent.atomic.AtomicInteger typed = new java.util.concurrent.atomic.AtomicInteger();
    /** Autocomplete: { list: [{ placeId, name, addr, m }] }. Errors: "key" (no key in this build), "limit" (pass used up), "net", "google:<code>". */
    static void search(Context c, String q, String token, double lat0, double lng0, Done<JSONArray> done) {
        final Context app = c.getApplicationContext();
        final int mine = typed.incrementAndGet();
        android.location.Location known = Double.isNaN(lat0) || Double.isNaN(lng0) ? CarService.here(app) : null;   /* suggestions near you, with distances, even before the page has a fix */
        final double lat = known != null ? known.getLatitude() : lat0, lng = known != null ? known.getLongitude() : lng0;
        io.execute(() -> {
            JSONArray out = new JSONArray(); String err = null;
            try {
                String k = key(app);
                if (mine != typed.get()) err = "old";   /* more was typed meanwhile: don't queue behind (slow internet), don't use up the pass */
                else if (k == null) err = "key";
                else if (count(token) > MAX) err = "limit";
                else {
                    JSONObject body = new JSONObject().put("input", q).put("languageCode", "en");
                    /* a phone outside South/South-East Asia (Google's car testers) searches around itself */
                    boolean away = !Double.isNaN(lat) && !Double.isNaN(lng) && (lat != 0 || lng != 0) && (lat < -12 || lat > 38 || lng < 60 || lng > 142);
                    if (!away) body.put("includedRegionCodes", REGIONS);
                    if (token != null) body.put("sessionToken", token);
                    if (!Double.isNaN(lat) && !Double.isNaN(lng) && (lat != 0 || lng != 0)) {
                        JSONObject ll = new JSONObject().put("latitude", lat).put("longitude", lng);
                        body.put("origin", ll);
                        body.put("locationBias", new JSONObject().put("circle", new JSONObject().put("center", ll).put("radius", 50000.0)));
                    }
                    String[] r = http(app, "POST", "https://places.googleapis.com/v1/places:autocomplete", k, null, body.toString());
                    int code = Integer.parseInt(r[0]);
                    if (code <= 0) err = "net";
                    else if (code >= 300) err = "google:" + code + why(r[1]);
                    else {
                        JSONArray s = new JSONObject(r[1]).optJSONArray("suggestions");
                        if (s != null) for (int i = 0; i < s.length(); i++) {
                            JSONObject p = s.optJSONObject(i) == null ? null : s.optJSONObject(i).optJSONObject("placePrediction");
                            if (p == null) continue;
                            JSONObject sf = p.optJSONObject("structuredFormat");
                            String name = sf != null && sf.optJSONObject("mainText") != null ? sf.optJSONObject("mainText").optString("text") : p.optJSONObject("text") != null ? p.optJSONObject("text").optString("text") : "";
                            String addr = sf != null && sf.optJSONObject("secondaryText") != null ? sf.optJSONObject("secondaryText").optString("text") : "";
                            JSONObject o = new JSONObject().put("placeId", p.optString("placeId")).put("name", name).put("addr", addr);
                            if (p.has("distanceMeters")) o.put("m", p.optInt("distanceMeters"));
                            JSONArray ty = p.optJSONArray("types");   /* for the row's picture (fuel, food, hotel…) */
                            if (ty != null && ty.length() > 0) o.put("type", kind(ty));
                            out.put(o);
                        }
                    }
                }
            } catch (Exception e) { err = "net"; }
            final JSONArray res = out; final String e2 = err;
            main.post(() -> done.done(res, e2));
        });
    }

    /* ---------- Google-Maps-style search (Dec 5 2026, Bodhi): categories nearby + a full search on Enter ----------
       Both return places WITH their location (no Place Details call needed). Google bills them as Nearby Search Pro /
       Text Search Pro: 35,000 free a month each in India (checked 5 Dec 2026). They use the same server pass as typing
       (file 115: 4,000 passes a month RWB-wide, 20 per rider a day) and at most PRO of them per pass, so even every
       pass used to the full stays under Google's free amount. */
    static final int PRO = 3;
    private static final Map<String, Integer> proUsed = new HashMap<>();
    private static boolean proOk(String token) {
        synchronized (proUsed) {
            if (token == null) return false;
            if (proUsed.size() > 50) proUsed.clear();
            int n = proUsed.containsKey(token) ? proUsed.get(token) + 1 : 1;
            proUsed.put(token, n);
            return n <= PRO;
        }
    }

    /** The categories riders need on the road: [key, words shown, Google place types]. */
    static final String[][] CATS = {
        { "fuel", "Petrol pumps", "gas_station" },
        { "food", "Food", "restaurant,meal_takeaway,fast_food_restaurant" },
        { "cafe", "Tea and coffee", "cafe,coffee_shop,tea_house" },
        { "hotel", "Hotels", "lodging,hotel,motel,guest_house" },
        { "service", "Bike service", "car_repair" },
        { "hospital", "Hospitals", "hospital,pharmacy" },
        { "atm", "ATMs", "atm,bank" },
        { "parking", "Parking", "parking" },
    };
    static String[] cat(String key) { for (String[] c : CATS) if (c[0].equals(key)) return c; return null; }

    /** Google's place types → our picture key. */
    static String kind(JSONArray types) {
        String all = "," + types.toString().replace("\"", "").replace("[", "").replace("]", "") + ",";
        if (all.contains(",gas_station,")) return "fuel";
        if (all.matches(".*,(cafe|coffee_shop|tea_house|bakery),.*")) return "cafe";
        if (all.matches(".*,(restaurant|meal_takeaway|meal_delivery|food|fast_food_restaurant|[a-z_]*_restaurant),.*")) return "food";
        if (all.matches(".*,(lodging|hotel|motel|guest_house|resort_hotel|hostel|campground),.*")) return "hotel";
        if (all.matches(".*,(hospital|pharmacy|doctor|drugstore),.*")) return "hospital";
        if (all.matches(".*,(atm|bank),.*")) return "atm";
        if (all.matches(".*,(car_repair|motorcycle_repair|motorcycle_dealer|car_dealer),.*")) return "service";
        if (all.contains(",parking,")) return "parking";
        if (all.matches(".*,(locality|sublocality|administrative_area_level_[0-9]|postal_town|neighborhood|political),.*")) return "city";
        return "place";
    }

    /** Nearby places of one category, nearest first (≤ 15 km, else ≤ 50 km). */
    static void nearby(Context c, String catKey, String token, double lat, double lng, Done<JSONArray> done) {
        final String[] ct = cat(catKey);
        final Context app = c.getApplicationContext();
        io.execute(() -> {
            JSONArray out = new JSONArray(); String err = null;
            try {
                String k = key(app);
                if (k == null) err = "key";
                else if (ct == null) err = "none";
                else if (Double.isNaN(lat) || Double.isNaN(lng)) err = "here";
                else if (!proOk(token)) err = "limit";
                else {
                    JSONArray types = new JSONArray(); for (String t : ct[2].split(",")) types.put(t);
                    double[] radii = { 15000.0, 50000.0 };
                    for (int ri = 0; ri < radii.length; ri++) {
                        double radius = radii[ri];
                        JSONObject body = new JSONObject().put("includedTypes", types).put("maxResultCount", 12).put("rankPreference", "DISTANCE").put("languageCode", "en")
                            .put("locationRestriction", new JSONObject().put("circle", new JSONObject()
                                .put("center", new JSONObject().put("latitude", lat).put("longitude", lng)).put("radius", radius)));
                        String[] r = http(app, "POST", "https://places.googleapis.com/v1/places:searchNearby", k,
                            "places.id,places.displayName,places.shortFormattedAddress,places.formattedAddress,places.location,places.types", body.toString());
                        int code = Integer.parseInt(r[0]);
                        if (code <= 0) { err = "net"; break; }
                        if (code == 400 && types.length() > 1) {   /* a place type Google doesn't know (yet): the main one only */
                            String first = types.optString(0); types = new JSONArray().put(first); ri--; continue;
                        }
                        if (code >= 300) { err = "google:" + code + why(r[1]); break; }
                        out = places(new JSONObject(r[1]).optJSONArray("places"), lat, lng, ct[0]);
                        if (out.length() > 0) break;
                    }
                }
            } catch (Exception e) { err = "net"; }
            final JSONArray res = out; final String e2 = err;
            main.post(() -> done.done(res, e2));
        });
    }

    /** "Search" pressed: Google's full search (like pressing Enter in Google Maps): up to 10 places with their location. */
    static void text(Context c, String q, String token, double lat, double lng, Done<JSONArray> done) {
        final Context app = c.getApplicationContext();
        io.execute(() -> {
            JSONArray out = new JSONArray(); String err = null;
            try {
                String k = key(app);
                if (k == null) err = "key";
                else if (!proOk(token)) err = "limit";
                else {
                    JSONObject body = new JSONObject().put("textQuery", q).put("regionCode", "in").put("languageCode", "en").put("pageSize", 10);
                    boolean ll = !Double.isNaN(lat) && !Double.isNaN(lng) && (lat != 0 || lng != 0);
                    if (ll) body.put("locationBias", new JSONObject().put("circle", new JSONObject()
                        .put("center", new JSONObject().put("latitude", lat).put("longitude", lng)).put("radius", 50000.0)));
                    String[] r = http(app, "POST", "https://places.googleapis.com/v1/places:searchText", k,
                        "places.id,places.displayName,places.shortFormattedAddress,places.formattedAddress,places.location,places.types", body.toString());
                    int code = Integer.parseInt(r[0]);
                    if (code <= 0) err = "net";
                    else if (code >= 300) err = "google:" + code + why(r[1]);
                    else out = places(new JSONObject(r[1]).optJSONArray("places"), ll ? lat : Double.NaN, ll ? lng : Double.NaN, null);
                }
            } catch (Exception e) { err = "net"; }
            final JSONArray res = out; final String e2 = err;
            main.post(() -> done.done(res, e2));
        });
    }

    private static JSONArray places(JSONArray a, double lat, double lng, String forceKind) throws Exception {
        JSONArray out = new JSONArray();
        if (a == null) return out;
        for (int i = 0; i < a.length(); i++) {
            JSONObject p = a.optJSONObject(i); if (p == null) continue;
            JSONObject loc = p.optJSONObject("location"); if (loc == null) continue;
            String name = p.optJSONObject("displayName") != null ? p.optJSONObject("displayName").optString("text", "") : "";
            String addr = p.optString("shortFormattedAddress", p.optString("formattedAddress", ""));
            JSONObject o = new JSONObject().put("placeId", p.optString("id")).put("name", name.isEmpty() ? "Place" : name).put("addr", addr)
                .put("lat", loc.optDouble("latitude")).put("lng", loc.optDouble("longitude"));
            JSONArray ty = p.optJSONArray("types");
            o.put("type", forceKind != null ? forceKind : ty != null ? kind(ty) : "place");
            if (!Double.isNaN(lat)) {
                float[] d = new float[1];
                android.location.Location.distanceBetween(lat, lng, o.optDouble("lat"), o.optDouble("lng"), d);
                o.put("m", Math.round(d[0]));
            }
            out.put(o);
        }
        return out;
    }

    /** Text search for a name (shared text without coordinates): free (IDs only); then the pick call below. */
    static void find(Context c, String q, String token, double lat, double lng, Done<Place> done) {
        final Context app = c.getApplicationContext();
        io.execute(() -> {
            String err = null, id = null;
            try {
                String k = key(app);
                if (k == null) err = "key";
                else {
                    JSONObject body = new JSONObject().put("textQuery", q).put("regionCode", "in").put("languageCode", "en").put("pageSize", 1);
                    if (!Double.isNaN(lat) && !Double.isNaN(lng) && (lat != 0 || lng != 0))
                        body.put("locationBias", new JSONObject().put("circle", new JSONObject()
                            .put("center", new JSONObject().put("latitude", lat).put("longitude", lng)).put("radius", 50000.0)));
                    String[] r = http(app, "POST", "https://places.googleapis.com/v1/places:searchText", k, "places.id", body.toString());
                    int code = Integer.parseInt(r[0]);
                    if (code <= 0) err = "net";
                    else if (code >= 300) err = "google:" + code + why(r[1]);
                    else {
                        JSONArray a = new JSONObject(r[1]).optJSONArray("places");
                        id = a == null || a.length() == 0 ? null : a.optJSONObject(0).optString("id", null);
                        if (id == null) err = "none";
                    }
                }
            } catch (Exception e) { err = "net"; }
            final String e2 = err, pid = id;
            if (pid == null) { main.post(() -> done.done(null, e2)); return; }
            main.post(() -> pick(app, pid, q, null, token, done));
        });
    }

    /** A place was picked: its location (Place Details, location only). */
    static void pick(Context c, String placeId, String name, String addr, String token, Done<Place> done) {
        final Context app = c.getApplicationContext();
        io.execute(() -> {
            Place p = null; String err = null;
            try {
                String k = key(app);
                if (k == null) err = "key";
                else {
                    String url = "https://places.googleapis.com/v1/places/" + Uri.encode(placeId) + (token != null ? "?sessionToken=" + Uri.encode(token) : "");
                    String[] r = http(app, "GET", url, k, "location", null);
                    int code = Integer.parseInt(r[0]);
                    if (code <= 0) err = "net";
                    else if (code >= 300) err = "google:" + code + why(r[1]);
                    else {
                        JSONObject loc = new JSONObject(r[1]).optJSONObject("location");
                        if (loc == null) err = "none";
                        else { p = new Place(); p.id = placeId; p.name = name; p.addr = addr; p.lat = loc.optDouble("latitude"); p.lng = loc.optDouble("longitude"); }
                    }
                }
            } catch (Exception e) { err = "net"; }
            synchronized (used) { if (token != null) used.remove(token); }
            final Place out = p; final String e2 = err;
            main.post(() -> done.done(out, e2));
        });
    }

    /** Google's own reason, e.g. ": Requests from this Android client application in.roninwb.twa are blocked." */
    static String why(String body) {
        try { String m = new JSONObject(body).optJSONObject("error").optString("message", ""); return m.isEmpty() ? "" : ": " + (m.length() > 160 ? m.substring(0, 160) : m); }
        catch (Exception e) { return ""; }
    }

    private static int count(String token) {
        synchronized (used) {
            if (token == null) return MAX + 1;
            if (used.size() > 50) used.clear();
            int n = used.containsKey(token) ? used.get(token) + 1 : 1;
            used.put(token, n);
            return n;
        }
    }

    static String[] http(Context c, String method, String url, String key, String fields, String body) {
        java.util.List<String> cs = certs(c);
        int n = Math.max(1, cs.size());
        String[] r = null;
        for (int t = 0; t < n; t++) {
            int i = (certOk + t) % n;
            r = http1(c, method, url, key, fields, body, cs.isEmpty() ? null : cs.get(i));
            if (!"403".equals(r[0])) { certOk = i; return r; }
        }
        if (cs.isEmpty()) r[1] = "{\"error\":{\"message\":\"no signing certificate found\"}}";
        return r;
    }
    private static String[] http1(Context c, String method, String url, String key, String fields, String body, String cert) {
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
            h.setRequestMethod(method); h.setConnectTimeout(10000); h.setReadTimeout(12000);
            h.setRequestProperty("X-Goog-Api-Key", key);
            h.setRequestProperty("X-Android-Package", c.getPackageName());
            if (cert != null) h.setRequestProperty("X-Android-Cert", cert);
            if (fields != null) h.setRequestProperty("X-Goog-FieldMask", fields);
            if (body != null) {
                h.setDoOutput(true); h.setRequestProperty("Content-Type", "application/json");
                try (OutputStream os = h.getOutputStream()) { os.write(body.getBytes(StandardCharsets.UTF_8)); }
            }
            int code = h.getResponseCode();
            StringBuilder sb = new StringBuilder();
            InputStream is = code < 400 ? h.getInputStream() : h.getErrorStream();
            if (is != null) try (BufferedReader rd = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) { String s; while ((s = rd.readLine()) != null) sb.append(s); }
            return new String[] { String.valueOf(code), sb.toString() };
        } catch (Exception e) { return new String[] { "0", "" }; }
    }

    /* ---------- Share → RWB and geo: links ---------- */
    private static volatile String sharedText;      /* what arrived, not read yet */
    static volatile Runnable onShared;               /* TrackPlugin tells the web app */

    /** MainActivity: an Intent arrived. true = it was a place for RWB. */
    static boolean take(Intent i) {
        if (i == null) return false;
        String t = null;
        if (Intent.ACTION_SEND.equals(i.getAction())) {
            CharSequence s = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
            String subj = i.getStringExtra(Intent.EXTRA_SUBJECT);
            t = (subj != null && s != null && !s.toString().contains(subj) ? subj + "\n" : "") + (s == null ? "" : s.toString());
        } else if ((Intent.ACTION_VIEW.equals(i.getAction()) || "androidx.car.app.action.NAVIGATE".equals(i.getAction())) && i.getData() != null && "geo".equalsIgnoreCase(i.getData().getScheme())) {
            t = i.getData().toString();
        }
        if (t == null || t.trim().isEmpty()) return false;
        sharedText = t.trim();
        Runnable r = onShared; if (r != null) main.post(r);
        return true;
    }
    static boolean hasShared() { return sharedText != null; }

    /** The shared place, worked out (short links followed): { name, addr, lat, lng } or { q } (a name to search) or { none, text }. */
    static void readShared(Context c, Done<JSONObject> done) {
        final String t = sharedText; sharedText = null;
        if (t == null) { done.done(null, null); return; }
        io.execute(() -> {
            JSONObject o = new JSONObject();
            try { o = parse(t); } catch (Exception ignored) { }
            final JSONObject out = o;
            main.post(() -> done.done(out, null));
        });
    }

    /** Any pasted text (a map link, a WhatsApp location, "lat, lng"): the same reading as Share → RWB (Part 3 ride plan editor). */
    static void parseText(String t, Done<JSONObject> done) {
        io.execute(() -> {
            JSONObject o = new JSONObject();
            try { o = parse(t == null ? "" : t.trim()); } catch (Exception ignored) { }
            final JSONObject out = o;
            main.post(() -> done.done(out, null));
        });
    }

    private static final Pattern LL = Pattern.compile("(-?\\d{1,2}\\.\\d{3,})\\s*,\\s*\\+?(-?\\d{1,3}\\.\\d{3,})");
    private static final Pattern URL_RE = Pattern.compile("https?://[^\\s<>\"']+");

    static JSONObject parse(String text) throws Exception {
        JSONObject o = new JSONObject();
        String firstLine = null;
        for (String line : text.split("\\n")) {
            String l = line.trim();
            if (l.isEmpty() || l.startsWith("http") || l.startsWith("geo:")) continue;
            firstLine = l; break;
        }
        String link = null;
        Matcher um = URL_RE.matcher(text);
        while (um.find()) { String u = um.group(); if (isMapLink(u)) { link = u; break; } }
        if (text.startsWith("geo:")) link = text.split("\\s")[0];
        String name = firstLine;
        if (link != null) {
            String longLink = link.startsWith("geo:") ? link : follow(link);
            JSONObject got = fromLink(longLink);
            if (got != null) {
                if (name == null || name.length() > 80) name = got.optString("name", null);
                if (got.has("lat")) {
                    o.put("lat", got.getDouble("lat")).put("lng", got.getDouble("lng"));
                    o.put("name", name == null || name.isEmpty() ? "Shared place" : name);
                    String addr = addrFrom(text, name); if (addr != null) o.put("addr", addr);
                    return o;
                }
                if (got.has("q") && (name == null || name.isEmpty())) name = got.optString("q");
            }
        }
        /* coordinates typed in the text itself */
        Matcher m = LL.matcher(text);
        if (m.find()) {
            double lat = Double.parseDouble(m.group(1)), lng = Double.parseDouble(m.group(2));
            if (ok(lat, lng)) return o.put("lat", lat).put("lng", lng).put("name", name == null || LL.matcher(name).find() ? "Shared place" : name);
        }
        if (name != null && !name.isEmpty()) {
            String addr = addrFrom(text, name);
            return o.put("q", addr != null ? name + ", " + addr : name).put("name", name);
        }
        return o.put("none", true).put("text", text.length() > 200 ? text.substring(0, 200) : text);
    }
    private static String addrFrom(String text, String name) {
        if (name == null) return null;
        String[] lines = text.split("\\n"); boolean after = false;
        for (String line : lines) {
            String l = line.trim();
            if (after && !l.isEmpty() && !l.startsWith("http")) return l.length() > 120 ? l.substring(0, 120) : l;
            if (l.equals(name)) after = true;
        }
        return null;
    }
    private static boolean isMapLink(String u) {
        String s = u.toLowerCase(Locale.ROOT);
        return s.contains("maps.app.goo.gl") || s.contains("goo.gl/maps") || s.contains("maps.google.") || s.contains("google.com/maps")
            || s.contains("google.co.in/maps") || s.contains("g.co/kgs") || s.contains("share.google");
    }
    private static boolean ok(double lat, double lng) { return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat == 0 && lng == 0); }

    /** Google's short links → the long link (follows up to 6 redirects; no key, nothing billed). */
    static String follow(String u) {
        String cur = u;
        for (int i = 0; i < 6; i++) {
            String s = cur.toLowerCase(Locale.ROOT);
            if (!(s.contains("goo.gl") || s.contains("g.co/") || s.contains("share.google"))) return cur;
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(cur).openConnection();
                h.setInstanceFollowRedirects(false); h.setConnectTimeout(8000); h.setReadTimeout(8000);
                h.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) RWB");
                int code = h.getResponseCode();
                String loc = h.getHeaderField("Location");
                h.disconnect();
                if (code >= 300 && code < 400 && loc != null) { cur = new URL(new URL(cur), loc).toString(); continue; }
                return cur;
            } catch (Exception e) { return cur; }
        }
        return cur;
    }

    /** A long map link or a geo: link → { lat, lng, name } or { q }. */
    static JSONObject fromLink(String link) {
        if (link == null) return null;
        try {
            JSONObject o = new JSONObject();
            String dec = URLDecoder.decode(link.replace("+", "%2B"), "UTF-8").replace("%2B", "+");
            /* the exact place: …!3d22.57!4d88.36 */
            Matcher m = Pattern.compile("!3d(-?\\d+\\.\\d+)!4d(-?\\d+\\.\\d+)").matcher(dec);
            String name = null;
            Matcher pn = Pattern.compile("/maps/place/([^/@?]+)").matcher(dec);
            if (pn.find()) name = pn.group(1).replace('+', ' ').trim();
            if (name != null && name.isEmpty()) name = null;
            if (name != null) o.put("name", name);
            double[] ll = null;
            if (m.find()) ll = new double[] { Double.parseDouble(m.group(1)), Double.parseDouble(m.group(2)) };
            if (ll == null) {   /* ?q=lat,lng  ?ll=  ?daddr=  ?destination=  geo:lat,lng  geo:0,0?q=lat,lng(name) */
                Matcher q = Pattern.compile("[?&](?:q|query|ll|daddr|destination|center)=([^&]+)").matcher(dec);
                while (q.find()) {
                    String v = q.group(1).trim();
                    Matcher x = LL.matcher(v);
                    if (x.find() && x.start() == 0) { ll = new double[] { Double.parseDouble(x.group(1)), Double.parseDouble(x.group(2)) };
                        Matcher nm = Pattern.compile("\\(([^)]+)\\)").matcher(v); if (nm.find() && name == null) o.put("name", nm.group(1).trim()); break; }
                    if (!o.has("q") && !v.isEmpty()) o.put("q", v.replace('+', ' ').trim());
                }
            }
            if (ll == null && dec.startsWith("geo:")) {
                Matcher x = LL.matcher(dec.substring(4));
                if (x.find() && x.start() == 0) ll = new double[] { Double.parseDouble(x.group(1)), Double.parseDouble(x.group(2)) };
            }
            if (ll == null) {   /* the map's centre: /@22.57,88.36,15z (only when the link names a place) */
                Matcher at = Pattern.compile("/@(-?\\d+\\.\\d+),(-?\\d+\\.\\d+)").matcher(dec);
                if (at.find() && name != null) ll = new double[] { Double.parseDouble(at.group(1)), Double.parseDouble(at.group(2)) };
            }
            if (ll != null && ok(ll[0], ll[1])) { o.put("lat", ll[0]).put("lng", ll[1]); o.remove("q"); }
            if (!o.has("lat") && !o.has("q") && name != null) o.put("q", name);
            return o;
        } catch (Exception e) { return null; }
    }

    private NavPlaces() { }
}
