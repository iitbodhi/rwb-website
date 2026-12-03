package in.roninwb.twa;

import android.content.Context;
import android.content.SharedPreferences;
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
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * RWB Track on Android Auto: the car's link to the RWB server.
 *
 * The phone app (signed in) hands over a "car key" through RwbTrack.car() (setup file 114). The car screen then calls
 * one server function, track_car(key, op, args): "view" (who is sharing now), "start" and "stop" (your own sharing).
 * While the car screen is showing, the riders are fetched every 10 s (20 s when nobody is moving). Nothing runs when
 * the car screen is closed.
 */
final class CarApi {
    static final String PREFS = "rwb_car";

    /* ---------- the key (stored by the phone app) ---------- */
    static void save(Context c, String url, String anon, String key, String uid) {
        c.getSharedPreferences(PREFS, 0).edit().putString("url", url).putString("anon", anon).putString("key", key).putString("uid", uid).apply();
    }
    static String clear(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, 0);
        String old = p.getString("key", null);
        long used = p.getLong("used", 0);
        p.edit().clear().putLong("used", used).apply();
        cache = null;
        return old;
    }
    static boolean signedIn(Context c) { return c.getSharedPreferences(PREFS, 0).getString("key", null) != null; }
    static boolean used(Context c) { return c.getSharedPreferences(PREFS, 0).getLong("used", 0) > 0; }
    static String uid(Context c) { return c.getSharedPreferences(PREFS, 0).getString("uid", null); }
    static String url(Context c) { return c.getSharedPreferences(PREFS, 0).getString("url", null); }
    static String anon(Context c) { return c.getSharedPreferences(PREFS, 0).getString("anon", null); }

    /* ---------- what the car shows ---------- */
    static final class Rider {
        long id; String name; double lat, lng; Integer kmh; long movedS; String event; boolean me, mine; double km; String phone;
        boolean sos; long sosAt;
        boolean moving() { return movedS < 90; }
    }
    static final class View {
        long fetchedAt; boolean fam, navOn = true; String me; long myUntil;   /* myUntil: your own sharing ends (ms), 0 = not sharing */
        List<Rider> riders = new ArrayList<>(); List<Rider> sos = new ArrayList<>();
        NavPlaces.Place ride;   /* the RWB ride plan of my live event (file 117), or null */
        String error;   /* "signin": the key is gone (signed out, or another phone); "net": no internet */
        Rider find(long id) { for (Rider r : riders) if (r.id == id) return r; for (Rider r : sos) if (r.id == id) return r; return null; }
        Rider mine() { for (Rider r : riders) if (r.mine) return r; return null; }
    }
    static volatile View cache;

    private static final ExecutorService io = Executors.newSingleThreadExecutor();
    private static final Handler main = new Handler(Looper.getMainLooper());
    interface Done<T> { void done(T result); }

    /** Calls track_car on a background thread; the answer comes back on the main thread. */
    static void call(Context c, String op, JSONObject args, Done<JSONObject> done) { rpc(c, "track_car", op, args, done); }

    /** "Ride to…" search: a pass from the server (setup file 115: monthly cap). { ok, max } or { ok:false, why } / { error }. */
    static void searchPass(Context c, Done<JSONObject> done) { rpc(c, "track_car_search", null, null, done); }
    /** "Pick a route": a pass for one Routes API call (setup file 116: monthly cap). { ok } or { ok:false, why } / { error }. */
    static void routePass(Context c, Done<JSONObject> done) { rpc(c, "track_car_route", null, null, done); }

    private static void rpc(Context c, String fn, String op, JSONObject args, Done<JSONObject> done) {
        final Context app = c.getApplicationContext();
        io.execute(() -> {
            JSONObject r;
            try {
                SharedPreferences p = app.getSharedPreferences(PREFS, 0);
                String url = p.getString("url", null), anon = p.getString("anon", null), key = p.getString("key", null);
                if (url == null || anon == null || key == null) r = new JSONObject().put("error", "signin");
                else {
                    JSONObject body = new JSONObject().put("p_key", key);
                    if (op != null) body.put("p_op", op).put("p_args", args == null ? new JSONObject() : args);
                    String[] res = post(url, anon, fn, body);
                    int code = Integer.parseInt(res[0]);
                    if (code <= 0) r = new JSONObject().put("error", "net");
                    else if (code >= 300) r = new JSONObject().put("error", "fail").put("msg", "server " + code);
                    else r = new JSONObject(res[1]);
                }
            } catch (Exception e) {
                r = new JSONObject();
                try { r.put("error", "fail").put("msg", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
            }
            final JSONObject out = r;
            main.post(() -> done.done(out));
        });
    }

    /** Who is sharing now (kept in cache for the screens). */
    static void view(Context c, Done<View> done) {
        call(c, "view", null, o -> {
            View v = new View();
            v.fetchedAt = System.currentTimeMillis();
            v.error = o.optString("error", null);
            if (v.error == null) {
                v.fam = o.optBoolean("fam", false);
                v.navOn = o.optBoolean("nav", true);
                v.me = o.isNull("me") ? null : o.optString("me", null);
                JSONObject my = o.optJSONObject("my");
                v.myUntil = my == null ? 0 : my.optLong("until", 0);
                JSONObject ride = o.optJSONObject("ride");
                if (ride != null) v.ride = NavPlaces.fromPlan(ride.optLong("id", 0), ride.optString("title", ""), ride.optJSONObject("plan"));
                JSONArray a = o.optJSONArray("r");
                if (a != null) for (int i = 0; i < a.length(); i++) {
                    JSONArray x = a.optJSONArray(i); if (x == null) continue;
                    Rider r = new Rider();
                    r.id = x.optLong(0); r.name = x.optString(1, "Rider"); r.lat = x.optDouble(2); r.lng = x.optDouble(3);
                    r.kmh = x.isNull(4) ? null : x.optInt(4); r.movedS = x.optLong(5, 0); r.event = x.isNull(6) ? null : x.optString(6, null);
                    r.me = x.optBoolean(7); r.mine = x.optBoolean(8); r.km = x.isNull(9) ? 0 : x.optDouble(9, 0); r.phone = x.isNull(10) ? null : x.optString(10, null);
                    if (Double.isNaN(r.lat) || Double.isNaN(r.lng)) continue;
                    v.riders.add(r);
                }
                JSONArray s = o.optJSONArray("sos");
                if (s != null) for (int i = 0; i < s.length(); i++) {
                    JSONArray x = s.optJSONArray(i); if (x == null || x.optBoolean(5)) continue;   /* your own SOS isn't listed */
                    Rider r = new Rider();
                    r.id = x.optLong(0); r.name = x.optString(1, "Rider"); r.lat = x.optDouble(2); r.lng = x.optDouble(3);
                    r.sos = true; r.sosAt = x.optLong(4) * 1000L; r.phone = x.isNull(6) ? null : x.optString(6, null); r.movedS = 9999;
                    if (Double.isNaN(r.lat) || Double.isNaN(r.lng)) continue;
                    v.sos.add(r);
                }
                cache = v;
            } else if ("signin".equals(v.error)) cache = null;
            done.done(v);
        });
    }

    /* ---------- the RWB team's numbers (file 119, op 'team'): coordinators first; kept 6 h ---------- */
    static final class Team { String name, role, phone; }
    static volatile List<Team> team; static long teamAt = 0;
    static void team(Context c, Done<List<Team>> done) {
        if (team != null && System.currentTimeMillis() - teamAt < 6 * 3600_000L) { done.done(team); return; }
        call(c, "team", null, o -> {
            JSONArray a = o.optJSONArray("team");
            if (a == null) { done.done(team != null ? team : new ArrayList<>()); return; }
            List<Team> l = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) {
                JSONArray x = a.optJSONArray(i); if (x == null) continue;
                Team t = new Team(); t.name = x.optString(0, "RWB"); t.role = x.optString(1, ""); t.phone = x.optString(2, "");
                if (t.phone.length() >= 10) l.add(t);
            }
            /* admins first, then coordinators (Bodhi, 3 Dec 2026); the server's order is kept inside each group */
            List<Team> ord = new ArrayList<>();
            for (Team t : l) if (!"coordinator".equals(t.role)) ord.add(t);
            for (Team t : l) if ("coordinator".equals(t.role)) ord.add(t);
            l = ord;
            team = l; teamAt = System.currentTimeMillis();
            done.done(l);
        });
    }
    static String roleName(String r) { return "coordinator".equals(r) ? "RWB Coordinator" : "RWB Admin"; }
    static String last10(String phone) { String d = phone == null ? "" : phone.replaceAll("[^0-9]", ""); return d.length() > 10 ? d.substring(d.length() - 10) : d; }
    /** riders sharing on the same RWB event as me who have a number (file 120): shown above the team in the call lists */
    /** Riders sharing now, not counting you; an SOS rider counts once (the Riders badge / title) */
    static int riderCount(View v) {
        if (v == null || v.error != null) return 0;
        java.util.Set<Long> ids = new java.util.HashSet<>();
        for (Rider r : v.sos) if (!r.me) ids.add(r.id);
        for (Rider r : v.riders) if (!r.me) ids.add(r.id);
        return ids.size();
    }

    static List<Rider> eventMates(View v) {
        List<Rider> out = new ArrayList<>();
        if (v == null) return out;
        String ev = null;
        for (Rider r : v.riders) if (r.me) ev = r.event;
        if (ev == null) return out;
        for (Rider r : v.riders) if (!r.me && ev.equals(r.event) && r.phone != null && last10(r.phone).length() == 10) out.add(r);
        Collections.sort(out, (a, b) -> a.name.compareToIgnoreCase(b.name));
        return out;
    }
    static String tel(String phone) { String d = phone == null ? "" : phone.replaceAll("[^0-9]", ""); return "tel:+91" + (d.length() > 10 ? d.substring(d.length() - 10) : d); }

    /** SOS (file 119, op 'sos'): the same alert as the app's SOS button. → { id } or { error, msg }. */
    static void sos(Context c, double lat, double lng, float acc, Done<JSONObject> done) {
        JSONObject a = new JSONObject();
        try { a.put("lat", lat).put("lng", lng); if (acc > 0) a.put("acc", acc); } catch (Exception ignored) { }
        call(c, "sos", a, done);
    }

    private static String[] post(String url, String anon, String fn, JSONObject body) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url + "/rest/v1/rpc/" + fn).openConnection();
            c.setRequestMethod("POST"); c.setConnectTimeout(10000); c.setReadTimeout(15000); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", anon); c.setRequestProperty("Authorization", "Bearer " + anon);
            try (OutputStream os = c.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = c.getResponseCode();
            StringBuilder sb = new StringBuilder();
            InputStream is = code < 400 ? c.getInputStream() : c.getErrorStream();
            if (is != null) try (BufferedReader rd = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) { String s; while ((s = rd.readLine()) != null) sb.append(s); }
            return new String[] { String.valueOf(code), sb.toString() };
        } catch (Exception e) {
            return new String[] { "0", e.getClass().getSimpleName() };
        }
    }

    private CarApi() { }
}
