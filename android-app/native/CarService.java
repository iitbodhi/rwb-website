package in.roninwb.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.location.Location;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.SpannableString;
import android.text.Spanned;

import androidx.annotation.NonNull;
import androidx.car.app.CarAppService;
import androidx.car.app.CarContext;
import androidx.car.app.CarToast;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.constraints.ConstraintManager;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.CarColor;
import androidx.car.app.model.CarLocation;
import androidx.car.app.model.Distance;
import androidx.car.app.model.DistanceSpan;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.ListTemplate;
import androidx.car.app.model.MessageTemplate;
import androidx.car.app.model.Metadata;
import androidx.car.app.model.Pane;
import androidx.car.app.model.PaneTemplate;
import androidx.car.app.model.Place;
import androidx.car.app.model.PlaceListMapTemplate;
import androidx.car.app.model.PlaceMarker;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import androidx.car.app.validation.HostValidator;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

import com.google.android.gms.location.CurrentLocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * RWB Track on Android Auto (point-of-interest app, Car App Library templates; the map is drawn by Android Auto).
 *
 * Riders: the map with everyone sharing now (the same people the phone's Track screen shows; RWB FAM: their rider and
 * riders on the same event), nearest first, your event first, SOS on top in red. Tap a rider: status, distance,
 * Directions (Google Maps) and, for the team, Call. Members can Share / Stop sharing their own live location.
 *
 * Android Auto allows only 5 screens ("steps") per task and closes the app beyond that. Updating the same list (same
 * riders, new positions) is free; a list with different riders costs a step. So the list keeps its riders and updates
 * them in place; new riders come in when the rider taps ↻ (free), when coming back from a rider's screen (free), or
 * by themselves a couple of times (counted, see autoLeft).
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
        private boolean on = false, busy = false;
        private final Set<Long> sosSeen = new HashSet<>();
        private boolean sosFirst = true;

        RwbSession() { getLifecycle().addObserver(this); }

        @NonNull @Override
        public Screen onCreateScreen(@NonNull Intent intent) { return new RidersScreen(getCarContext()); }

        @Override public void onStart(@NonNull LifecycleOwner o) { on = true; h.removeCallbacks(tick); h.post(tick); }
        @Override public void onStop(@NonNull LifecycleOwner o) { on = false; h.removeCallbacks(tick); }

        private final Runnable tick = new Runnable() { @Override public void run() { if (on) load(); } };

        void load() {
            if (busy) return;
            if (!CarApi.signedIn(getCarContext())) { redraw(); h.removeCallbacks(tick); h.postDelayed(tick, 5000); return; }
            busy = true;
            refreshHere(getCarContext());
            CarApi.view(getCarContext(), v -> {
                busy = false;
                sosAlert(v);
                redraw();
                if (!on) return;
                boolean anyMoving = false; for (CarApi.Rider r : v.riders) if (r.moving()) { anyMoving = true; break; }
                h.removeCallbacks(tick);
                h.postDelayed(tick, v.error != null ? 20000 : anyMoving ? 10000 : 20000);
            });
        }

        /* a new SOS: a toast on the car screen (the phone's notification has the siren) */
        private void sosAlert(CarApi.View v) {
            if (v.error != null) return;
            for (CarApi.Rider s : v.sos) if (sosSeen.add(s.id) && !sosFirst)
                CarToast.makeText(getCarContext(), "SOS: " + s.name + " needs help", CarToast.LENGTH_LONG).show();
            sosFirst = false;
        }

        private void redraw() {
            try { Screen top = getCarContext().getCarService(androidx.car.app.ScreenManager.class).getTop(); top.invalidate(); } catch (Exception ignored) { }
        }
    }

    /* ---------- helpers ---------- */
    static Location here(Context c) {
        try {
            /* while sharing, the Track service has a fresh fix */
            android.content.SharedPreferences st = c.getSharedPreferences(TrackService.STATS, 0);
            long fix = st.getLong("fix", 0);
            if (TrackService.running && System.currentTimeMillis() - fix < 120000L) {
                Location l = new Location("rwb"); l.setLatitude(Double.parseDouble(st.getString("lat", "0"))); l.setLongitude(Double.parseDouble(st.getString("lng", "0")));
                return l;
            }
        } catch (Exception ignored) { }
        return lastKnown;
    }
    static volatile Location lastKnown;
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
    static Distance distance(float m) {
        if (m < 1000) return Distance.create(Math.max(10, Math.round(m / 10f) * 10), Distance.UNIT_METERS);
        return Distance.create(m < 10000 ? Math.round(m / 100f) / 10.0 : Math.round(m / 1000f), Distance.UNIT_KILOMETERS);
    }
    /** "   · text" with the distance drawn by Android Auto in front (the way the car shows distances) */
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
    static CarColor colour(CarApi.Rider r) {
        if (r.sos) return CarColor.RED;
        return r.moving() ? CarColor.GREEN : CarColor.YELLOW;
    }
    static final CarColor GREY = CarColor.createCustom(0xFF9E9E9E, 0xFF9E9E9E);
    static String clock(long ms) { return new SimpleDateFormat("h:mm a", Locale.US).format(new Date(ms)); }

    /* ---------- the map with the riders ---------- */
    static final class RidersScreen extends Screen implements DefaultLifecycleObserver {
        private List<Long> shown;          /* the riders on the list now (their order and names stay until an update) */
        private List<String> shownNames;
        private boolean freeUpdate = true; /* the next list may bring new riders without costing a step */
        private int autoLeft = 2;          /* list changes allowed by themselves (each costs a step) */
        private String lastType = "";
        private boolean toldNew = false;

        RidersScreen(CarContext c) { super(c); getLifecycle().addObserver(this); }

        @Override public void onResume(@NonNull LifecycleOwner o) { freeUpdate = true; refreshHere(getCarContext()); }   /* back from a rider's screen: changes are free */

        private int limit() {
            try {
                if (getCarContext().getCarAppApiLevel() >= 2)
                    return Math.max(1, getCarContext().getCarService(ConstraintManager.class).getContentLimit(ConstraintManager.CONTENT_LIMIT_TYPE_PLACE_LIST));
            } catch (Exception ignored) { }
            return 6;
        }

        /* order: SOS, your FAM rider, your event, then nearest */
        private List<CarApi.Rider> pick(CarApi.View v) {
            Location here = here(getCarContext());
            String myEvent = null;
            for (CarApi.Rider r : v.riders) if (r.me) myEvent = r.event;
            final String ev = myEvent;
            List<CarApi.Rider> all = new ArrayList<>(v.sos);
            List<CarApi.Rider> rest = new ArrayList<>();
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
            int n = limit();
            return all.size() > n ? new ArrayList<>(all.subList(0, n)) : all;
        }

        @NonNull @Override
        public Template onGetTemplate() {
            CarContext c = getCarContext();
            if (!CarApi.signedIn(c)) { lastType = "msg"; return signIn(); }
            CarApi.View v = CarApi.cache;
            if (v == null) {
                lastType = "map";
                return new PlaceListMapTemplate.Builder().setTitle("RWB Track").setHeaderAction(Action.APP_ICON).setLoading(true).build();
            }
            if (!"map".equals(lastType)) { lastType = "map"; freeUpdate = false; autoLeft = Math.max(0, autoLeft - 1); shown = null; }

            List<CarApi.Rider> fresh = pick(v);
            List<Long> ids = new ArrayList<>(); List<String> names = new ArrayList<>();
            for (CarApi.Rider r : fresh) { ids.add(r.id); names.add(r.name); }
            if (shown == null || freeUpdate || (!names.equals(shownNames) && autoLeft > 0)) {
                if (shown != null && !freeUpdate && !names.equals(shownNames)) autoLeft--;
                shown = ids; shownNames = names; freeUpdate = false; toldNew = false;
            } else if (!names.equals(shownNames) && !toldNew) {
                toldNew = true;
                CarToast.makeText(c, "Riders changed · tap ↻ to update", CarToast.LENGTH_SHORT).show();
            }

            Location here = here(c);
            ItemList.Builder list = new ItemList.Builder().setNoItemsMessage(v.fam ? "Your rider isn't sharing right now" : "Nobody is sharing right now");
            for (int i = 0; i < shown.size(); i++) {
                final long id = shown.get(i);
                CarApi.Rider r = v.find(id);
                String name = shownNames.get(i);
                Row.Builder row = new Row.Builder().setTitle(name);
                if (r == null) {   /* stopped sharing since the list was made */
                    row.addText("Stopped sharing");
                    CarApi.Rider old = lastPos(id);
                    if (old != null) row.setMetadata(new Metadata.Builder().setPlace(new Place.Builder(CarLocation.create(old.lat, old.lng))
                        .setMarker(new PlaceMarker.Builder().setColor(GREY).setLabel(initials(name)).build()).build()).build());
                } else {
                    remember(r);
                    row.addText(withDistance(metres(here, r), status(r, v.fam)));
                    String line2 = r.mine ? "Your rider" : r.event != null ? r.event : r.km > 0.05 ? String.format(Locale.US, "%.1f km this ride", r.km) : null;
                    if (line2 != null) row.addText(line2);
                    row.setMetadata(new Metadata.Builder().setPlace(new Place.Builder(CarLocation.create(r.lat, r.lng))
                        .setMarker(new PlaceMarker.Builder().setColor(colour(r)).setLabel(initials(name)).build()).build()).build());
                }
                row.setOnClickListener(() -> getScreenManager().push(new RiderScreen(getCarContext(), id, name)));
                list.addItem(row.build());
            }

            PlaceListMapTemplate.Builder t = new PlaceListMapTemplate.Builder()
                .setTitle(v.error != null && "net".equals(v.error) ? "RWB Track · no internet" : "RWB Track")
                .setHeaderAction(Action.APP_ICON)
                .setItemList(list.build())
                .setCurrentLocationEnabled(hasLocation(c));
            if (!v.fam) {
                boolean sharing = v.myUntil > System.currentTimeMillis() || TrackService.running;
                Action a = sharing
                    ? new Action.Builder().setTitle("Stop sharing").setOnClickListener(() -> getScreenManager().push(new StopScreen(getCarContext()))).build()
                    : new Action.Builder().setTitle("Share").setOnClickListener(() -> getScreenManager().push(new ShareScreen(getCarContext()))).build();
                t.setActionStrip(new ActionStrip.Builder().addAction(a).build());
            }
            if (c.getCarAppApiLevel() >= 5) t.setOnContentRefreshListener(() -> { freeUpdate = true; reload(); });
            return t.build();
        }

        void reload() {
            CarApi.view(getCarContext(), v -> invalidate());
        }

        private final java.util.Map<Long, CarApi.Rider> seen = new java.util.HashMap<>();
        private void remember(CarApi.Rider r) { seen.put(r.id, r); }
        private CarApi.Rider lastPos(long id) { return seen.get(id); }

        private Template signIn() {
            return new MessageTemplate.Builder("Open the RWB App on your phone and sign in. Then come back here.")
                .setTitle("RWB Track").setHeaderAction(Action.APP_ICON)
                .addAction(new Action.Builder().setTitle("Try again").setOnClickListener(this::invalidate).build())
                .build();
        }
    }

    /* ---------- one rider: status, distance, Directions, Call (team) ---------- */
    static final class RiderScreen extends Screen {
        private final long id; private final String name;
        private CarApi.Rider last;
        RiderScreen(CarContext c, long id, String name) { super(c); this.id = id; this.name = name; }

        @NonNull @Override
        public Template onGetTemplate() {
            CarApi.View v = CarApi.cache;
            CarApi.Rider r = v == null ? null : v.find(id);
            if (r != null) last = r;
            boolean fam = v != null && v.fam;
            Location here = here(getCarContext());
            Pane.Builder p = new Pane.Builder();
            p.addRow(new Row.Builder().setTitle("Now").addText(r == null ? "Stopped sharing" : status(r, fam)).build());
            CarApi.Rider at = r != null ? r : last;
            float m = at == null ? -1 : metres(here, at);
            p.addRow(new Row.Builder().setTitle("From you").addText(m < 0 ? "—" : withDistance(m, "away")).build());
            String ride = at == null ? "—" : at.sos ? "Asked for help at " + clock(at.sosAt)
                : (at.event != null ? at.event + (at.km > 0.05 ? " · " : "") : "") + (at.km > 0.05 ? String.format(Locale.US, "%.1f km this ride", at.km) : at.event == null ? "Riding" : "");
            p.addRow(new Row.Builder().setTitle(at != null && at.sos ? "SOS" : "Ride").addText(ride).build());
            if (at != null) {
                final double lat = at.lat, lng = at.lng;
                p.addAction(new Action.Builder().setTitle("Directions").setBackgroundColor(CarColor.PRIMARY).setOnClickListener(() -> {
                    try { getCarContext().startCarApp(new Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:" + lat + "," + lng))); }
                    catch (Exception e) { CarToast.makeText(getCarContext(), "Couldn't open directions", CarToast.LENGTH_SHORT).show(); }
                }).build());
                final String phone = at.phone;
                if (phone != null && !phone.isEmpty()) p.addAction(new Action.Builder().setTitle("Call").setOnClickListener(() -> {
                    try { getCarContext().startCarApp(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone))); }
                    catch (Exception e) { CarToast.makeText(getCarContext(), "Couldn't start the call", CarToast.LENGTH_SHORT).show(); }
                }).build());
            }
            return new PaneTemplate.Builder(p.build()).setTitle(name).setHeaderAction(Action.BACK).build();
        }
    }

    /* ---------- Share: for how long ---------- */
    static final class ShareScreen extends Screen {
        private boolean busy = false;
        ShareScreen(CarContext c) { super(c); }

        @NonNull @Override
        public Template onGetTemplate() {
            ListTemplate.Builder t = new ListTemplate.Builder().setTitle("Share live location").setHeaderAction(Action.BACK);
            if (busy) return t.setLoading(true).build();
            ItemList.Builder l = new ItemList.Builder();
            for (int hrs : new int[] { 2, 4, 8, 12 }) {
                final int hh = hrs;
                l.addItem(new Row.Builder().setTitle("For " + hrs + " hours").setOnClickListener(() -> start(hh)).build());
            }
            return t.setSingleList(l.build()).build();
        }

        @SuppressLint("MissingPermission")
        private void start(int hours) {
            final CarContext c = getCarContext();
            if (!hasLocation(c)) { CarToast.makeText(c, "Allow location for RWB on your phone first", CarToast.LENGTH_LONG).show(); return; }
            busy = true; invalidate();
            try {
                CurrentLocationRequest req = new CurrentLocationRequest.Builder().setPriority(Priority.PRIORITY_HIGH_ACCURACY)
                    .setMaxUpdateAgeMillis(30000L).setDurationMillis(20000L).build();
                LocationServices.getFusedLocationProviderClient(c).getCurrentLocation(req, null)
                    .addOnSuccessListener(l -> { if (l == null) fail("No GPS location yet. Try again in a moment"); else send(hours, l); })
                    .addOnFailureListener(e -> fail("No GPS location yet. Try again in a moment"));
            } catch (Throwable t) { fail("No GPS location yet. Try again in a moment"); }
        }

        private void send(int hours, Location l) {
            final CarContext c = getCarContext();
            JSONObject a = new JSONObject();
            try { a.put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("acc", l.hasAccuracy() ? Math.round(l.getAccuracy()) : JSONObject.NULL).put("hours", hours); } catch (Exception ignored) { }
            CarApi.call(c, "start", a, o -> {
                String key = o.optString("key", null); long until = o.optLong("until", 0);
                if (o.has("error") || key == null || until == 0) { fail("net".equals(o.optString("error")) ? "No internet. Try again" : "Couldn't start sharing. Try on your phone"); return; }
                try {
                    TrackService.start(c, CarApi.url(c), CarApi.anon(c), key, until);
                    CarToast.makeText(c, "Sharing your live location till " + clock(until), CarToast.LENGTH_LONG).show();
                } catch (Exception e) {   /* Android refused to start the service from the car: undo on the server */
                    CarApi.call(c, "stop", null, x -> { });
                    fail("Open the RWB App on your phone to share");
                    return;
                }
                CarApi.cache = null;
                getScreenManager().pop();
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
            return new MessageTemplate.Builder("Stop sharing your live location?")
                .setTitle("RWB Track").setHeaderAction(Action.BACK)
                .addAction(new Action.Builder().setTitle("Stop sharing").setBackgroundColor(CarColor.RED).setOnClickListener(this::stop).build())
                .addAction(new Action.Builder().setTitle("Keep sharing").setOnClickListener(() -> getScreenManager().pop()).build())
                .build();
        }

        private void stop() {
            final CarContext c = getCarContext();
            TrackService.stopFrom(c, "stopped from the car");
            CarApi.call(c, "stop", null, o -> { });
            CarToast.makeText(c, "Sharing stopped", CarToast.LENGTH_SHORT).show();
            CarApi.cache = null;
            getScreenManager().pop();
        }
    }
}
