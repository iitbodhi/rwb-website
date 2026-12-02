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

import org.json.JSONObject;

import java.util.Collections;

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
    static int reroutes = 0;
    static Listener listener;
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
                    try { n.setAudioGuidance(Navigator.AudioGuidance.VOICE_ALERTS_AND_GUIDANCE); } catch (Throwable ignored) { }
                    try {
                        n.addArrivalListener(event -> main.post(() -> { String who = destName; stop(c); if (who != null) toast(c, "You've reached " + who); }));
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
        CarApi.call(c, "nav", null, o -> {
            if (!o.optBoolean("ok", false)) { done.done(false, o.optString("why", o.optString("error", "fail"))); return; }
            init(c, () -> {
                if (navigator == null) { done.done(false, "sdk"); return; }
                route(c, name, lat, lng, riderId, placeId, riderId == 0 ? routeToken : null, done);
            });
        });
    }

    @SuppressWarnings("deprecation")   /* setDestinations(…, CustomRoutesOptions): the way for SDK 7.x (8.1+ has setDestinationsWithToken) */
    private static void route(Context c, String name, double lat, double lng, long riderId, String placeId, String token, Done done) {
        try {
            Waypoint w = null;
            if (placeId != null && riderId == 0) {
                try { w = Waypoint.builder().setPlaceIdString(placeId).setTitle(name).build(); } catch (Throwable ignored) { w = null; }
            }
            if (w == null) w = Waypoint.builder().setLatLng(lat, lng).setTitle(name).build();
            ListenableResultFuture<Navigator.RouteStatus> f = null;
            if (token != null) {   /* same destination waypoint as the Routes API call (place id, else the point) */
                try {
                    CustomRoutesOptions cro = CustomRoutesOptions.builder().setRouteToken(token).setTravelMode(CustomRoutesOptions.TravelMode.TWO_WHEELER).build();
                    f = navigator.setDestinations(Collections.singletonList(w), cro);
                } catch (Throwable t) { f = null; }
                if (f == null) { route(c, name, lat, lng, riderId, placeId, null, done); return; }
            } else {
                RoutingOptions ro = new RoutingOptions().travelMode(RoutingOptions.TravelMode.TWO_WHEELER);
                f = navigator.setDestinations(Collections.singletonList(w), ro);
            }
            f.setOnResultListener(status -> main.post(() -> {
                if (status != Navigator.RouteStatus.OK) {
                    if (token != null) { route(c, name, lat, lng, riderId, placeId, null, done); return; }   /* the picked route can't be used: Google picks */
                    if (placeId != null && riderId == 0 && !Double.isNaN(lat)) { route(c, name, lat, lng, riderId, null, null, done); return; }   /* try the point itself */
                    done.done(false, "route:" + status); return;
                }
                boolean fresh = destName == null;
                destName = name; destLat = lat; destLng = lng; destRider = riderId; routedAt = System.currentTimeMillis();
                if (fresh) {
                    reroutes = 0;
                    try {
                        navigator.registerServiceForNavUpdates(c.getPackageName(), NavInfoService.class.getName(),
                            NavigationUpdatesOptions.builder().setNumNextStepsToPreview(1)
                                .setGeneratedStepImagesType(NavigationUpdatesOptions.GeneratedStepImagesType.BITMAP)
                                .setDisplayMetrics(c.getResources().getDisplayMetrics()).build());
                    } catch (Throwable ignored) { }
                    navigator.startGuidance();
                }
                changed();
                done.done(true, null);
            }));
        } catch (Throwable t) { done.done(false, "route"); }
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
        destName = null; destRider = 0; info = null; reroutes = 0;
        changed();
    }

    static void onInfo(NavInfo i) { main.post(() -> { info = i; changed(); }); }
    static void changed() { Listener l = listener; if (l != null) l.onNav(); }
    private static void toast(Context c, String s) { try { androidx.car.app.CarToast.makeText((androidx.car.app.CarContext) c, s, androidx.car.app.CarToast.LENGTH_LONG).show(); } catch (Throwable ignored) { } }

    private RwbNav() { }
}
