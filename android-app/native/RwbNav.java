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
    static boolean locked = false;      /* the rider chose another route than the best one, or the team's route: not switched for small savings */
    static boolean picked = false;      /* locked because the rider picked that route himself (a route token), not the team's route */
    private static JSONArray stopsNow;  /* the team's route points / stops of this trip */
    static final String BETA = "Motorcycle routes are in beta. Follow road signs";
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
        setNote(a);
        try {
            if (NavigationApi.areTermsAccepted(a.getApplication())) { done.run(); return; }
            NavigationApi.showTermsAndConditionsDialog(a, "RWB", accepted -> done.run());
        } catch (Throwable t) { done.run(); }
    }

    static boolean active() { return navigator != null && destName != null; }
    /** One screen at a time (Bodhi, 22 Dec 2026: directions ran on the phone AND the bike screen, which costs battery): while
        RWB is open on the bike screen, directions show only there, like Google Maps. */
    static boolean onBike() { return CarService.MapScreen.live != null; }
    /** The bike screen opened or closed: the web page's "directions" pill follows. */
    static void bikeChanged() { Listener w = web; if (w != null) try { w.onNav(); } catch (Throwable ignored) { } }

    /* ---------- Google's listeners live only as long as the trip (build 77, 22 Dec 2026) ----------
       Bodhi's phone kept a green "Unknown road" notification that did nothing when tapped, with nobody navigating or
       sharing, and Samsung reported RWB draining the battery. Cause: build 76 added a road-position listener as soon as the
       Navigator existed and never took it away; Google's docs (background-location-usage): the SDK keeps its notification
       and GPS alive until the guidance is stopped AND the arrival and road-position listeners are removed. So: add them
       when a trip starts, remove them the moment it ends, and give the whole Navigator back when no RWB map shows it.
       NEVER add an SDK listener outside startWatch(). */
    private static int pending = 0;   /* a trip is being set up right now */
    private static Navigator.ArrivalListener arriveL; private static Navigator.ReroutingListener offL;
    private static long offAt = 0; private static int offs = 0; private static boolean offBusy = false;
    private static void startWatch(Context c) {
        if (navigator == null) return;
        RouteWatch.listen(c);
        if (arriveL == null) { arriveL = event -> main.post(() -> arrived(c, event)); try { navigator.addArrivalListener(arriveL); } catch (Throwable t) { arriveL = null; } }
        if (offL == null) { offL = () -> main.post(RwbNav::offRoute); try { navigator.addReroutingListener(offL); } catch (Throwable t) { offL = null; } }
        main.removeCallbacks(idleRun); idleAt = System.currentTimeMillis(); idleFrom = null; main.postDelayed(idleRun, 60000L);
    }
    private static void endWatch() {
        main.removeCallbacks(idleRun);
        RouteWatch.unlisten();
        try { if (navigator != null && arriveL != null) navigator.removeArrivalListener(arriveL); } catch (Throwable ignored) { }
        try { if (navigator != null && offL != null) navigator.removeReroutingListener(offL); } catch (Throwable ignored) { }
        arriveL = null; offL = null; offs = 0; offAt = 0; offBusy = false;
        restSoon();
    }
    /** Nothing shows an RWB navigation map and no trip runs: hand the Navigator back to Google's SDK, so nothing of it stays
        awake. The next trip gets a new one (init). */
    static void restSoon() { main.removeCallbacks(restRun); main.postDelayed(restRun, 12000L); }   /* "You have arrived" is said first */
    private static final Runnable restRun = () -> {
        if (navigator == null || active() || starting || pending > 0 || CarService.MapScreen.live != null || phone != null) return;
        try { navigator.cleanup(); } catch (Throwable t) { android.util.Log.w("RwbCar", "cleanup: " + t); }
        navigator = null; info = null;
        RwbVoice.rest();
    };
    /** Directions left running with the window closed while the rider stands still (parked, went home): after 30 minutes
        within 150 m they end by themselves instead of keeping GPS on all night. Never while the map shows on the phone or
        the bike screen, nor in a test drive. */
    private static long idleAt = 0; private static android.location.Location idleFrom;
    private static final Runnable idleRun = new Runnable() {
        @Override public void run() {
            if (!active()) return;
            main.postDelayed(this, 60000L);
            android.location.Location l = RouteWatch.loc;
            long now = System.currentTimeMillis();
            if (autoDrive || phone != null || CarService.MapScreen.live != null || (l != null && (idleFrom == null || idleFrom.distanceTo(l) > 150f))) { idleAt = now; if (l != null) idleFrom = l; return; }
            Context c = RouteWatch.ctx();
            if (now - idleAt > 30 * 60000L && c != null) { android.util.Log.i("RwbCar", "standing still for 30 min: directions ended"); stop(c); }
        }
    };

    /** The rider left the route. Google works out the way from here by itself, except on a route that was PICKED: since
        Oct 2026 it keeps steering back to a route token, also after a wrong turn ("sticks to the original route", Bodhi
        22 Dec 2026). So the pick is dropped and Google's best route from here takes over, like Google Maps. The team's
        event route: the first time Google leads back to it; if the rider leaves it again, its points are dropped too
        (real stops stay). */
    private static void offRoute() {
        if (!active() || destRider != 0 || autoDrive || offBusy) return;
        long now = System.currentTimeMillis();
        if (now - offAt < 20000L) return;
        offAt = now; offs++;
        if (!locked) return;
        if (!picked && offs < 2) return;
        Context c = RouteWatch.ctx(); if (c == null) return;
        JSONArray keep = null;
        if (stopsNow != null) { keep = new JSONArray(); for (int i = 0; i < stopsNow.length(); i++) { JSONObject x = stopsNow.optJSONObject(i); if (x != null && !x.optBoolean("via", false)) keep.put(x); } if (keep.length() == 0) keep = null; }
        offBusy = true;
        start(c, destName, destLat, destLng, 0, destPlace, null, keep, (ok, why) -> { offBusy = false; if (ok) toast("New route from here"); });
    }
    private static void arrived(Context c, com.google.android.libraries.navigation.ArrivalEvent event) {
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
        String who = destName; stop(c);
        if (who != null) { toast(c, "You've reached " + who); RwbVoice.say(c, "You have arrived at " + who + "."); }
    }

    /* Google's directions notification: tapping it opens the directions (it did nothing before), and its idle text is ours.
       Once per process, before the first Navigator. */
    private static boolean noteSet = false;
    static void setNote(Context c) {
        if (noteSet) return;
        noteSet = true;
        try {
            android.content.Intent i = new android.content.Intent(c, NavActivity.class)
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK | android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP);
            NavigationApi.initForegroundServiceManagerMessageAndIntent((Application) c.getApplicationContext(), null, "RWB directions", i);
        } catch (Throwable t) { android.util.Log.w("RwbCar", "directions notification: " + t); }
    }

    private static final List<Runnable> waiting = new ArrayList<>();
    private static void answer() { List<Runnable> l = new ArrayList<>(waiting); waiting.clear(); for (Runnable r : l) r.run(); }
    /** Gets the Navigator (once). */
    static void init(Context c, Runnable ready) {
        if (navigator != null) { ready.run(); return; }
        waiting.add(ready);   /* asked for twice at once (bike screen + a trip starting): both get their answer */
        if (starting) return;
        starting = true;
        setNote(c);
        try {
            NavigationApi.getNavigator((Application) c.getApplicationContext(), new NavigationApi.NavigatorListener() {
                @Override public void onNavigatorReady(Navigator n) {
                    starting = false; navigator = n; error = 0;
                    /* Google's voice off: RwbVoice speaks the steps instead, ducking music like Google Maps (Dec 3 2026) */
                    try { n.setAudioGuidance(Navigator.AudioGuidance.SILENT); } catch (Throwable ignored) { }
                    RwbVoice.warm(c);
                    answer();
                }
                @Override public void onError(int code) { starting = false; error = code == 0 ? -1 : code; answer(); }
            });
        } catch (Throwable t) { starting = false; error = -1; answer(); }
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
    static void start(Context c, String name, double lat, double lng, long riderId, String placeId, String routeToken, JSONArray stops, Done done0) {
        last = c; carRoads = false; pending++;
        final Done done = (ok, why) -> { pending = Math.max(0, pending - 1); if (!ok && !active()) restSoon(); done0.done(ok, why); };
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
                RoutingOptions ro = new RoutingOptions().travelMode(carRoads ? RoutingOptions.TravelMode.DRIVING : RoutingOptions.TravelMode.TWO_WHEELER)
                    /* the other good routes stay on the map in grey; ride onto one and Google follows it (like Google Maps) */
                    .alternateRoutesStrategy(com.google.android.libraries.navigation.AlternateRoutesStrategy.SHOW_ALL);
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
                destPlace = riderId == 0 ? placeId : null; locked = token != null || nStops > 0; picked = token != null; stopsNow = nStops > 0 ? stops : null;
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
                    startWatch(c);
                    /* Google's rule for motorcycle routes (developers.google.com/maps/documentation/routes/route_two_wheel): they are
                       in beta and every app showing one must say so. Once per trip, on the screen that started it. */
                    if (!carRoads) toast(c, BETA);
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
        /* one by one: a step that fails must not leave the rest running (the "Unknown road" notification) */
        if (navigator != null) {
            try { navigator.stopGuidance(); } catch (Throwable ignored) { }
            try { navigator.clearDestinations(); } catch (Throwable ignored) { }
            try { navigator.unregisterServiceForNavUpdates(); } catch (Throwable ignored) { }
        }
        try { if (autoDrive && navigator != null) navigator.getSimulator().unsetUserLocation(); } catch (Throwable ignored) { }
        RouteWatch.reset(); destPlace = null; locked = false; picked = false; stopsNow = null;
        destName = null; destRider = 0; info = null; reroutes = 0; stopsLeft = 0; RwbVoice.reset();
        endWatch();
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
        if (c instanceof androidx.car.app.CarContext && !onBike()) c = c.getApplicationContext();   /* unplugged: say it on the phone */
        try {
            if (c instanceof androidx.car.app.CarContext) androidx.car.app.CarToast.makeText((androidx.car.app.CarContext) c, s, androidx.car.app.CarToast.LENGTH_LONG).show();
            else android.widget.Toast.makeText(c.getApplicationContext(), s, android.widget.Toast.LENGTH_LONG).show();
        } catch (Throwable ignored) { }
    }

    private RwbNav() { }

    /* Night mode on the car and phone maps (Google's car quality rule NF-1): the map's night style when the screen is dark,
       day style otherwise, instead of the SDK's clock-based guess. Direct calls (not reflection), so R8 can't rename them away. */
    /** Build 78 (rejected again 28 Dec 2026, "No night mode"): the car view is only a wrapper round a private NavigationView,
        and every NavigationView has its OWN day/night switch (seen in the SDK's code, whatever its docs say about "global").
        Until build 77 we flipped the switch on a separate helper view, so the real map never heard it and followed the CLOCK at
        the phone's position: by day our night map kept white road labels, and in the evening the "day" map stayed dark. Kolkata
        and Google's testers therefore saw different things. Now the switch of the map inside the car view itself is set.
        Proved by .github/workflows/night-test.yml (pictures on branch night-test-log): run it after every change here. */
    static com.google.android.libraries.navigation.NavigationView innerView(android.view.View v) {
        if (v instanceof com.google.android.libraries.navigation.NavigationView) return (com.google.android.libraries.navigation.NavigationView) v;
        if (v instanceof com.google.android.libraries.navigation.NavigationViewForAuto)
            for (java.lang.reflect.Field f : com.google.android.libraries.navigation.NavigationViewForAuto.class.getDeclaredFields())
                if (f.getType() == com.google.android.libraries.navigation.NavigationView.class)
                    try { f.setAccessible(true); Object o = f.get(v); if (o != null) return (com.google.android.libraries.navigation.NavigationView) o; }
                    catch (Throwable e) { android.util.Log.w("RwbCar", "inner map: " + e); }
        if (v instanceof android.view.ViewGroup)
            for (int i = 0; i < ((android.view.ViewGroup) v).getChildCount(); i++) {
                com.google.android.libraries.navigation.NavigationView n = innerView(((android.view.ViewGroup) v).getChildAt(i));
                if (n != null) return n;
            }
        return null;
    }
    static boolean forceNight(android.view.View navView, boolean dark) {
        if (navView == null) return false;
        try {
            com.google.android.libraries.navigation.NavigationView n = innerView(navView);
            if (n == null) { android.util.Log.w("RwbCar", "night mode: no map inside the car view"); return false; }
            n.setForceNightMode(dark ? com.google.android.libraries.navigation.ForceNightMode.FORCE_NIGHT : com.google.android.libraries.navigation.ForceNightMode.FORCE_DAY);
            return true;
        } catch (Throwable e) { android.util.Log.w("RwbCar", "night mode: " + e); return false; }
    }

    /* setMapColorScheme does nothing on the car map in SDK 7.9.1 (night test, 30 Dec 2026), the colours below do: on the DHU `night` turned our buttons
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
        + "{\"featureType\":\"poi\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#93a0b0\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#34404f\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"geometry.stroke\",\"stylers\":[{\"color\":\"#1b2330\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#a3adba\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#4a5668\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"geometry.stroke\",\"stylers\":[{\"color\":\"#1b2330\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#c9d1db\"}]},"
        + "{\"featureType\":\"transit\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#2a3442\"}]},"
        + "{\"featureType\":\"water\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#0e1826\"}]},"
        + "{\"featureType\":\"water\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#8293a8\"}]},"
        + "{\"featureType\":\"administrative.locality\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#c2cad4\"}]}"
        + "]";
}
