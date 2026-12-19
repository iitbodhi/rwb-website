package in.roninwb.twa;

import android.app.Activity;
import android.app.Application;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import com.google.android.libraries.mapsplatform.turnbyturn.model.NavInfo;
import com.google.android.libraries.navigation.CustomRoutesOptions;
import com.google.android.libraries.navigation.ListenableResultFuture;
import com.google.android.libraries.navigation.NavigationApi;
import com.google.android.libraries.navigation.NavigationUpdatesOptions;
import com.google.android.libraries.navigation.Navigator;
import com.google.android.libraries.navigation.RoutingOptions;
import com.google.android.libraries.navigation.Waypoint;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Turn-by-turn on Android Auto (Google Navigation SDK). One Navigator for the app, used only by the car screen.
 *
 * Every trip (and every re-route towards a rider who moved) first asks the RWB server (track_car op "nav"), which keeps
 * RWB under Google's free 7,000 trips a month (caps in setup file 114). If the server says no, the car opens
 * Google Maps instead.
 */
final class RwbNav {
    interface Listener { void onNav(); }

    static Navigator navigator;
    static int error = 0;               /* NavigationApi.ErrorCode when getting the navigator failed */
    static boolean starting = false;
    static NavInfo info;                /* the latest turn-by-turn step (NavInfoService) */
    static String destName;             /* who / where we're going */
    static long destRider = 0;          /* following a rider (re-routes as they move) */
    static double destLat, destLng;
    static long routedAt = 0;
    static int stopsLeft = 0;           /* RWB ride plan stops still ahead (Part 3) */
    static int reroutes = 0;
    static Listener listener;
    static Listener phone;              /* NavActivity, while it shows (turn-by-turn on the phone) */
    static Context last;                /* who started the trip (toasts on the car or the phone) */
    static Listener web;                /* the app's web page (TrackPlugin): navState events */
    static long tripAt = 0;             /* when this trip began (a new trip = a new number) */
    static boolean fromCar = false;     /* this trip was started on the bike screen */
    static String destPlace;            /* Google's id of the place, when there is one */
    static boolean locked = false;      /* the rider chose another route than the best one, or the team's route: never switch it */
    private static boolean carRoads = false;   /* no motorcycle routing here (outside Google's two-wheeler countries): car routing */

    /* ---------- test drive (Google's car rule NF-7, rejected 15 Dec 2026): Android Auto asks for it (onAutoDriveEnabled) and
       from then on every trip drives itself along the route. Only Google's testers and the DHU ask; a real ride never does. */
    static boolean autoDrive = false;
    static void autoDriveOn() { autoDrive = true; android.util.Log.i("RwbCar", "test drive on"); if (active()) drive(); }
    static void autoDriveOff() {
        if (!autoDrive) return;
        autoDrive = false;
        try { if (navigator != null) navigator.getSimulator().unsetUserLocation(); } catch (Throwable ignored) { }
    }
    private static void drive() {
        if (!autoDrive || navigator == null) return;
        try { navigator.getSimulator().simulateLocationsAlongExistingRoute(new com.google.android.libraries.navigation.SimulationOptions().speedMultiplier(2f)); }
        catch (Throwable t) { android.util.Log.w("RwbCar", "test drive: " + t); }
    }

    /** RouteWatch found a clearly faster way: the same place again, Google picks the best route from here. */
    interface Ok { void done(boolean ok); }
    static void reroute(Ok done) {
        Context c = RouteWatch.ctx();
        if (!active() || destRider != 0 || c == null) { done.done(false); return; }
        start(c, destName, destLat, destLng, 0, destPlace, null, null, (ok, why) -> done.done(ok));
    }
    private static final Handler main = new Handler(Looper.getMainLooper());

    static boolean termsOk(Context c) {
        try { return NavigationApi.areTermsAccepted((Application) c.getApplicationContext()); } catch (Throwable t) { return false; }
    }

    /** On the phone (Track screen, from the app): Google's navigation terms, once. */
    static void askTerms(Activity a, Runnable done) {
        try {
            if (NavigationApi.areTermsAccepted(a.getApplication())) { done.run(); return; }
            NavigationApi.showTermsAndConditionsDialog(a, "RWB", accepted -> done.run());
        } catch (Throwable t) { done.run(); }
    }

    static boolean active() { return navigator != null && destName != null; }

    /** Gets the Navigator (once). */
    static void init(Context c, Runnable ready) {
        if (navigator != null) { ready.run(); return; }
        if (starting) return;
        starting = true;
        try {
            NavigationApi.getNavigator((Application) c.getApplicationContext(), new NavigationApi.NavigatorListener() {
                @Override public void onNavigatorReady(Navigator n) {
                    starting = false; navigator = n; error = 0;
                    /* Google's voice off: RwbVoice speaks the steps instead, ducking music like Google Maps (Dec 3 2026) */
                    try { n.setAudioGuidance(Navigator.AudioGuidance.SILENT); } catch (Throwable ignored) { }
                    RwbVoice.warm(c);
                    RouteWatch.listen(c);
                    try {
                        n.addArrivalListener(event -> main.post(() -> {
                            /* a stop of an RWB ride plan: on to the next place (Google's own way: continueToNextDestination) */
                            boolean last = true;
                            try { last = event.isFinalDestination(); } catch (Throwable ignored) { }
                            if (!last && navigator != null) {
                                String stop = null;
                                try { stop = event.getWaypoint() != null ? event.getWaypoint().getTitle() : null; } catch (Throwable ignored) { }
                                try {
                                    navigator.continueToNextDestination();
                                    navigator.startGuidance();
                                    stopsLeft = Math.max(0, stopsLeft - 1);
                                    if (!NavPlaces.VIA.equals(stop))   /* a point on the team's route: ride on quietly */
                                        toast(c, (stop != null ? stop + " reached" : "Stop reached") + ". On to " + (stopsLeft > 0 ? "the next stop" : destName));
                                    changed();
                                    return;
                                } catch (Throwable ignored) { }
                            }
                            String who = destName; stop(c); if (who != null) { toast(c, "You've reached " + who); RwbVoice.say(c, "You have arrived at " + who + "."); }
                        }));
                    } catch (Throwable ignored) { }
                    ready.run();
                }
                @Override public void onError(int code) { starting = false; error = code == 0 ? -1 : code; ready.run(); }
            });
        } catch (Throwable t) { starting = false; error = -1; ready.run(); }
    }

    /** Navigate to a place or a rider. done(true) = guidance started; done(false) + why. */
    interface Done { void done(boolean ok, String why); }
    static void start(Context c, String name, double lat, double lng, long riderId, Done done) { start(c, name, lat, lng, riderId, null, done); }
    /** placeId (from "Ride to…" search): Google routes to the place's real entrance. */
    static void start(Context c, String name, double lat, double lng, long riderId, String placeId, Done done) { start(c, name, lat, lng, riderId, placeId, null, done); }
    /** routeToken (Part 2, NavRoutes): follow the route the rider picked. Google may still switch to a better one. */
    static void start(Context c, String name, double lat, double lng, long riderId, String placeId, String routeToken, Done done) {
        start(c, name, lat, lng, riderId, placeId, routeToken, null, done);
    }
    /** stops (Part 3, an RWB ride plan): [{name, lat, lng, placeId?}] on the way, in order. Google bills every place a
        trip routes to, so the server counts them all (file 117: args.n). A route token can't go with stops. */
    static void start(Context c, String name, double lat, double lng, long riderId, String placeId, String routeToken, JSONArray stops, Done done) {
        last = c; carRoads = false;
        final JSONArray st = riderId == 0 ? viaAhead(c, stops, lat, lng) : null;
        JSONObject args = new JSONObject();
        try { args.put("n", st == null ? 1 : st.length() + 1); } catch (Exception ignored) { }
        CarApi.call(c, "nav", args, o -> {
            if (!o.optBoolean("ok", false)) { done.done(false, o.optString("why", o.optString("error", "fail"))); return; }
            init(c, () -> {
                if (navigator == null) { done.done(false, "sdk"); return; }
                route(c, name, lat, lng, riderId, placeId, riderId == 0 && st == null ? routeToken : null, st, done);
            });
        });
    }
    /** The team's route points still ahead of the rider (file 121): a point is behind when the rider is already nearer
        the next place than that point is, or within 400 m of it. Real stops are always kept. */
    static JSONArray viaAhead(Context c, JSONArray stops, double dLat, double dLng) {
        if (stops == null || stops.length() == 0) return null;
        android.location.Location me = CarService.here(c);
        JSONArray out = new JSONArray(); boolean ahead = me == null;
        float[] d = new float[1];
        for (int i = 0; i < stops.length(); i++) {
            JSONObject x = stops.optJSONObject(i); if (x == null) continue;
            if (!ahead && x.optBoolean("via", false)) {
                double la = x.optDouble("lat"), ln = x.optDouble("lng");
                JSONObject nx = i + 1 < stops.length() ? stops.optJSONObject(i + 1) : null;
                double nla = nx != null ? nx.optDouble("lat") : dLat, nln = nx != null ? nx.optDouble("lng") : dLng;
                android.location.Location.distanceBetween(me.getLatitude(), me.getLongitude(), la, ln, d); float toVia = d[0];
                android.location.Location.distanceBetween(me.getLatitude(), me.getLongitude(), nla, nln, d); float meNext = d[0];
                android.location.Location.distanceBetween(la, ln, nla, nln, d); float viaNext = d[0];
                if (toVia < 400 || meNext < viaNext) continue;   /* already past it */
            }
            ahead = true;
            out.put(x);
        }
        return out.length() == 0 ? null : out;
    }
    private static Waypoint stopPoint(JSONObject x) {
        if (x == null) return null;
        String nm = x.optString("name", "Stop"), id = x.optString("placeId", "");
        Waypoint.Builder b = null;
        if (!id.isEmpty()) try { b = Waypoint.builder().setPlaceIdString(id); } catch (Throwable ignored) { b = null; }
        if (b == null) {
            double la = x.optDouble("lat"), ln = x.optDouble("lng");
            if (Double.isNaN(la) || Double.isNaN(ln)) return null;
            b = Waypoint.builder().setLatLng(la, ln);
        }
        boolean via = x.optBoolean("via", false);
        try { b.setVehicleStopover(!via); } catch (Throwable ignored) { }
        int hd = x.optInt("h", -1);   /* the riding direction there, so Google takes the right side of a divided road */
        if (via && hd >= 0 && hd < 360) try { b.getClass().getMethod("setPreferredHeading", int.class).invoke(b, hd); } catch (Throwable ignored) { }
        try { return b.setTitle(nm).build(); } catch (Throwable t) { return null; }
    }

    @SuppressWarnings("deprecation")   /* setDestinations(…, CustomRoutesOptions): the way for SDK 7.x (8.1+ has setDestinationsWithToken) */
    private static void route(Context c, String name, double lat, double lng, long riderId, String placeId, String token, Done done) {
        route(c, name, lat, lng, riderId, placeId, token, null, done);
    }
    @SuppressWarnings("deprecation")
    private static void route(Context c, String name, double lat, double lng, long riderId, String placeId, String token, JSONArray stops, Done done) {
        try {
            Waypoint w = null;
            if (placeId != null && riderId == 0) {
                try { w = Waypoint.builder().setPlaceIdString(placeId).setTitle(name).build(); } catch (Throwable ignored) { w = null; }
            }
            if (w == null) w = Waypoint.builder().setLatLng(lat, lng).setTitle(name).build();
            List<Waypoint> all = new ArrayList<>();
            if (stops != null) for (int i = 0; i < stops.length(); i++) { Waypoint sw = stopPoint(stops.optJSONObject(i)); if (sw != null) all.add(sw); }
            final int nStops = all.size();
            all.add(w);
            ListenableResultFuture<Navigator.RouteStatus> f = null;
            if (token != null) {   /* same destination waypoint as the Routes API call (place id, else the point) */
                try {
                    CustomRoutesOptions cro = CustomRoutesOptions.builder().setRouteToken(token).setTravelMode(CustomRoutesOptions.TravelMode.TWO_WHEELER).build();
                    f = navigator.setDestinations(Collections.singletonList(w), cro);
                } catch (Throwable t) { f = null; }
                if (f == null) { route(c, name, lat, lng, riderId, placeId, null, done); return; }
            } else {
                RoutingOptions ro = new RoutingOptions().travelMode(carRoads ? RoutingOptions.TravelMode.DRIVING : RoutingOptions.TravelMode.TWO_WHEELER);
                f = navigator.setDestinations(all, ro);
            }
            f.setOnResultListener(status -> main.post(() -> {
                if (status != Navigator.RouteStatus.OK) {
                    if (token != null) { route(c, name, lat, lng, riderId, placeId, null, done); return; }   /* the picked route can't be used: Google picks */
                    if (placeId != null && riderId == 0 && !Double.isNaN(lat)) { route(c, name, lat, lng, riderId, null, null, stops, done); return; }   /* try the point itself */
                    if (nStops > 0 && hasPlaceIds(stops)) { route(c, name, lat, lng, riderId, null, null, pointsOnly(stops), done); return; }   /* stops by their points */
                    if (!carRoads && status == Navigator.RouteStatus.NO_ROUTE_FOUND) { carRoads = true; route(c, name, lat, lng, riderId, placeId, null, stops, done); return; }
                    done.done(false, "route:" + status); return;
                }
                boolean fresh = destName == null;
                destName = name; destLat = lat; destLng = lng; destRider = riderId; routedAt = System.currentTimeMillis();
                destPlace = riderId == 0 ? placeId : null; locked = token != null || nStops > 0;
                if (riderId == 0) stopsLeft = nStops;
                RwbVoice.warm(c);
                if (fresh) {
                    reroutes = 0; RwbVoice.reset();
                    tripAt = System.currentTimeMillis();
                    fromCar = c instanceof androidx.car.app.CarContext;
                    try {
                        navigator.registerServiceForNavUpdates(c.getPackageName(), NavInfoService.class.getName(),
                            NavigationUpdatesOptions.builder().setNumNextStepsToPreview(1)
                                .setGeneratedStepImagesType(NavigationUpdatesOptions.GeneratedStepImagesType.BITMAP)
                                .setDisplayMetrics(c.getResources().getDisplayMetrics()).build());
                    } catch (Throwable ignored) { }
                    navigator.startGuidance();
                }
                drive();
                changed();
                done.done(true, null);
            }));
        } catch (Throwable t) { done.done(false, "route"); }
    }

    private static boolean hasPlaceIds(JSONArray a) {
        if (a == null) return false;
        for (int i = 0; i < a.length(); i++) { JSONObject x = a.optJSONObject(i); if (x != null && !x.optString("placeId", "").isEmpty()) return true; }
        return false;
    }
    private static JSONArray pointsOnly(JSONArray a) {
        JSONArray out = new JSONArray();
        for (int i = 0; i < a.length(); i++) { JSONObject x = a.optJSONObject(i); if (x == null) continue; try { JSONObject y = new JSONObject(x.toString()); y.remove("placeId"); out.put(y); } catch (Exception ignored) { } }
        return out;
    }

    /** Following a rider: re-route when they've moved 1.5 km+ from where we're heading (at most every 2 min, 8 times). */
    static void follow(Context c, CarApi.View v) {
        if (!active() || destRider == 0 || v == null || v.error != null) return;
        CarApi.Rider r = v.find(destRider);
        if (r == null || System.currentTimeMillis() - routedAt < 120000L || reroutes >= 8) return;
        float[] d = new float[1];
        android.location.Location.distanceBetween(destLat, destLng, r.lat, r.lng, d);
        if (d[0] < 1500) return;
        reroutes++; routedAt = System.currentTimeMillis();
        start(c, destName, r.lat, r.lng, destRider, null, (ok, why) -> { });
    }

    static void stop(Context c) {
        try { if (navigator != null) { navigator.stopGuidance(); navigator.clearDestinations(); navigator.unregisterServiceForNavUpdates(); } } catch (Throwable ignored) { }
        try { if (autoDrive && navigator != null) navigator.getSimulator().unsetUserLocation(); } catch (Throwable ignored) { }
        RouteWatch.reset(); destPlace = null; locked = false;
        destName = null; destRider = 0; info = null; reroutes = 0; stopsLeft = 0; RwbVoice.reset();
        changed();
    }

    static void onInfo(NavInfo i) { main.post(() -> { info = i; RwbVoice.onInfo(i); try { RouteWatch.onInfo(i); } catch (Throwable t) { android.util.Log.w("RwbCar", "route watch: " + t); } changed(); }); }
    static void changed() {
        Listener l = listener; if (l != null) l.onNav();
        Listener p = phone; if (p != null) p.onNav();
        /* the web page only hears about a new trip, a new place or the end (not every turn-by-turn step) */
        String k = active() ? tripAt + "|" + destName + "|" + destLat + "|" + destLng : "off";
        if (!k.equals(webKey)) { webKey = k; Listener w = web; if (w != null) try { w.onNav(); } catch (Throwable ignored) { } }
    }
    private static String webKey = "off";
    static void toast(String s) { Context c = RouteWatch.ctx(); if (c != null) toast(c, s); }
    private static void toast(Context c0, String s) {
        Context c = last != null ? last : c0;
        try {
            if (c instanceof androidx.car.app.CarContext) androidx.car.app.CarToast.makeText((androidx.car.app.CarContext) c, s, androidx.car.app.CarToast.LENGTH_LONG).show();
            else android.widget.Toast.makeText(c.getApplicationContext(), s, android.widget.Toast.LENGTH_LONG).show();
        } catch (Throwable ignored) { }
    }

    private RwbNav() { }

    /* Night mode on the car and phone maps (Google's car quality rule NF-1): the map's night style when the screen is dark,
       day style otherwise, instead of the SDK's clock-based guess. Direct calls (not reflection), so R8 can't rename them away. */
    private static com.google.android.libraries.navigation.NavigationView nightHelper;
    static void forceNight(Object navView, boolean dark) {
        int v = dark ? com.google.android.libraries.navigation.ForceNightMode.FORCE_NIGHT
                     : com.google.android.libraries.navigation.ForceNightMode.FORCE_DAY;
        try {
            if (navView instanceof com.google.android.libraries.navigation.NavigationViewForAuto) {
                /* NavigationViewForAuto has no setForceNightMode in SDK 7.9; Google's docs say night mode is one setting for
                   the whole app, shared by every NavigationView and NavigationViewForAuto, so a hidden helper view sets it. */
                if (nightHelper == null) nightHelper = new com.google.android.libraries.navigation.NavigationView(((android.view.View) navView).getContext());
                nightHelper.setForceNightMode(v);
                /* and on the car view itself when this SDK has the switch (newer SDKs; kept by name in patch-android.mjs) */
                for (java.lang.reflect.Method m : navView.getClass().getMethods())
                    if ("setForceNightMode".equals(m.getName()) && m.getParameterTypes().length == 1 && m.getParameterTypes()[0] == int.class) {
                        try { m.invoke(navView, v); } catch (Throwable ignored) { }
                        break;
                    }
            } else if (navView instanceof com.google.android.libraries.navigation.NavigationView)
                ((com.google.android.libraries.navigation.NavigationView) navView).setForceNightMode(v);
        } catch (Throwable e) { android.util.Log.w("RwbCar", "night mode: " + e); }
    }

    /* The car view (NavigationViewForAuto) has no working night switch in SDK 7.9: on the DHU `night` turned our buttons
       dark but the map stayed light (Bodhi, 9 Dec 2026). So the car map gets Google's own night colours as a map style
       at night, and no style (Google's normal day map) by day. */
    static void mapNight(com.google.android.gms.maps.GoogleMap m, boolean dark) {
        if (m == null) return;
        /* build 76 (rejected again 15 Dec 2026): Google's own dark map switch, which this SDK has on the map itself; the
           night colours below stay on top of it, so the map is dark with or without a route running */
        try { m.setMapColorScheme(dark ? com.google.android.gms.maps.model.MapColorScheme.DARK : com.google.android.gms.maps.model.MapColorScheme.LIGHT); }
        catch (Throwable e) { android.util.Log.w("RwbCar", "dark map: " + e); }
        try { m.setMapStyle(dark ? new com.google.android.gms.maps.model.MapStyleOptions(CAR_NIGHT) : null); }
        catch (Throwable e) { android.util.Log.w("RwbCar", "night style: " + e); }
    }
    /* Google Maps' own night navigation look: dark slate land, grey-blue roads, deep blue water (Bodhi: no teal) */
    private static final String CAR_NIGHT = "["
        + "{\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#1b2330\"}]},"
        + "{\"elementType\":\"labels.text.stroke\",\"stylers\":[{\"color\":\"#1b2330\"}]},"
        + "{\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#8e99a8\"}]},"
        + "{\"featureType\":\"landscape.man_made\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#232d3b\"}]},"
        + "{\"featureType\":\"poi\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#1e2835\"}]},"
        + "{\"featureType\":\"poi.park\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#1c3029\"}]},"
        + "{\"featureType\":\"poi\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#7d8a99\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#34404f\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"geometry.stroke\",\"stylers\":[{\"color\":\"#1b2330\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#a3adba\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#4a5668\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"geometry.stroke\",\"stylers\":[{\"color\":\"#1b2330\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#c9d1db\"}]},"
        + "{\"featureType\":\"transit\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#2a3442\"}]},"
        + "{\"featureType\":\"water\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#0e1826\"}]},"
        + "{\"featureType\":\"water\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#4e5d70\"}]},"
        + "{\"featureType\":\"administrative.locality\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#c2cad4\"}]}"
        + "]";
}
