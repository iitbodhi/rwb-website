package in.roninwb.twa;

import android.app.Activity;
import android.content.Context;
import android.location.LocationManager;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The web app talks to the RWB Track service through this plugin (window.Capacitor "RwbTrack"). */
@CapacitorPlugin(name = "RwbTrack")
public class TrackPlugin extends Plugin {
    /* ---------- "Turn on location?" (the standard Android pop-up, like Google Maps) ---------- */
    private ActivityResultLauncher<IntentSenderRequest> locLauncher, updLauncher;
    private PluginCall locCall;
    /* ---------- Android permission pop-ups: location, "Allow all the time", notifications ---------- */
    private ActivityResultLauncher<String[]> manyLauncher;
    private ActivityResultLauncher<String> oneLauncher;
    private PluginCall permCall;

    @Override
    public void load() {
        try {
            locLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), res -> {
                PluginCall c = locCall; locCall = null;
                if (c == null) return;
                JSObject r = new JSObject(); r.put("on", res.getResultCode() == Activity.RESULT_OK || locationOn()); c.resolve(r);
            });
        } catch (Exception e) { locLauncher = null; }
        /* Talk was removed (Nov 2026): tidy away its old notification channels on phones that had them */
        try { if (Build.VERSION.SDK_INT >= 26) { android.app.NotificationManager nm = (android.app.NotificationManager) getContext().getSystemService(android.content.Context.NOTIFICATION_SERVICE);
            if (nm != null) { nm.deleteNotificationChannel("talk"); nm.deleteNotificationChannel("talk_play"); } } } catch (Exception ignored) { }
        try {
            manyLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), res -> permDone());
            oneLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.RequestPermission(), ok -> permDone());
        } catch (Exception e) { manyLauncher = null; oneLauncher = null; }
        try { updLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), res -> { }); }
        catch (Exception e) { updLauncher = null; }
        /* Share → RWB / geo: link while the app is open: tell the web app (it then calls navShared) */
        NavPlaces.onShared = () -> notifyListeners("navShared", new JSObject(), true);
        /* the bike screen and the phone in step (Dec 5 2026, Bodhi): directions started on the bike screen open on the
           phone too when the app is in front (the web app decides), and the "Back to directions" pill updates at once */
        RwbNav.web = () -> { try { notifyListeners("navState", navNowJs()); } catch (Exception ignored) { } };
    }

    private static JSObject navNowJs() {
        JSObject r = new JSObject(); r.put("on", RwbNav.active());
        if (RwbNav.active()) {
            r.put("name", RwbNav.destName); r.put("lat", RwbNav.destLat); r.put("lng", RwbNav.destLng);
            r.put("trip", RwbNav.tripAt); r.put("car", RwbNav.fromCar); r.put("shown", RwbNav.phone != null);
            r.put("bike", RwbNav.onBike());   /* the bike screen shows them: the phone stays free */
        }
        return r;
    }

    /* ---------- Ride to… (Android Auto Part 1): place search, the destination for the bike screen ---------- */
    private static JSObject js(org.json.JSONObject o) {
        try { return o == null ? new JSObject() : JSObject.fromJSONObject(o); } catch (Exception e) { return new JSObject(); }
    }
    private static double num(PluginCall call, String k) {
        Object v = call.getData().opt(k);
        if (v instanceof Number) return ((Number) v).doubleValue();
        try { return v == null ? Double.NaN : Double.parseDouble(String.valueOf(v)); } catch (Exception e) { return Double.NaN; }
    }

    /** { q, token, lat?, lng? } → { list: [{ placeId, name, addr, m }] }. Reject codes: key, limit, net, google:N. */
    @PluginMethod
    public void placeSearch(PluginCall call) {
        String q = call.getString("q", ""), token = call.getString("token");
        if (q == null || q.trim().length() < 2) { JSObject r = new JSObject(); r.put("list", new org.json.JSONArray()); call.resolve(r); return; }
        NavPlaces.search(getContext(), q.trim(), token, num(call, "lat"), num(call, "lng"), (list, err) -> {
            if (err != null) { call.reject(err, err.split(":")[0]); return; }
            JSObject r = new JSObject(); r.put("list", list); call.resolve(r);
        });
    }

    /** Google-Maps-style categories: { cat: fuel|food|cafe|hotel|service|hospital|atm|parking, token, lat, lng }
        → { list: [{ placeId, name, addr, lat, lng, m, type }] } nearest first. Reject codes: key, limit, net, here, google:N. */
    @PluginMethod
    public void placeNearby(PluginCall call) {
        final String cat = call.getString("cat", ""), token = call.getString("token");
        NavPlaces.Done<android.location.Location> go = (loc, e) -> {
            if (loc == null) { call.reject("No GPS", "here"); return; }
            NavPlaces.nearby(getContext(), cat, token, loc.getLatitude(), loc.getLongitude(), (list, err) -> {
                if (err != null) { call.reject(err, err.split(":")[0]); return; }
                JSObject r = new JSObject(); r.put("list", list); call.resolve(r);
            });
        };
        double la = num(call, "lat"), ln = num(call, "lng");
        if (!Double.isNaN(la) && !Double.isNaN(ln)) { android.location.Location l = new android.location.Location("rwb"); l.setLatitude(la); l.setLongitude(ln); go.done(l, null); }
        else NavRoutes.here(getContext(), go);   /* the app hasn't got a fix yet: the phone finds one */
    }

    /** Search pressed: { q, token, lat?, lng? } → { list: [{ placeId, name, addr, lat, lng, m, type }] } (Google's full search). */
    @PluginMethod
    public void placeText(PluginCall call) {
        String q = call.getString("q", "");
        if (q == null || q.trim().length() < 2) { JSObject r = new JSObject(); r.put("list", new org.json.JSONArray()); call.resolve(r); return; }
        NavPlaces.text(getContext(), q.trim(), call.getString("token"), num(call, "lat"), num(call, "lng"), (list, err) -> {
            if (err != null) { call.reject(err, err.split(":")[0]); return; }
            JSObject r = new JSObject(); r.put("list", list); call.resolve(r);
        });
    }

    /** { placeId, name, addr, token } → { name, addr, placeId, lat, lng } (one Place Details call, location only). */
    @PluginMethod
    public void placePick(PluginCall call) {
        String id = call.getString("placeId");
        if (id == null || id.isEmpty()) { call.reject("No place", "none"); return; }
        NavPlaces.pick(getContext(), id, call.getString("name", "Destination"), call.getString("addr"), call.getString("token"), (p, err) -> {
            if (p == null) { call.reject(err == null ? "none" : err, err == null ? "none" : err.split(":")[0]); return; }
            call.resolve(js(p.json()));
        });
    }

    /** { q, token, lat?, lng? } → the best match for a name (shared text without coordinates). */
    @PluginMethod
    public void placeFind(PluginCall call) {
        String q = call.getString("q", "");
        if (q == null || q.trim().isEmpty()) { call.reject("No place", "none"); return; }
        NavPlaces.find(getContext(), q.trim(), call.getString("token"), num(call, "lat"), num(call, "lng"), (p, err) -> {
            if (p == null) { call.reject(err == null ? "none" : err, err == null ? "none" : err.split(":")[0]); return; }
            call.resolve(js(p.json()));
        });
    }

    /** { name, addr, lat, lng, placeId } → waits 6 h for the bike screen (and goes into Recent). */
    @PluginMethod
    public void navSet(PluginCall call) {
        NavPlaces.Place p = new NavPlaces.Place();
        p.name = call.getString("name", "Destination"); p.addr = call.getString("addr"); p.id = call.getString("placeId");
        p.lat = num(call, "lat"); p.lng = num(call, "lng");
        if (!p.hasLL()) { call.reject("No location", "none"); return; }
        String rt = call.getString("routeToken");
        if (rt != null && !rt.isEmpty()) {   /* the route picked on the phone (Part 2) */
            p.rtToken = rt; p.rtAt = System.currentTimeMillis(); p.rtBest = Boolean.TRUE.equals(call.getBoolean("routeBest", false));
            p.rtText = call.getString("routeText"); p.rtVia = call.getString("routeVia"); p.rtPoly = call.getString("routePoly");
            p.rtLat = num(call, "routeLat"); p.rtLng = num(call, "routeLng");
            Integer rm = call.getInt("routeM"); p.rtM = rm == null ? 0 : rm;
            Double rs = call.getDouble("routeS"); p.rtS = rs == null ? 0 : Math.round(rs);
            if (p.rtVia != null && p.rtVia.isEmpty()) p.rtVia = null;
        }
        NavPlaces.setWaiting(getContext(), p);
        JSObject r = new JSObject(); r.put("ok", true); r.put("car", CarApi.used(getContext())); call.resolve(r);
    }

    /** "Start ride on phone": { name, lat, lng, placeId?, routeToken?, rider? } → Google's turn-by-turn in the app (NavActivity).
        rider = a Track rider id: directions follow that rider as they move. */
    @PluginMethod
    public void navPhone(PluginCall call) {
        double lat = num(call, "lat"), lng = num(call, "lng");
        if (Double.isNaN(lat) || Double.isNaN(lng)) { call.reject("No location", "none"); return; }
        double rd = num(call, "rider");
        final long rider = Double.isNaN(rd) ? 0 : (long) rd;
        final boolean both = Boolean.TRUE.equals(call.getBoolean("both", false));
        /* RWB is open on the bike screen: directions show there only, like Google Maps (Bodhi, 22 Dec 2026) */
        if (!both && RwbNav.onBike() && getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                org.json.JSONArray stops = null;
                try { com.getcapacitor.JSArray v = call.getArray("via"); if (v != null && v.length() > 0) stops = NavPlaces.cleanStops(new org.json.JSONArray(v.toString())); } catch (Exception ignored) { }
                if (CarService.MapScreen.startHere(call.getString("name", "Destination"), lat, lng, rider, call.getString("placeId"), call.getString("routeToken"), stops)) {
                    JSObject r = new JSObject(); r.put("bike", true); call.resolve(r);
                } else openPhone(call, lat, lng, rider, false);
            });
            return;
        }
        openPhone(call, lat, lng, rider, both);
    }
    private void openPhone(PluginCall call, double lat, double lng, long rider, boolean both) {
        Intent i = NavActivity.intent(getContext(), call.getString("name", "Destination"), lat, lng, call.getString("placeId"), call.getString("routeToken"),
            rider).putExtra("both", both);
        try { com.getcapacitor.JSArray via = call.getArray("via"); if (via != null && via.length() > 0) i.putExtra("via", via.toString()); } catch (Exception ignored) { }
        try { (getActivity() != null ? getActivity() : getContext()).startActivity(getActivity() != null ? i : i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (Exception e) { call.reject("Couldn't open directions", "fail"); return; }
        call.resolve();
    }

    /** → { on, name } while RWB's directions are running (to show "Back to directions" in the app). */
    @PluginMethod
    public void navNow(PluginCall call) {
        call.resolve(navNowJs());
    }

    /** { text } (a pasted map link / location) → { name, addr, lat, lng } or { q, name } or { none }. Short links followed. */
    @PluginMethod
    public void navParse(PluginCall call) {
        NavPlaces.parseText(call.getString("text", ""), (o, err) -> call.resolve(js(o)));
    }

    /** Group ride plan (Part 3): { name, addr, lat, lng, placeId, event, title, planAt } (the RWB event's destination)
        → waits 6 h for the bike screen like navSet. */
    @PluginMethod
    public void navPlan(PluginCall call) {
        NavPlaces.Place p = new NavPlaces.Place();
        p.name = call.getString("name", "Destination"); p.addr = call.getString("addr"); p.id = call.getString("placeId");
        if (p.id != null && p.id.isEmpty()) p.id = null;
        p.lat = num(call, "lat"); p.lng = num(call, "lng");
        if (!p.hasLL()) { call.reject("No location", "none"); return; }
        Integer ev = call.getInt("event"); p.event = ev == null ? 0 : ev;
        p.title = call.getString("title"); p.planAt = call.getString("planAt");
        try { com.getcapacitor.JSArray via = call.getArray("via"); if (via != null) p.stops = NavPlaces.cleanStops(new org.json.JSONArray(via.toString())); } catch (Exception ignored) { }
        if (p.stops != null) { p.rtVia = call.getString("routeVia"); p.rtPoly = call.getString("routePoly"); }
        NavPlaces.setWaiting(getContext(), p);
        JSObject r = new JSObject(); r.put("ok", true); r.put("car", CarApi.used(getContext())); call.resolve(r);
    }

    /** Pick a route (Part 2): { lat, lng, placeId?, olat?, olng? } (the place; where you are, else the phone finds out)
        → { routes: [{ token, s, m, via, poly, label, text }], olat, olng }. Reject codes: key, net, here (no GPS), none, google:N.
        The web app gets a server pass first (file 116, api.navRoutePass). */
    @PluginMethod
    public void navRoutes(PluginCall call) {
        final NavPlaces.Place to = new NavPlaces.Place();
        to.lat = num(call, "lat"); to.lng = num(call, "lng"); to.id = call.getString("placeId");
        if (to.id != null && to.id.isEmpty()) to.id = null;
        if (!to.hasLL() && to.id == null) { call.reject("No place", "none"); return; }
        double olat = num(call, "olat"), olng = num(call, "olng");
        NavPlaces.Done<android.location.Location> go = (loc, e) -> {
            if (loc == null) { call.reject("No GPS", "here"); return; }
            final double la = loc.getLatitude(), ln = loc.getLongitude();
            NavRoutes.compute(getContext(), la, ln, to, (list, err) -> {
                if (list == null || list.isEmpty()) { String e2 = err == null ? "none" : err; call.reject(e2, e2.split(":")[0]); return; }
                org.json.JSONArray a = new org.json.JSONArray();
                for (NavRoutes.Route r : list) a.put(r.json());
                JSObject r = new JSObject(); r.put("routes", a); r.put("olat", la); r.put("olng", ln); call.resolve(r);
            });
        };
        if (!Double.isNaN(olat) && !Double.isNaN(olng)) {
            android.location.Location l = new android.location.Location("rwb"); l.setLatitude(olat); l.setLongitude(olng);
            go.done(l, null);
        } else NavRoutes.here(getContext(), go);
    }

    /** → { dest (waiting, or null), recent: [...] } */
    @PluginMethod
    public void navGet(PluginCall call) {
        JSObject r = new JSObject();
        NavPlaces.Place w = NavPlaces.waiting(getContext());
        r.put("dest", w == null ? null : js(w.json()));
        r.put("recent", NavPlaces.recent(getContext()));
        r.put("car", CarApi.used(getContext()));
        call.resolve(r);
    }

    /** Home, Work and starred places for the bike screen: { list: [{ kind: home|work|star, name, addr, lat, lng, placeId }] }. */
    @PluginMethod
    public void navSaved(PluginCall call) {
        try { com.getcapacitor.JSArray a = call.getArray("list"); if (a != null) NavPlaces.setSaved(getContext(), new org.json.JSONArray(a.toString())); } catch (Exception ignored) { }
        JSObject r = new JSObject(); r.put("list", NavPlaces.saved(getContext())); call.resolve(r);
    }

    /** {} clears the waiting destination; { recent: i } removes one Recent place. */
    @PluginMethod
    public void navClear(PluginCall call) {
        Integer i = call.getInt("recent");
        if (i != null) NavPlaces.forget(getContext(), i); else NavPlaces.clearWaiting(getContext());
        call.resolve();
    }

    /** What was shared to RWB (once): { name, addr, lat, lng } or { q, name } or { none, text } or {} when nothing. */
    @PluginMethod
    public void navShared(PluginCall call) {
        if (!NavPlaces.hasShared()) { call.resolve(new JSObject()); return; }
        NavPlaces.readShared(getContext(), (o, err) -> call.resolve(js(o)));
    }

    /** Google Maps turn-by-turn on the phone (motorcycle mode). { lat, lng } or { q } */
    @PluginMethod
    public void mapsNav(PluginCall call) {
        double lat = num(call, "lat"), lng = num(call, "lng");
        String q = !Double.isNaN(lat) && !Double.isNaN(lng) ? lat + "," + lng : Uri.encode(call.getString("q", ""));
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=" + q + "&mode=l")).setPackage("com.google.android.apps.maps").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            try { getContext().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/dir/?api=1&travelmode=two-wheeler&destination=" + q)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
        }
        call.resolve();
    }

    /* ---------- Google's map on the phone's Track screen (Android Auto Part 4, PhoneMap.java) ---------- */
    private PhoneMap pm;
    /** { op: show | hide | rect | pins | move | cam | follow | style | opts, ... } (see PhoneMap). Events come back as
        "pmap" { ev: ready | tap | drag | cam | need, ... }. Reject code "key" (no Google key in this build) or "fail":
        the web app then uses its own map. */
    @PluginMethod
    public void pmap(PluginCall call) {
        final String op = call.getString("op", "");
        final org.json.JSONObject o = call.getData();
        getActivity().runOnUiThread(() -> {
            try {
                if (pm == null) {
                    if ("hide".equals(op)) { call.resolve(); return; }
                    if (!"show".equals(op)) { call.reject("Map not shown", "off"); return; }
                    if (NavPlaces.key(getContext()) == null) { call.reject("No Google key in this build", "key"); return; }
                    pm = new PhoneMap(getActivity(), getBridge().getWebView(), (ev, data) -> {
                        JSObject j = js(data); j.put("ev", ev); notifyListeners("pmap", j);
                    });
                    try { String c = getBridge().getConfig().getBackgroundColor(); if (c != null && !c.isEmpty()) pm.webBg = android.graphics.Color.parseColor(c); } catch (Throwable ignored) { }
                }
                switch (op) {
                    case "show": pm.show(o); break;
                    case "hide": pm.hide(); break;
                    case "rect": pm.rect(o); break;
                    case "pins": pm.pins(o); break;
                    case "move": pm.move(o); break;
                    case "cam": pm.cam(o); break;
                    case "follow": pm.follow(o); break;
                    case "style": pm.style(o); break;
                    case "opts": pm.opts(o); break;
                    default: call.reject("Unknown map step", "fail"); return;
                }
                call.resolve();
            } catch (Throwable t) {
                if ("show".equals(op) && pm != null) { try { pm.hide(); } catch (Throwable ignored) { } }
                call.reject("Map: " + t.getMessage(), "fail");
            }
        });
    }
    @Override protected void handleOnResume() { super.handleOnResume(); if (pm != null) pm.onResume(); }
    @Override protected void handleOnPause() { if (pm != null) pm.onPause(); super.handleOnPause(); }
    @Override protected void handleOnStart() { super.handleOnStart(); if (pm != null) pm.onStart(); }
    @Override protected void handleOnStop() { if (pm != null) pm.onStop(); super.handleOnStop(); }
    @Override protected void handleOnDestroy() { if (pm != null) pm.onDestroy(); pm = null; super.handleOnDestroy(); }

    /* ---------- where this app came from: "play" (Google Play Store) or "web" (roninwb.in) ---------- */
    private String channel() {
        int id = getContext().getResources().getIdentifier("rwb_channel", "string", getContext().getPackageName());
        return id == 0 ? "web" : getContext().getString(id);
    }

    /** { channel, build, version, installer } */
    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("channel", channel());
        try {
            android.content.pm.PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            r.put("build", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : (long) pi.versionCode);
            r.put("version", pi.versionName);
        } catch (Exception ignored) { }
        /* car: is the Android Auto screen in this build? (phone-only builds leave CarService out of the manifest) */
        boolean car;
        try { getContext().getPackageManager().getServiceInfo(new android.content.ComponentName(getContext(), CarService.class), 0); car = true; }
        catch (Exception e) { car = false; }
        r.put("car", car);
        try {
            String inst = Build.VERSION.SDK_INT >= 30 ? getContext().getPackageManager().getInstallSourceInfo(getContext().getPackageName()).getInstallingPackageName()
                : getContext().getPackageManager().getInstallerPackageName(getContext().getPackageName());
            r.put("installer", inst == null ? "" : inst);
        } catch (Exception ignored) { }
        call.resolve(r);
    }

    /** Play Store app: is a newer version on the Play Store? With { start: true }, Google's update screen opens. */
    @PluginMethod
    public void playUpdate(PluginCall call) {
        final boolean start = Boolean.TRUE.equals(call.getBoolean("start", false));
        try {
            AppUpdateManager m = AppUpdateManagerFactory.create(getContext());
            m.getAppUpdateInfo().addOnSuccessListener(info -> {
                JSObject r = new JSObject();
                int a = info.updateAvailability();
                boolean avail = a == UpdateAvailability.UPDATE_AVAILABLE || a == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS;
                r.put("available", avail); r.put("build", info.availableVersionCode());
                if (avail && start && updLauncher != null && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
                    try { m.startUpdateFlowForResult(info, updLauncher, AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build()); r.put("started", true); }
                    catch (Exception e) { r.put("error", e.getMessage()); }
                }
                call.resolve(r);
            }).addOnFailureListener(e -> { JSObject r = new JSObject(); r.put("available", false); r.put("error", e.getMessage()); call.resolve(r); });
        } catch (Throwable t) { JSObject r = new JSObject(); r.put("available", false); r.put("error", t.getMessage()); call.resolve(r); }
    }

    /** The RWB App's page on the Play Store (to update or rate). */
    @PluginMethod
    public void openStore(PluginCall call) {
        String pkg = getContext().getPackageName();
        try { getContext().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg)).setPackage("com.android.vending").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (Exception e) {
            try { getContext().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + pkg)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
        }
        call.resolve();
    }

    private boolean locationOn() {
        try {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 28) return lm.isLocationEnabled();
            return lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (Exception e) { return true; }
    }

    /** Location (GPS) switched on? If not, Android asks "Turn on location?" right here; resolves { on }. */
    @PluginMethod
    public void ensureLocation(PluginCall call) {
        LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 10000).build();
        LocationSettingsRequest settings = new LocationSettingsRequest.Builder().addLocationRequest(req).setAlwaysShow(true).build();
        try {
            LocationServices.getSettingsClient(getActivity()).checkLocationSettings(settings)
                .addOnSuccessListener(ok -> { JSObject r = new JSObject(); r.put("on", true); call.resolve(r); })
                .addOnFailureListener(e -> {
                    if (e instanceof ResolvableApiException && locLauncher != null) {
                        try {
                            if (locCall != null) { JSObject r0 = new JSObject(); r0.put("on", locationOn()); locCall.resolve(r0); }
                            locCall = call;
                            locLauncher.launch(new IntentSenderRequest.Builder(((ResolvableApiException) e).getResolution().getIntentSender()).build());
                            return;
                        } catch (Exception ignored) { locCall = null; }
                    }
                    fallback(call);
                });
        } catch (Exception e) { fallback(call); }
    }
    private void fallback(PluginCall call) {
        JSObject r = new JSObject();
        boolean on = locationOn(); r.put("on", on);
        if (!on) { try { getContext().startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); r.put("settings", true); } catch (Exception ignored) { } }
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        String url = call.getString("url"), anon = call.getString("anon"), key = call.getString("key");
        /* the end time in ms: a big whole number arrives as a Long, which getDouble() ignores (it returned null, so the
           service never started); read any number type, or a number sent as text */
        Long until = null;
        Object u = call.getData().opt("until");
        if (u instanceof Number) until = ((Number) u).longValue();
        else if (u instanceof String) { try { until = (long) Double.parseDouble((String) u); } catch (Exception ignored) { } }
        if (url == null || anon == null || key == null || until == null) { call.reject("Missing sharing details"); return; }
        try {
            TrackService.start(getContext(), url, anon, key, until.longValue());
            call.resolve(state());
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not start sharing");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        TrackService.stop(getContext());
        /* Stop sharing tapped in the app (Bodhi, 3 Dec 2026): directions on the phone/bike screen end too */
        if (Boolean.TRUE.equals(call.getBoolean("nav", false)) && RwbNav.active()) getActivity().runOnUiThread(() -> RwbNav.stop(getContext()));
        call.resolve(state());
    }

    @PluginMethod
    public void status(PluginCall call) { call.resolve(state()); }

    /** Legal notices (Dec 3 2026): Google's open-source licences screen, which the Navigation SDK's terms ask apps to show. */
    @PluginMethod
    public void licenses(PluginCall call) {
        try {
            com.google.android.gms.oss.licenses.OssLicensesMenuActivity.setActivityTitle("Open-source licences");
            getActivity().startActivity(new Intent(getContext(), com.google.android.gms.oss.licenses.OssLicensesMenuActivity.class));
            call.resolve();
        } catch (Throwable t) { call.reject("licenses"); }
    }

    /** Android Auto: Google's navigation terms (shown once, on the phone). Resolves { terms }. */
    @PluginMethod
    public void navTerms(PluginCall call) {
        getActivity().runOnUiThread(() -> RwbNav.askTerms(getActivity(), () -> {
            JSObject r = new JSObject(); r.put("terms", RwbNav.termsOk(getContext())); call.resolve(r);
        }));
    }

    /** Android Auto (RWB Track in the car): { url, anon, key, uid } saves the car key; { clear: true } forgets it and
        returns the old key (the app tells the server); {} just answers { has, uid }. */
    @PluginMethod
    public void car(PluginCall call) {
        JSObject r = new JSObject();
        if (Boolean.TRUE.equals(call.getBoolean("clear", false))) { String old = CarApi.clear(getContext()); r.put("old", old == null ? "" : old); }
        else {
            String url = call.getString("url"), anon = call.getString("anon"), key = call.getString("key"), uid = call.getString("uid");
            if (url != null && anon != null && key != null) CarApi.save(getContext(), url, anon, key, uid);
        }
        r.put("has", CarApi.signedIn(getContext()));
        r.put("used", CarApi.used(getContext()));        /* opened on an Android Auto screen at least once */
        r.put("terms", RwbNav.termsOk(getContext()));    /* Google's navigation terms accepted */
        r.put("uid", CarApi.uid(getContext()) == null ? "" : CarApi.uid(getContext()));
        call.resolve(r);
    }

    /** "Dark bike screen map after sunset" (build 82): { on } sets it; always answers what it is now. */
    @PluginMethod
    public void carNight(PluginCall call) {
        android.content.SharedPreferences p = getContext().getSharedPreferences("rwb_nav", 0);
        Boolean on = call.getBoolean("on");
        if (on != null) p.edit().putBoolean("sunset_dark", on).apply();
        JSObject r = new JSObject(); r.put("on", p.getBoolean("sunset_dark", false)); call.resolve(r);
    }

    /** Gallery (Nov 2026): while RWB Gallery photos are on screen, Android blocks screenshots and screen recording
        (and the photos show blank in the Recent apps view). Turned off again as soon as the rider leaves the gallery. */
    @PluginMethod
    public void secure(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
            JSObject r = new JSObject(); r.put("on", on); call.resolve(r);
        });
    }

    /** Events (Nov 2026): share the event card picture + text through Android's share menu (WhatsApp, Instagram, Facebook…).
        { data: base64 JPEG, name, text, title } */
    @PluginMethod
    public void shareImage(PluginCall call) {
        try {
            String data = call.getString("data", "");
            if (data == null || data.isEmpty()) { call.reject("No picture"); return; }
            byte[] bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT);
            java.io.File dir = new java.io.File(getContext().getCacheDir(), "share");
            if (!dir.exists()) dir.mkdirs();
            java.io.File[] old = dir.listFiles(); if (old != null) for (java.io.File f : old) f.delete();   /* only the latest card is kept */
            String name = call.getString("name", "rwb-event.jpg").replaceAll("[^A-Za-z0-9._-]", "-");
            java.io.File out = new java.io.File(dir, name);
            try (java.io.FileOutputStream fo = new java.io.FileOutputStream(out)) { fo.write(bytes); }
            Uri uri = ShareProvider.getUriForFile(getContext(), getContext().getPackageName() + ".rwbshare", out);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("image/jpeg");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            String text = call.getString("text", "");
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, call.getString("title", "Share"));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) { call.reject("Could not share: " + e.getMessage()); }
    }

    /** Ask Android to let RWB run in the background without battery restrictions. */
    @PluginMethod
    public void battery(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 23 && !ignoring() && "play".equals(channel())) {
                /* Play Store app: the app's settings page (Battery → Unrestricted), as Google Play asks */
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } else if (Build.VERSION.SDK_INT >= 23 && !ignoring()) {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            }
        } catch (Exception e) {
            try {
                Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception ignored) { }
        }
        call.resolve(state());
    }

    /** The app's settings page (Location → "Allow all the time", Battery → "Unrestricted"). */
    @PluginMethod
    public void settings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) { }
        call.resolve(state());
    }

    private boolean ignoring() {
        if (Build.VERSION.SDK_INT < 23) return true;
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    private JSObject state() {
        JSObject r = new JSObject();
        r.put("running", TrackService.running);
        r.put("battery", ignoring());
        r.put("version", 3);
        r.put("until", (Object) Long.valueOf(getContext().getSharedPreferences(TrackService.PREFS, 0).getLong("until", 0)));   /* sharing started from the car: the app picks it up */
        r.put("car", true);
        try {
            android.content.SharedPreferences st = getContext().getSharedPreferences(TrackService.STATS, 0);
            for (String k : new String[] { "started", "fix", "sent", "acc", "code", "stopped" }) r.put(k, (Object) Long.valueOf(st.getLong(k, 0)));
            for (String k : new String[] { "error", "provider", "lat", "lng", "why" }) r.put(k, st.getString(k, ""));
            r.put("bgLocation", Build.VERSION.SDK_INT < 29 || getContext().checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION") == android.content.pm.PackageManager.PERMISSION_GRANTED);
        } catch (Exception ignored) { }
        return r;
    }


    /* ---------- permissions ---------- */
    private boolean has(String p) { return getContext().checkSelfPermission(p) == android.content.pm.PackageManager.PERMISSION_GRANTED; }
    private JSObject perms() {
        JSObject r = new JSObject();
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("fine", has("android.permission.ACCESS_FINE_LOCATION"));
        r.put("coarse", has("android.permission.ACCESS_COARSE_LOCATION"));
        r.put("background", Build.VERSION.SDK_INT < 29 || has("android.permission.ACCESS_BACKGROUND_LOCATION"));
        boolean n = Build.VERSION.SDK_INT < 33 || has("android.permission.POST_NOTIFICATIONS");
        try { n = n && androidx.core.app.NotificationManagerCompat.from(getContext()).areNotificationsEnabled(); } catch (Throwable ignored) { }
        r.put("notifications", n);
        return r;
    }
    private void permDone() { PluginCall c = permCall; permCall = null; if (c != null) c.resolve(perms()); }
    private void ask(PluginCall call, String... want) {
        if (permCall != null) { permCall.resolve(perms()); permCall = null; }
        try {
            if (want.length == 1 && oneLauncher != null) { permCall = call; oneLauncher.launch(want[0]); return; }
            if (want.length > 1 && manyLauncher != null) { permCall = call; manyLauncher.launch(want); return; }
        } catch (Exception e) { permCall = null; }
        call.resolve(perms());
    }
    /** { sdk, fine, coarse, background, notifications } */
    @PluginMethod
    public void perms(PluginCall call) { call.resolve(perms()); }
    /** Android's location pop-up (precise / approximate, while using the app). */
    @PluginMethod
    public void askLocation(PluginCall call) {
        if (has("android.permission.ACCESS_FINE_LOCATION")) { call.resolve(perms()); return; }
        ask(call, "android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION");
    }
    /** "Allow all the time": Android 10 shows it in a pop-up; Android 11+ opens RWB's location page with that option. */
    @PluginMethod
    public void askBackground(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29 || has("android.permission.ACCESS_BACKGROUND_LOCATION") || !has("android.permission.ACCESS_FINE_LOCATION") && !has("android.permission.ACCESS_COARSE_LOCATION")) { call.resolve(perms()); return; }
        ask(call, "android.permission.ACCESS_BACKGROUND_LOCATION");
    }
    /** Android 13+: the "Allow RWB to send you notifications?" pop-up. */
    @PluginMethod
    public void askNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || has("android.permission.POST_NOTIFICATIONS")) { call.resolve(perms()); return; }
        ask(call, "android.permission.POST_NOTIFICATIONS");
    }

    /* ---------- Google sign-in with Android's own account sheet ("Sign in to RWB App"), no browser ---------- */
    /** { clientId: the Web client ID, nonce: SHA-256 of the app's random value } → { idToken } (reject code CANCELLED when closed) */
    @PluginMethod
    public void googleSignIn(PluginCall call) {
        String cid = call.getString("clientId"), nonce = call.getString("nonce");
        if (cid == null || cid.isEmpty()) { call.reject("Google sign-in isn't set up", "FAILED"); return; }
        try {
            com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption.Builder ob = new com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption.Builder(cid);
            if (nonce != null) ob.setNonce(nonce);
            androidx.credentials.GetCredentialRequest req = new androidx.credentials.GetCredentialRequest.Builder().addCredentialOption(ob.build()).build();
            androidx.credentials.CredentialManager.create(getContext()).getCredentialAsync(getActivity(), req, new android.os.CancellationSignal(),
                androidx.core.content.ContextCompat.getMainExecutor(getContext()),
                new androidx.credentials.CredentialManagerCallback<androidx.credentials.GetCredentialResponse, androidx.credentials.exceptions.GetCredentialException>() {
                    @Override public void onResult(androidx.credentials.GetCredentialResponse res) {
                        try {
                            androidx.credentials.Credential c = res.getCredential();
                            if (c instanceof androidx.credentials.CustomCredential && com.google.android.libraries.identity.googleid.GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                                com.google.android.libraries.identity.googleid.GoogleIdTokenCredential g = com.google.android.libraries.identity.googleid.GoogleIdTokenCredential.createFrom(((androidx.credentials.CustomCredential) c).getData());
                                JSObject o = new JSObject(); o.put("idToken", g.getIdToken()); o.put("email", g.getId());
                                call.resolve(o);
                            } else call.reject("Not a Google account", "FAILED");
                        } catch (Throwable t) { call.reject("Google sign-in: " + t.getMessage(), "FAILED"); }
                    }
                    @Override public void onError(androidx.credentials.exceptions.GetCredentialException e) {
                        boolean closed = e instanceof androidx.credentials.exceptions.GetCredentialCancellationException;
                        call.reject(e.getMessage() != null ? e.getMessage() : String.valueOf(e.getType()), closed ? "CANCELLED" : "FAILED");
                    }
                });
        } catch (Throwable t) { call.reject("Google sign-in: " + t.getMessage(), "FAILED"); }
    }

    /** The last 150 Track events (fixes, sends, errors, restarts), to copy and send for help. */
    @PluginMethod
    public void log(PluginCall call) { JSObject r = new JSObject(); r.put("log", TrackService.report(getContext())); call.resolve(r); }
}
