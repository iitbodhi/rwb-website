package in.roninwb.twa;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;

import com.google.android.gms.location.CurrentLocationRequest;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * RWB Track: live location that keeps going with the screen off, the app minimised or swiped away (like WhatsApp).
 *
 * Staying alive
 * - A foreground service of type "location" with an ongoing notification (and a Stop button).
 * - The processor is NOT kept awake (that cost the most battery): Android wakes the service for each location, and
 *   the service holds the processor only for the few seconds a send takes. A heartbeat runs whenever the phone is
 *   awake: it asks for a fresh fix when none came, re-starts location if it went quiet, and re-sends after no signal.
 * - If the phone still freezes the app, the RWB server notices (no position for 2.5 minutes) and wakes it with a
 *   high-priority push message (RwbMessagingService → wake()), which also lets Android restart the service.
 *
 * Location
 * - Riding: a GPS fix every 5 s. Battery (build 77, Bodhi 22 Dec 2026: Samsung wanted to put RWB in deep sleep): sending
 *   each fix on its own kept the mobile radio and the processor awake for the whole ride. Now the fixes travel together:
 *   every 10 s while somebody has the riders map open, every 60 s when nobody is looking (the server's answer says which:
 *   "ok" / "idle", file 125). Every point is still sent, with its own time, so km, speed and the ride line are the same.
 *   No signal: the points wait on the phone (up to 200) and go when it's back, so the ride line has no gap.
 * - Battery, build 81 (30 Dec 2026): indoors or parked, GPS and Wi-Fi positions jump about by 50-150 m. Those jumps used
 *   to count as riding: they kept GPS on and sent a position every 13 s for a phone lying on a table. A jump now counts
 *   only when it is bigger than the position's own error, and while stopped one precise fix has to confirm it.
 * - Stopped for 3 minutes (tea break, parked): GPS OFF. Wi-Fi and mobile-network location every 60 s, sent once a
 *   minute; as soon as you move away (or speed up), GPS comes back on.
 * - A position older than 2 minutes is never sent as "now" (the map would show you somewhere you no longer are).
 *
 * A report of the last 150 events (fixes, sends, errors, restarts) can be copied from the Track screen.
 */
public class TrackService extends Service {
    static final String PREFS = "rwb_track", STATS = "rwb_track_stats", LOG = "rwb_track_log";
    static final String CHANNEL = "rwb_track_live";   /* new id: Android never lets an app raise an old channel's importance */
    static final String ACTION_STOP = "in.roninwb.twa.TRACK_STOP", ACTION_WAKE = "in.roninwb.twa.TRACK_WAKE", ACTION_SHOW = "in.roninwb.twa.TRACK_SHOW";
    static final int NOTIFICATION_ID = 7301;
    static volatile boolean running = false;

    private static final long TICK = 20000L, FRESH = 120000L, LIVE = 10000L, QUIET = 60000L;   /* a phone's radio stays awake 20-30 s after each send: 30 s apart it never slept */
    private static final int KEEP = 200;
    private volatile boolean watched = true;              /* somebody has the riders map open (live until the server says otherwise) */
    private final java.util.ArrayList<Location> pend = new java.util.ArrayList<>();   /* fixes not sent yet (the service's own thread) */
    private Location queued;                              /* the last fix put in pend */
    private long statAt = 0, checkAt = 0;
    private int strays = 0;
    private static final String CHECK = "moved?";
    private HandlerThread thread;
    private Handler handler;
    private PowerManager.WakeLock awake;
    private FusedLocationProviderClient fused;
    private LocationManager lm;
    private boolean moving = true, registered = false, asking = false, sending = false, failed = false;
    private Location last, sent, anchor;
    private long lastFixAt = 0, sentAt = 0, anchorAt = 0, registeredAt = 0, triedAt = 0;
    private String url, anon, key;
    private long until;

    /* ---------- from the app ---------- */
    public static void start(Context c, String url, String anon, String key, long until) {
        c.getSharedPreferences(PREFS, 0).edit().putString("url", url).putString("anon", anon).putString("key", key).putLong("until", until).apply();
        c.getSharedPreferences(STATS, 0).edit().clear().putLong("started", System.currentTimeMillis()).apply();
        c.getSharedPreferences(LOG, 0).edit().clear().apply();
        log(c, "share started, until " + time(until));
        Intent i = new Intent(c, TrackService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    public static void stop(Context c) {
        log(c, "stopped from the app");
        running = false;
        c.getSharedPreferences(PREFS, 0).edit().clear().apply();
        c.stopService(new Intent(c, TrackService.class));
    }

    /** Stopped somewhere else (the car screen): the phone app sees "stopped" + why and doesn't start it again. */
    public static void stopFrom(Context c, String why) {
        log(c, why);
        running = false;
        c.getSharedPreferences(STATS, 0).edit().putLong("stopped", System.currentTimeMillis()).putString("why", why).apply();
        c.getSharedPreferences(PREFS, 0).edit().clear().apply();
        c.stopService(new Intent(c, TrackService.class));
    }

    /** The RWB server's wake-up push: get a position out now, or restart the service if Android stopped it. */
    public static void wake(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, 0);
        if (p.getString("key", null) == null || p.getLong("until", 0) < System.currentTimeMillis()) return;
        log(c, running ? "wake-up push: sending now" : "wake-up push: restarting");
        try {
            Intent i = new Intent(c, TrackService.class).setAction(ACTION_WAKE);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) { log(c, "restart refused: " + e.getClass().getSimpleName()); }
    }

    /* ---------- the report (last 150 events) ---------- */
    private static String time(long ms) { return new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date(ms)); }
    static synchronized void log(Context c, String what) {
        SharedPreferences p = c.getSharedPreferences(LOG, 0);
        String s = p.getString("log", "") + time(System.currentTimeMillis()) + " " + what + "\n";
        int lines = 0; for (int i = s.length() - 1; i >= 0; i--) if (s.charAt(i) == '\n' && ++lines > 150) { s = s.substring(i + 1); break; }
        p.edit().putString("log", s).apply();
    }
    static String report(Context c) { return c.getSharedPreferences(LOG, 0).getString("log", ""); }
    private void log(String what) { log(this, what); }
    private void stat(String k, long v) { getSharedPreferences(STATS, 0).edit().putLong(k, v).apply(); }
    private void stat(String k, String v) { getSharedPreferences(STATS, 0).edit().putString(k, v).apply(); }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences p = getSharedPreferences(PREFS, 0);
        url = p.getString("url", null); anon = p.getString("anon", null); key = p.getString("key", null); until = p.getLong("until", 0);
        String action = intent == null ? null : intent.getAction();
        if (ACTION_STOP.equals(action)) { stopFromNotification(); return START_NOT_STICKY; }
        if (ACTION_SHOW.equals(action) && !running && (url == null || until < System.currentTimeMillis())) { stopSelf(); return START_NOT_STICKY; }
        if (!showNotification()) return START_NOT_STICKY;
        if (url == null || anon == null || key == null || until < System.currentTimeMillis()) { finish("time up"); return START_NOT_STICKY; }
        if (!running) { running = true; if (intent == null) log("restarted by Android"); begin(); }
        else if (ACTION_WAKE.equals(action) && handler != null) handler.post(() -> { askFix("wake-up"); if (last != null && fresh(last)) send("wake-up"); });
        return START_STICKY;
    }

    private boolean showNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            try { nm.deleteNotificationChannel("rwb_track"); } catch (Exception ignored) { }   /* the old, silent-section channel */
            if (nm.getNotificationChannel(CHANNEL) == null) {
                /* DEFAULT: always shown in the status bar and the notification list (not tucked under "Silent"), but no sound */
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Sharing live location (Track)", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setSound(null, null); ch.enableVibration(false); ch.setShowBadge(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                ch.setDescription("Shows while RWB shares your live location. Tap Stop sharing to end it.");
                nm.createNotificationChannel(ch);
            }
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stopPi = PendingIntent.getService(this, 1, new Intent(this, TrackService.class).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        /* Android 14+ lets people swipe this notification away (or "Clear all"): put it straight back while sharing */
        PendingIntent showPi = PendingIntent.getService(this, 2, new Intent(this, TrackService.class).setAction(ACTION_SHOW), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        int icon = getResources().getIdentifier("ic_stat_rwb", "drawable", getPackageName());
        if (icon == 0) icon = getApplicationInfo().icon;
        b.setSmallIcon(icon).setContentTitle("RWB is sharing your live location")
            .setContentText("Tap to open the RWB App").setOngoing(true).setContentIntent(pi)
            .setDeleteIntent(showPi).setOnlyAlertOnce(true).setShowWhen(true).setWhen(System.currentTimeMillis()).setCategory(Notification.CATEGORY_SERVICE).setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(new Notification.Action.Builder(0, "Stop sharing", stopPi).build());
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, b.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTIFICATION_ID, b.build());
            return true;
        } catch (Exception e) {   /* e.g. no location permission, or Android refused a restart from the background */
            stat("error", "start: " + e.getClass().getSimpleName() + " " + e.getMessage());
            log("could not start: " + e.getClass().getSimpleName() + " " + e.getMessage());
            running = false;
            stopSelf();
            return false;
        }
    }

    private void begin() {
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        awake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rwb:track");
        awake.setReferenceCounted(false);
        boolean unrestricted = Build.VERSION.SDK_INT < 23 || pm.isIgnoringBatteryOptimizations(getPackageName());
        log("service running" + (unrestricted ? "" : " · battery is RESTRICTED (Android may pause it)"));
        thread = new HandlerThread("rwb-track");
        thread.start();
        handler = new Handler(thread.getLooper());
        handler.post(() -> { request(true); askFix("start"); handler.postDelayed(tick, TICK); });
    }

    /* riding: GPS every 5 s, handed over together every 10 / 60 s (the phone sleeps in between); stopped: no GPS, Wi-Fi / mobile-network location every 60 s */
    @SuppressLint("MissingPermission")
    private void request(boolean move) {
        moving = move; registered = true; registeredAt = System.currentTimeMillis();
        long interval = move ? 5000L : 60000L;
        try {
            if (fused == null) fused = LocationServices.getFusedLocationProviderClient(this);
            fused.removeLocationUpdates(fusedCb);
            LocationRequest req = new LocationRequest.Builder(move ? Priority.PRIORITY_HIGH_ACCURACY : Priority.PRIORITY_BALANCED_POWER_ACCURACY, interval)
                .setMinUpdateIntervalMillis(move ? 3000L : 30000L).setMinUpdateDistanceMeters(0f)
                .setMaxUpdateDelayMillis(move ? (watched ? LIVE : QUIET) : 90000L).setWaitForAccurateLocation(false).build();
            fused.requestLocationUpdates(req, fusedCb, thread.getLooper());
            stat("provider", move ? "riding" : "stopped");
        } catch (Throwable t) {   /* no Google Play services: the phone's GPS directly */
            try {
                if (lm == null) lm = (LocationManager) getSystemService(LOCATION_SERVICE);
                lm.removeUpdates(gpsCb);
                if (move) lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, interval, 0f, gpsCb, thread.getLooper());
                try { lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, move ? 30000L : 60000L, 0f, gpsCb, thread.getLooper()); } catch (Exception ignored) { }
                stat("provider", "gps");
            } catch (Exception e) { stat("error", "location: " + e.getMessage()); log("location error: " + e.getMessage()); }
        }
    }

    /* one fresh fix right now (when the regular updates went quiet) */
    @SuppressLint("MissingPermission")
    private void askFix(String why) { askFix(why, moving); }
    private void askFix(String why, boolean precise) {
        if (asking || fused == null) return;
        asking = true;
        try {
            CurrentLocationRequest r = new CurrentLocationRequest.Builder().setPriority(precise ? Priority.PRIORITY_HIGH_ACCURACY : Priority.PRIORITY_BALANCED_POWER_ACCURACY)
                .setMaxUpdateAgeMillis(precise && !moving ? 0L : 15000L).setDurationMillis(25000L).build();
            fused.getCurrentLocation(r, null)
                .addOnSuccessListener(l -> handler.post(() -> { asking = false; if (l != null) { onFix(l, why); maybeSend(); } else log("no GPS fix (" + why + ")"); }))
                .addOnFailureListener(e -> handler.post(() -> { asking = false; log("GPS failed: " + e.getMessage()); }));
        } catch (Throwable t) { asking = false; }
    }

    private final LocationCallback fusedCb = new LocationCallback() {
        @Override public void onLocationResult(LocationResult r) { for (Location l : r.getLocations()) if (l != null) onFix(l, null); maybeSend(); }
    };
    private final LocationListener gpsCb = new LocationListener() {
        @Override public void onLocationChanged(Location l) { onFix(l, null); maybeSend(); }
        @Override public void onProviderEnabled(String p) { log("location switched on"); }
        @Override public void onProviderDisabled(String p) { log("location switched OFF on the phone"); stat("error", "Location is switched off on the phone"); }
        @Override public void onStatusChanged(String p, int s, Bundle b) { }
    };

    private boolean fresh(Location l) { return System.currentTimeMillis() - l.getTime() < FRESH; }

    /* the service's own thread */
    private void onFix(Location l, String why) {
        if (last != null && l.getTime() <= last.getTime()) return;
        if (moving && last != null && "network".equals(l.getProvider()) && "gps".equals(last.getProvider()) && l.getTime() - last.getTime() < 60000L) return;
        if (!fresh(l)) { log("old fix ignored (" + (System.currentTimeMillis() - l.getTime()) / 1000 + " s)"); return; }
        last = l; lastFixAt = System.currentTimeMillis();
        if (lastFixAt - statAt >= 9000L || why != null) {   /* not on every fix: each one rewrote a file on the phone */
            statAt = lastFixAt;
            getSharedPreferences(STATS, 0).edit().putLong("fix", lastFixAt).putLong("acc", (long) l.getAccuracy())
                .putString("lat", String.valueOf(l.getLatitude())).putString("lng", String.valueOf(l.getLongitude())).apply();
        }
        if (why != null) log("fix (" + why + ") ±" + Math.round(l.getAccuracy()) + " m");
        /* moving or stopped: 50 m from where you were in the last 3 minutes */
        float speed = l.hasSpeed() ? l.getSpeed() : 0f;
        float wobble = Math.max(60f, (l.hasAccuracy() ? l.getAccuracy() : 0f) + (anchor != null && anchor.hasAccuracy() ? anchor.getAccuracy() : 0f));   /* Wi-Fi/mobile fixes jump about */
        float acc = l.hasAccuracy() ? l.getAccuracy() : 999f, jump = anchor == null ? 0f : anchor.distanceTo(l);
        boolean away = anchor == null || jump > wobble || (speed > 3f && acc <= 50f);   /* a poor fix's speed is made up */
        if (away && !moving && anchor != null && jump < 500f && !(speed > 3f && acc <= 50f) && !CHECK.equals(why)) {
            /* stopped, and a Wi-Fi/mobile position says "moved": one precise fix decides before GPS goes on for minutes */
            away = false;
            if (lastFixAt - checkAt >= (jump > 250f ? 50000L : 180000L)) { checkAt = lastFixAt; handler.post(() -> askFix(CHECK, true)); }
        }
        /* while GPS is on: a single stray position doesn't restart the 3 minutes; three in a row do (or real speed) */
        if (jump <= wobble) strays = 0;
        else if (away && moving && anchor != null && !(speed > 3f && acc <= 50f) && ++strays < 3) away = false;
        if (away) { anchor = l; anchorAt = lastFixAt; strays = 0; }
        boolean move = lastFixAt - anchorAt < 180000L;
        if (move != moving) { log(move ? "moving again: GPS on" : "stopped (3 min): GPS off, Wi-Fi/mobile location every 60 s"); request(move); }
        /* a point for the ride line: 20 m+ from the last one, and further than this position's own error */
        if (moving && (queued == null || queued.distanceTo(l) >= Math.max(20f, Math.min(acc, 150f)))) {
            pend.add(l); queued = l;
            if (pend.size() > KEEP) { for (int i = pend.size() - 2; i > 0; i -= 2) pend.remove(i); }   /* a long time without signal: every second point */
        }
    }
    private void maybeSend() {
        Location l = last;
        if (l == null) return;
        long now = System.currentTimeMillis(), gap = now - sentAt;
        boolean retry = failed && now - triedAt >= 30000L;
        if (sent == null || retry || (!failed && ((!pend.isEmpty() && gap >= (watched ? LIVE : QUIET) - 2000L) || gap >= 60000L))) send(null);
    }

    /* every 20 s while the phone is awake: time limit, a fix if GPS went quiet, re-start GPS if it stays quiet, re-send after no signal */
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            long now = System.currentTimeMillis();
            if (now > until) { finish("time up"); return; }
            /* Bodhi, 9 Dec 2026: Location (GPS) turned off on the phone = nothing left to share, so sharing stops (the server
               is told, like Stop on the notification) instead of showing riders an old position */
            if (!CarService.MapScreen.locationOn(TrackService.this)) { stopRemote("Location (GPS) was turned off"); return; }
            long quiet = now - lastFixAt;
            if (quiet > (moving ? (watched ? 60000L : 100000L) : 150000L)) askFix("GPS quiet " + quiet / 1000 + " s");
            if (quiet > (moving ? (watched ? 120000L : 160000L) : 300000L) && now - registeredAt > 120000L) { log("GPS quiet for 2 min: restarting GPS"); request(moving); }
            if (last != null && fresh(last) && (failed ? now - triedAt >= 30000L : now - sentAt >= (moving && !watched ? 85000L : 60000L))) send(failed ? "retry" : "heartbeat");
            else if (last != null && !fresh(last) && now - sentAt >= 60000L) stat("error", "Waiting for GPS (no fresh position)");
            handler.postDelayed(this, moving ? TICK : 30000L);
        }
    };

    private boolean noBatch = false;   /* the server doesn't know track_ping_batch: one point at a time */
    /** Everything that's waiting plus where you are now, in one go. */
    private void send(String why) {
        Location l = last;
        if (sending || l == null) return;
        sending = true; triedAt = System.currentTimeMillis();
        try { if (awake != null) awake.acquire(30000L); } catch (Exception ignored) { }
        final int n = pend.size();
        try {
            JSONObject o = new JSONObject();
            o.put("p_key", key);
            String[] r = null;
            if (!noBatch) {
                org.json.JSONArray pts = new org.json.JSONArray();
                for (int i = 0; i < n; i++) if (pend.get(i) != l) pts.put(point(pend.get(i)));
                pts.put(point(l));
                o.put("p_pts", pts);
                r = post("track_ping_batch", o);
                if ("404".equals(r[0])) { noBatch = true; r = null; o.remove("p_pts"); }
            }
            if (r == null) {
                o.put("p_lat", l.getLatitude()); o.put("p_lng", l.getLongitude());
                o.put("p_acc", l.hasAccuracy() ? (double) Math.round(l.getAccuracy()) : JSONObject.NULL);
                o.put("p_spd", l.hasSpeed() ? (double) l.getSpeed() : JSONObject.NULL);
                o.put("p_hdg", l.hasBearing() ? (double) l.getBearing() : JSONObject.NULL);
                r = post("track_ping_key", o);
            }
            int code = Integer.parseInt(r[0]);
            stat("code", code);
            if (code > 0 && code < 300) {
                pend.subList(0, Math.min(n, pend.size())).clear();
                sent = l; sentAt = System.currentTimeMillis();
                if (failed) log("sent again after no signal" + (n > 1 ? " (" + n + " points)" : ""));
                failed = false;
                stat("sent", sentAt); stat("error", "");
                if (why != null && !"heartbeat".equals(why)) log("sent (" + why + ")");
                if (r[1].contains("stopped")) { finish("stopped (from another phone, or time up)"); return; }
                boolean w = !r[1].contains("idle");
                if (w != watched) { watched = w; if (moving) request(true); }
            } else {
                if (!failed) log(code == 0 ? "no internet: " + r[1] : "server " + code + ": " + r[1]);
                failed = true;
                stat("error", code == 0 ? "No internet (retrying every 30 s)" : "server " + code + ": " + r[1]);
            }
        } catch (Exception e) {
            if (!failed) log("send error: " + e.getMessage());
            failed = true; stat("error", "No internet (retrying every 30 s)");
        } finally { sending = false; try { if (awake != null && awake.isHeld()) awake.release(); } catch (Exception ignored) { } }
    }
    /** [seconds ago, lat, lng, accuracy, speed, heading]: "seconds ago" works even when the phone's clock is wrong */
    private static org.json.JSONArray point(Location l) throws org.json.JSONException {
        return new org.json.JSONArray().put(Math.max(0, (System.currentTimeMillis() - l.getTime()) / 1000))
            .put(Math.round(l.getLatitude() * 1e6) / 1e6).put(Math.round(l.getLongitude() * 1e6) / 1e6)
            .put(l.hasAccuracy() ? (Object) Math.round(l.getAccuracy()) : JSONObject.NULL)
            .put(l.hasSpeed() ? (Object) (Math.round(l.getSpeed() * 10) / 10.0) : JSONObject.NULL)
            .put(l.hasBearing() ? (Object) Math.round(l.getBearing()) : JSONObject.NULL);
    }

    /* POST to a Supabase function (connections are kept open and reused by Android) */
    private String[] post(String fn, JSONObject body) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url + "/rest/v1/rpc/" + fn).openConnection();
            c.setRequestMethod("POST"); c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", anon); c.setRequestProperty("Authorization", "Bearer " + anon);
            try (OutputStream os = c.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = c.getResponseCode();
            StringBuilder sb = new StringBuilder();
            InputStream is = code < 400 ? c.getInputStream() : c.getErrorStream();
            if (is != null) try (BufferedReader rd = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) { String s; while ((s = rd.readLine()) != null) if (sb.length() < 400) sb.append(s); }
            return new String[] { String.valueOf(code), sb.toString() };
        } catch (Exception e) {
            return new String[] { "0", e.getClass().getSimpleName() };
        }
    }

    /* "Stop sharing" on the notification: tell the server, then stop */
    private void stopFromNotification() { stopRemote("stopped from the notification"); }
    private void stopRemote(String why) {
        stat("stopped", System.currentTimeMillis());
        final String k = key;
        if (url != null && anon != null && k != null) new Thread(() -> {
            try { JSONObject o = new JSONObject(); o.put("p_key", k); post("track_stop_key", o); } catch (Exception ignored) { }
        }).start();
        finish(why);
    }

    private void finish(String why) {
        running = false;
        log("finished: " + why);
        stat("stopped", System.currentTimeMillis()); stat("why", why);
        getSharedPreferences(PREFS, 0).edit().clear().apply();
        cleanup();
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        stopSelf();
    }

    private void cleanup() {
        try { if (fused != null) fused.removeLocationUpdates(fusedCb); } catch (Throwable ignored) { }
        try { if (lm != null) lm.removeUpdates(gpsCb); } catch (Exception ignored) { }
        if (handler != null) handler.removeCallbacksAndMessages(null);
        if (thread != null) thread.quitSafely();
        if (awake != null && awake.isHeld()) awake.release();
    }

    /* swiped away from recent apps: the service keeps running */
    @Override public void onTaskRemoved(Intent rootIntent) { log("app swiped away (sharing continues)"); super.onTaskRemoved(rootIntent); }

    @Override public void onDestroy() {
        if (running) log("service destroyed by Android");
        running = false;
        cleanup();
        super.onDestroy();
    }
}
