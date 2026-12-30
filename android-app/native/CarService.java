package in.roninwb.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Presentation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Point;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.location.Location;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.SpannableString;
import android.text.Spanned;
import android.graphics.Typeface;
import android.view.Gravity;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.car.app.AppManager;
import androidx.car.app.CarAppService;
import androidx.car.app.CarContext;
import androidx.car.app.CarToast;
import androidx.car.app.Screen;
import androidx.car.app.ScreenManager;
import androidx.car.app.Session;
import androidx.car.app.SurfaceCallback;
import androidx.car.app.SurfaceContainer;
import androidx.car.app.constraints.ConstraintManager;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.CarColor;
import androidx.car.app.model.CarIcon;
import androidx.car.app.model.DateTimeWithZone;
import androidx.car.app.model.Distance;
import androidx.car.app.model.DistanceSpan;
import androidx.car.app.model.DurationSpan;
import androidx.car.app.model.GridItem;
import androidx.car.app.model.GridTemplate;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.ListTemplate;
import androidx.car.app.model.MessageTemplate;
import androidx.car.app.model.Pane;
import androidx.car.app.model.PaneTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.SearchTemplate;
import androidx.car.app.model.Template;
import androidx.car.app.navigation.NavigationManager;
import androidx.car.app.navigation.NavigationManagerCallback;
import androidx.car.app.navigation.model.Destination;
import androidx.car.app.navigation.model.Lane;
import androidx.car.app.navigation.model.LaneDirection;
import androidx.car.app.navigation.model.Maneuver;
import androidx.car.app.navigation.model.NavigationTemplate;
import androidx.car.app.navigation.model.RoutePreviewNavigationTemplate;
import androidx.car.app.navigation.model.RoutingInfo;
import androidx.car.app.navigation.model.Step;
import androidx.car.app.navigation.model.TravelEstimate;
import androidx.car.app.navigation.model.Trip;
import androidx.car.app.validation.HostValidator;
import androidx.core.graphics.drawable.IconCompat;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

import com.google.android.gms.location.CurrentLocationRequest;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.model.BitmapDescriptorFactory;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.LatLngBounds;
import com.google.android.gms.maps.model.Marker;
import com.google.android.gms.maps.model.MarkerOptions;
import com.google.android.gms.maps.model.Polyline;
import com.google.android.gms.maps.model.PolylineOptions;
import com.google.android.libraries.mapsplatform.turnbyturn.model.NavInfo;
import com.google.android.libraries.mapsplatform.turnbyturn.model.StepInfo;
import com.google.android.libraries.navigation.NavigationViewForAuto;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.UUID;

/**
 * RWB Track on Android Auto: a navigation app (Car App Library + Google's Navigation SDK).
 *
 * Main screen: Google's navigation map with every RWB rider sharing on Track as a coloured pin (green moving, amber
 * stopped, red SOS, blue your FAM rider), updated every 10 s. Riders → the list (SOS, your FAM rider, your event,
 * nearest) → a rider → Navigate (turn-by-turn on a motorcycle route, voice; follows a moving rider), Call (team) or
 * Google Maps. Members can Share / Stop sharing their own location from the car.
 *
 * Android Auto allows 5 screens per task and closes the app beyond that. The map (NavigationTemplate) starts a new
 * task every time it shows, so map → Riders → rider → back to the map is always safe. Pushed lists keep their rows.
 * Rider pins are drawn on the map itself, so updating them costs nothing.
 */
public class CarService extends CarAppService {
    @NonNull @Override
    public HostValidator createHostValidator() {
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR;
        return new HostValidator.Builder(getApplicationContext()).addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample).build();
    }

    @NonNull @Override
    public Session onCreateSession() { return new RwbSession(); }

    /* ---------- one car connection: fetches riders every 10 s while the car screen is showing ---------- */
    static final class RwbSession extends Session implements DefaultLifecycleObserver {
        private final Handler h = new Handler(Looper.getMainLooper());
        private boolean on = false, busy = false, sosFirst = true;
        private final Set<Long> sosSeen = new HashSet<>();
        MapScreen map;
        private Intent pending;

        RwbSession() { getLifecycle().addObserver(this); }

        @NonNull @Override
        public Screen onCreateScreen(@NonNull Intent intent) {
            getCarContext().getSharedPreferences(CarApi.PREFS, 0).edit().putLong("used", System.currentTimeMillis()).apply();
            newScreen();
            map = new MapScreen(getCarContext());
            sayNight("RWB opened on the bike screen, which says ");
            pending = intent;
            return map;
        }

        /** In the Track report (build 82): what the screen itself told us, so "no dark map at night" can be traced */
        private void sayNight(String what) {
            try { TrackService.log(getCarContext(), what + (getCarContext().isDarkMode() ? "NIGHT" : "DAY") + " (uiMode " + (getCarContext().getResources().getConfiguration().uiMode & 48) + "), map " + (night(getCarContext()) ? "dark" : "light")); } catch (Throwable ignored) { }
        }

        /* Day/night (Google's car quality rule NF-1, rejected 9 Dec 2026 "No night mode"): the car tells us when it switches,
           the map and our own drawings follow. */
        @Override public void onCarConfigurationChanged(@NonNull android.content.res.Configuration c) {
            sayNight("The bike screen now says ");
            if (map != null) { map.carConfig(c); map.applyNight(); }
        }

        /* "Navigate to …" from Google Assistant or another app */
        @Override public void onNewIntent(@NonNull Intent intent) { pending = intent; h.post(this::openIntent); }

        private void openIntent() {
            Intent i = pending; pending = null;
            if (i == null || i.getData() == null) return;
            CarContext c = getCarContext();
            String scheme = String.valueOf(i.getData().getScheme()).toLowerCase(Locale.ROOT);
            /* Google's three kinds of voice request for navigation apps (rules NF-6 + VC-1, build 79;
               developer.android.com/develop/devices/assistant/intents-assistant-nav-app): do this, find places, go there */
            if (scheme.startsWith("geo.action")) { voiceAction(c, param(i.getData(), "act")); return; }
            boolean go = CarContext.ACTION_NAVIGATE.equals(i.getAction());
            if (!go && !Intent.ACTION_VIEW.equals(i.getAction())) return;
            if (!scheme.startsWith("geo")) return;
            if (!CarApi.signedIn(c) || !RwbNav.termsOk(c)) return;   /* the screen already says what to do first */
            double[] ll = geo(i.getData());
            String kind = param(i.getData(), "intent"), asked = geoQuery(i.getData());
            if (!go && asked != null) {   /* "find petrol pumps nearby": the list of places */
                try { ScreenManager sm = c.getCarService(ScreenManager.class); sm.popToRoot(); sm.push(new SearchScreen(c, asked)); } catch (Exception ignored) { }
                return;
            }
            if (ll != null && (!go || "directions".equals(kind) || ("add_a_stop".equals(kind) && RwbNav.active()))) {   /* shown first, not started */
                NavPlaces.Place at = new NavPlaces.Place();
                at.name = asked != null ? asked : "Destination"; at.lat = ll[0]; at.lng = ll[1];
                if ("add_a_stop".equals(kind)) CarToast.makeText(c, "RWB can't add a stop. Tap Start to ride there instead", CarToast.LENGTH_LONG).show();
                try { ScreenManager sm = c.getCarService(ScreenManager.class); sm.popToRoot(); sm.push(new PreviewScreen(c, at)); } catch (Exception ignored) { }
                return;
            }
            if ("add_a_stop".equals(kind) && RwbNav.active()) CarToast.makeText(c, "RWB can't add a stop. Tap Start to ride there instead", CarToast.LENGTH_LONG).show();
            if (ll == null) {   /* "Navigate to Digha with RWB" (Assistant) or a place name: find it, then the Start card */
                String q = geoQuery(i.getData());
                if (q == null) { CarToast.makeText(c, "RWB couldn't read that place", CarToast.LENGTH_LONG).show(); return; }
                CarToast.makeText(c, "Finding " + q + "…", CarToast.LENGTH_SHORT).show();
                CarApi.searchPass(c, o -> {
                    if (!o.optBoolean("ok", false)) { CarToast.makeText(c, passWhy(o), CarToast.LENGTH_LONG).show(); return; }
                    Location here = here(c);
                    NavPlaces.find(c, q, UUID.randomUUID().toString(), here == null ? Double.NaN : here.getLatitude(), here == null ? Double.NaN : here.getLongitude(), (p, err) -> {
                        if (p == null) { CarToast.makeText(c, "Couldn't find " + q, CarToast.LENGTH_LONG).show(); return; }
                        try { ScreenManager sm = c.getCarService(ScreenManager.class); sm.popToRoot(); sm.push(new PreviewScreen(c, p)); } catch (Exception ignored) { }
                    });
                });
                return;
            }
            try { c.getCarService(ScreenManager.class).popToRoot(); } catch (Exception ignored) { }
            navigate(c, asked != null ? asked : "Destination", ll[0], ll[1], 0, null);
        }

        /** one value of geo:…?q=…&intent=… (these addresses have no host, so Uri can't read them itself) */
        static String param(Uri u, String key) {
            try {
                String s = u.getEncodedSchemeSpecificPart(); int k = s.indexOf('?');
                if (k < 0) return null;
                for (String kv : s.substring(k + 1).split("&")) {
                    int e = kv.indexOf('=');
                    if (e > 0 && kv.substring(0, e).equals(key)) return Uri.decode(kv.substring(e + 1).replace("+", " ")).trim();
                }
            } catch (Exception ignored) { }
            return null;
        }

        /** "Mute", "What's my ETA?", "Exit navigation" … said to Gemini / Google Assistant. What RWB can't do, it says. */
        private void voiceAction(CarContext c, String act) {
            String say = null;
            NavInfo n = RwbNav.active() ? RwbNav.info : null;
            StepInfo st = n == null ? null : n.getCurrentStep();
            Integer m = n == null ? null : n.getDistanceToFinalDestinationMeters(), sec = n == null ? null : n.getTimeToFinalDestinationSeconds();
            switch (act == null ? "" : act) {
                case "mute": case "unmute":
                    RwbVoice.setOn(c, "unmute".equals(act)); say = "mute".equals(act) ? "Voice directions off" : "Voice directions on";
                    if (map != null) map.invalidate();
                    break;
                case "exit_navigation":
                    say = RwbNav.active() ? "Directions ended" : "No directions running";
                    if (RwbNav.active()) RwbNav.stop(c);
                    try { c.getCarService(ScreenManager.class).popToRoot(); } catch (Exception ignored) { }
                    break;
                case "follow_mode": case "go_back":
                    try { c.getCarService(ScreenManager.class).popToRoot(); } catch (Exception ignored) { }
                    if (map != null) map.follow();
                    return;
                case "show_traffic": case "hide_traffic":
                    if (map != null && map.gmap != null) { map.gmap.setTrafficEnabled("show_traffic".equals(act)); say = "show_traffic".equals(act) ? "Traffic shown" : "Traffic hidden"; }
                    break;
                case "eta": case "time_to_destination":
                    say = sec == null ? "No directions running" : "Arriving at " + clock(System.currentTimeMillis() + sec * 1000L);
                    break;
                case "distance_to_destination":
                    say = m == null ? "No directions running" : MapScreen.kmTxt(m) + " to go";
                    break;
                case "query_destination":
                    say = RwbNav.active() ? "Going to " + RwbNav.destName : "No directions running";
                    break;
                case "query_next_turn": case "distance_to_next_turn": case "time_to_next_turn":
                    say = st == null ? "No directions running" : (n.getDistanceToCurrentStepMeters() == null ? "" : MapScreen.kmTxt(n.getDistanceToCurrentStepMeters()) + " · ") + MapScreen.cue(st);
                    break;
                default: break;
            }
            CarToast.makeText(c, say != null ? say : "RWB can't do that yet", CarToast.LENGTH_LONG).show();
        }

        static String geoQuery(Uri u) {
            String q = param(u, "q");
            if (q == null) return null;
            q = q.replaceAll("\\(.*\\)", "").trim();
            return q.length() < 2 || q.matches("-?[0-9.]+\\s*,\\s*-?[0-9.]+") ? null : q;
        }

        static double[] geo(Uri u) {
            try {
                String s = u.getSchemeSpecificPart();
                String p = s.contains("?") ? s.substring(0, s.indexOf('?')) : s;
                String q = s.contains("q=") ? s.substring(s.indexOf("q=") + 2) : null;
                String[] a = p.split(",");
                double lat = Double.parseDouble(a[0].trim()), lng = Double.parseDouble(a[1].trim());
                if (lat == 0 && lng == 0 && q != null) {
                    String[] b = Uri.decode(q).replaceAll("\\(.*\\)", "").split(",");
                    lat = Double.parseDouble(b[0].trim()); lng = Double.parseDouble(b[1].trim());
                }
                return lat == 0 && lng == 0 ? null : new double[] { lat, lng };
            } catch (Exception e) { return null; }
        }

        @Override public void onStart(@NonNull LifecycleOwner o) {
            on = true; h.removeCallbacks(tick); h.post(tick);
            if (pending != null) h.postDelayed(this::openIntent, 1500); else h.postDelayed(this::offerDest, 1200);
            NavPlaces.onDest = () -> h.postDelayed(this::offerDest, 300);
        }
        @Override public void onStop(@NonNull LifecycleOwner o) { on = false; h.removeCallbacks(tick); NavPlaces.onDest = null; }

        /* "Ride to…": a destination chosen on the phone (search, Share → RWB) in the last 6 h → the Start card */
        private static long offered = 0;
        private void offerDest() {
            CarContext c = getCarContext();
            if (!on || RwbNav.active() || !CarApi.signedIn(c) || !RwbNav.termsOk(c)) return;
            NavPlaces.Place p = NavPlaces.waiting(c);
            if (p == null || p.at == offered) return;
            offered = p.at;
            try {
                ScreenManager sm = c.getCarService(ScreenManager.class);
                sm.popToRoot();
                sm.push(new PreviewScreen(c, p));
            } catch (Exception ignored) { }
        }

        /* Group ride plan (Part 3): the live RWB event I'm sharing on / Going to has a plan → "RWB ride: <place>" Start
           card, once per plan (a new plan from the team shows again), only over the bare map, never over a place the
           rider picked on the phone. ✕ on the card hides that plan for this phone session. */
        private static String offeredRide = null;
        static final Set<String> dismissedRides = new HashSet<>();
        private void offerRide(CarApi.View v) {
            CarContext c = getCarContext();
            if (!on || v == null || v.ride == null || RwbNav.active() || !RwbNav.termsOk(c)) return;
            String key = v.ride.planKey();
            if (key.equals(offeredRide) || dismissedRides.contains(key) || NavPlaces.waiting(c) != null) return;
            try {
                ScreenManager sm = c.getCarService(ScreenManager.class);
                if (sm.getStackSize() > 1) return;
                offeredRide = key;
                sm.push(new PreviewScreen(c, v.ride));
            } catch (Exception ignored) { }
        }

        private final Runnable tick = new Runnable() { @Override public void run() { if (on) load(); } };

        void load() {
            if (busy) return;
            if (!CarApi.signedIn(getCarContext())) { redraw(); h.removeCallbacks(tick); h.postDelayed(tick, 5000); return; }
            busy = true;
            refreshHere(getCarContext());
            CarApi.view(getCarContext(), v -> {
                busy = false;
                sosAlert(v);
                if (map != null) map.riders(v);
                offerRide(v);
                RwbNav.follow(getCarContext(), v);
                redraw();
                if (!on) return;
                boolean anyMoving = false; for (CarApi.Rider r : v.riders) if (r.moving()) { anyMoving = true; break; }
                h.removeCallbacks(tick);
                h.postDelayed(tick, v.error != null ? 20000 : anyMoving ? 10000 : 20000);
            });
        }

        private void sosAlert(CarApi.View v) {
            if (v.error != null) return;
            for (CarApi.Rider s : v.sos) if (sosSeen.add(s.id) && !sosFirst)
                CarToast.makeText(getCarContext(), "SOS: " + s.name + " needs help", CarToast.LENGTH_LONG).show();
            sosFirst = false;
        }

        private void redraw() {
            try {
                Screen top = getCarContext().getCarService(ScreenManager.class).getTop();
                if (top instanceof MapScreen) ((MapScreen) top).maybeInvalidate(); else top.invalidate();
            } catch (Exception ignored) { }
        }
    }

    /* ---------- navigate: Google's turn-by-turn in the car, or Google Maps when that's not possible ---------- */
    static void navigate(CarContext c, String name, double lat, double lng, long riderId, Runnable started) { navigate(c, name, lat, lng, riderId, null, started); }
    static void navigate(CarContext c, String name, double lat, double lng, long riderId, String placeId, Runnable started) { navigate(c, name, lat, lng, riderId, placeId, null, started); }
    static void navigate(CarContext c, String name, double lat, double lng, long riderId, String placeId, String routeToken, Runnable started) {
        navigate(c, name, lat, lng, riderId, placeId, routeToken, null, started);
    }
    static void navigate(CarContext c, String name, double lat, double lng, long riderId, String placeId, String routeToken, JSONArray stops, Runnable started) {
        CarApi.View v = CarApi.cache;
        if (v != null && !v.navOn) { googleMaps(c, lat, lng, "Opening Google Maps"); return; }
        if (!RwbNav.termsOk(c)) { googleMaps(c, lat, lng, "When it's safe, open the RWB App on your phone once to turn on RWB navigation"); return; }
        CarToast.makeText(c, "Finding a route to " + name + "…", CarToast.LENGTH_SHORT).show();
        RwbNav.start(c, name, lat, lng, riderId, placeId, routeToken, stops, (ok, why) -> {
            if (ok) { if (started != null) started.run(); return; }
            String msg = "month".equals(why) ? "RWB navigation is resting for this month: opening Google Maps"
                : "rider".equals(why) ? "That's today's RWB navigation limit: opening Google Maps"
                : "net".equals(why) ? "No internet: opening Google Maps"
                : why != null && why.startsWith("route") ? "No route found: opening Google Maps"
                : "Opening Google Maps";
            googleMaps(c, lat, lng, msg);
        });
    }
    static void googleMaps(CarContext c, double lat, double lng, String msg) {
        if (msg != null) CarToast.makeText(c, msg, CarToast.LENGTH_LONG).show();
        try {
            Intent i = new Intent(CarContext.ACTION_NAVIGATE, Uri.parse("google.navigation:q=" + lat + "," + lng + "&mode=l"));
            i.setPackage("com.google.android.apps.maps");
            c.startCarApp(i);
        } catch (Exception e) {
            try { c.startCarApp(new Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:" + lat + "," + lng))); } catch (Exception ignored) { }
        }
    }

    /* ---------- helpers ---------- */
    /** Is the map dark now? Android Auto's own day/night decides (Google's rule MR-1). But many bike screens never say
        "night": on Bodhi's (30 Dec 2026, 8:56 pm, setting Automatic) RWB was told "day" while Google Maps went dark by itself.
        So: a screen that has not shown it knows night yet gets the dark map after sunset, like Google Maps. From the first
        "night" it sends in this connection its word is final, both ways: `night` -> dark, `day` -> light at any hour. */
    private static boolean toldNight = false;
    static void newScreen() { toldNight = false; }
    static boolean night(CarContext c) {
        if (c.isDarkMode()) { toldNight = true; return true; }
        if (toldNight) return false;
        Location l = here(c);
        return sunHeight(l != null ? l.getLatitude() : 22.57, l != null ? l.getLongitude() : 88.36, System.currentTimeMillis()) < -0.83;
    }
    /** How high the sun stands (degrees; below about -0.83 it has set). Usual sunrise formula, good to a minute or two. */
    static double sunHeight(double lat, double lng, long ms) {
        double d = ms / 86400000.0 + 2440587.5 - 2451545.0, rad = Math.PI / 180;
        double g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
        double L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad, e = 23.439 * rad;
        double ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
        double ha = (280.46061837 + 360.98564736629 * d + lng) * rad - ra;
        return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
    }
    static volatile Location lastKnown;
    static Location here(Context c) {
        try {
            android.content.SharedPreferences st = c.getSharedPreferences(TrackService.STATS, 0);
            long fix = st.getLong("fix", 0);
            if (TrackService.running && System.currentTimeMillis() - fix < 120000L) {
                Location l = new Location("rwb"); l.setLatitude(Double.parseDouble(st.getString("lat", "0"))); l.setLongitude(Double.parseDouble(st.getString("lng", "0")));
                return l;
            }
        } catch (Exception ignored) { }
        return lastKnown;
    }
    @SuppressLint("MissingPermission")
    static void refreshHere(Context c) {
        if (!hasLocation(c)) return;
        try { LocationServices.getFusedLocationProviderClient(c).getLastLocation().addOnSuccessListener(l -> { if (l != null) lastKnown = l; }); } catch (Throwable ignored) { }
    }
    static boolean hasLocation(Context c) {
        return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    static float metres(Location from, CarApi.Rider r) {
        if (from == null) return -1;
        float[] d = new float[1];
        Location.distanceBetween(from.getLatitude(), from.getLongitude(), r.lat, r.lng, d);
        return d[0];
    }
    static Distance distance(double m) {
        if (m < 1000) return Distance.create(Math.max(10, Math.round(m / 10.0) * 10), Distance.UNIT_METERS);
        return Distance.create(m < 10000 ? Math.round(m / 100.0) / 10.0 : Math.round(m / 1000.0), Distance.UNIT_KILOMETERS);
    }
    static CharSequence withDistance(float m, String text) {
        if (m < 0) return text;
        SpannableString s = new SpannableString("  · " + text);
        s.setSpan(DistanceSpan.create(distance(m)), 0, 1, Spanned.SPAN_INCLUSIVE_INCLUSIVE);
        return s;
    }
    static String status(CarApi.Rider r, boolean fam) {
        if (r.sos) return "SOS · needs help";
        if (r.moving()) return r.kmh != null && !fam && r.kmh > 0 ? "Moving · " + r.kmh + " km/h" : "Moving";
        long min = Math.max(1, r.movedS / 60);
        return min >= 60 ? "Stopped " + (min / 60) + " h " + (min % 60) + " min" : "Stopped " + min + " min";
    }
    static String initials(String name) {
        String n = name == null ? "" : name.trim();
        return n.isEmpty() ? "R" : n.substring(0, Math.min(2, n.length())).toUpperCase(Locale.ROOT);
    }
    static String clock(long ms) { return new SimpleDateFormat("h:mm a", Locale.US).format(new Date(ms)); }
    /* plain icons carry Android Auto's own "default" tint: light on dark at night, dark on light by day (contrast rule VD-1;
       untinted white pictures could vanish on a light list). The SOS picture stays red. */
    static CarIcon icon(CarContext c, int res) { return icon(c, res, res == R.drawable.rwb_car_sos ? RED : CarColor.DEFAULT); }
    /* RWB's colours on the bike screen (Dec 5 2026, Bodhi: "match the RWB app"): the app's orange, a deeper red for stop */
    /* Google's contrast rule (VD-1: at least 4.5 to 1 against what's behind; build 79): first colour on light screens, second on
       dark ones. Buttons have white words on them, so their colour is the deep one both by day and by night. */
    static final CarColor ORANGE = CarColor.createCustom(0xFFC2410C, 0xFFF57D43);
    static final CarColor RED = CarColor.createCustom(0xFFC62828, 0xFFEF5350);
    static final CarColor ORANGE_BTN = CarColor.createCustom(0xFFC2410C, 0xFFC2410C);
    static final CarColor RED_BTN = CarColor.createCustom(0xFFC62828, 0xFFC62828);
    static CarIcon icon(CarContext c, int res, CarColor tint) {
        CarIcon.Builder b = new CarIcon.Builder(IconCompat.createWithResource(c, res));
        try { if (tint != null) b.setTint(tint); } catch (Throwable ignored) { }
        return b.build();
    }
    /** Buttons that never hide (Bodhi, 5 Dec 2026: "keep them showing every time, fewer touches"): Android Auto's
        persistent flag (car API 5+); older screens hide them after 10 s as before. */
    static Action.Builder keep(CarContext c, Action.Builder b) {
        try { if (c.getCarAppApiLevel() >= 5) b.setFlags(Action.FLAG_IS_PERSISTENT); } catch (Throwable ignored) { }
        return b;
    }
    static Action.Builder primary(CarContext c, Action.Builder b) {
        try { b.setBackgroundColor(ORANGE_BTN); } catch (Throwable ignored) { }
        try { if (c.getCarAppApiLevel() >= 4) b.setFlags(Action.FLAG_PRIMARY); } catch (Throwable ignored) { }
        return b;
    }
    static boolean sharingNow() { CarApi.View v = CarApi.cache; return (v != null && v.myUntil > System.currentTimeMillis()) || TrackService.running; }
    static int kindIcon(String k) {
        if (k == null) return R.drawable.rwb_car_place;
        switch (k) {
            case "fuel": return R.drawable.rwb_cat_fuel;
            case "food": return R.drawable.rwb_cat_food;
            case "cafe": return R.drawable.rwb_cat_cafe;
            case "hotel": return R.drawable.rwb_cat_hotel;
            case "service": return R.drawable.rwb_cat_service;
            case "hospital": return R.drawable.rwb_cat_hospital;
            case "atm": return R.drawable.rwb_cat_atm;
            case "parking": return R.drawable.rwb_cat_parking;
            case "city": return R.drawable.rwb_cat_city;
            default: return R.drawable.rwb_car_place;
        }
    }
    /** Directions just started on the bike screen: one tap to share your live location too (closes by itself in 15 s). */
    /** The share question (the rider's consent; sharing is never automatic). Bodhi, 9 Dec 2026: ask at once, before the
        rider sets off: (1) the moment directions start on the bike screen, (2) once per connection when the RWB map first
        shows (askOnOpen). Never when already sharing or for RWB FAM, only over the map, closes itself after 10 s. */
    static void askShareAfterStart(CarContext c) { askShare(c); }
    static void askShare(CarContext c) {
        CarApi.View v = CarApi.cache;
        if ((v != null && v.fam) || sharingNow() || !CarApi.signedIn(c)) return;
        try {
            ScreenManager sm = c.getCarService(ScreenManager.class);
            if (sm.getTop() instanceof MapScreen) sm.push(new ShareAskScreen(c, true));
        } catch (Exception ignored) { }
    }

    /* order: SOS, your FAM rider, your event, then nearest */
    /** The riders list (Bodhi, 8 Dec 2026): SOS first, then nearest to you; by name when your position isn't known. */
    static List<CarApi.Rider> byDistance(CarApi.View v, Location here) {
        List<CarApi.Rider> sos = new ArrayList<>(), rest = new ArrayList<>();
        Set<Long> sosIds = new HashSet<>();
        for (CarApi.Rider s : v.sos) if (!s.me) { sos.add(s); sosIds.add(s.id); }
        for (CarApi.Rider r : v.riders) if (!r.me && !sosIds.contains(r.id)) rest.add(r);
        Collections.sort(rest, (a, b) -> {
            if (here != null) {
                float da = metres(here, a), db = metres(here, b);
                if (da != db) return Float.compare(da < 0 ? Float.MAX_VALUE : da, db < 0 ? Float.MAX_VALUE : db);
            }
            return a.name.compareToIgnoreCase(b.name);
        });
        sos.addAll(rest);
        return sos;
    }
    static List<CarApi.Rider> ordered(CarApi.View v, Location here) {
        String myEvent = null;
        for (CarApi.Rider r : v.riders) if (r.me) myEvent = r.event;
        final String ev = myEvent;
        List<CarApi.Rider> all = new ArrayList<>(v.sos), rest = new ArrayList<>();
        Set<Long> sosIds = new HashSet<>(); for (CarApi.Rider s : v.sos) sosIds.add(s.id);
        for (CarApi.Rider r : v.riders) if (!r.me && !sosIds.contains(r.id)) rest.add(r);
        Collections.sort(rest, (a, b) -> {
            int pa = a.mine ? 0 : (ev != null && ev.equals(a.event)) ? 1 : 2, pb = b.mine ? 0 : (ev != null && ev.equals(b.event)) ? 1 : 2;
            if (pa != pb) return pa - pb;
            float da = metres(here, a), db = metres(here, b);
            if (da != db) return Float.compare(da < 0 ? Float.MAX_VALUE : da, db < 0 ? Float.MAX_VALUE : db);
            return a.name.compareToIgnoreCase(b.name);
        });
        all.addAll(rest);
        return all;
    }

    /* ---------- the map: Google navigation + every rider ---------- */
    static final class MapScreen extends Screen implements SurfaceCallback, DefaultLifecycleObserver {
        private VirtualDisplay display;
        private Presentation presentation;
        private NavigationViewForAuto view;
        private GoogleMap gmap;
        private final Map<Long, Marker> pins = new HashMap<>();
        private final Map<Long, String> pinLook = new HashMap<>();
        private boolean navStarted = false;
        private float density = 1f;

        static MapScreen live;   /* the map under every pushed screen (route lines for "Pick a route") */
        private final List<Polyline> routeLines = new ArrayList<>();

        MapScreen(CarContext c) {
            super(c);
            live = this;
            RwbNav.setNote(c);   /* before Google's view exists: its phone notification opens the directions */
            new Handler(Looper.getMainLooper()).post(() -> { NavActivity.toBike(); RwbNav.bikeChanged(); });   /* directions open on the phone move here */
            getLifecycle().addObserver(this);
            c.getCarService(AppManager.class).setSurfaceCallback(this);
            c.getCarService(NavigationManager.class).setNavigationManagerCallback(new NavigationManagerCallback() {
                @Override public void onStopNavigation() { RwbNav.stop(getCarContext()); }
                @Override public void onAutoDriveEnabled() { RwbNav.autoDriveOn(); }   /* Google's testers: the trip drives itself */
            });
            RwbNav.listener = () -> { syncNavState(); pushTrip(); maybeInvalidate(); };
            RouteWatch.moved = l -> {   /* a test drive has no real GPS: the speed circle shows the simulated speed */
                if (RwbNav.autoDrive && speed != null) { int k = l.hasSpeed() ? Math.round(l.getSpeed() * 3.6f) : 0; speed.show(k, night(getCarContext())); }
            };
        }

        @Override public void onDestroy(@NonNull LifecycleOwner o) {
            if (live == this) live = null;
            RwbNav.listener = null; RouteWatch.moved = null;
            /* the bike screen closed (unplugged, bike switched off, cable glitch): like Google Maps the trip goes on with the
               phone (voice, notification, "Back to directions" in the app) and comes back here when the screen does
               (Bodhi, 22 Dec 2026). It ends when it was only a test drive or the rider is practically there; left running
               while parked it ends by itself (RwbNav.idleRun). */
            if (RwbNav.active() && RwbNav.phone == null && (RwbNav.autoDrive || nearEnd())) RwbNav.stop(getCarContext());
            if (RwbNav.last instanceof CarContext) RwbNav.last = null;
            syncNavState();
            RwbNav.autoDriveOff();
            dropNote();
            release();
            RwbNav.restSoon();   /* bike screen gone, no trip: nothing of Google's navigation stays awake */
            RwbNav.bikeChanged();
        }
        private boolean nearEnd() {
            Location l = here(getCarContext());
            if (l == null || RwbNav.destRider != 0) return false;
            float[] d = new float[1];
            Location.distanceBetween(l.getLatitude(), l.getLongitude(), RwbNav.destLat, RwbNav.destLng, d);
            return d[0] < 400f;
        }

        /** Directions started on the phone while RWB is open on this screen: they start here only. False = the phone shows them. */
        static boolean startHere(String name, double lat, double lng, long rider, String placeId, String token, JSONArray via) {
            MapScreen m = live;
            if (m == null || !RwbNav.termsOk(m.getCarContext()) || !CarApi.signedIn(m.getCarContext()) || !hasLocation(m.getCarContext())) return false;
            if (RwbNav.active() && Math.abs(RwbNav.destLat - lat) < 0.0005 && Math.abs(RwbNav.destLng - lng) < 0.0005) return true;   /* already going there */
            navigate(m.getCarContext(), name, lat, lng, rider, placeId == null || placeId.isEmpty() ? null : placeId, token == null || token.isEmpty() ? null : token, via, () -> {
                try { m.getScreenManager().popToRoot(); } catch (Exception ignored) { }
                m.follow();
            });
            return true;
        }
        private static boolean hasLocation(android.content.Context c) {
            return c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }

        private void syncNavState() {
            NavigationManager nm = getCarContext().getCarService(NavigationManager.class);
            boolean want = RwbNav.active();
            try {
                if (want && !navStarted) { nm.navigationStarted(); navStarted = true; tripSig = null; paintNight(); follow(); }
                else if (!want && navStarted) { navStarted = false; dropNote(); nm.navigationEnded(); paintNight(); follow(); }
            } catch (Exception ignored) { }
        }

        /* ---------- the next turn for the dashboard display (Google's rule NF-4) and as a notification (NF-3), build 76 ----------
           Android Auto shows the trip on the dashboard / head-up display, and the notification when another app is on the
           screen. Sent when something the rider can see changed (turn, shown distance, arrival minute). */
        private String tripSig, noteSig; private long noteAt = 0; private int noteTurn = 0;
        private void pushTrip() {
            if (!navStarted || !RwbNav.active()) return;
            NavInfo i = RwbNav.info;
            StepInfo s = i == null ? null : i.getCurrentStep();
            CarContext c = getCarContext();
            int dist = 0; String sig = "loading";
            if (s != null) {
                Integer d = i.getDistanceToCurrentStepMeters(), sec = i.getTimeToFinalDestinationSeconds();
                dist = d == null ? 0 : Math.max(0, d);
                sig = s.getManeuver() + "|" + s.getFullRoadName() + "|" + shownMetres(dist) + "|" + (sec == null ? -1 : sec / 60) + "|" + RouteWatch.flyoverAhead();
            }
            if (sig.equals(tripSig)) return;
            tripSig = sig;
            try {
                Trip.Builder t = new Trip.Builder();
                if (s == null) t.setLoading(true);
                else {
                    Integer ts = i.getTimeToCurrentStepSeconds(); int secs = ts == null ? 0 : Math.max(0, ts);
                    t.addStep(step(c, s, false), new TravelEstimate.Builder(distance(dist), DateTimeWithZone.create(System.currentTimeMillis() + secs * 1000L, TimeZone.getDefault())).setRemainingTimeSeconds(secs).build());
                    TravelEstimate te = estimate(i);
                    if (te != null) t.addDestination(new Destination.Builder().setName(RwbNav.destName == null || RwbNav.destName.isEmpty() ? "Destination" : RwbNav.destName).build(), te);
                }
                c.getCarService(NavigationManager.class).updateTrip(t.build());
            } catch (Throwable e) { android.util.Log.w("RwbCar", "trip: " + e); }
            if (s != null) note(c, s, dist);
        }
        static final String NAV_CHANNEL = "rwb_nav_turns"; static final int NAV_NOTE = 7641;
        private void note(CarContext c, StepInfo s, int dist) {
            String cue = cue(s), full = s.getFullInstructionText();
            int turn = (s.getManeuver() + "|" + cue).hashCode();
            String sig = turn + "|" + shownMetres(dist);
            long now = System.currentTimeMillis();
            if (sig.equals(noteSig) || (turn == noteTurn && now - noteAt < 3000L)) return;   /* a new turn at once, its distance every 3 s */
            noteSig = sig; noteAt = now; noteTurn = turn;
            try {
                androidx.car.app.notification.CarNotificationManager nm = androidx.car.app.notification.CarNotificationManager.from(c);
                /* quiet on the phone (Google's own directions notification is there); Android Auto gets it as important */
                nm.createNotificationChannel(new androidx.core.app.NotificationChannelCompat.Builder(NAV_CHANNEL, androidx.core.app.NotificationManagerCompat.IMPORTANCE_LOW)
                    .setName("Turn-by-turn directions").build());
                String title = kmTxt(dist) + " · " + cue, text = full != null && !full.isEmpty() ? full : cue;
                androidx.car.app.notification.CarAppExtender.Builder car = new androidx.car.app.notification.CarAppExtender.Builder()
                    .setContentTitle(title).setContentText(text).setSmallIcon(R.drawable.ic_stat_rwb)
                    .setImportance(androidx.core.app.NotificationManagerCompat.IMPORTANCE_HIGH);
                try {
                    car.setContentIntent(androidx.car.app.notification.CarPendingIntent.getCarApp(c, 76,
                        new Intent(Intent.ACTION_VIEW).setComponent(new android.content.ComponentName(c, CarService.class)), android.app.PendingIntent.FLAG_UPDATE_CURRENT));
                } catch (Throwable ignored) { }
                androidx.core.app.NotificationCompat.Builder b = new androidx.core.app.NotificationCompat.Builder(c, NAV_CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat_rwb).setContentTitle(title).setContentText(text)
                    .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                    .setCategory(androidx.core.app.NotificationCompat.CATEGORY_NAVIGATION);
                Bitmap bm = null; try { bm = s.getManeuverBitmap(); } catch (Throwable ignored) { }
                if (bm != null) { b.setLargeIcon(bm); car.setLargeIcon(bm); }
                Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
                if (open != null) b.setContentIntent(android.app.PendingIntent.getActivity(c, 76, open, android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT));
                nm.notify(NAV_NOTE, b.extend(car.build()));
            } catch (Throwable e) { android.util.Log.w("RwbCar", "turn note: " + e); }
        }
        private void dropNote() {
            noteSig = null; noteTurn = 0; tripSig = null;
            try { androidx.car.app.notification.CarNotificationManager.from(getCarContext()).cancel(NAV_NOTE); } catch (Throwable ignored) { }
        }

        /* Dec 9 2026 (Bodhi: "the map screen keeps flickering"): Google's navigation sends news about once a second and the
           riders list every 10–20 s; each one rebuilt the whole bike screen (buttons, turn card, a new turn picture). Now the
           screen is only rebuilt when something the rider can SEE changed: the turn, its distance as shown, the arrival time,
           the riders count, sharing, voice, signed-in/terms. Taps still redraw at once (they call invalidate directly). */
        private String shownSig;
        String sig() {
            CarContext c = getCarContext();
            CarApi.View v = CarApi.cache;
            StringBuilder b = new StringBuilder();
            b.append(CarApi.signedIn(c)).append('|').append(RwbNav.termsOk(c)).append('|').append(gpsOff(c)).append('|').append(v != null).append('|').append(CarApi.riderCount(v)).append('|')
             .append(v != null && v.fam).append('|').append(sharingNow()).append('|').append(RwbNav.active()).append('|').append(navStarted).append('|')
             .append(RwbVoice.on(c)).append('|').append(lineId).append('|').append(lineAll);
            NavInfo i = RwbNav.info;
            if (RwbNav.active() && navStarted && i != null) {
                StepInfo st = i.getCurrentStep();
                if (st != null) b.append('|').append(st.getManeuver()).append('|').append(st.getFullRoadName()).append('|').append(st.getFullInstructionText()).append('|').append(laneSig(st)).append('|').append(RouteWatch.flyoverAhead());
                b.append('|').append(shownMetres(i.getDistanceToCurrentStepMeters()));
                Integer m = i.getDistanceToFinalDestinationMeters(), sec = i.getTimeToFinalDestinationSeconds();
                b.append('|').append(shownMetres(m)).append('|').append(sec == null ? -1 : sec / 60);
            }
            return b.toString();
        }
        /** the distance as the bike screen shows it: 10 m steps under 1 km, then 0.1 km */
        private static long shownMetres(Integer m) { if (m == null) return -1; return m < 1000 ? m / 10 : 1000 + m / 100; }
        void maybeInvalidate() {
            String now = sig();
            if (now.equals(shownSig)) return;
            invalidate();
        }

        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            shownSig = sig();
            if (!CarApi.signedIn(c)) {
                return new MessageTemplate.Builder("When it's safe, sign in to the RWB App on your phone.")   /* Android Auto shows 2 lines and cuts the rest: 70 letters at most */
                    .setTitle("Sign in to RWB").setHeaderAction(Action.APP_ICON)
                    .addAction(new Action.Builder().setTitle("Try again").setOnClickListener(this::invalidate).build()).build();
            }
            if (!RwbNav.termsOk(c)) {
                return new MessageTemplate.Builder("When it's safe, open RWB on your phone and accept Google's terms.")
                    .setTitle("One step left").setHeaderAction(Action.APP_ICON)
                    .addAction(new Action.Builder().setTitle("Riders").setOnClickListener(() -> getScreenManager().push(new RidersScreen(c))).build())
                    .addAction(new Action.Builder().setTitle("Try again").setOnClickListener(this::invalidate).build()).build();
            }
            if (gpsOff(c)) {
                backH.removeCallbacks(gpsRun); backH.postDelayed(gpsRun, 2000L);
                return new MessageTemplate.Builder(hasLocation(c) ? "When it's safe, turn on Location (GPS) on your phone."
                        : "When it's safe, allow location for RWB on your phone.")
                    .setTitle(hasLocation(c) ? "Location is off" : "RWB needs your location").setHeaderAction(Action.APP_ICON).setIcon(icon(c, R.drawable.rwb_car_share, ORANGE))
                    .addAction(new Action.Builder().setTitle("Try again").setOnClickListener(this::invalidate).build()).build();
            }
            CarApi.View v = CarApi.cache;
            /* Dec 5 2026 (Bodhi): every button stays on screen (persistent), RWB orange, fewer touches. The ✕ to end
               directions is on Android Auto's own trip card (bottom left), so the top row stays short; Help also has
               "End directions". */
            /* Riders: the picture and how many are sharing, no word, so the button is short and the map bigger (Bodhi, 22 Dec 2026) */
            int nRiders = CarApi.riderCount(v);
            Action.Builder riders = new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_riders, ORANGE)).setOnClickListener(() -> openRiders(c));   /* riders list beside the map (Bodhi, 8 Dec 2026) */
            if (nRiders > 0) riders.setTitle(String.valueOf(Math.min(nRiders, 99)));
            ActionStrip.Builder strip = new ActionStrip.Builder().addAction(keep(c, riders).build());
            if (!RwbNav.active())
                strip.addAction(keep(c, new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_search, ORANGE)).setOnClickListener(() -> getScreenManager().push(new SearchScreen(c)))).build());
            if (v != null && !v.fam) {
                final boolean sharing = sharingNow();
                strip.addAction(keep(c, new Action.Builder().setIcon(icon(c, sharing ? R.drawable.rwb_car_stop : R.drawable.rwb_car_share, sharing ? RED : ORANGE))
                    .setOnClickListener(() -> getScreenManager().push(sharing ? new StopScreen(c) : new ShareAskScreen(c, false)))).build());
            }
            /* voice directions on/off: only while directions run (Bodhi, 3 Dec 2026; moved up here 8 Dec for the + / − buttons) */
            if (RwbNav.active())
                strip.addAction(keep(c, new Action.Builder().setIcon(icon(c, RwbVoice.on(c) ? R.drawable.rwb_nav_voice_on : R.drawable.rwb_nav_voice_off)).setOnClickListener(() -> {
                    boolean on = !RwbVoice.on(c); RwbVoice.setOn(c, on);
                    CarToast.makeText(c, on ? "Voice directions on" : "Voice directions off", CarToast.LENGTH_SHORT).show();
                    invalidate();
                })).build());
            /* Help (SOS, call the RWB team, 112) with the phone's call icon (Bodhi, 8 Dec 2026) */
            strip.addAction(keep(c, new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_call, ORANGE)).setOnClickListener(() -> getScreenManager().push(new HelpScreen(c)))).build());
            /* map buttons like Google Maps: + and − stacked, then my location. The zoom you pick stays (Bodhi, 8 Dec 2026) */
            ActionStrip mapStrip = new ActionStrip.Builder()
                .addAction(Action.PAN)
                .addAction(keep(c, new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_zoom_in)).setOnClickListener(() -> zoomStep(1))).build())
                .addAction(keep(c, new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_zoom_out)).setOnClickListener(() -> zoomStep(-1))).build())
                .addAction(keep(c, new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_center)).setOnClickListener(this::follow)).build())
                .build();
            NavigationTemplate.Builder t = new NavigationTemplate.Builder().setMapActionStrip(mapStrip);
            /* the lineup's buttons when a rider is picked; if Android Auto refuses coloured buttons up there, plain ones,
               and the usual row if even that fails (never an error screen) */
            boolean set = false;
            for (int pass = 0; pass < 2 && !set; pass++) {
                try { ActionStrip ls = lineStrip(c, v, pass == 0); if (ls != null) { t.setActionStrip(ls); set = true; } else break; }
                catch (Throwable ignored) { }
            }
            if (!set) t.setActionStrip(strip.build());
            if (RwbNav.active() && navStarted) {
                NavInfo i = RwbNav.info;
                t.setNavigationInfo(routing(c, i));
                TravelEstimate te = estimate(i);
                if (te != null) t.setDestinationTravelEstimate(te);
            }
            return t.build();
        }

        private static RoutingInfo routing(CarContext c, NavInfo i) {
            StepInfo s = i == null ? null : i.getCurrentStep();
            if (s == null) return new RoutingInfo.Builder().setLoading(true).build();
            Integer toStep = i.getDistanceToCurrentStepMeters();
            return new RoutingInfo.Builder().setCurrentStep(step(c, s, true), distance(toStep == null ? 0 : Math.max(0, toStep))).build();
        }

        /* a small turn card (Bodhi, 3 Dec 2026: "too big, give the map the room"): only the short road name next to the
           turn arrow and distance, like Google Maps on Android Auto; the full sentence only when there's no road name.
           "Take the flyover" comes first while one is right ahead (build 76). */
        private static String cue(StepInfo s) {
            String road = null;
            try { Object o = s.getClass().getMethod("getSimpleRoadName").invoke(s); if (o != null) road = o.toString(); } catch (Throwable ignored) { }
            if (road == null || road.trim().isEmpty()) road = s.getFullRoadName();
            String cue = road != null && !road.trim().isEmpty() ? road : s.getFullInstructionText() != null ? s.getFullInstructionText() : "Continue";
            return RouteWatch.flyoverAhead() ? "Take the flyover · " + cue : cue;
        }

        /** one turn: picture, words and (on the turn card) which lane to be in */
        private static Step step(CarContext c, StepInfo s, boolean lanes) {
            CarIcon ic;
            try {
                android.graphics.Bitmap bm = s.getManeuverBitmap();
                if (bm == null) ic = icon(c, R.drawable.rwb_car_maneuver);
                else {   /* the same turn picture is sent again with every update: reuse it so the turn card doesn't blink */
                    String k = s.getManeuver() + ":" + bm.getWidth() + "x" + bm.getHeight() + ":" + pixHash(bm);
                    if (!k.equals(turnKey) || turnIcon == null) { turnKey = k; turnIcon = new CarIcon.Builder(IconCompat.createWithBitmap(bm)).build(); }
                    ic = turnIcon;
                }
            }
            catch (Throwable t) { ic = icon(c, R.drawable.rwb_car_maneuver); }
            Maneuver m = new Maneuver.Builder(maneuverType(s.getManeuver())).setIcon(ic).build();
            if (lanes) try {   /* lane arrows under the turn, like Google Maps (build 76) */
                List<com.google.android.libraries.mapsplatform.turnbyturn.model.Lane> ls = s.getLanes();
                Bitmap lb = s.getLanesBitmap();
                if (ls != null && !ls.isEmpty() && lb != null) {
                    Step.Builder sb = new Step.Builder(cue(s)).setManeuver(m);
                    for (com.google.android.libraries.mapsplatform.turnbyturn.model.Lane l : ls) {
                        Lane.Builder b = new Lane.Builder();
                        for (com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection d : l.laneDirections())
                            b.addDirection(LaneDirection.create(laneShape(d.laneShape()), Boolean.TRUE.equals(d.isRecommended())));
                        sb.addLane(b.build());
                    }
                    String k = lb.getWidth() + "x" + lb.getHeight() + ":" + pixHash(lb);
                    if (!k.equals(laneKey) || laneIcon == null) { laneKey = k; laneIcon = new CarIcon.Builder(IconCompat.createWithBitmap(lb)).build(); }
                    return sb.setLanesImage(laneIcon).build();
                }
            } catch (Throwable e) { android.util.Log.w("RwbCar", "lanes: " + e); }
            return new Step.Builder(cue(s)).setManeuver(m).build();
        }
        private static String laneKey; private static CarIcon laneIcon;
        private static String laneSig(StepInfo s) {
            try { Bitmap b = s.getLanesBitmap(); return b == null || s.getLanes() == null ? "" : s.getLanes().size() + ":" + pixHash(b); } catch (Throwable t) { return ""; }
        }
        private static int laneShape(int s) {
            switch (s) {
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.STRAIGHT: return LaneDirection.SHAPE_STRAIGHT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.SLIGHT_LEFT: return LaneDirection.SHAPE_SLIGHT_LEFT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.SLIGHT_RIGHT: return LaneDirection.SHAPE_SLIGHT_RIGHT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.NORMAL_LEFT: return LaneDirection.SHAPE_NORMAL_LEFT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.NORMAL_RIGHT: return LaneDirection.SHAPE_NORMAL_RIGHT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.SHARP_LEFT: return LaneDirection.SHAPE_SHARP_LEFT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.SHARP_RIGHT: return LaneDirection.SHAPE_SHARP_RIGHT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.U_TURN_LEFT: return LaneDirection.SHAPE_U_TURN_LEFT;
                case com.google.android.libraries.mapsplatform.turnbyturn.model.LaneDirection.LaneShape.U_TURN_RIGHT: return LaneDirection.SHAPE_U_TURN_RIGHT;
                default: return LaneDirection.SHAPE_UNKNOWN;
            }
        }

        private static String turnKey; private static CarIcon turnIcon;
        private static int pixHash(android.graphics.Bitmap bm) {
            int h = 17, w = bm.getWidth(), ht = bm.getHeight();
            for (int y = 1; y < 8; y++) for (int x = 1; x < 8; x++) h = h * 31 + bm.getPixel(Math.min(w - 1, w * x / 8), Math.min(ht - 1, ht * y / 8));
            return h;
        }

        private static TravelEstimate estimate(NavInfo i) {
            if (i == null) return null;
            Integer m = i.getDistanceToFinalDestinationMeters(), sec = i.getTimeToFinalDestinationSeconds();
            if (m == null || sec == null) return null;
            DateTimeWithZone eta = DateTimeWithZone.create(System.currentTimeMillis() + sec * 1000L, TimeZone.getDefault());
            return new TravelEstimate.Builder(distance(Math.max(0, m)), eta).setRemainingTimeSeconds(Math.max(0, sec)).build();
        }

        /* Google's turn names → Android Auto's (Dec 5 2026: every kind, read by name so a new SDK can't break the build;
           the turn picture from Google carries the rest) */
        private static Map<Integer, String> mNames;
        private static String mName(int m) {
            if (mNames == null) {
                Map<Integer, String> n = new HashMap<>();
                try {
                    for (java.lang.reflect.Field f : com.google.android.libraries.mapsplatform.turnbyturn.model.Maneuver.class.getFields())
                        if (f.getType() == int.class && java.lang.reflect.Modifier.isStatic(f.getModifiers())) n.put(f.getInt(null), f.getName());
                } catch (Throwable ignored) { }
                mNames = n;
            }
            return mNames.get(m);
        }
        private static int maneuverType(int m) {
            String n = mName(m);
            if (n == null) return Maneuver.TYPE_UNKNOWN;
            boolean left = n.contains("LEFT"), right = n.contains("RIGHT");
            if (n.startsWith("ROUNDABOUT")) return n.contains("COUNTERCLOCKWISE") ? Maneuver.TYPE_ROUNDABOUT_ENTER_CCW : Maneuver.TYPE_ROUNDABOUT_ENTER_CW;
            if (n.startsWith("DESTINATION")) return left ? Maneuver.TYPE_DESTINATION_LEFT : right ? Maneuver.TYPE_DESTINATION_RIGHT : Maneuver.TYPE_DESTINATION;
            if (n.equals("DEPART")) return Maneuver.TYPE_DEPART;
            if (n.equals("STRAIGHT")) return Maneuver.TYPE_STRAIGHT;
            if (n.equals("NAME_CHANGE")) return Maneuver.TYPE_NAME_CHANGE;
            if (n.equals("FERRY_BOAT")) return Maneuver.TYPE_FERRY_BOAT;
            if (n.equals("FERRY_TRAIN")) return Maneuver.TYPE_FERRY_TRAIN;
            if (n.contains("U_TURN")) return n.contains("COUNTERCLOCKWISE") ? Maneuver.TYPE_U_TURN_LEFT : Maneuver.TYPE_U_TURN_RIGHT;
            if (n.contains("SLIGHT")) return left ? Maneuver.TYPE_TURN_SLIGHT_LEFT : Maneuver.TYPE_TURN_SLIGHT_RIGHT;
            if (n.contains("SHARP")) return left ? Maneuver.TYPE_TURN_SHARP_LEFT : Maneuver.TYPE_TURN_SHARP_RIGHT;
            if (n.contains("KEEP")) return left ? Maneuver.TYPE_KEEP_LEFT : Maneuver.TYPE_KEEP_RIGHT;
            if (n.startsWith("TURN")) return left ? Maneuver.TYPE_TURN_NORMAL_LEFT : right ? Maneuver.TYPE_TURN_NORMAL_RIGHT : Maneuver.TYPE_STRAIGHT;
            if (n.startsWith("FORK")) return left ? Maneuver.TYPE_FORK_LEFT : Maneuver.TYPE_FORK_RIGHT;
            if (n.startsWith("MERGE")) return left ? Maneuver.TYPE_MERGE_LEFT : right ? Maneuver.TYPE_MERGE_RIGHT : Maneuver.TYPE_MERGE_SIDE_UNSPECIFIED;
            if (n.startsWith("ON_RAMP")) return left ? Maneuver.TYPE_ON_RAMP_NORMAL_LEFT : Maneuver.TYPE_ON_RAMP_NORMAL_RIGHT;
            if (n.startsWith("OFF_RAMP")) return left ? Maneuver.TYPE_OFF_RAMP_NORMAL_LEFT : Maneuver.TYPE_OFF_RAMP_NORMAL_RIGHT;
            return Maneuver.TYPE_UNKNOWN;
        }

        /* Night mode: the map's own night style when the car is dark (not Google's clock-based guess), light by day
           (RwbNav.forceNight sets the switch of the map INSIDE the car view); every redraw of our overlays reads isDarkMode() too. */
        static void forceNight(android.view.View navView, boolean dark) { RwbNav.forceNight(navView, dark); }
        /** Google's view must hear about every car configuration change itself (its reference says so; build 76) */
        void carConfig(android.content.res.Configuration c) { try { if (view != null) view.onConfigurationChanged(c); } catch (Throwable ignored) { } }
        private boolean wasDark = false;
        private void paintNight() {
            boolean dark = night(getCarContext());
            wasDark = dark;
            forceNight(view, dark);
            RwbNav.mapNight(gmap, dark);
        }
        void applyNight() {
            boolean dark = night(getCarContext());
            paintNight();
            if (presentation != null) try { presentation.getWindow().getDecorView().setBackgroundColor(dark ? 0xFF000000 : 0xFFF2F1EE); } catch (Throwable ignored) { }
            if (speed != null) speed.show(speed.kmhNow(), dark);
            if (chip != null && chip.getVisibility() == android.view.View.VISIBLE) {
                chip.setTextColor(dark ? 0xFFF1EFEC : 0xFF16130F);
                android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
                bg.setColor(dark ? 0xF0202124 : 0xF5FFFFFF); bg.setCornerRadius(18 * density); chip.setBackground(bg);
            }
            if (CarApi.cache != null) riders(CarApi.cache);   /* pins and route lines have day and night colours */
            if (shownRoutes != null && !RwbNav.active()) showRoutes(shownRoutes, shownSel);
            invalidate();
        }

        /* ---------- the map surface ---------- */
        @SuppressLint("MissingPermission")
        @Override public void onSurfaceAvailable(@NonNull SurfaceContainer sc) {
            if (sc.getSurface() == null || sc.getDpi() == 0 || sc.getWidth() == 0 || sc.getHeight() == 0) return;
            if (!RwbNav.termsOk(getCarContext())) return;
            release();
            density = sc.getDpi() / 160f;
            surfW = sc.getWidth(); surfH = sc.getHeight();
            display = getCarContext().getSystemService(DisplayManager.class).createVirtualDisplay("rwb-track",
                sc.getWidth(), sc.getHeight(), sc.getDpi(), sc.getSurface(), DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY);
            presentation = new Presentation(getCarContext(), display.getDisplay());
            view = new NavigationViewForAuto(getCarContext(), new com.google.android.gms.maps.GoogleMapOptions().mapColorScheme(night(getCarContext())
                ? com.google.android.gms.maps.model.MapColorScheme.DARK : com.google.android.gms.maps.model.MapColorScheme.LIGHT));   /* dark from the first picture */
            view.onCreate(null); view.onStart(); view.onResume();
            forceNight(view, night(getCarContext()));
            /* the map + a small speed circle over it, like Google Maps (Bodhi, 5 Dec 2026) */
            FrameLayout box = new FrameLayout(getCarContext());
            /* Dec 9 2026 (Bodhi's video, Google's "stable user interface" rejection): the map used to appear grey, then jump
               while the arrow was put in place. Now it stays hidden (the plain day/night colour shows) until the map has
               loaded and the camera is in its final place, then fades in once. A hard 3 s limit always shows it. */
            shown = false; mapLoaded = false; box.setAlpha(0f); this.box = box;
            backH.postDelayed(revealRun, 3500L);
            box.addView(view, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
            speed = new SpeedBubble(getCarContext(), density);
            speed.show(0, night(getCarContext()));   /* the right day/night look from the start (it stayed white on a dark map) */
            int sz = Math.round(SpeedBubble.SIZE * density);
            box.addView(speed, new FrameLayout.LayoutParams(sz, sz, Gravity.TOP | Gravity.START));
            chip = new android.widget.TextView(getCarContext());
            chip.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, 15 * density);
            chip.setTypeface(Typeface.DEFAULT_BOLD); chip.setSingleLine(true); chip.setEllipsize(android.text.TextUtils.TruncateAt.END);
            chip.setPadding(Math.round(14 * density), Math.round(7 * density), Math.round(14 * density), Math.round(7 * density));
            chip.setElevation(4 * density); chip.setVisibility(android.view.View.GONE);
            box.addView(chip, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START));
            presentation.setContentView(box);
            presentation.show();
            /* while the map is still hidden, the screen shows the plain day/night colour (never a white flash at night) */
            try { presentation.getWindow().getDecorView().setBackgroundColor(night(getCarContext()) ? 0xFF000000 : 0xFFF2F1EE); } catch (Throwable ignored) { }
            placeSpeed();
            speedOn();
            view.getMapAsync(m -> {
                gmap = m;
                try { m.setOnMapLoadedCallback(() -> { mapLoaded = true; revealSoon(); }); } catch (Throwable t) { mapLoaded = true; }
                try { m.setOnCameraMoveListener(() -> camMovedAt = System.currentTimeMillis()); } catch (Throwable ignored) { }
                paintNight();
                try { m.setTrafficEnabled(true); } catch (Throwable ignored) { }   /* live traffic colours on the roads, like Google Maps */
                try { if (hasLocation(getCarContext())) m.setMyLocationEnabled(true); } catch (Throwable ignored) { }
                RouteWatch.show(this, m, density);   /* slow and jammed stretches on the route */
                pins.clear(); pinLook.clear();
                pad();
                follow();
                if (CarApi.cache != null) riders(CarApi.cache);
                if (shownRoutes != null && !RwbNav.active()) showRoutes(shownRoutes, shownSel);
            });
            RwbNav.init(getCarContext(), this::invalidate);   /* the Navigator draws the route on this map */
        }

        @Override public void onSurfaceDestroyed(@NonNull SurfaceContainer sc) { release(); }

        /* Your arrow in the middle of the part of the screen you can see (Bodhi, 3 Dec 2026: "my location should always be
           at the centre like Google Maps"): Android Auto tells us the area its turn card and buttons leave free, and the
           map's padding follows it, so Google's camera centres you there, not under the turn card. */
        /* Dec 5 2026 (Bodhi, photos): centring in the space right of the turn card pushed the arrow off to the right and low;
           he wants it centred on the map like Google Maps. Only the button column on the right (and any top bar) is kept
           out; the turn card and trip card float over the left side as in Google Maps. */
        private int surfW, surfH; private Rect stable, visible;
        @Override public void onStableAreaChanged(@NonNull Rect r) { stable = new Rect(r); pad(); }
        @Override public void onVisibleAreaChanged(@NonNull Rect r) { visible = new Rect(r); pad(); placeSpeed(); placeChip(); }
        /* Dec 7 2026 (Bodhi, photo): next to another app (split screen) the map is a card on one side, but the surface is
           the whole screen, so the arrow sat at the card's edge. When only one side is covered and there's no top bar or
           button column (Android Auto shows neither on the card), the card is "compact": the camera centres in the card
           itself. Works with the card on either side (left- or right-hand drive layouts). */
        private boolean compact = false;
        private void pad() {
            if (gmap == null || surfW == 0) return;
            if (listUp && visible != null && !visible.isEmpty()) {   /* the riders list covers one side: frame riders in the rest */
                padL = Math.max(0, visible.left); padT = Math.max(0, visible.top);
                padR = Math.max(0, surfW - visible.right); padB = Math.max(0, surfH - visible.bottom);
                applyPad();
                return;
            }
            Rect a = stable != null && !stable.isEmpty() ? stable : visible;
            int left = 0, top = 0, right = 0, bottom = 0;
            boolean was = compact; int wasMode = mode;
            compact = false; mode = 0;
            Rect vv = visible != null && !visible.isEmpty() ? visible : a;   /* the newest picture of what's on screen */
            int L = 0, T = 0, R = 0, B = 0;
            if (vv != null && !vv.isEmpty()) {
                L = Math.max(0, vv.left); T = Math.max(0, vv.top); R = Math.max(0, surfW - vv.right); B = Math.max(0, surfH - vv.bottom);
                /* one side covered by the other app, the other side free (on the full screen the RWB button column always takes a
                   strip on the right, so a free right edge means the card) */
                compact = (L > surfW * 0.2f && R < surfW * 0.04f) || (R > surfW * 0.2f && L < surfW * 0.04f);
                if (compact && T > surfH * 0.4f) T = 0;
                if (compact) { left = L; top = T; right = R; bottom = B; mode = 1; }
            }
            /* Dec 8 2026 (Bodhi, DHU): a wide split card keeps RWB's buttons, so it looked like the full screen and the arrow
               sat behind the other app. More than half the width hidden on one side = the map is a card on the other side. */
            if (!compact && L > surfW * 0.5f) mode = 2;          /* card on the right, other app on the left */
            else if (!compact && R > surfW * 0.5f) mode = 3;     /* card on the left, other app on the right */
            /* the map's own box: whole surface (full screen), the card, or the card worked out from what's hidden */
            if (mode == 1 && vv != null) { mapX0 = Math.max(0, vv.left); mapX1 = Math.min(surfW, vv.right); }
            else if (mode == 2) { mapX0 = Math.max(0, Math.round(surfW - (surfW - L) / 0.57f)); mapX1 = surfW; }
            else if (mode == 3) { mapX0 = 0; mapX1 = Math.min(surfW, Math.round(surfW - R + surfW * 0.09f)); }
            else { mapX0 = 0; mapX1 = surfW; }
            if (!compact && a != null && !a.isEmpty()) {
                top = Math.max(0, a.top); right = Math.max(0, surfW - a.right);
                if (right > surfW * 0.22) right = Math.round(surfW * 0.12f);   /* never squeeze the map for a wide panel */
                if (top > surfH * 0.25) top = 0;
                if (mode == 2) { left = mapX0; }
                if (mode == 3) { right = Math.max(0, surfW - mapX1); }
            }
            cardsLeft = L >= R;
            String sig = left + "," + top + "," + right + "," + bottom + "," + mode + "," + cardsLeft + "," + mapX0 + "," + mapX1;
            boolean same = sig.equals(lastSig);
            lastSig = sig;
            padL = left; padT = top; padR = right; padB = bottom;
            if (!same) { applyPad(); camFixAt = System.currentTimeMillis(); calibrateSoon(); }   /* Android Auto repeats the same areas often: nothing moves then */
            placeSpeed();
            if (was != compact) { placeChip(); showSummary(); }
        }
        /* Bodhi, 8 Dec 2026 (DHU screenshots, "how it is / how it should be"): while the camera follows you, your arrow sits
           a little right of the middle and just below the middle of the map (full screen ~56% across / 54% down, the map
           card ~54% / 51%), so the road ahead and riders behind both show. Google decides where its tilted camera puts the
           arrow, so the app MEASURES it (projection of your position) and moves the padding until the arrow is there
           (calibrate: up to 5 rounds, ~1.3 s apart, again whenever the layout changes). Framing riders/routes and panning
           use the plain padding (freeCam). */
        private int padL, padT, padR, padB, mode = 0, mapX0 = 0, mapX1 = 0; private boolean following = true, cardsLeft = true;
        private boolean calOk = false; private String lastSig;
        /* Dec 9 2026 (Bodhi's DHU video, build 72): the per-layout "nudge until it fits" learning didn't hold: the arrow sat at
           ~43%/57% on the bare map, ~90% down while navigating (Google's guidance camera puts you lower than its free follow
           camera) and at the card's left edge in split view. New way: a simple model of Google's follow camera. Your arrow
           sits at a fixed share of the PADDED map (fx across, fy down); RWB measures that share on screen (your position's
           projection), keeps it separately for "navigating" and "just following" (rwb_nav cam_fx_n / cam_fy_n /
           cam_fx_f / cam_fy_f) and works the padding out from it for any screen size or layout in one step. A check every
           ~1.5 s corrects only a clearly wrong place, so nothing nudges in front of the rider. Logcat tag RwbCam. */
        private float fx = -1f, fy = -1f; private boolean fNav; private long camFixAt;
        private void loadFrac() {
            fNav = RwbNav.active();
            android.content.SharedPreferences sp = getCarContext().getSharedPreferences("rwb_nav", Context.MODE_PRIVATE);
            String k = fNav ? "n" : "f";
            fx = sp.getFloat("cam_fx_" + k, -1f); fy = sp.getFloat("cam_fy_" + k, -1f);
            calOk = fx > 0 && fy > 0;
            if (fx <= 0) fx = 0.5f;
            if (fy <= 0) fy = fNav ? 0.85f : 0.6f;
        }
        private void saveFrac() {
            getCarContext().getSharedPreferences("rwb_nav", Context.MODE_PRIVATE).edit()
                .putFloat("cam_fx_" + (fNav ? "n" : "f"), fx).putFloat("cam_fy_" + (fNav ? "n" : "f"), fy).apply();
        }
        private float aimX() {
            float f = mode == 1 ? 0.5f : mode == 0 ? (cardsLeft ? 0.556f : 0.444f) : 0.54f;
            return mapX0 + (mapX1 - mapX0) * f;
        }
        /* a little below the middle, like Google Maps (Bodhi: 90% down hid the road behind the trip card; 54% left too
           little road ahead): 68% of the map's height, 66% on a narrow split card */
        private float aimY() {
            if (mode == 1 && visible != null && !visible.isEmpty()) return visible.top + visible.height() * 0.66f;
            return surfH * 0.68f;
        }
        private int curL, curT, curR, curB;
        private void applyPad() {
            if (gmap == null || surfH == 0) return;
            if (fx < 0 || fNav != RwbNav.active()) loadFrac();
            int l = padL, r = padR, t = padT, b = padB;
            if (following) {
                int minW = Math.round(surfW * 0.2f), minH = Math.round(surfH * 0.2f);
                float ax = aimX(), ay = aimY();
                /* across: p.x = l + fx·(W − l − r) → keep the right edge, move the left one (or the right one if needed) */
                float nl = (ax - fx * (surfW - r)) / (1f - fx);
                if (nl >= 0) l = Math.round(nl);
                else { l = 0; r = Math.round(surfW - ax / fx); }
                l = Math.max(0, l); r = Math.max(0, r);
                if (surfW - l - r < minW) { l = Math.max(0, Math.round(ax - minW * fx)); r = Math.max(0, surfW - l - minW); }
                /* down: p.y = t + fy·(H − t − b) */
                float nb = surfH - t - (ay - t) / fy;
                if (nb >= 0) b = Math.round(nb);
                else { b = 0; t = Math.max(0, Math.round((ay - fy * surfH) / (1f - fy))); }
                if (surfH - t - b < minH) b = Math.max(0, surfH - t - minH);
            }
            if (l == curL && t == curT && r == curR && b == curB) return;
            curL = l; curT = t; curR = r; curB = b;
            try { gmap.setPadding(l, t, r, b); } catch (Throwable ignored) { }
        }
        private final Runnable calRun = this::calibrate;
        private void calibrateSoon() {
            backH.removeCallbacks(calRun);
            backH.postDelayed(calRun, shown ? 1500L : 700L);
            if (calOk) revealSoon();
        }
        @SuppressLint("MissingPermission")
        private void calibrate() {
            backH.removeCallbacks(calRun);
            if (gmap == null || surfH == 0) return;
            backH.postDelayed(calRun, shown ? 1500L : 600L);   /* keeps checking while the map shows */
            if (view != null && wasDark != night(getCarContext())) applyNight();   /* the sun set or rose, or the screen changed its mind */
            if (!checkGps()) return;
            if (!following) return;
            if (fNav != RwbNav.active()) { loadFrac(); applyPad(); camFixAt = System.currentTimeMillis(); return; }   /* trip started/ended */
            if (System.currentTimeMillis() - camFixAt < 1200L) return;   /* the camera is still gliding to the last fix */
            Location me = null;
            try { me = gmap.getMyLocation(); } catch (Throwable ignored) { }
            if (me == null) me = here(getCarContext());
            if (me == null) { if (!shown) { calOk = true; revealSoon(); } return; }
            Point p;
            try { p = gmap.getProjection().toScreenLocation(new LatLng(me.getLatitude(), me.getLongitude())); } catch (Throwable t) { return; }
            if (p == null) return;
            int w = surfW - curL - curR, h = surfH - curT - curB;
            if (w <= 0 || h <= 0) return;
            float ox = (p.x - curL) / (float) w, oy = (p.y - curT) / (float) h;
            float ex = Math.abs(p.x - aimX()) / surfW, ey = Math.abs(p.y - aimY()) / surfH;
            boolean off = Math.abs(p.x - aimX()) / surfW >= (shown ? 0.035f : 0.012f) || Math.abs(p.y - aimY()) / surfH >= (shown ? 0.035f : 0.012f);
            if (!shown || off) android.util.Log.i("RwbCam", "surf " + surfW + "x" + surfH + " stable " + stable + " visible " + visible + " mode " + mode
                + " pad " + curL + "," + curT + "," + curR + "," + curB + " arrow " + p.x + "," + p.y + " aim " + Math.round(aimX()) + "," + Math.round(aimY())
                + " f " + fx + "," + fy + " nav " + fNav);
            if (ox < 0.05f || ox > 0.95f || oy < 0.05f || oy > 0.99f) { calDone(); return; }   /* off the map: a pan/zoom in progress */
            float tol = shown ? 0.035f : 0.012f;
            if (ex < tol && ey < tol) { calDone(); return; }
            fx = Math.max(0.15f, Math.min(0.85f, ox)); fy = Math.max(0.3f, Math.min(0.97f, oy));
            saveFrac();
            applyPad();
            camFixAt = System.currentTimeMillis();
        }
        /* Bodhi, 9 Dec 2026: with the phone's Location (GPS) off the bike screen showed a blank, zoomed-out map. Now a card
           in the middle of the map says what's wrong, like Google Maps, and goes away by itself once Location is on (checked
           with the camera check, every ~1.5 s). Car rule: anything that sends the rider to the phone says "when it's safe". */
        private boolean gpsWasOff = false;
        static boolean locationOn(Context c) {
            try {
                android.location.LocationManager lm = (android.location.LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
                if (lm == null) return true;
                if (android.os.Build.VERSION.SDK_INT >= 28) return lm.isLocationEnabled();
                return lm.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER);
            } catch (Throwable t) { return true; }
        }
        /* Build 78: the "turn on Location" message is Android Auto's own message screen now, not drawn by us on the map area:
           Google allows only map content there (NF-2), and its own screen is always right by day, by night and in split view.
           Looked at again every 2 s, so the map comes back by itself once Location is on. */
        private static boolean gpsOff(CarContext c) { return !RwbNav.autoDrive && (!hasLocation(c) || !locationOn(c)); }
        private final Runnable gpsRun = new Runnable() { @Override public void run() {
            backH.removeCallbacks(this);
            if (live != MapScreen.this) return;
            if (gpsOff(getCarContext())) backH.postDelayed(this, 2000L); else maybeInvalidate();
        } };
        @SuppressLint("MissingPermission")
        private boolean checkGps() {
            CarContext c = getCarContext();
            boolean perm = hasLocation(c), on = locationOn(c);
            if (perm && on) {
                if (gpsWasOff) {
                    gpsWasOff = false;
                    if (view != null) view.setVisibility(android.view.View.VISIBLE);
                    try { if (gmap != null) gmap.setMyLocationEnabled(true); } catch (Throwable ignored) { }
                    speedOn(); placeSpeed();
                    follow();
                    if (!askedOnOpen && !RwbNav.active() && RwbNav.termsOk(c)) { askedOnOpen = true; askShare(c); }
                }
                return true;
            }
            if (!gpsWasOff) {
                gpsWasOff = true;
                maybeInvalidate();   /* the message screen (onGetTemplate) */
                if (view != null) view.setVisibility(android.view.View.INVISIBLE);   /* no map behind the message */
                if (speed != null) speed.setVisibility(android.view.View.INVISIBLE);
                if (chip != null) chip.setVisibility(android.view.View.GONE);
                /* nothing can be shared without a position: stop sharing now (Bodhi, 9 Dec 2026) */
                if (sharingNow()) {
                    TrackService.stopFrom(c, "Location (GPS) was turned off");
                    CarApi.call(c, "stop", null, o -> { });
                    CarToast.makeText(c, "Location is off, so sharing stopped", CarToast.LENGTH_LONG).show();
                    invalidate();
                }
            }
            mapLoaded = true; calOk = true;
            if (!shown) reveal();
            return false;
        }
        private void calDone() { if (!calOk) { calOk = true; saveFrac(); } revealSoon(); }
        /* the camera is still gliding (Google's follow animation): measuring now would read a wrong place */
        private long camMovedAt;
        private void freeCam() { if (following) { following = false; applyPad(); } }

        /* ---------- the lineup on the bike screen (Bodhi, 7 Dec 2026) ----------
           The riders button on the map: tap = you and the nearest rider on screen with their name on a card ("Gourab ·
           7.1 km · Stopped  1/4"), tap again = the next nearest, … then everyone, then back to your turn-by-turn view. The
           view also goes back by itself after 12–20 s (backSoon). In split screen (no buttons there) the card shows how
           many riders are out and the nearest one. */
        private android.widget.TextView chip;
        private long lineId = 0; private boolean lineAll = false;
        private List<CarApi.Rider> lineup() {
            List<CarApi.Rider> l = new ArrayList<>();
            if (CarApi.cache == null) return l;
            for (CarApi.Rider r : ordered(CarApi.cache, here(getCarContext()))) if (!r.me) l.add(r);
            return l;
        }
        /** Identical to the phone's name card (Bodhi, 7 Dec 2026: "no one has to learn new things"): a rider picked →
            Call · Ride to (Go help for SOS) · ✕; everyone → All riders · My view. Android Auto allows no buttons drawn on the
            map, so they take the top row while the card shows. */
        private ActionStrip lineStrip(CarContext c, CarApi.View v, boolean colour) {
            if (lineAll) return new ActionStrip.Builder()
                .addAction(keep(c, new Action.Builder().setTitle("All riders").setOnClickListener(() -> getScreenManager().push(new RidersScreen(c)))).build())
                .addAction(keep(c, tint(c, new Action.Builder().setTitle("My view").setOnClickListener(this::follow), colour, false)).build())
                .build();
            CarApi.Rider r = lineId == 0 || v == null ? null : v.find(lineId);
            if (r == null) return null;
            ActionStrip.Builder b = new ActionStrip.Builder();
            final String phone = r.phone; final String nm = r.name; final double lat = r.lat, lng = r.lng; final long follow = r.sos ? 0 : r.id;
            if (phone != null && !phone.isEmpty()) b.addAction(keep(c, new Action.Builder().setTitle("Call").setIcon(icon(c, R.drawable.rwb_car_call)).setOnClickListener(() -> {
                try { c.startCarApp(new Intent(Intent.ACTION_DIAL, Uri.parse(CarApi.tel(phone)))); }
                catch (Exception e) { CarToast.makeText(c, "Couldn't start the call", CarToast.LENGTH_SHORT).show(); }
            })).build());
            Runnable go = () -> navigate(c, nm, lat, lng, follow, () -> { follow(); askShareAfterStart(c); });
            Action.Builder ride = new Action.Builder().setTitle(r.sos ? "Go help" : "Ride to").setOnClickListener(() -> {
                if (RwbNav.active()) getScreenManager().push(new RideToAsk(c, nm, r.sos, go)); else go.run();   /* like the phone: ask only when it replaces a trip */
            });
            b.addAction(keep(c, tint(c, ride, colour, r.sos)).build());
            b.addAction(keep(c, new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_riders, ORANGE)).setOnClickListener(this::nextRider)).build());   /* next rider (the Riders button's place) */
            b.addAction(keep(c, new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_close)).setOnClickListener(this::follow)).build());
            return b.build();
        }
        private static Action.Builder tint(CarContext c, Action.Builder b, boolean colour, boolean red) {
            if (!colour) return b;
            if (!red) return primary(c, b);
            try { b.setBackgroundColor(RED_BTN); } catch (Throwable ignored) { }
            try { if (c.getCarAppApiLevel() >= 4) b.setFlags(Action.FLAG_PRIMARY); } catch (Throwable ignored) { }
            return b;
        }
        /** Bodhi, 8 Dec 2026: Riders opens a list of everyone sharing BESIDE the map (MapWithContentTemplate, car API 7+):
            nearest first (by name without your position), tap a name = the map jumps to them, Call / Ride to on the rows
            you may call (riders on your event, or everyone for the team). Older car screens get the plain list. */
        boolean listUp = false;
        private void openRiders(CarContext c) {
            boolean map = false;
            try { map = c.getCarAppApiLevel() >= 7; } catch (Throwable ignored) { }
            backH.removeCallbacks(backRun);   /* the map stays where the rider looks while the list is open */
            if (lineId != 0 || lineAll) { lineId = 0; lineAll = false; if (chip != null) chip.setVisibility(android.view.View.GONE); }
            getScreenManager().push(map ? new RidersMapScreen(c) : new RidersScreen(c));
        }
        /* Riders view (Bodhi, 20 Dec 2026): tap a name once = you and that rider on one screen, with the distance; tap it again,
           or tap the rider on the map = up close on them; the GPS button = back to your own auto-zoomed view. While the list is
           open the view keeps up with the rider, until you move the map yourself. */
        private boolean close = false, looking = false;
        void showRider(long id, boolean near) {
            CarApi.Rider r = CarApi.cache == null ? null : CarApi.cache.find(id);
            if (r == null || gmap == null) return;
            lineAll = false; lineId = id; close = near; looking = true;
            look(r);
            showLine(lineup());
            if (!listUp) { backSoon(); invalidate(); }   /* over the bare map: back to your view by itself, like the lineup */
            else backH.removeCallbacks(backRun);
        }
        private void look(CarApi.Rider r) {
            if (!close) { frameRider(r); return; }
            freeCam();
            try { gmap.animateCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(r.lat, r.lng), 16)); } catch (Throwable ignored) { }
        }
        /** a tap on the map (touch screens, car API 5+): the rider under your finger */
        @Override public void onClick(float x, float y) {
            if (gmap == null || gpsWasOff) return;
            long hit = 0; double best = 36 * density;
            for (Map.Entry<Long, Marker> e : pins.entrySet()) {
                try {
                    Point p = gmap.getProjection().toScreenLocation(e.getValue().getPosition());
                    double d = Math.hypot(p.x - x, p.y - y);
                    if (d < best) { best = d; hit = e.getKey(); }
                } catch (Throwable ignored) { }
            }
            if (hit == 0) return;
            if (RidersMapScreen.live != null) RidersMapScreen.live.picked(hit, true); else showRider(hit, true);
        }
        void listClosed() { listUp = false; looking = false; pad(); follow(); }
        private void nextRider() {
            List<CarApi.Rider> l = lineup();
            if (l.isEmpty()) { CarToast.makeText(getCarContext(), CarApi.cache != null && CarApi.cache.fam ? "Your rider isn't sharing right now" : "Nobody else is sharing right now", CarToast.LENGTH_SHORT).show(); return; }
            int at = -1;
            if (lineAll) at = l.size();
            else if (lineId != 0) for (int k = 0; k < l.size(); k++) if (l.get(k).id == lineId) { at = k; break; }
            int next = at + 1;
            if (next == l.size() && l.size() < 2) next++;
            if (next > l.size()) { follow(); return; }
            if (next == l.size()) { lineAll = true; lineId = 0; fitRiders(); }
            else { lineAll = false; CarApi.Rider r = l.get(next); lineId = r.id; frameRider(r); }
            showLine(l);
            backSoon();
            invalidate();   /* the top row shows this rider's Call · Ride to · ✕ */
        }
        private void frameRider(CarApi.Rider r) {
            if (gmap == null) return;
            freeCam();
            Location me = here(getCarContext());
            float m = metres(me, r);
            int room = Math.min(surfW - curL - curR, surfH - curT - curB);   /* the free part beside the list is small */
            int edge = Math.max(Math.round(24 * density), Math.min(Math.round(70 * density), room / 5));
            try {
                if (me == null || (m >= 0 && m < 300)) gmap.animateCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(r.lat, r.lng), 16));
                else gmap.animateCamera(CameraUpdateFactory.newLatLngBounds(new LatLngBounds.Builder().include(new LatLng(r.lat, r.lng))
                    .include(new LatLng(me.getLatitude(), me.getLongitude())).build(), edge));
            } catch (Throwable ignored) { }
        }
        private void showLine(List<CarApi.Rider> l) {
            if (chip == null) return;
            CarApi.Rider r = lineId == 0 ? null : CarApi.cache == null ? null : CarApi.cache.find(lineId);
            if (lineAll || r == null) { chipText("Everyone · " + l.size() + " riders sharing on Track", 0xFFF0712F); return; }
            int idx = 0; for (int k = 0; k < l.size(); k++) if (l.get(k).id == r.id) { idx = k; break; }
            float m = metres(here(getCarContext()), r);
            String t = r.name + (r.sos ? " · SOS" : "") + (m < 0 ? "" : " · " + kmTxt(m) + " away") + " · " + status(r, CarApi.cache != null && CarApi.cache.fam)
                + (r.event != null && !r.sos ? " · " + r.event : "") + "   " + (idx + 1) + "/" + l.size();
            chipText(t, r.sos ? 0xFFE53935 : r.moving() ? 0xFF2E9E4F : 0xFFF0A020);
        }
        /** split screen, nothing picked: "4 riders · Gourab 7.1 km" (hidden on the full screen: the Riders button says it) */
        private void showSummary() {
            if (chip == null || lineId != 0 || lineAll) return;
            List<CarApi.Rider> l = lineup();
            if (!compact || l.isEmpty()) { chip.setVisibility(android.view.View.GONE); return; }
            CarApi.Rider n = l.get(0); float m = metres(here(getCarContext()), n);
            chipText(l.size() + (l.size() == 1 ? " rider" : " riders") + " · " + n.name + (m < 0 ? "" : " " + kmTxt(m)), n.sos ? 0xFFE53935 : 0xFFF0712F);
        }
        private void chipText(String t, int dot) {
            boolean dark = night(getCarContext());
            android.text.SpannableStringBuilder sb = new android.text.SpannableStringBuilder("● " + t);
            sb.setSpan(new android.text.style.ForegroundColorSpan(dot), 0, 1, 0);
            chip.setText(sb);
            chip.setTextColor(dark ? 0xFFF1EFEC : 0xFF16130F);
            android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
            bg.setColor(dark ? 0xF0202124 : 0xF5FFFFFF); bg.setCornerRadius(18 * density);
            chip.setBackground(bg);
            chip.setVisibility(android.view.View.VISIBLE);
            placeChip();
        }
        /** top middle of the free area on a split-screen card; bottom middle (right of the speed circle) on the full screen */
        private void placeChip() {
            if (chip == null || surfW == 0) return;
            Rect a = visible != null && !visible.isEmpty() ? visible : stable != null && !stable.isEmpty() ? stable : new Rect(0, 0, surfW, surfH);
            int m = Math.round(10 * density), sp = speedSize() + 2 * m;
            int maxW = Math.max(Math.round(120 * density), a.width() - (compact ? 2 * m : 2 * sp));
            chip.setMaxWidth(maxW);
            chip.measure(android.view.View.MeasureSpec.makeMeasureSpec(maxW, android.view.View.MeasureSpec.AT_MOST), android.view.View.MeasureSpec.UNSPECIFIED);
            int w = chip.getMeasuredWidth(), hh = chip.getMeasuredHeight();
            chip.setX(a.left + (a.width() - w) / 2f);
            chip.setY(compact ? a.top + m : Math.min(surfH, a.bottom) - hh - m);
        }
        private static String kmTxt(float m) {
            return m < 1000 ? Math.max(10, Math.round(m / 10f) * 10) + " m" : m < 10000 ? String.format(java.util.Locale.US, "%.1f km", m / 1000f) : Math.round(m / 1000f) + " km";
        }

        /* ---------- the speed circle (km/h from the phone's GPS, only while the bike screen shows) ---------- */
        private SpeedBubble speed;
        private LocationCallback speedCb;
        /* Bodhi, 9 Dec 2026: the circle was tiny on the bike screen (50 dp). Now ~12% of the map's height (at least 60 dp),
           like Google Maps' speedometer, drawn to fit its size. */
        private int speedSize() {
            int h = compact && visible != null && !visible.isEmpty() ? visible.height() : surfH;
            int s = Math.round(Math.max(60 * density, h * 0.12f));
            return Math.min(s, Math.max(Math.round(40 * density), Math.round(h * 0.2f)));
        }
        private void placeSpeed() {
            if (speed == null || surfW == 0) return;
            int sz = speedSize(), m = Math.round(10 * density);
            android.view.ViewGroup.LayoutParams lp = speed.getLayoutParams();
            if (lp != null && (lp.width != sz || lp.height != sz)) { lp.width = sz; lp.height = sz; speed.setLayoutParams(lp); }
            /* Bodhi, 8 Dec 2026: at the far left, just above Android Auto's trip card ("2 min · 1.1 km", ~100 dp tall, 8 dp
               from the bottom); on the full screen the cards sit left of the visible area, in split view inside the card */
            int x0 = mapX0;   /* the map's own box: the card in split view (it was hidden under the other app) */
            int y1 = compact && visible != null ? Math.min(surfH, visible.bottom) : surfH;
            int lift = RwbNav.active() && navStarted ? Math.round(118 * density) : m;
            speed.setX(x0 + Math.round(16 * density));
            speed.setY(y1 - lift - sz);
            boolean bare = !listUp && !gpsWasOff && (shownRoutes == null || RwbNav.active());   /* not in the middle of the route preview */
            speed.setVisibility(bare ? android.view.View.VISIBLE : android.view.View.INVISIBLE);
        }
        private int goodSpeeds = 0;
        @SuppressLint("MissingPermission")
        private void speedOn() {
            goodSpeeds = 0;
            if (speedCb != null || !hasLocation(getCarContext())) return;
            speedCb = new LocationCallback() {
                @Override public void onLocationResult(@NonNull LocationResult r) {
                    Location l = r.getLastLocation();
                    if (l == null || speed == null || (RwbNav.autoDrive && RwbNav.active())) return;   /* a test drive shows its own speed */
                    lastKnown = l;
                    /* parked near buildings GPS wobbles and makes up a speed (13 km/h on Bodhi's parked bike, 30 Dec 2026):
                       a slow speed counts only from a good position, above its own error, twice in a row */
                    float kmh = l.hasSpeed() ? l.getSpeed() * 3.6f : 0f, err = l.hasSpeedAccuracy() ? l.getSpeedAccuracyMetersPerSecond() * 3.6f : 0f;
                    boolean real = kmh >= 3 && kmh > err && (kmh >= 20 || !l.hasAccuracy() || l.getAccuracy() <= 25f);
                    goodSpeeds = real ? goodSpeeds + 1 : 0;
                    speed.show(goodSpeeds >= 2 ? Math.round(kmh) : 0, night(getCarContext()));
                }
            };
            try {
                LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L).setMinUpdateIntervalMillis(1000L).build();
                LocationServices.getFusedLocationProviderClient(getCarContext()).requestLocationUpdates(req, speedCb, Looper.getMainLooper());
            } catch (Throwable t) { speedCb = null; }
        }
        private void speedOff() {
            if (speedCb == null) return;
            try { LocationServices.getFusedLocationProviderClient(getCarContext()).removeLocationUpdates(speedCb); } catch (Throwable ignored) { }
            speedCb = null;
        }

        private FrameLayout box; private boolean shown = false, mapLoaded = false;
        private final Runnable revealRun = this::reveal;
        private void reveal() {
            backH.removeCallbacks(revealRun);
            if (shown || box == null) return;
            shown = true;
            box.setAlpha(1f);   /* at once: no moving effects on a car screen (SA-1) */
            /* the share question once per connection, as soon as the map is on screen (not while directions already run:
               Start asks then) */
            if (!askedOnOpen && !RwbNav.active() && RwbNav.termsOk(getCarContext()) && !gpsWasOff) { askedOnOpen = true; askShare(getCarContext()); }
        }
        private boolean askedOnOpen = false;
        /** shown when the map has loaded and the arrow's place is known (saved, or learnt while hidden) */
        private void revealSoon() {
            if (shown || !mapLoaded) return;
            if (calOk) { backH.removeCallbacks(revealRun); backH.postDelayed(revealRun, 450L); }   /* the camera's first move settles */
        }
        private void release() {
            backH.removeCallbacks(revealRun); backH.removeCallbacks(calRun);
            if (box != null) box.setAlpha(1f);
            box = null;
            speedOff(); speed = null; chip = null; gpsWasOff = false;
            RouteWatch.hide(this);
            gmap = null; pins.clear(); pinLook.clear(); routeLines.clear();
            try { if (view != null) { view.onPause(); view.onStop(); view.onDestroy(); } } catch (Throwable ignored) { }
            try { if (presentation != null) presentation.dismiss(); } catch (Throwable ignored) { }
            try { if (display != null) display.release(); } catch (Throwable ignored) { }
            view = null; presentation = null; display = null;
        }

        @Override public void onScroll(float dx, float dy) { looking = false; if (gmap != null) { freeCam(); gmap.moveCamera(CameraUpdateFactory.scrollBy(dx, dy)); } backSoon(); }
        @Override public void onScale(float fx, float fy, float f) {
            looking = false;
            if (gmap != null) gmap.animateCamera(CameraUpdateFactory.zoomBy(f - 1, new Point((int) fx, (int) fy)));
            backSoon();
        }
        /* while navigating, the map goes back to your turn-by-turn view by itself 20 s after you last moved it (like Google
           Maps); the centre button does it at once (Bodhi, 3 Dec 2026) */
        private final Handler backH = new Handler(Looper.getMainLooper());
        private final Runnable backRun = () -> { if (RwbNav.active() || this.shownRoutes == null) follow(); };
        private void backSoon() { backH.removeCallbacks(backRun); if (listUp) return; backH.postDelayed(backRun, RwbNav.active() ? 12000L : 20000L); }

        @SuppressLint("MissingPermission")
        private void follow() {
            backH.removeCallbacks(backRun);
            if (lineId != 0 || lineAll) { lineId = 0; lineAll = false; if (chip != null) chip.setVisibility(android.view.View.GONE); invalidate(); }
            looking = false; close = false; userZoom = 0f;
            showSummary();
            if (gmap == null) return;
            /* always the turn-by-turn look (tilted, heading up, Google's own auto-zoom that widens on fast/straight roads and
               closes in before turns), also before a trip starts (Bodhi, 3 Dec 2026) */
            following = true; applyPad(); camFixAt = System.currentTimeMillis(); placeSpeed(); calibrateSoon();
            float z = 0f;
            /* Bodhi, 9 Dec 2026 ("cramped map"): before a trip, Google's own follow zoom showed whole neighbourhoods with tiny
               roads; street level (17). On a trip: Google's auto zoom (wide on open roads, close before a turn) */
            if (!RwbNav.active()) z = 17f;
            if (z > 0 && followAt(z)) return;
            try { gmap.followMyLocation(GoogleMap.CameraPerspective.TILTED); } catch (Throwable ignored) { }
        }
        /* + / − : your own zoom for a little while, then Google's auto zoom comes back by itself (backSoon), or at once with
           the GPS button, like Google Maps. Until build 75 one tap switched auto zoom off for good (car_zoom), which made
           the view feel broken on a ride (Bodhi, 20 Dec 2026). */
        private float userZoom = 0f;
        private void zoomStep(int d) {
            if (gmap == null) return;
            float now = 16f;
            try { now = userZoom > 0 ? userZoom : gmap.getCameraPosition().zoom; } catch (Throwable ignored) { }
            float z = Math.max(10f, Math.min(20f, Math.round(now) + d));
            userZoom = z;
            backSoon();
            if (!following || lineId != 0 || lineAll) {   /* looking around or at a rider: just zoom there */
                try { gmap.animateCamera(CameraUpdateFactory.zoomTo(z)); } catch (Throwable ignored) { }
                return;
            }
            if (!followAt(z)) try { gmap.animateCamera(CameraUpdateFactory.zoomTo(z)); } catch (Throwable ignored) { }
        }
        /** Follow you at a fixed zoom: Navigation SDK's followMyLocation(perspective, FollowMyLocationOptions{zoomLevel})
            (by reflection, so an SDK without it simply keeps the auto zoom). */
        private boolean followAt(float z) {
            try {
                for (java.lang.reflect.Method m : gmap.getClass().getMethods()) {
                    if (!"followMyLocation".equals(m.getName()) || m.getParameterTypes().length != 2) continue;
                    Class<?> oc = m.getParameterTypes()[1];
                    Object b = oc.getMethod("builder").invoke(null);
                    java.lang.reflect.Method sz = null;
                    for (java.lang.reflect.Method x : b.getClass().getMethods()) if ("setZoomLevel".equals(x.getName()) && x.getParameterTypes().length == 1) { sz = x; break; }
                    if (sz == null) return false;
                    sz.invoke(b, z);
                    Object opts = b.getClass().getMethod("build").invoke(b);
                    m.invoke(gmap, GoogleMap.CameraPerspective.TILTED, opts);
                    return true;
                }
            } catch (Throwable ignored) { }
            return false;
        }

        private void fitRiders() {
            if (gmap == null || CarApi.cache == null) return;
            freeCam();
            LatLngBounds.Builder b = new LatLngBounds.Builder(); int n = 0;
            for (CarApi.Rider r : CarApi.cache.riders) { b.include(new LatLng(r.lat, r.lng)); n++; }
            for (CarApi.Rider r : CarApi.cache.sos) { b.include(new LatLng(r.lat, r.lng)); n++; }
            Location me = here(getCarContext());
            if (me != null) { b.include(new LatLng(me.getLatitude(), me.getLongitude())); n++; }
            if (n == 0) { CarToast.makeText(getCarContext(), "Nobody is sharing right now", CarToast.LENGTH_SHORT).show(); return; }
            try {
                if (n == 1) gmap.animateCamera(CameraUpdateFactory.newLatLngZoom(b.build().getCenter(), 13));
                else gmap.animateCamera(CameraUpdateFactory.newLatLngBounds(b.build(), (int) (60 * density)));
            } catch (Throwable ignored) { }
            backSoon();
        }

        /** "Pick a route": every route as a line (the picked one on top, orange), the map fitted to them. */
        private List<NavRoutes.Route> shownRoutes; private int shownSel;
        void showRoutes(List<NavRoutes.Route> routes, int sel) {
            dropLines();
            shownRoutes = routes; shownSel = sel;   /* drawn again when the map comes (back) */
            placeSpeed();
            if (gmap == null || routes == null || routes.isEmpty()) return;
            LatLngBounds.Builder b = new LatLngBounds.Builder(); int n = 0;
            for (int i = 0; i < routes.size(); i++) {
                List<LatLng> pts = NavRoutes.decode(routes.get(i).poly);
                if (pts.size() < 2) continue;
                boolean on = i == sel;
                try {
                    routeLines.add(gmap.addPolyline(new PolylineOptions().addAll(pts).width((on ? 9 : 6) * density)
                        .color(night(getCarContext()) ? (on ? 0xFFF57D43 : 0xFF9AA0A6) : (on ? 0xFFC2410C : 0xFF5F6368)).zIndex(on ? 5 : 4).geodesic(false)));
                } catch (Throwable ignored) { }
                for (LatLng p : pts) { b.include(p); n++; }
            }
            if (n > 1) { freeCam(); try { gmap.animateCamera(CameraUpdateFactory.newLatLngBounds(b.build(), (int) (70 * density))); } catch (Throwable ignored) { } }
        }
        void clearRoutes() { shownRoutes = null; dropLines(); placeSpeed(); }

        private void dropLines() {
            for (Polyline l : routeLines) { try { l.remove(); } catch (Throwable ignored) { } }
            routeLines.clear();
        }
        void refollow() { follow(); }

        /** Rider pins on the map (not a template change: costs Android Auto nothing). */
        void riders(CarApi.View v) {
            if (RidersMapScreen.live != null) RidersMapScreen.live.refresh();
            if (gmap == null || v == null || v.error != null) return;
            Set<Long> keep = new HashSet<>();
            List<CarApi.Rider> all = new ArrayList<>(v.sos);
            Set<Long> sosIds = new HashSet<>(); for (CarApi.Rider s : v.sos) sosIds.add(s.id);
            for (CarApi.Rider r : v.riders) if (!r.me && !sosIds.contains(r.id)) all.add(r);
            for (CarApi.Rider r : all) {
                keep.add(r.id);
                /* every pair of colours is at least 4.5 to 1 (VD-1): white letters on the deep ones, dark letters on amber */
                int colour = r.sos ? 0xFFC62828 : r.mine ? 0xFF1565C0 : r.moving() ? 0xFF1E7E34 : 0xFFF0A020;
                boolean dark = night(getCarContext());
                String look = initials(r.name) + colour + dark;
                LatLng at = new LatLng(r.lat, r.lng);
                Marker mk = pins.get(r.id);
                try {
                    if (mk == null) {
                        mk = gmap.addMarker(new MarkerOptions().position(at).title(r.name).anchor(0.5f, 0.5f)
                            .icon(BitmapDescriptorFactory.fromBitmap(pin(initials(r.name), colour, dark))).zIndex(r.sos ? 3 : r.mine ? 2 : 1));
                        if (mk != null) { pins.put(r.id, mk); pinLook.put(r.id, look); }
                    } else {
                        mk.setPosition(at);
                        if (!look.equals(pinLook.get(r.id))) { mk.setIcon(BitmapDescriptorFactory.fromBitmap(pin(initials(r.name), colour, dark))); pinLook.put(r.id, look); }
                    }
                } catch (Throwable ignored) { }
            }
            for (Iterator<Map.Entry<Long, Marker>> it = pins.entrySet().iterator(); it.hasNext(); ) {
                Map.Entry<Long, Marker> e = it.next();
                if (!keep.contains(e.getKey())) { try { e.getValue().remove(); } catch (Throwable ignored) { } it.remove(); pinLook.remove(e.getKey()); }
            }
            if (lineAll || lineId != 0) { if (lineId != 0 && v.find(lineId) == null) follow(); else { if (listUp && looking) { CarApi.Rider now = v.find(lineId); if (now != null) look(now); } showLine(lineup()); } }
            else showSummary();
        }

        private Bitmap pin(String text, int colour, boolean dark) {
            int s = Math.round(38 * density);   /* Google: map markers at least 36 dp */
            Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            p.setColor(dark ? 0xFFFFFFFF : 0xFF202124); cv.drawCircle(s / 2f, s / 2f, s / 2f, p);   /* the ring stands out from the map */
            p.setColor(colour); cv.drawCircle(s / 2f, s / 2f, s / 2f - 2.5f * density, p);
            p.setColor(colour == 0xFFF0A020 ? 0xFF202124 : 0xFFFFFFFF); p.setTextAlign(Paint.Align.CENTER); p.setFakeBoldText(true); p.setTextSize(15 * density);
            cv.drawText(text, s / 2f, s / 2f - (p.descent() + p.ascent()) / 2, p);
            return b;
        }
    }

    /* ---------- the speed circle on the bike screen's map, like Google Maps (Bodhi, 5 Dec 2026) ---------- */
    static final class SpeedBubble extends android.view.View {
        static final float SIZE = 50f;   /* dp */
        private final float d;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private int kmh = -1; private boolean dark = false;
        SpeedBubble(Context c, float density) { super(c); d = density; setLayerType(LAYER_TYPE_SOFTWARE, null); }
        void show(int k, boolean dk) { if (k != kmh || dk != dark) { kmh = k; dark = dk; invalidate(); } }
        int kmhNow() { return Math.max(0, kmh); }
        private float w0() { return Math.min(getWidth(), getHeight()); }
        @Override protected void onDraw(Canvas cv) {
            if (kmh < 0) kmh = 0;
            float d = this.d * Math.max(0.6f, Math.min(w0() / (SIZE * this.d), 3f));   /* everything scales with the circle */
            float w = getWidth(), h = getHeight(), cx = w / 2f, cy = h / 2f, r = Math.min(w, h) / 2f - 3 * d;
            p.setStyle(Paint.Style.FILL);
            p.setColor(dark ? 0xFF202124 : 0xFFFFFFFF);
            p.setShadowLayer(3 * d, 0, 1.2f * d, 0x55000000);
            cv.drawCircle(cx, cy, r, p);
            p.clearShadowLayer();
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.6f * d);
            p.setColor(dark ? 0x33FFFFFF : 0x1F000000);
            cv.drawCircle(cx, cy, r - 0.8f * d, p);
            p.setStyle(Paint.Style.FILL); p.setTextAlign(Paint.Align.CENTER);
            p.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
            p.setColor(dark ? 0xFFFFFFFF : 0xFF202124); p.setTextSize(17 * d);
            cv.drawText(String.valueOf(kmh), cx, cy + 3 * d, p);
            p.setTypeface(Typeface.DEFAULT); p.setTextSize(8.5f * d);
            p.setColor(dark ? 0xCCFFFFFF : 0xCC202124);
            cv.drawText("km/h", cx, cy + 13 * d, p);
        }
    }

    /* ---------- the riders list (rows stay put while it's open; their status updates) ---------- */
    static final class RidersScreen extends Screen {
        private List<Long> ids; private List<String> names;
        RidersScreen(CarContext c) { super(c); }

        private int limit() {
            try { if (getCarContext().getCarAppApiLevel() >= 2) return Math.max(1, getCarContext().getCarService(ConstraintManager.class).getContentLimit(ConstraintManager.CONTENT_LIMIT_TYPE_LIST)); }
            catch (Exception ignored) { }
            return 6;
        }

        @NonNull @Override
        public Template onGetTemplate() {
            CarApi.View v = CarApi.cache;
            ListTemplate.Builder t = new ListTemplate.Builder().setTitle("Riders sharing now").setHeaderAction(Action.BACK);
            if (v == null) return t.setLoading(true).build();
            Location here = here(getCarContext());
            if (ids == null) {
                ids = new ArrayList<>(); names = new ArrayList<>();
                int max = limit();
                for (CarApi.Rider r : ordered(v, here)) { if (ids.size() >= max) break; ids.add(r.id); names.add(r.name); }
            }
            ItemList.Builder l = new ItemList.Builder().setNoItemsMessage(v.fam ? "Your rider isn't sharing right now" : "Nobody is sharing right now");
            for (int i = 0; i < ids.size(); i++) {
                final long id = ids.get(i); final String name = names.get(i);
                CarApi.Rider r = v.find(id);
                Row.Builder row = new Row.Builder().setTitle(name);
                if (r == null) row.addText("Stopped sharing");
                else {
                    row.addText(withDistance(metres(here, r), status(r, v.fam)));
                    String line2 = r.mine ? "Your rider" : r.event != null ? r.event : r.km > 0.05 ? String.format(Locale.US, "%.1f km this ride", r.km) : null;
                    if (line2 != null) row.addText(line2);
                }
                row.setOnClickListener(() -> getScreenManager().push(new RiderScreen(getCarContext(), id, name)));
                l.addItem(row.build());
            }
            return t.setSingleList(l.build()).build();
        }
    }

    /* ---------- the riders list beside the map (Bodhi, 8 Dec 2026) ---------- */
    static final class RidersMapScreen extends Screen {
        static RidersMapScreen live;
        private long sel = 0, lastRefresh = 0; private boolean near = false;
        /** one tap = you and them, the same rider again = up close (and back); a tap on the map = up close */
        void picked(long id, boolean onMap) {
            near = onMap || (id == sel && !near);
            sel = id;
            if (MapScreen.live != null) MapScreen.live.showRider(id, near);
            invalidate();
        }
        RidersMapScreen(CarContext c) {
            super(c);
            live = this;
            if (MapScreen.live != null) { MapScreen.live.listUp = true; MapScreen.live.pad(); }
            getLifecycle().addObserver(new androidx.lifecycle.DefaultLifecycleObserver() {
                @Override public void onDestroy(@NonNull androidx.lifecycle.LifecycleOwner o) {
                    if (live == RidersMapScreen.this) live = null;
                    if (MapScreen.live != null) MapScreen.live.listClosed();
                }
            });
        }
        void refresh() { long now = System.currentTimeMillis(); if (now - lastRefresh > 9000) { lastRefresh = now; invalidate(); } }
        private int limit() {
            try { return Math.max(1, getCarContext().getCarService(ConstraintManager.class).getContentLimit(ConstraintManager.CONTENT_LIMIT_TYPE_LIST)); }
            catch (Exception ignored) { }
            return 6;
        }
        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            lastRefresh = System.currentTimeMillis();
            CarApi.View v = CarApi.cache;
            Location here = here(c);
            ItemList.Builder l = new ItemList.Builder().setNoItemsMessage(v != null && v.fam ? "Your rider isn't sharing right now" : "Nobody else is sharing right now");
            int n = 0;
            if (v != null) {
                List<CarApi.Rider> all = byDistance(v, here);
                n = all.size();
                int max = limit();
                for (CarApi.Rider r : all) {
                    if (max-- <= 0) break;
                    l.addItem(row(c, r, here, v.fam, 2));
                }
            }
            ListTemplate.Builder lt = new ListTemplate.Builder().setTitle(n > 0 ? "Riders sharing · " + n : "Riders sharing").setHeaderAction(Action.BACK);
            if (v == null) lt.setLoading(true); else lt.setSingleList(l.build());
            ActionStrip mapStrip = new ActionStrip.Builder()
                .addAction(Action.PAN)
                .addAction(new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_zoom_in)).setOnClickListener(() -> zoom(1)).build())
                .addAction(new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_zoom_out)).setOnClickListener(() -> zoom(-1)).build())
                .addAction(new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_center)).setOnClickListener(() -> getScreenManager().pop()).build())
                .build();
            try {
                return new androidx.car.app.navigation.model.MapWithContentTemplate.Builder()
                    .setContentTemplate(lt.build())
                    .setMapController(new androidx.car.app.navigation.model.MapController.Builder().setMapActionStrip(mapStrip).build())
                    .build();
            } catch (Throwable t) {
                return lt.build();   /* never an error screen */
            }
        }
        private void zoom(int d) {
            MapScreen m = MapScreen.live;
            if (m == null || m.gmap == null) return;
            m.looking = false;
            try { m.gmap.animateCamera(CameraUpdateFactory.zoomBy(d)); } catch (Throwable ignored) { }
        }
        /** One rider: tap = the map jumps to them; Call and Ride to (Go help for SOS) only where the server gave a phone
            number (riders on your RWB event, or anyone for admins/coordinators). Falls back to fewer buttons on older screens. */
        private Row row(CarContext c, CarApi.Rider r, Location here, boolean fam, int actions) {
            float m = metres(here, r);
            String sub = (m < 0 ? "" : MapScreen.kmTxt(m) + " away · ") + status(r, fam) + (r.event != null && !r.sos ? " · " + r.event : "");
            Row.Builder b = new Row.Builder().setTitle((r.id == sel ? "▸ " : "") + r.name + (r.sos ? " · SOS" : "")).addText(sub);
            final long id = r.id;
            b.setOnClickListener(() -> picked(id, false));
            final boolean may = r.phone != null && !r.phone.isEmpty();
            try {
                if (actions >= 2 && may) {
                    final String tel = CarApi.tel(r.phone);
                    b.addAction(new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_call)).setOnClickListener(() -> {
                        try { c.startCarApp(new Intent(Intent.ACTION_DIAL, Uri.parse(tel))); }
                        catch (Exception e) { CarToast.makeText(c, "Couldn't start the call", CarToast.LENGTH_SHORT).show(); }
                    }).build());
                }
                if (actions >= 1 && (may || r.sos)) {
                    final String nm = r.name; final double lat = r.lat, lng = r.lng; final long follow = r.sos ? 0 : r.id; final boolean sos = r.sos;
                    Runnable go = () -> navigate(c, nm, lat, lng, follow, () -> { getScreenManager().popToRoot(); askShareAfterStart(c); });
                    b.addAction(new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_place, sos ? RED : ORANGE)).setOnClickListener(() -> {
                        if (RwbNav.active()) getScreenManager().push(new RideToAsk(c, nm, sos, go)); else go.run();
                    }).build());
                }
                return b.build();
            } catch (Throwable t) {
                return actions > 0 ? row(c, r, here, fam, actions - 1) : new Row.Builder().setTitle(r.name).addText(sub).build();
            }
        }
    }

    /* "Ride to Gourab instead of <place>?" (same question as the phone; only when a trip is on) */
    static final class RideToAsk extends Screen {
        private final String name; private final boolean sos; private final Runnable go;
        RideToAsk(CarContext c, String name, boolean sos, Runnable go) { super(c); this.name = name; this.sos = sos; this.go = go; }
        @NonNull @Override public Template onGetTemplate() {
            CarContext c = getCarContext();
            String now = RwbNav.destName != null && !RwbNav.destName.isEmpty() ? " instead of " + RwbNav.destName : "";
            Action.Builder yes = new Action.Builder().setTitle((sos ? "Go help " : "Ride to ") + name).setOnClickListener(() -> { getScreenManager().pop(); go.run(); });
            return new MessageTemplate.Builder(sos ? "Directions to where they asked for help." : "Directions follow " + name + " as they ride.")
                .setTitle("Ride to " + name + now + "?").setHeaderAction(Action.BACK)
                .addAction(sos ? yes.setBackgroundColor(RED_BTN).setFlags(Action.FLAG_PRIMARY).build() : primary(c, yes).build())
                .addAction(new Action.Builder().setTitle("Not now").setOnClickListener(() -> getScreenManager().pop()).build())
                .build();
        }
    }

    /* ---------- one rider: Navigate, Call (team) or Google Maps ---------- */
    static final class RiderScreen extends Screen {
        private final long id; private final String name;
        private CarApi.Rider last;
        RiderScreen(CarContext c, long id, String name) { super(c); this.id = id; this.name = name; }

        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            CarApi.View v = CarApi.cache;
            CarApi.Rider r = v == null ? null : v.find(id);
            if (r != null) last = r;
            boolean fam = v != null && v.fam;
            Location here = here(c);
            CarApi.Rider at = r != null ? r : last;
            Pane.Builder p = new Pane.Builder();
            p.addRow(new Row.Builder().setTitle("Now").addText(r == null ? "Stopped sharing" : status(r, fam)).build());
            float m = at == null ? -1 : metres(here, at);
            p.addRow(new Row.Builder().setTitle("From you").addText(m < 0 ? "—" : withDistance(m, "away")).build());
            String ride = at == null ? "—" : at.sos ? "Asked for help at " + clock(at.sosAt)
                : (at.event != null ? at.event + (at.km > 0.05 ? " · " : "") : "") + (at.km > 0.05 ? String.format(Locale.US, "%.1f km this ride", at.km) : at.event == null ? "Riding" : "");
            p.addRow(new Row.Builder().setTitle(at != null && at.sos ? "SOS" : "Ride").addText(ride).build());
            if (at != null) {
                final double lat = at.lat, lng = at.lng; final boolean follow = !at.sos;
                p.addAction(primary(c, new Action.Builder().setTitle("Navigate").setOnClickListener(() ->
                    navigate(c, name, lat, lng, follow ? id : 0, () -> { getScreenManager().popToRoot(); askShareAfterStart(c); }))).build());
                final String phone = at.phone;
                if (phone != null && !phone.isEmpty()) p.addAction(new Action.Builder().setTitle("Call").setOnClickListener(() -> {
                    try { c.startCarApp(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone))); }
                    catch (Exception e) { CarToast.makeText(c, "Couldn't start the call", CarToast.LENGTH_SHORT).show(); }
                }).build());
                else p.addAction(new Action.Builder().setTitle("Google Maps").setOnClickListener(() -> googleMaps(c, lat, lng, null)).build());
            }
            return new PaneTemplate.Builder(p.build()).setTitle(name).setHeaderAction(Action.BACK).build();
        }
    }

    /* ---------- Help (Dec 2026): SOS, the RWB team's numbers, 112 ---------- */
    static final class HelpScreen extends Screen {
        private List<CarApi.Team> team;
        HelpScreen(CarContext c) {
            super(c);
            CarApi.team(c, l -> { team = l; invalidate(); });
        }
        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            CarApi.View v = CarApi.cache;
            ItemList.Builder l = new ItemList.Builder();
            int max = listLimit(c), n = 0;
            if (RwbNav.active()) {   /* the trip card's ✕ does this too */
                l.addItem(new Row.Builder().setTitle("End directions").addText(RwbNav.destName != null ? "To " + RwbNav.destName : "Stop navigating")
                    .setImage(icon(c, R.drawable.rwb_car_close)).setOnClickListener(() -> { RwbNav.stop(c); getScreenManager().popToRoot(); }).build());
                n++;
            }
            if (v == null || !v.fam) {
                l.addItem(new Row.Builder().setTitle("Send SOS").addText("Alerts every RWB admin and coordinator with your location")
                    .setImage(icon(c, R.drawable.rwb_car_sos)).setOnClickListener(() -> getScreenManager().push(new SosScreen(c))).build());
                n++;
            }
            l.addItem(new Row.Builder().setTitle("Emergency 112").addText("Police, ambulance, fire")
                .setImage(icon(c, R.drawable.rwb_car_call)).setOnClickListener(() -> dial(c, "tel:112")).build());
            n++;
            /* riders on my RWB event first, then admins, then coordinators (Bodhi, 3 Dec 2026) */
            Set<String> shown = new HashSet<>();
            for (CarApi.Rider r : CarApi.eventMates(v)) {
                if (n >= max) break;
                shown.add(CarApi.last10(r.phone));
                final String tel = CarApi.tel(r.phone);
                l.addItem(new Row.Builder().setTitle(r.name).addText("On your ride · Call")
                    .setImage(icon(c, R.drawable.rwb_car_call)).setOnClickListener(() -> dial(c, tel)).build());
                n++;
            }
            if (team != null) for (CarApi.Team t : team) {
                if (n >= max) break;
                if (!shown.add(CarApi.last10(t.phone))) continue;
                final String tel = CarApi.tel(t.phone);
                l.addItem(new Row.Builder().setTitle(t.name).addText(CarApi.roleName(t.role) + " · Call")
                    .setImage(icon(c, R.drawable.rwb_car_call)).setOnClickListener(() -> dial(c, tel)).build());
                n++;
            }
            ListTemplate.Builder t = new ListTemplate.Builder().setTitle("Help").setHeaderAction(Action.BACK);
            if (team == null && n < 2) return t.setLoading(true).build();
            return t.setSingleList(l.build()).build();
        }
        private static void dial(CarContext c, String tel) {
            try { c.startCarApp(new Intent(Intent.ACTION_DIAL, Uri.parse(tel))); }
            catch (Exception e) { CarToast.makeText(c, "Couldn't start the call", CarToast.LENGTH_SHORT).show(); }
        }
    }
    static final class SosScreen extends Screen {
        private boolean sending = false;
        SosScreen(CarContext c) { super(c); }
        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            if (sending) return new MessageTemplate.Builder("Sending SOS…").setTitle("SOS").setHeaderAction(Action.BACK).setLoading(true).build();
            return new MessageTemplate.Builder("Real emergencies only. Sends your location to the RWB team.")
                .setTitle("Send SOS?").setHeaderAction(Action.BACK)
                .addAction(new Action.Builder().setTitle("Send SOS").setBackgroundColor(CarColor.RED).setOnClickListener(this::send).build())
                .addAction(new Action.Builder().setTitle("Cancel").setOnClickListener(() -> getScreenManager().pop()).build())
                .build();
        }
        private void send() {
            CarContext c = getCarContext();
            refreshHere(c);
            Location l = here(c);
            if (l == null) { CarToast.makeText(c, "No location yet. Call 112 or an admin from Help.", CarToast.LENGTH_LONG).show(); return; }
            sending = true; invalidate();
            CarApi.sos(c, l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : 0, o -> {
                sending = false;
                if (o.has("id")) { CarToast.makeText(c, "SOS sent to the RWB team with your location", CarToast.LENGTH_LONG).show(); getScreenManager().popToRoot(); }
                else { CarToast.makeText(c, "SOS not sent: " + ("net".equals(o.optString("error")) ? "no internet" : o.optString("msg", "try again")) + ". Call from Help.", CarToast.LENGTH_LONG).show(); invalidate(); }
            });
        }
    }

    /* ---------- Ride to…: Search, the place waiting from the phone, Recent ---------- */
    static int listLimit(CarContext c) {
        try { if (c.getCarAppApiLevel() >= 2) return Math.max(2, c.getCarService(ConstraintManager.class).getContentLimit(ConstraintManager.CONTENT_LIMIT_TYPE_LIST)); }
        catch (Exception ignored) { }
        return 6;
    }
    static float metres(Location from, NavPlaces.Place p) {
        if (from == null || p == null || !p.hasLL()) return -1;
        float[] d = new float[1];
        Location.distanceBetween(from.getLatitude(), from.getLongitude(), p.lat, p.lng, d);
        return d[0];
    }

    /* ---------- Search, like Google Maps on Android Auto (Bodhi, 5 Dec 2026) ----------
       Opens with what's ready: the RWB ride, the place sent from the phone, Recent. Typing shows Google's suggestions
       with a picture for the kind of place and how far it is; pressing Search runs Google's full search (places with
       their location, nearest sorted by Google). "Nearby" opens categories (petrol pumps, food, hotels …). Typing works
       only when parked (Android Auto handles that). One server pass per search session (file 115).
       Screens: map → Search → Start card (3), or map → Search → Nearby → places → Start card (5 at most: the places
       list replaces the Nearby grid, so it's 4). */
    static final class SearchScreen extends Screen implements SearchTemplate.SearchCallback {
        private final Handler h = new Handler(Looper.getMainLooper());
        private String token, q = "", msg = null;
        private boolean asking = false, searching = false, full = false;
        private JSONArray list = new JSONArray();
        private Runnable later;

        SearchScreen(CarContext c) { super(c); }
        /** opened by a voice request ("find petrol pumps nearby"): the answers straight away */
        SearchScreen(CarContext c, String ask) { super(c); q = ask.trim(); full = true; waitingFor = true; h.post(this::run); }

        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            SearchTemplate.Builder t = new SearchTemplate.Builder(this).setHeaderAction(Action.BACK)
                .setSearchHint("Search places").setShowKeyboardByDefault(false).setInitialSearchText(q)
                .setActionStrip(new ActionStrip.Builder().addAction(new Action.Builder().setTitle("Nearby")
                    .setIcon(icon(c, R.drawable.rwb_cat_nearby, ORANGE)).setOnClickListener(() -> getScreenManager().push(new CategoriesScreen(c))).build()).build());
            if (searching) return t.setLoading(true).build();
            int max = listLimit(c);
            ItemList.Builder l = new ItemList.Builder();
            Location here = here(c);
            if (q.length() < 2) {   /* nothing typed yet: what's ready, then Recent */
                int n = 0;
                CarApi.View cv = CarApi.cache;
                if (cv != null && cv.ride != null) {
                    final NavPlaces.Place rp = cv.ride;
                    l.addItem(new Row.Builder().setTitle(rp.heading()).addText(withDistance(metres(here, rp), "Set by the RWB team"))
                        .setImage(icon(c, R.drawable.rwb_car_group, ORANGE)).setOnClickListener(() -> getScreenManager().push(new PreviewScreen(c, rp))).build());
                    n++;
                }
                final NavPlaces.Place w = NavPlaces.waiting(c);
                if (w != null) {
                    l.addItem(new Row.Builder().setTitle(w.name).addText(withDistance(metres(here, w), w.rtText != null && NavRoutes.fresh(w, here) ? "From your phone · " + w.rtText : "From your phone"))
                        .setImage(icon(c, R.drawable.rwb_car_place, ORANGE)).setOnClickListener(() -> getScreenManager().push(new PreviewScreen(c, w))).build());
                    n++;
                }
                /* Home, Work and starred places (saved in the phone's search), then Recent */
                JSONArray sv = NavPlaces.saved(c);
                for (int i = 0; i < sv.length() && n < max - 1; i++) {
                    final NavPlaces.Place p = NavPlaces.Place.from(sv.optJSONObject(i));
                    if (p == null || !p.hasLL()) continue;
                    l.addItem(savedRow(c, sv.optJSONObject(i), p, here));
                    n++;
                }
                JSONArray rec = NavPlaces.recent(c);
                for (int i = 0; i < rec.length() && n < max; i++) {
                    final NavPlaces.Place p = NavPlaces.Place.from(rec.optJSONObject(i));
                    if (p == null || !p.hasLL() || NavPlaces.isSaved(sv, p) || (w != null && Math.abs(p.lat - w.lat) < 0.0005 && Math.abs(p.lng - w.lng) < 0.0005)) continue;
                    l.addItem(new Row.Builder().setTitle(p.name).addText(withDistance(metres(here, p), p.addr != null ? p.addr : "Recent"))
                        .setImage(icon(c, R.drawable.rwb_car_recent)).setOnClickListener(() -> getScreenManager().push(new PreviewScreen(c, p))).build());
                    n++;
                }
                l.setNoItemsMessage(msg != null ? msg : "Type a place, or tap Nearby");
                return t.setItemList(l.build()).build();
            }
            l.setNoItemsMessage(msg != null ? msg : asking || waitingFor ? "Searching…" : "No places found");
            /* your own places first (they show at once, no internet needed), then Google's suggestions */
            int m = 0; final String low = q.toLowerCase(java.util.Locale.ROOT);
            JSONArray sv = NavPlaces.saved(c), rec = NavPlaces.recent(c);
            if (!full) for (int pass = 0; pass < 2; pass++) {
                JSONArray src = pass == 0 ? sv : rec;
                for (int i = 0; i < src.length() && m < 2; i++) {
                    final NavPlaces.Place p = NavPlaces.Place.from(src.optJSONObject(i));
                    if (p == null || !p.hasLL() || (pass == 1 && NavPlaces.isSaved(sv, p))) continue;
                    if (!NavPlaces.starts(p.name, low) && !(pass == 0 && src.optJSONObject(i).optString("kind").startsWith(low))) continue;
                    if (pass == 0) l.addItem(savedRow(c, src.optJSONObject(i), p, here));
                    else l.addItem(new Row.Builder().setTitle(p.name).addText(withDistance(metres(here, p), p.addr != null ? p.addr : "Recent"))
                        .setImage(icon(c, R.drawable.rwb_car_recent)).setOnClickListener(() -> getScreenManager().push(new PreviewScreen(c, p))).build());
                    m++;
                }
            }
            for (int i = 0; i < list.length() && i + m < max; i++) {
                JSONObject o = list.optJSONObject(i); if (o == null) continue;
                l.addItem(placeRow(c, o, () -> open(o)));
            }
            return t.setItemList(l.build()).build();
        }

        @Override public void onSearchTextChanged(@NonNull String text) {
            if (full && text.trim().equals(q)) return;   /* Android Auto repeating the words we opened with */
            q = text.trim(); full = false;
            if (later != null) h.removeCallbacks(later);
            if (q.length() < 2) { list = new JSONArray(); msg = null; waitingFor = false; invalidate(); return; }
            waitingFor = true; msg = null; invalidate();
            later = this::run;
            h.postDelayed(later, 250);
        }
        private boolean waitingFor = false;   /* Google's answer is on its way */
        private Row savedRow(CarContext c, JSONObject o, NavPlaces.Place p, Location here) {
            String k = o.optString("kind", "star"), t = "home".equals(k) ? "Home" : "work".equals(k) ? "Work" : p.name;
            String sub = "home".equals(k) || "work".equals(k) ? p.name : p.addr != null ? p.addr : "Saved";
            return new Row.Builder().setTitle(t).addText(withDistance(metres(here, p), sub))
                .setImage(icon(c, "home".equals(k) ? R.drawable.rwb_car_home : "work".equals(k) ? R.drawable.rwb_car_work : R.drawable.rwb_car_star, ORANGE))
                .setOnClickListener(() -> getScreenManager().push(new PreviewScreen(c, p))).build();
        }
        @Override public void onSearchSubmitted(@NonNull String text) {
            q = text.trim();
            if (later != null) h.removeCallbacks(later);
            if (q.length() >= 2) { full = true; run(); }
        }

        private void run() {
            if (token == null) { pass(this::run); return; }
            final String asked = q; final boolean whole = full;
            Location here = here(getCarContext());
            double la = here == null ? Double.NaN : here.getLatitude(), ln = here == null ? Double.NaN : here.getLongitude();
            NavPlaces.Done<JSONArray> got = (res, err) -> {
                if (!asked.equals(q) || whole != full || "old".equals(err)) return;
                waitingFor = false;
                if ("limit".equals(err)) { token = null; run(); return; }   /* this pass is used up: ask for a new one */
                msg = err == null ? null : "key".equals(err) ? "Search isn't available right now" : "net".equals(err) ? "No internet" : "Search isn't working right now";
                list = res == null ? new JSONArray() : res;
                invalidate();
            };
            if (whole) NavPlaces.text(getCarContext(), asked, token, la, ln, got);
            else NavPlaces.search(getCarContext(), asked, token, la, ln, got);
        }

        private void pass(Runnable then) {
            if (asking) return;
            asking = true;
            CarApi.searchPass(getCarContext(), o -> {
                asking = false;
                if (o.optBoolean("ok", false)) { token = UUID.randomUUID().toString(); msg = null; then.run(); return; }
                msg = passWhy(o); waitingFor = false;
                list = new JSONArray();
                invalidate();
            });
        }

        /** a full-search place already has its location; a suggestion needs one Place Details call */
        private void open(JSONObject o) {
            if (o.has("lat") && o.has("lng")) { NavPlaces.Place p = placeOf(o); token = null; getScreenManager().push(new PreviewScreen(getCarContext(), p)); return; }
            if (searching) return;
            searching = true; invalidate();
            final String id = o.optString("placeId"), name = o.optString("name", "Place"), addr = o.optString("addr", "");
            NavPlaces.pick(getCarContext(), id, name, addr.isEmpty() ? null : addr, token, (p, err) -> {
                searching = false; token = null;   /* a pick ends Google's session: the next search asks for a new pass */
                if (p == null) { CarToast.makeText(getCarContext(), "Couldn't open that place. Try again", CarToast.LENGTH_SHORT).show(); invalidate(); return; }
                getScreenManager().push(new PreviewScreen(getCarContext(), p));
            });
        }
    }

    static String passWhy(JSONObject o) {
        String why = o.optString("why", o.optString("error", ""));
        return "month".equals(why) || "off".equals(why) ? "RWB search is resting for this month. Use Google Maps"
            : "rider".equals(why) ? "That's today's RWB search limit. Use Google Maps"
            : "signin".equals(why) ? "When it's safe, open the RWB App on your phone and sign in"
            : "net".equals(why) ? "No internet" : "Search isn't working right now";
    }
    static NavPlaces.Place placeOf(JSONObject o) {
        NavPlaces.Place p = new NavPlaces.Place();
        p.id = o.optString("placeId", null); if (p.id != null && p.id.isEmpty()) p.id = null;
        p.name = o.optString("name", "Place"); p.addr = o.optString("addr", null); if (p.addr != null && p.addr.isEmpty()) p.addr = null;
        p.lat = o.optDouble("lat"); p.lng = o.optDouble("lng");
        return p;
    }
    /** one place row: the kind's picture in RWB orange, the name, how far · the address */
    static Row placeRow(CarContext c, JSONObject o, Runnable tap) {
        String addr = o.optString("addr", "");
        int m = o.optInt("m", -1);
        return new Row.Builder().setTitle(o.optString("name", "Place"))
            .addText(withDistance(m, addr.isEmpty() ? "Place" : addr))
            .setImage(icon(c, kindIcon(o.optString("type", null)), ORANGE))
            .setOnClickListener(tap::run).build();
    }

    /* Nearby: the categories riders need on the road, as big tiles */
    static final class CategoriesScreen extends Screen {
        CategoriesScreen(CarContext c) { super(c); }
        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            ItemList.Builder l = new ItemList.Builder();
            int max = 8;
            try { if (c.getCarAppApiLevel() >= 2) max = Math.max(4, c.getCarService(ConstraintManager.class).getContentLimit(ConstraintManager.CONTENT_LIMIT_TYPE_GRID)); } catch (Exception ignored) { }
            int n = 0;
            for (String[] cat : NavPlaces.CATS) {
                if (n++ >= max) break;
                final String key = cat[0], title = cat[1];
                l.addItem(new GridItem.Builder().setTitle(title).setImage(icon(c, kindIcon(key), ORANGE), GridItem.IMAGE_TYPE_ICON)
                    .setOnClickListener(() -> { ScreenManager sm = getScreenManager(); sm.pop(); sm.push(new NearbyScreen(c, key, title)); }).build());
            }
            return new GridTemplate.Builder().setTitle("Nearby").setHeaderAction(Action.BACK).setSingleList(l.build()).build();
        }
    }

    /* the nearest places of one kind (Google Nearby Search, one server pass) */
    static final class NearbyScreen extends Screen {
        private final String key, title;
        private JSONArray list; private String msg;
        NearbyScreen(CarContext c, String key, String title) {
            super(c); this.key = key; this.title = title;
            refreshHere(c);
            CarApi.searchPass(c, o -> {
                if (!o.optBoolean("ok", false)) { msg = passWhy(o); list = new JSONArray(); invalidate(); return; }
                Location here = here(c);
                if (here == null) { msg = "Waiting for GPS. Try again in a moment"; list = new JSONArray(); invalidate(); return; }
                NavPlaces.nearby(c, key, UUID.randomUUID().toString(), here.getLatitude(), here.getLongitude(), (res, err) -> {
                    msg = err == null ? null : "net".equals(err) ? "No internet" : "key".equals(err) ? "Nearby search isn't available right now" : "Nothing found nearby right now";
                    list = res == null ? new JSONArray() : res;
                    invalidate();
                });
            });
        }
        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            ListTemplate.Builder t = new ListTemplate.Builder().setTitle(title + " nearby").setHeaderAction(Action.BACK);
            if (list == null) return t.setLoading(true).build();
            ItemList.Builder l = new ItemList.Builder().setNoItemsMessage(msg != null ? msg : "Nothing found nearby");
            int max = listLimit(c);
            for (int i = 0; i < list.length() && i < max; i++) {
                final JSONObject o = list.optJSONObject(i); if (o == null) continue;
                l.addItem(placeRow(c, o, () -> getScreenManager().push(new PreviewScreen(c, placeOf(o)))));
            }
            return t.setSingleList(l.build()).build();
        }
    }

    /* The Start card: "Ride to <place>" over the map, with 2–3 motorcycle routes to pick (Part 2, NavRoutes) as lines on
       the map. A route picked on the phone in the last 30 min (and from here) shows alone; otherwise the routes are worked
       out here (one Routes API call, after a pass from the server, file 116). No pass / no routes → one row and Google
       picks the route. Loading → routes is a refresh of the same screen (Android Auto doesn't count it). Start =
       Google's turn-by-turn on the picked route (or Google Maps).
       Android Auto REQUIRES every row title here to carry a DistanceSpan or DurationSpan (else it throws and the app
       crashes: Bodhi, 2 Dec 2026, route picked on the phone → "RWB encountered an error"), so every title goes through
       spanned(). A template that still fails shows a plain Start / Close card instead of crashing. */
    static final class PreviewScreen extends Screen implements DefaultLifecycleObserver {
        private final NavPlaces.Place p;
        private boolean busy = false, loading = false;
        private List<NavRoutes.Route> routes = new ArrayList<>();
        private int sel = 0;
        private String note = null;   /* why there's no route list */
        private final Handler h = new Handler(Looper.getMainLooper());
        PreviewScreen(CarContext c, NavPlaces.Place p) {
            super(c); this.p = p;
            getLifecycle().addObserver(this);
            Location here = here(c);
            if (p.event > 0 && p.hasStops()) {   /* the RWB team picked this ride's route (file 121): no other routes to pick */
                NavRoutes.Route r = new NavRoutes.Route();
                r.poly = p.rtPoly; r.via = p.rtVia;
                routes.add(r);
                h.post(this::drawLines);
            } else if (NavRoutes.fresh(p, here)) {   /* the route the rider picked on the phone */
                NavRoutes.Route r = new NavRoutes.Route();
                r.token = p.rtToken; r.best = p.rtBest; r.poly = p.rtPoly; r.via = p.rtVia; r.m = p.rtM; r.s = p.rtS;
                routes.add(r);
                h.post(this::drawLines);
            } else { loading = true; h.post(this::load); }
        }

        @Override public void onDestroy(@NonNull LifecycleOwner o) {
            if (MapScreen.live != null && !RwbNav.active()) { MapScreen.live.clearRoutes(); MapScreen.live.refollow(); }
        }

        private void load() {
            final CarContext c = getCarContext();
            CarApi.routePass(c, o -> {
                if (!o.optBoolean("ok", false)) {
                    String why = o.optString("why", o.optString("error", ""));
                    done(null, "month".equals(why) || "off".equals(why) ? "Route choice is resting this month: Google picks the route"
                        : "rider".equals(why) ? "That's today's route choice limit: Google picks the route"
                        : "net".equals(why) ? "No internet: Google picks the route" : "Google picks the route");
                    return;
                }
                NavRoutes.here(c, (loc, e) -> {
                    if (loc == null) { done(null, "No GPS yet: Google picks the route"); return; }
                    NavRoutes.compute(c, loc.getLatitude(), loc.getLongitude(), p, (list, err) -> {
                        if (list == null || list.isEmpty()) { done(null, "Google picks the route"); return; }
                        p.rtLat = loc.getLatitude(); p.rtLng = loc.getLongitude();
                        done(list, null);
                    });
                });
            });
        }

        private void done(List<NavRoutes.Route> list, String why) {
            loading = false; note = why;
            routes = list == null ? new ArrayList<>() : list;
            sel = 0;
            if (p.rtVia != null) for (int i = 0; i < routes.size(); i++) if (p.rtVia.equals(routes.get(i).via)) { sel = i; break; }   /* the one picked on the phone */
            drawLines();
            invalidate();
        }

        private void drawLines() { if (MapScreen.live != null) MapScreen.live.showRoutes(routes, sel); }

        /** A row title Android Auto accepts here: always with a time or distance span. */
        private CharSequence spanned(long secs, double metres, String text) {
            if (secs > 0) {
                SpannableString s = new SpannableString("  · " + text);
                s.setSpan(DurationSpan.create(secs), 0, 1, Spanned.SPAN_INCLUSIVE_INCLUSIVE);
                return s;
            }
            double m = metres;
            if (m < 0) m = metres(here(getCarContext()), p);
            if (m < 0 && !Double.isNaN(p.rtLat)) { float[] d = new float[1]; Location.distanceBetween(p.rtLat, p.rtLng, p.lat, p.lng, d); m = d[0]; }
            SpannableString s = new SpannableString("  · " + text);
            s.setSpan(DistanceSpan.create(distance(Math.max(0, m))), 0, 1, Spanned.SPAN_INCLUSIVE_INCLUSIVE);
            return s;
        }

        @NonNull @Override
        public Template onGetTemplate() {
            try { return template(); }
            catch (Exception e) {   /* never crash the car screen: a plain card with Start */
                return new MessageTemplate.Builder(p.name + (p.addr != null && p.name.length() < 40 && p.addr.length() < 40 ? "\n" + p.addr : ""))
                    .setTitle(p.heading()).setHeaderAction(Action.BACK)
                    .addAction(new Action.Builder().setTitle("Start").setOnClickListener(this::go).build())
                    .addAction(new Action.Builder().setTitle("Close").setOnClickListener(this::dismiss).build()).build();
            }
        }

        private Template template() {
            CarContext c = getCarContext();
            RoutePreviewNavigationTemplate.Builder t = new RoutePreviewNavigationTemplate.Builder().setTitle(p.heading()).setHeaderAction(Action.BACK);
            if (busy || loading) return t.setLoading(true).build();
            ItemList.Builder l = new ItemList.Builder();
            if (routes.isEmpty()) {
                Row.Builder r = new Row.Builder().setTitle(spanned(0, -1, "straight line"));
                r.addText(note != null ? note : p.addr != null ? p.addr : p.name);
                l.addItem(r.build());
            } else for (int i = 0; i < routes.size(); i++) {
                NavRoutes.Route x = routes.get(i);
                Row.Builder r = new Row.Builder();
                String line = (x.via != null ? "via " + x.via : "") + (x.label != null ? (x.via != null ? " · " : "") + x.label : "");
                if (x.m > 0) r.setTitle(spanned(x.s, x.m, x.m > 0 ? NavRoutes.km(x.m) : "Route " + (i + 1)));
                else r.setTitle(spanned(x.s, -1, p.rtText != null ? p.rtText : x.via != null ? "via " + x.via : "Your route"));
                r.addText(x.m > 0 ? (line.isEmpty() ? "Route " + (i + 1) : line) : p.event > 0 && p.hasStops() ? "Route set by the RWB team" : "Picked on your phone");
                r.addText(RwbNav.BETA);   /* Google requires this wherever a motorcycle route is shown */
                l.addItem(r.build());
            }
            int n = Math.max(1, routes.size());
            l.setSelectedIndex(Math.min(sel, n - 1));
            l.setOnSelectedListener(i -> { sel = i; drawLines(); });   /* the host marks the row itself: no template change */
            return t.setItemList(l.build())
                .setNavigateAction(new Action.Builder().setTitle("Start").setOnClickListener(this::go).build())
                .setActionStrip(new ActionStrip.Builder().addAction(new Action.Builder().setIcon(icon(c, R.drawable.rwb_car_close))
                    .setOnClickListener(this::dismiss).build()).build())
                .build();
        }

        private void go() {
            final CarContext c = getCarContext();
            /* Google's best route isn't locked in: directions start on Google's best road from here and stay free to follow live
               traffic (since Oct 2026 Google keeps to a route token even when it re-routes). Another route = the rider's choice. */
            final NavRoutes.Route pick = routes.isEmpty() ? null : routes.get(Math.min(sel, routes.size() - 1));
            final String token = pick == null || pick.best ? null : pick.token;
            busy = true; invalidate();
            h.postDelayed(() -> { if (busy) { busy = false; invalidate(); } }, 20000);   /* Google Maps opened instead: show the card again */
            navigate(c, p.name, p.lat, p.lng, 0, p.id, p.hasStops() ? null : token, p.hasStops() ? p.stops : null, () -> {
                busy = false;
                if (MapScreen.live != null) MapScreen.live.clearRoutes();   /* the Navigator draws the route now */
                NavPlaces.clearWaiting(c);
                NavPlaces.remember(c, p);
                try { getScreenManager().popToRoot(); } catch (Exception ignored) { }
                askShareAfterStart(c);
            });
        }

        private void dismiss() {
            if (p.event > 0) RwbSession.dismissedRides.add(p.planKey());
            NavPlaces.Place w = NavPlaces.waiting(getCarContext());
            if (w != null && w.at == p.at) NavPlaces.clearWaiting(getCarContext());
            getScreenManager().pop();
        }
    }

    /* ---------- Share location? Yes / No (Bodhi, 5 Dec 2026) ----------
       One clear question in RWB's colours. Yes = share until you stop (the app's "Until I stop"), with "Riding to <place>"
       when directions are on, so riders on Track see where you're heading. Opened by the Share button, or by itself
       right after Start (then it closes by itself after 15 s if nobody answers). */
    static final class ShareAskScreen extends Screen implements DefaultLifecycleObserver {
        private boolean busy = false;
        private final boolean auto;
        private final Handler h = new Handler(Looper.getMainLooper());
        private final Runnable away = () -> { if (!busy) try { getScreenManager().remove(this); } catch (Exception ignored) { } };
        ShareAskScreen(CarContext c, boolean auto) {
            super(c); this.auto = auto;
            getLifecycle().addObserver(this);
            if (auto) h.postDelayed(away, 10000);
        }
        @Override public void onDestroy(@NonNull LifecycleOwner o) { h.removeCallbacks(away); }

        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            if (busy) return new MessageTemplate.Builder("Starting…").setTitle("Share location").setHeaderAction(Action.BACK).setLoading(true).build();
            MessageTemplate.Builder t = new MessageTemplate.Builder("Share location on RWB App?")
                .setTitle("Share location").setHeaderAction(Action.BACK)
                .setIcon(icon(c, R.drawable.rwb_car_share, ORANGE));
            return t.addAction(primary(c, new Action.Builder().setTitle("Yes").setOnClickListener(this::yes)).build())
                .addAction(new Action.Builder().setTitle("No").setOnClickListener(() -> getScreenManager().pop()).build())
                .build();
        }

        @SuppressLint("MissingPermission")
        private void yes() {
            final CarContext c = getCarContext();
            h.removeCallbacks(away);
            if (!hasLocation(c)) { CarToast.makeText(c, "When it's safe, allow location for RWB on your phone", CarToast.LENGTH_LONG).show(); return; }
            busy = true; invalidate();
            try {
                CurrentLocationRequest req = new CurrentLocationRequest.Builder().setPriority(Priority.PRIORITY_HIGH_ACCURACY)
                    .setMaxUpdateAgeMillis(30000L).setDurationMillis(20000L).build();
                LocationServices.getFusedLocationProviderClient(c).getCurrentLocation(req, null)
                    .addOnSuccessListener(l -> { Location at = l != null ? l : here(c); if (at == null) fail("No GPS location yet. Try again in a moment"); else send(at); })
                    .addOnFailureListener(e -> { Location at = here(c); if (at == null) fail("No GPS location yet. Try again in a moment"); else send(at); });
            } catch (Throwable t) { fail("No GPS location yet. Try again in a moment"); }
        }

        private void send(Location l) {
            final CarContext c = getCarContext();
            JSONObject a = new JSONObject();
            try {
                a.put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("acc", l.hasAccuracy() ? Math.round(l.getAccuracy()) : JSONObject.NULL).put("hours", 12);
                if (RwbNav.active() && RwbNav.destName != null && RwbNav.destRider == 0) a.put("note", "Riding to " + RwbNav.destName);
            } catch (Exception ignored) { }
            CarApi.call(c, "start", a, o -> {
                String key = o.optString("key", null); long until = o.optLong("until", 0);
                if (o.has("error") || key == null || until == 0) { fail("net".equals(o.optString("error")) ? "No internet. Try again" : "Couldn't start sharing. When it's safe, try on your phone"); return; }
                try {
                    TrackService.start(c, CarApi.url(c), CarApi.anon(c), key, until);
                    CarToast.makeText(c, "Sharing your live location on the RWB App", CarToast.LENGTH_LONG).show();
                } catch (Exception e) {
                    CarApi.call(c, "stop", null, x -> { });
                    fail("When it's safe, open the RWB App on your phone to share");
                    return;
                }
                if (CarApi.cache != null) CarApi.cache.myUntil = until;
                busy = false;
                try { getScreenManager().pop(); } catch (Exception ignored) { }
            });
        }

        private void fail(String msg) {
            busy = false;
            CarToast.makeText(getCarContext(), msg, CarToast.LENGTH_LONG).show();
            invalidate();
        }
    }

    /* ---------- Stop sharing? ---------- */
    static final class StopScreen extends Screen {
        StopScreen(CarContext c) { super(c); }

        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            return new MessageTemplate.Builder("Stop sharing location on RWB App?")
                .setTitle("Stop sharing").setHeaderAction(Action.BACK)
                .setIcon(icon(c, R.drawable.rwb_car_stop, RED))
                .addAction(new Action.Builder().setTitle("Yes, stop").setBackgroundColor(RED_BTN).setOnClickListener(this::stop).build())
                .addAction(new Action.Builder().setTitle("No").setOnClickListener(() -> getScreenManager().pop()).build())
                .build();
        }

        private void stop() {
            final CarContext c = getCarContext();
            TrackService.stopFrom(c, "stopped from the car");
            CarApi.call(c, "stop", null, o -> { });
            CarToast.makeText(c, "Sharing stopped", CarToast.LENGTH_SHORT).show();
            if (CarApi.cache != null) CarApi.cache.myUntil = 0;
            getScreenManager().pop();
        }
    }
}
