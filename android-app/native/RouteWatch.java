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
 *     the team's event route, or while following a rider.
 *  2. Flyovers: the same answer marks India's flyovers on the route (FLYOVER_INFO_ON_POLYLINE, experimental, no extra
 *     charge). "Take the flyover" is said once, shortly before it, and only while the route being ridden really is the
 *     route the answer described; any change of route throws the marks away until they are checked again. No data = no alert.
 *
 *  3. Traffic (build 77, Bodhi 22 Dec 2026: "no alerts or traffic if red or orange while in navigation"): Google's own data
 *     for the route being ridden (RouteSegment.getTrafficData, live, free, no call): every slow or jammed stretch is drawn
 *     orange/red on the route on both maps and said once, about a minute before it. A jam ahead also makes the
 *     faster-route check come sooner (5 minutes instead of 10).
 *  4. A route the rider picked himself over the best one is kept, but not blindly: when traffic makes it at least 4 minutes
 *     worse than when he picked it, directions switch. Leaving a picked route: RwbNav.offRoute.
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
    interface Moved { void at(Location l); }
    static Moved moved;
    private static RoadSnappedLocationProvider road; private static RoadSnappedLocationProvider.LocationListener roadL;

    /** Only while a trip runs (RwbNav.startWatch / endWatch): a listener left behind keeps Google's GPS and its
        notification on for ever ("Unknown road", build 76). */
    static void listen(Context c) {
        app = c.getApplicationContext();
        if (roadL != null) return;
        try {
            road = NavigationApi.getRoadSnappedLocationProvider((Application) c.getApplicationContext());
            if (road == null) return;
            roadL = l -> { loc = l; locAt = System.currentTimeMillis(); Moved m = moved; if (m != null && l != null) main.post(() -> { if (moved != null) moved.at(l); }); };
            road.addLocationListener(roadL);
        } catch (Throwable t) { roadL = null; }
    }
    static void unlisten() {
        try { if (road != null && roadL != null) road.removeLocationListener(roadL); } catch (Throwable t) { android.util.Log.w("RwbCar", "road listener: " + t); }
        road = null; roadL = null; loc = null; locAt = 0;
    }

    static void reset() {
        trip = 0; askedAt = 0; asks = 0; misses = 0; matched = false; matchedAt = 0; known = new ArrayList<>(); flys.clear(); said.clear(); ahead = null;
        base = -1; baseFor = 0; jams.clear(); jamSaid.clear(); jamSig = ""; jamAt = 0; jamNear = false; draw();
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
        traffic(changed);
        ask(i);
    }

    private static void ask(NavInfo i) {
        if (busy || RwbNav.autoDrive || RwbNav.destRider != 0 || RwbNav.stopsLeft > 0 || asks >= MAX_ASKS || ctx() == null) return;
        long now = System.currentTimeMillis();
        if (now - RwbNav.tripAt < FIRST_MS) return;
        boolean live = !RwbNav.locked || RwbNav.picked;      /* may we switch routes? (a picked one: only when it got clearly worse) */
        boolean lost = !matched && now - askedAt > GAP_MS * (1 + 3 * misses);   /* new route: its flyovers aren't known yet */
        Integer left = i.getTimeToFinalDestinationSeconds();
        if (left == null || left < 240) return;
        long every = left > 5400 ? 2 * EVERY_MS : EVERY_MS;   /* long rides: every 20 minutes until the last hour and a half */
        if (jamNear) every /= 2;
        boolean due = live && now - askedAt > every;
        if (RwbNav.picked && baseFor != RwbNav.routedAt && now - RwbNav.routedAt > FIRST_MS) due = live;   /* what the pick cost at the start */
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
                if (!RwbNav.locked || RwbNav.picked) faster(list);
            });
        });
    }

    private static void faster(List<NavRoutes.Route> list) {
        NavInfo i = RwbNav.info;
        Integer left = i == null ? null : i.getTimeToFinalDestinationSeconds();
        if (left == null || left < (RwbNav.picked ? 240 : 480)) return;
        NavRoutes.Route best = null;
        for (NavRoutes.Route r : list) if (r.s > 0 && (best == null || r.s < best.s)) best = r;
        if (best == null) return;
        long saves = left - best.s;
        if (RwbNav.picked) {
            if (baseFor != RwbNav.routedAt) { baseFor = RwbNav.routedAt; base = Math.max(0, saves); return; }   /* he knew it was this much longer */
            if (saves - base < 240) return;
        } else if (saves < Math.max(150, left / 12)) return;
        final long min = Math.round(saves / 60.0);
        RwbNav.reroute(ok -> {
            if (!ok) return;
            matched = false; flys.clear(); ahead = null;
            RwbNav.toast("Faster route: saves about " + min + " min");
            RwbVoice.add("Traffic ahead. Switching to a faster route. It saves about " + min + " minutes.");
        });
    }

    private static long base = -1, baseFor = 0;   /* a picked route: how much longer it was when it was picked, for which start */

    /* ---------- traffic on the way ---------- */
    private static final class Jam { List<LatLng> line = new ArrayList<>(); boolean red; int len; double from; }
    private static final List<Jam> jams = new ArrayList<>();
    private static final List<LatLng> jamSaid = new ArrayList<>();   /* where a warning was given: never twice for the same jam */
    private static String jamSig = ""; private static long jamAt = 0; private static boolean jamNear = false;

    private static void traffic(boolean changed) {
        long now = System.currentTimeMillis();
        if (!changed && now - jamAt < 15000L) return;
        jamAt = now;
        List<Jam> found = new ArrayList<>();
        Location me = here();
        double start = 0, along = -1;   /* metres from the start of the line; along = where the rider is on it */
        StringBuilder sig = new StringBuilder();
        try {
            List<RouteSegment> segs = RwbNav.navigator.getRouteSegments();
            if (segs != null) for (RouteSegment s : segs) {
                List<LatLng> p = s.getLatLngs();
                if (p == null || p.size() < 2) continue;
                double[] cum = new double[p.size()];
                for (int i = 1; i < p.size(); i++) cum[i] = cum[i - 1] + dist(p.get(i - 1), p.get(i));
                if (along < 0 && me != null) { double a = alongLine(new LatLng(me.getLatitude(), me.getLongitude()), p, cum); if (a >= 0) along = start + a; }
                com.google.android.libraries.navigation.NavigationTrafficData t = s.getTrafficData();
                if (t != null && t.getStatus() == com.google.android.libraries.navigation.NavigationTrafficData.Status.OK && t.getRoadStretchRenderingDataList() != null)
                    for (com.google.android.libraries.navigation.NavigationRoadStretchRenderingData d : t.getRoadStretchRenderingDataList()) {
                        boolean red = d.getStyle() == com.google.android.libraries.navigation.NavigationRoadStretchRenderingData.Style.TRAFFIC_JAM;
                        if (!red && d.getStyle() != com.google.android.libraries.navigation.NavigationRoadStretchRenderingData.Style.SLOWER_TRAFFIC) continue;
                        Jam j = new Jam(); j.red = red; j.len = d.getLengthMeters(); j.from = start + d.getOffsetMeters();
                        j.line = cut(p, cum, d.getOffsetMeters(), d.getOffsetMeters() + d.getLengthMeters());
                        if (j.line.size() < 2) continue;
                        found.add(j);
                        LatLng a = j.line.get(0), b = j.line.get(j.line.size() - 1);
                        sig.append(red ? 'r' : 'o').append(Math.round(a.latitude * 2000)).append(',').append(Math.round(a.longitude * 2000)).append('>').append(Math.round(b.latitude * 2000)).append(',').append(Math.round(b.longitude * 2000)).append(';');
                    }
                start += cum[p.size() - 1];
            }
        } catch (Throwable t) { android.util.Log.w("RwbCar", "traffic: " + t); return; }
        if (!sig.toString().equals(jamSig)) { jamSig = sig.toString(); jams.clear(); jams.addAll(found); draw(); }
        warn(found, along, me);
    }

    /** One warning per jam, about a minute before it: "Heavy traffic in 800 metres, for about 1.5 kilometres." Stretches
        less than 250 m apart count as one; short slow bits (lights, a market) say nothing. */
    private static void warn(List<Jam> l, double along, Location me) {
        jamNear = false;
        if (along < 0 || me == null) return;
        float v = me.hasSpeed() ? me.getSpeed() : 8f;
        double reach = Math.max(500, Math.min(2000, v * 60));
        for (int i = 0; i < l.size(); i++) {
            Jam a = l.get(i);
            double from = a.from, to = a.from + a.len; int red = a.red ? a.len : 0;
            while (i + 1 < l.size() && l.get(i + 1).from - to < 250) { Jam b = l.get(++i); to = Math.max(to, b.from + b.len); if (b.red) red += b.len; }
            double ahead = from - along, len = to - from;
            boolean heavy = red >= 250;
            if (to < along || !(heavy || len >= 700)) continue;
            if (ahead < 15000 && heavy) jamNear = true;
            if (ahead < 80 || ahead > reach || System.currentTimeMillis() - RwbNav.tripAt < 15000L) continue;
            LatLng at = a.line.get(0); boolean told = false;
            for (LatLng p : jamSaid) if (dist(p, at) < 1200) { told = true; break; }
            if (told) continue;
            jamSaid.add(at);
            String what = heavy ? "Heavy traffic" : "Slow traffic", how = RwbVoice.dist((int) Math.round(len));
            RwbVoice.add(what + " in " + RwbVoice.dist((int) Math.round(ahead)) + ", for about " + how + ".");
            RwbNav.toast(what + " ahead, about " + how);
            return;
        }
    }

    private static double dist(LatLng a, LatLng b) {
        double kx = 111320.0 * Math.cos(Math.toRadians((a.latitude + b.latitude) / 2)), x = (a.longitude - b.longitude) * kx, y = (a.latitude - b.latitude) * 110540.0;
        return Math.sqrt(x * x + y * y);
    }
    /** metres along the line to the spot nearest to p, or -1 when p is more than 80 m off it */
    private static double alongLine(LatLng p, List<LatLng> line, double[] cum) {
        double kx = 111320.0 * Math.cos(Math.toRadians(p.latitude)), ky = 110540.0, best = 80.0 * 80.0, out = -1;
        for (int i = 1; i < line.size(); i++) {
            double ax = (line.get(i - 1).longitude - p.longitude) * kx, ay = (line.get(i - 1).latitude - p.latitude) * ky;
            double dx = (line.get(i).longitude - p.longitude) * kx - ax, dy = (line.get(i).latitude - p.latitude) * ky - ay, len = dx * dx + dy * dy;
            double t = len == 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)), x = ax + t * dx, y = ay + t * dy, q = x * x + y * y;
            if (q < best) { best = q; out = cum[i - 1] + t * (cum[i] - cum[i - 1]); }
        }
        return out;
    }
    /** the part of the line between two distances */
    private static List<LatLng> cut(List<LatLng> p, double[] cum, double from, double to) {
        List<LatLng> out = new ArrayList<>();
        for (int i = 1; i < p.size(); i++) {
            double a = cum[i - 1], b = cum[i];
            if (b <= from || a >= to || b <= a) continue;
            if (out.isEmpty()) out.add(mid(p.get(i - 1), p.get(i), Math.max(0, (from - a) / (b - a))));
            out.add(mid(p.get(i - 1), p.get(i), Math.min(1, (to - a) / (b - a))));
        }
        return out;
    }
    private static LatLng mid(LatLng a, LatLng b, double t) { return new LatLng(a.latitude + (b.latitude - a.latitude) * t, a.longitude + (b.longitude - a.longitude) * t); }

    /* the maps showing the trip (the bike screen, the phone): the slow stretches as orange / red lines on the route */
    private static final class Shown { com.google.android.gms.maps.GoogleMap map; float density; List<com.google.android.gms.maps.model.Polyline> lines = new ArrayList<>(); }
    private static final java.util.Map<Object, Shown> maps = new java.util.HashMap<>();
    static void show(Object who, com.google.android.gms.maps.GoogleMap m, float density) {
        hide(who);
        Shown s = new Shown(); s.map = m; s.density = density; maps.put(who, s);
        draw(s);
    }
    static void hide(Object who) { Shown s = maps.remove(who); if (s != null) clear(s); }
    private static void clear(Shown s) { for (com.google.android.gms.maps.model.Polyline p : s.lines) try { p.remove(); } catch (Throwable ignored) { } s.lines.clear(); }
    private static void draw() { for (Shown s : maps.values()) draw(s); }
    private static void draw(Shown s) {
        clear(s);
        for (Jam j : jams) try {
            s.lines.add(s.map.addPolyline(new com.google.android.gms.maps.model.PolylineOptions().addAll(j.line).width(5 * s.density).color(j.red ? 0xFFE53935 : 0xFFFB8C00).zIndex(3)));
        } catch (Throwable ignored) { }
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
