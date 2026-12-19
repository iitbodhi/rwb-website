package in.roninwb.twa;

import android.app.Application;
import android.content.Context;
import android.location.Location;
import android.os.Handler;
import android.os.Looper;

import com.google.android.gms.maps.model.LatLng;
import com.google.android.libraries.mapsplatform.turnbyturn.model.NavInfo;
import com.google.android.libraries.navigation.NavigationApi;
import com.google.android.libraries.navigation.RoadSnappedLocationProvider;
import com.google.android.libraries.navigation.RouteSegment;

import java.util.ArrayList;
import java.util.List;

/**
 * Looks after a running trip (build 76, Bodhi 20 Dec 2026: "not updating to the most suitable route live, no 'take the
 * flyover' like Google Maps"):
 *
 *  1. Faster route: every 10 minutes it asks Google's Routes API for the best motorcycle route from where you are, with
 *     live traffic. When that saves at least 3 minutes (and 10%), directions switch to it and the rider is told. Never for
 *     a route the rider chose himself over the best one, the team's event route, or while following a rider.
 *  2. Flyovers: the same answer marks India's flyovers on the route (FLYOVER_INFO_ON_POLYLINE, experimental, no extra
 *     charge). "Take the flyover" is said once, shortly before it, and only while the route being ridden really is the
 *     route the answer described; any change of route throws the marks away until they are checked again. No data = no alert.
 *
 * Every question takes a pass first (track_car_route: the same caps as "Pick a route"), so it stays inside Google's free
 * amount. No pass, no internet, any error: directions simply carry on.
 */
final class RouteWatch {
    private static final long EVERY_MS = 10 * 60 * 1000L, FIRST_MS = 10 * 1000L, GAP_MS = 2 * 60 * 1000L;
    private static final int MAX_ASKS = 20;   /* per trip */
    private static final Handler main = new Handler(Looper.getMainLooper());

    private static long trip = 0, askedAt = 0, matchedAt = 0;
    private static int asks = 0, misses = 0;
    private static boolean busy = false, matched = false;
    private static List<NavRoutes.Route> known = new ArrayList<>();
    private static final List<Fly> flys = new ArrayList<>();
    private static final class Fly { double lat, lng; boolean said; float last = Float.MAX_VALUE; }
    private static final java.util.Set<String> said = new java.util.HashSet<>();   /* this trip: never the same flyover twice */
    private static String key(Fly f) { return Math.round(f.lat * 1000) + "," + Math.round(f.lng * 1000); }
    private static Fly ahead;                 /* said, not reached yet */

    /** where Google's navigation puts you on the road (also during a test drive) */
    static volatile Location loc; private static volatile long locAt = 0;
    private static Context app;
    static Context ctx() { return RwbNav.last != null ? RwbNav.last : app; }   /* the bike screen was unplugged: the phone carries on */
    private static Location here() {
        if (loc != null && System.currentTimeMillis() - locAt < 20000L) return loc;
        return ctx() == null ? null : CarService.here(ctx());
    }
    private static boolean listening = false;
    interface Moved { void at(Location l); }
    static Moved moved;

    static void listen(Context c) {
        app = c.getApplicationContext();
        if (listening) return;
        try {
            RoadSnappedLocationProvider p = NavigationApi.getRoadSnappedLocationProvider((Application) c.getApplicationContext());
            if (p == null) return;
            p.addLocationListener(l -> { loc = l; locAt = System.currentTimeMillis(); Moved m = moved; if (m != null && l != null) main.post(() -> { if (moved != null) moved.at(l); }); });
            listening = true;
        } catch (Throwable ignored) { }
    }

    static void reset() {
        trip = 0; askedAt = 0; asks = 0; misses = 0; matched = false; matchedAt = 0; known = new ArrayList<>(); flys.clear(); said.clear(); ahead = null;
    }

    /** the turn card's extra words while a flyover is right ahead */
    static boolean flyoverAhead() { return ahead != null; }

    /** every turn-by-turn update (about once a second, main thread) */
    static void onInfo(NavInfo i) {
        if (!RwbNav.active() || i == null) return;
        if (trip != RwbNav.tripAt) { reset(); trip = RwbNav.tripAt; }
        boolean changed = false;
        try { changed = i.getRouteChanged(); } catch (Throwable ignored) { }
        if (changed) { matched = false; flys.clear(); ahead = null; }
        flyTick();
        ask(i);
    }

    private static void ask(NavInfo i) {
        if (busy || RwbNav.autoDrive || RwbNav.destRider != 0 || RwbNav.stopsLeft > 0 || asks >= MAX_ASKS || ctx() == null) return;
        long now = System.currentTimeMillis();
        if (now - RwbNav.tripAt < FIRST_MS) return;
        boolean live = !RwbNav.locked;                       /* may we switch routes? */
        boolean lost = !matched && now - askedAt > GAP_MS * (1 + 3 * misses);   /* new route: its flyovers aren't known yet */
        Integer left = i.getTimeToFinalDestinationSeconds();
        if (left == null || left < 240) return;
        long every = left > 5400 ? 2 * EVERY_MS : EVERY_MS;   /* long rides: every 20 minutes until the last hour and a half */
        boolean due = live && now - askedAt > every;
        if (!matched && match()) lost = false;
        if (!lost && !due) return;
        Location me = here();
        if (me == null) return;
        busy = true; askedAt = now; asks++;
        final long forTrip = RwbNav.tripAt;
        final Context c = ctx();
        CarApi.routePass(c, o -> {
            if (!o.optBoolean("ok", false)) { busy = false; return; }
            NavPlaces.Place to = new NavPlaces.Place();
            to.name = RwbNav.destName; to.id = RwbNav.destPlace; to.lat = RwbNav.destLat; to.lng = RwbNav.destLng;
            NavRoutes.compute(c, me.getLatitude(), me.getLongitude(), to, true, (list, err) -> {
                busy = false;
                if (list == null || list.isEmpty() || !RwbNav.active() || RwbNav.tripAt != forTrip) return;
                known = list; matched = false;
                matchedAt = 0;
                if (!match()) misses++;
                if (live && !RwbNav.locked) faster(list);
            });
        });
    }

    private static void faster(List<NavRoutes.Route> list) {
        NavInfo i = RwbNav.info;
        Integer left = i == null ? null : i.getTimeToFinalDestinationSeconds();
        if (left == null || left < 480) return;
        NavRoutes.Route best = null;
        for (NavRoutes.Route r : list) if (r.s > 0 && (best == null || r.s < best.s)) best = r;
        if (best == null) return;
        long saves = left - best.s;
        if (saves < Math.max(180, left / 10)) return;
        final long min = Math.round(saves / 60.0);
        RwbNav.reroute(ok -> {
            if (!ok) return;
            matched = false; flys.clear(); ahead = null;
            RwbNav.toast("Faster route: saves about " + min + " min");
            RwbVoice.add("Traffic ahead. Switching to a faster route. It saves about " + min + " minutes.");
        });
    }

    /* ---------- flyovers ---------- */
    /** Which of the routes we know is the one Google is guiding on? Its flyovers are the ones to announce. */
    private static boolean match() {
        long now = System.currentTimeMillis();
        if (known.isEmpty() || now - matchedAt < 3000L) return matched;
        matchedAt = now;
        List<LatLng> on = new ArrayList<>();
        try {
            List<RouteSegment> segs = RwbNav.navigator.getRouteSegments();
            if (segs != null) for (RouteSegment s : segs) if (s.getLatLngs() != null) on.addAll(s.getLatLngs());
        } catch (Throwable ignored) { }
        if (on.size() < 2) return false;
        NavRoutes.Route best = null; double bestShare = 0;
        for (NavRoutes.Route r : known) {
            List<LatLng> p = NavRoutes.decode(r.poly);
            if (p.size() < 2) continue;
            int step = Math.max(1, p.size() / 60), n = 0, ok = 0;
            for (int k = 0; k < p.size(); k += step) { n++; if (off(p.get(k), on) < 35) ok++; }
            double share = ok / (double) n;
            if (share > bestShare) { bestShare = share; best = r; }
        }
        flys.clear(); ahead = null;
        if (best == null || bestShare < 0.95) return false;
        matched = true;
        List<LatLng> p = NavRoutes.decode(best.poly);
        for (int at : best.fly) if (at >= 0 && at < p.size()) { Fly f = new Fly(); f.lat = p.get(at).latitude; f.lng = p.get(at).longitude; f.said = said.contains(key(f)); flys.add(f); }
        return true;
    }

    private static void flyTick() {
        Location me = here();
        if (me == null || !matched) return;
        float[] d = new float[1];
        float say = Math.max(220f, Math.min(500f, (me.hasSpeed() ? me.getSpeed() : 8f) * 15f));   /* about 15 s before it */
        for (Fly f : flys) {
            Location.distanceBetween(me.getLatitude(), me.getLongitude(), f.lat, f.lng, d);
            float m = d[0];
            boolean nearer = m < f.last - 1f;
            if (f == ahead && (m < 35 || m > f.last + 60)) ahead = null;   /* on it, or past it */
            if (!f.said && nearer && f.last < Float.MAX_VALUE && m <= say && m > 45) {
                f.said = true; said.add(key(f)); ahead = f;
                RwbVoice.add("In " + RwbVoice.dist(Math.round(m)) + ", take the flyover.");
                RwbNav.toast("Take the flyover");
            }
            if (m < f.last) f.last = m;
        }
    }

    /** metres from a point to the nearest part of a line */
    private static double off(LatLng p, List<LatLng> line) {
        double kx = 111320.0 * Math.cos(Math.toRadians(p.latitude)), ky = 110540.0, best = Double.MAX_VALUE;
        for (int i = 1; i < line.size(); i++) {
            double ax = (line.get(i - 1).longitude - p.longitude) * kx, ay = (line.get(i - 1).latitude - p.latitude) * ky;
            double bx = (line.get(i).longitude - p.longitude) * kx, by = (line.get(i).latitude - p.latitude) * ky;
            double dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
            double t = len == 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
            double x = ax + t * dx, y = ay + t * dy, q = x * x + y * y;
            if (q < best) best = q;
        }
        return Math.sqrt(best);
    }

    private RouteWatch() { }
}
