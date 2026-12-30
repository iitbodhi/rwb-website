package in.roninwb.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import com.google.android.gms.maps.CameraUpdate;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.GoogleMapOptions;
import com.google.android.gms.maps.MapView;
import com.google.android.gms.maps.MapsInitializer;
import com.google.android.gms.maps.UiSettings;
import com.google.android.gms.maps.model.BitmapDescriptorFactory;
import com.google.android.gms.maps.model.CameraPosition;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.LatLngBounds;
import com.google.android.gms.maps.model.MapStyleOptions;
import com.google.android.gms.maps.model.Marker;
import com.google.android.gms.maps.model.MarkerOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Android Auto Part 4 (Dec 2026): Google's map on the phone's Track screen.
 *
 * The map is a real Google MapView (it comes with the Navigation SDK; never add play-services-maps too) placed BEHIND
 * the app's WebView. While it shows, the WebView is see-through and the page leaves the Track map box empty, so the
 * map shows through that "hole"; everything else on the page (buttons on the map, the rider list, sheets) is still the
 * web app drawn on top. The page tells us where the box is (rect, in CSS px, page coordinates) and we keep the map
 * there as the page scrolls (WebView scroll listener: same frame, no lag from the bridge).
 *
 * Touches: the WebView is on top, so a finger that lands inside the map box (and not on one of the page's buttons
 * there, "holes") is handed to the map for the whole gesture. While a sheet or overlay is open ("block") everything
 * goes to the page.
 *
 * Pins: pictures drawn by the page (same look as the old map) arrive once per look as PNGs; we place them and glide
 * them like the page did (eased to the new spot and on along the road for up to 10 s). Rider data never comes here
 * from the server: the page sends what it already has (no new Supabase egress). Showing a map costs nothing at Google
 * (Navigation SDK bills only navigation destinations; map display on phones is free).
 *
 * Every call runs on the main thread. Any failure: the page falls back to its own (Leaflet) map.
 */
public class PhoneMap {
    interface Out { void send(String event, JSONObject data); }

    private final Activity act;
    private final WebView web;
    private final Out out;
    private final float d;
    private final Handler h = new Handler(Looper.getMainLooper());

    private FrameLayout holder;
    private MapView mv;
    private GoogleMap gm;
    private boolean resumed = true, destroyed = false;

    /* where the page's map box is, in CSS px (page coordinates unless fixed = full screen) */
    private double rx, ry, rw, rh;
    private boolean fixed, block = true;
    private final List<double[]> holes = new ArrayList<>();
    private int padB = 0;

    /* what the map should look like (kept for when the map is ready) */
    private String type = "map";
    private boolean dark = false, dot = false;
    private JSONObject pendingCam;   /* a camera move asked for before the map was ready */
    private String follow;
    private long panAt = 0;
    private LatLng panTo;            /* where following last moved the map to */

    static final class Pin {
        Marker m; String id, key, shown, title, group; double lat, lng, spd = -1, hdg = Double.NaN; long at; boolean mv, glide, tap = true;
        float z, ax = .5f, ay = .5f;
    }
    private final Map<String, Pin> pins = new HashMap<>();
    /* pin pictures by look; the page sends each look once while the map lives */
    private final Map<String, Bitmap> looks = new LinkedHashMap<String, Bitmap>(64, .75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, Bitmap> e) { return size() > 400; }
    };

    PhoneMap(Activity act, WebView web, Out out) {
        this.act = act; this.web = web; this.out = out;
        this.d = act.getResources().getDisplayMetrics().density;
    }

    boolean shown() { return mv != null; }

    /** Battery and heat (build 81): a map screen is drawn at 60 pictures a second at most. Phones with a 90/120 Hz screen
        drew the map twice as often for no visible gain. Google names drawing the map as the biggest power user. */
    static void calmScreen(Activity a, boolean on) {
        try {
            android.view.WindowManager.LayoutParams p = a.getWindow().getAttributes();
            p.preferredRefreshRate = on ? 60f : 0f;   /* 0 = the phone decides */
            a.getWindow().setAttributes(p);
        } catch (Throwable ignored) { }
    }

    /* ---------- show / hide ---------- */
    void show(JSONObject o) {
        int bg = color(o.optString("bg", ""), 0xFF0B0908);
        type = o.optString("style", "map"); dark = o.optBoolean("dark", false);
        if (mv == null) {
            try { MapsInitializer.initialize(act.getApplicationContext()); } catch (Throwable ignored) { }
            ViewGroup parent = (ViewGroup) web.getParent();
            holder = new FrameLayout(act);
            holder.setClickable(false); holder.setFocusable(false);
            parent.addView(holder, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            GoogleMapOptions go = new GoogleMapOptions().compassEnabled(false).mapToolbarEnabled(false).zoomControlsEnabled(false)
                .rotateGesturesEnabled(false).tiltGesturesEnabled(false)
                .camera(CameraPosition.fromLatLngZoom(new LatLng(o.optDouble("lat", 22.5726), o.optDouble("lng", 88.3639)), (float) o.optDouble("zoom", 11)));
            mv = new MapView(act, go);
            holder.addView(mv, new FrameLayout.LayoutParams(1, 1));
            mv.setVisibility(View.INVISIBLE);   /* until the page says where the box is */
            mv.onCreate((Bundle) null);
            mv.onStart();
            if (resumed) mv.onResume();
            mv.getMapAsync(this::ready);
            web.setOnScrollChangeListener((v, x, y, ox, oy) -> place());
            web.setOnTouchListener((v, ev) -> touch(ev));
        } else {
            /* the Track screen drew itself again: start clean (the page sends the pins again) */
            for (Pin p : pins.values()) if (p.m != null) try { p.m.remove(); } catch (Throwable ignored) { }
            pins.clear(); follow = null;
            looks.clear();
            restyle();
        }
        holder.setBackgroundColor(bg);
        web.setBackgroundColor(Color.TRANSPARENT);
        calmScreen(act, true);
        loop();
    }

    void hide() {
        h.removeCallbacksAndMessages(null);
        looping = false;
        if (mv == null) return;
        calmScreen(act, false);
        try { web.setOnTouchListener(null); web.setOnScrollChangeListener(null); } catch (Throwable ignored) { }
        try { web.setBackgroundColor(webBg); } catch (Throwable ignored) { }
        pins.clear(); looks.clear(); gm = null; follow = null; pendingCam = null;
        MapView m = mv; mv = null;
        try { if (resumed) m.onPause(); m.onStop(); m.onDestroy(); } catch (Throwable ignored) { }
        try { ((ViewGroup) holder.getParent()).removeView(holder); } catch (Throwable ignored) { }
        holder = null;
    }
    /** the WebView's own background before we made it see-through (Capacitor's backgroundColor) */
    int webBg = 0xFF0B0908;

    private void ready(GoogleMap m) {
        if (mv == null || destroyed) return;
        gm = m;
        UiSettings u = m.getUiSettings();
        u.setCompassEnabled(false); u.setMapToolbarEnabled(false); u.setZoomControlsEnabled(false); u.setMyLocationButtonEnabled(false);
        u.setRotateGesturesEnabled(false); u.setTiltGesturesEnabled(false); u.setIndoorLevelPickerEnabled(false);
        try { m.setBuildingsEnabled(false); m.setIndoorEnabled(false); } catch (Throwable ignored) { }
        restyle();
        applyDot();
        m.setPadding(0, 0, 0, padB);
        m.setOnMarkerClickListener(mk -> {
            Object k = mk.getTag();
            Pin p = k == null ? null : pins.get(String.valueOf(k));
            if (p != null && !p.tap) { if (p.title != null) mk.showInfoWindow(); return true; }
            JSONObject e = new JSONObject(); put(e, "k", String.valueOf(k)); out.send("tap", e);
            return true;
        });
        m.setOnCameraMoveStartedListener(why -> {
            if (why != GoogleMap.OnCameraMoveStartedListener.REASON_GESTURE) return;
            follow = null;
            out.send("drag", new JSONObject());
        });
        m.setOnCameraIdleListener(() -> {
            if (gm == null) return;
            CameraPosition c = gm.getCameraPosition();
            JSONObject e = new JSONObject(); put(e, "zoom", c.zoom); put(e, "lat", c.target.latitude); put(e, "lng", c.target.longitude);
            out.send("cam", e);
        });
        for (Pin p : pins.values()) draw(p);
        if (pendingCam != null) { JSONObject c = pendingCam; pendingCam = null; try { c.put("anim", false); } catch (Exception ignored) { } cam(c); }
        out.send("ready", new JSONObject());
    }

    /* ---------- style: Google map (dark at night), terrain, satellite ---------- */
    void style(JSONObject o) { type = o.optString("style", type); dark = o.optBoolean("dark", dark); restyle(); }
    private void restyle() {
        if (gm == null) return;
        gm.setMapType("satellite".equals(type) ? GoogleMap.MAP_TYPE_HYBRID : "terrain".equals(type) ? GoogleMap.MAP_TYPE_TERRAIN : GoogleMap.MAP_TYPE_NORMAL);
        try { gm.setMapStyle(dark && !"satellite".equals(type) ? new MapStyleOptions(NIGHT) : null); } catch (Throwable ignored) { }
    }

    /* your blue dot (Google's own, from the phone's location) */
    void opts(JSONObject o) { if (o.has("dot")) { dot = o.optBoolean("dot"); applyDot(); } }
    @SuppressLint("MissingPermission")   /* checked just below */
    private void applyDot() {
        if (gm == null) return;
        boolean ok = act.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || act.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        try { gm.setMyLocationEnabled(dot && ok); } catch (Throwable ignored) { }
    }

    /* ---------- where the page's box is ---------- */
    void rect(JSONObject o) {
        rx = o.optDouble("x", 0); ry = o.optDouble("y", 0); rw = o.optDouble("w", 0); rh = o.optDouble("h", 0);
        fixed = o.optBoolean("fixed", false); block = o.optBoolean("block", false);
        holes.clear();
        JSONArray a = o.optJSONArray("holes");
        if (a != null) for (int i = 0; i < a.length(); i++) {
            JSONArray q = a.optJSONArray(i);
            if (q != null && q.length() >= 4) holes.add(new double[] { q.optDouble(0), q.optDouble(1), q.optDouble(2), q.optDouble(3) });
        }
        int pb = Math.max(0, Math.round((float) o.optDouble("pb", 0) * d));
        if (pb != padB) { padB = pb; if (gm != null) gm.setPadding(0, 0, 0, padB); }
        if (mv == null) return;
        int w = Math.max(1, Math.round((float) rw * d)), hh = Math.max(1, Math.round((float) rh * d));
        ViewGroup.LayoutParams lp = mv.getLayoutParams();
        if (lp.width != w || lp.height != hh) { lp.width = w; lp.height = hh; mv.setLayoutParams(lp); }
        mv.setVisibility(rw > 0 && rh > 0 ? View.VISIBLE : View.INVISIBLE);
        place();
    }
    /** the box's top-left on screen, in the WebView's own pixels */
    private float boxLeft() { return (float) (rx * d) - (fixed ? 0 : web.getScrollX()); }
    private float boxTop() { return (float) (ry * d) - (fixed ? 0 : web.getScrollY()); }
    private void place() {
        if (mv == null || holder == null) return;
        mv.setTranslationX(web.getLeft() - holder.getLeft() + boxLeft());
        mv.setTranslationY(web.getTop() - holder.getTop() + boxTop());
    }

    /* ---------- touches: map box → the map, the page's own buttons and anything else → the page ---------- */
    private boolean routing = false;
    private boolean touch(MotionEvent ev) {
        int a = ev.getActionMasked();
        if (mv == null || gm == null || mv.getVisibility() != View.VISIBLE) { routing = false; return false; }
        float left = boxLeft(), top = boxTop();
        if (a == MotionEvent.ACTION_DOWN) {
            routing = false;
            if (!block) {
                float x = ev.getX() - left, y = ev.getY() - top;
                if (x >= 0 && y >= 0 && x < rw * d && y < rh * d) {
                    routing = true;
                    double cx = x / d, cy = y / d;
                    for (double[] q : holes) if (cx >= q[0] && cy >= q[1] && cx < q[0] + q[2] && cy < q[1] + q[3]) { routing = false; break; }
                }
            }
        }
        if (!routing) return false;
        MotionEvent e = MotionEvent.obtain(ev);
        e.offsetLocation(-left, -top);
        try { mv.dispatchTouchEvent(e); } catch (Throwable ignored) { }
        e.recycle();
        if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) routing = false;
        return true;
    }

    /* ---------- the camera ---------- */
    void cam(JSONObject o) {
        String kind = o.optString("kind", "set");
        boolean anim = o.optBoolean("anim", true);
        if (gm == null) { if (!"zin".equals(kind) && !"zout".equals(kind)) pendingCam = o; return; }
        CameraUpdate u;
        try {
            if ("zin".equals(kind)) u = CameraUpdateFactory.zoomIn();
            else if ("zout".equals(kind)) u = CameraUpdateFactory.zoomOut();
            else if ("fit".equals(kind)) {
                JSONArray pts = o.optJSONArray("pts");
                if (pts == null || pts.length() == 0) return;
                LatLngBounds.Builder b = LatLngBounds.builder();
                for (int i = 0; i < pts.length(); i++) { JSONArray p = pts.optJSONArray(i); if (p != null) b.include(new LatLng(p.optDouble(0), p.optDouble(1))); }
                final LatLngBounds bounds = b.build();
                final float max = (float) o.optDouble("max", 15);
                int pad = Math.round(56 * d);
                int w = Math.max(1, Math.round((float) rw * d)), hh = Math.max(1, Math.round((float) rh * d) - padB);
                pad = Math.min(pad, Math.min(w, hh) / 4);
                u = CameraUpdateFactory.newLatLngBounds(bounds, w, hh, pad);
                GoogleMap.CancelableCallback cap = new GoogleMap.CancelableCallback() {
                    @Override public void onFinish() { if (gm != null && gm.getCameraPosition().zoom > max) gm.moveCamera(CameraUpdateFactory.zoomTo(max)); }
                    @Override public void onCancel() { }
                };
                if (anim) gm.animateCamera(u, 600, cap); else { gm.moveCamera(u); cap.onFinish(); }
                return;
            } else {
                LatLng at = new LatLng(o.optDouble("lat"), o.optDouble("lng"));
                if (o.has("zoom") && !o.isNull("zoom")) u = CameraUpdateFactory.newLatLngZoom(at, (float) o.optDouble("zoom"));
                else u = CameraUpdateFactory.newLatLng(at);
            }
            if (anim) gm.animateCamera(u, "pan".equals(kind) ? 400 : 500, null); else gm.moveCamera(u);
        } catch (Throwable ignored) { }
    }
    void follow(JSONObject o) { String k = o.optString("k", ""); follow = k.isEmpty() ? null : k; panAt = 0; panTo = null; loop(); }

    /* ---------- pins ---------- */
    /** { group, list: [{ k, lat, lng, key, icon?, ax, ay, z, spd, hdg, at, mv, glide, tap, title }] }: the whole group;
        pins of that group not in the list go. */
    void pins(JSONObject o) {
        String group = o.optString("group", "r");
        JSONArray a = o.optJSONArray("list");
        Set<String> keep = new HashSet<>();
        JSONArray need = new JSONArray();
        if (a != null) for (int i = 0; i < a.length(); i++) {
            JSONObject q = a.optJSONObject(i); if (q == null) continue;
            String k = q.optString("k", ""); if (k.isEmpty()) continue;
            keep.add(k);
            String icon = q.optString("icon", "");
            String key = q.optString("key", k);
            if (!icon.isEmpty() && !looks.containsKey(key)) { Bitmap b = decode(icon); if (b != null) looks.put(key, b); }
            if (!looks.containsKey(key)) need.put(key);
            Pin p = pins.get(k);
            boolean isNew = p == null;
            if (isNew) { p = new Pin(); p.id = k; p.group = group; pins.put(k, p); }
            double lat = q.optDouble("lat"), lng = q.optDouble("lng");
            p.key = key; p.title = q.optString("title", null); p.tap = q.optBoolean("tap", true);
            p.z = (float) q.optDouble("z", 0); p.ax = (float) q.optDouble("ax", .5); p.ay = (float) q.optDouble("ay", .5);
            p.glide = q.optBoolean("glide", false);
            p.spd = q.optDouble("spd", -1); p.hdg = q.isNull("hdg") ? Double.NaN : q.optDouble("hdg", Double.NaN);
            p.at = q.optLong("at", System.currentTimeMillis()); p.mv = q.optBoolean("mv", false);
            boolean far = p.m != null && dist(p.m.getPosition().latitude, p.m.getPosition().longitude, lat, lng) > 3000;
            p.lat = lat; p.lng = lng;
            if (p.m != null && (!p.glide || far)) p.m.setPosition(new LatLng(lat, lng));
            draw(p);
        }
        for (Iterator<Map.Entry<String, Pin>> it = pins.entrySet().iterator(); it.hasNext(); ) {
            Map.Entry<String, Pin> e = it.next();
            if (group.equals(e.getValue().group) && !keep.contains(e.getKey())) { Pin p = e.getValue(); if (p.m != null) try { p.m.remove(); } catch (Throwable ignored) { } it.remove(); }
        }
        if (need.length() > 0) { JSONObject e = new JSONObject(); put(e, "keys", need); out.send("need", e); }   /* lost pictures: the page sends them again */
        loop();
    }
    /** your own pin follows your phone at once (no glide) */
    void move(JSONObject o) {
        Pin p = pins.get(o.optString("k", "")); if (p == null) return;
        p.lat = o.optDouble("lat"); p.lng = o.optDouble("lng"); p.glide = false;
        if (p.m != null) p.m.setPosition(new LatLng(p.lat, p.lng));
    }
    private void draw(Pin p) {
        if (gm == null) return;
        Bitmap b = looks.get(p.key);
        try {
            if (p.m == null) {
                if (b == null) return;
                MarkerOptions mo = new MarkerOptions().position(new LatLng(p.lat, p.lng)).icon(BitmapDescriptorFactory.fromBitmap(b)).anchor(p.ax, p.ay).zIndex(p.z);
                if (p.title != null) mo.title(p.title);
                p.m = gm.addMarker(mo);
                if (p.m != null) { p.m.setTag(p.id); p.shown = p.key; }
            } else {
                if (b != null && !p.key.equals(p.shown)) { p.m.setIcon(BitmapDescriptorFactory.fromBitmap(b)); p.shown = p.key; }
                p.m.setZIndex(p.z);
                if (p.title != null) p.m.setTitle(p.title);
            }
        } catch (Throwable ignored) { }
    }
    private static Bitmap decode(String dataUrl) {
        try {
            int c = dataUrl.indexOf(','); byte[] bytes = Base64.decode(c >= 0 ? dataUrl.substring(c + 1) : dataUrl, Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Throwable t) { return null; }
    }

    /* ---------- pins glide (about 12 steps a second, only while something moves and the screen shows) ---------- */
    private long last = 0;
    private boolean looping = false;
    private void loop() { if (looping || mv == null || !resumed) return; looping = true; last = 0; h.postDelayed(step, 80); }
    private final Runnable step = new Runnable() {
        @Override public void run() {
            looping = false;
            if (mv == null || gm == null || !resumed) { if (mv != null && resumed) { looping = true; h.postDelayed(this, 200); } return; }
            long ts = android.os.SystemClock.uptimeMillis(), now = System.currentTimeMillis();
            double k = 1 - Math.exp(-(last == 0 ? 50 : Math.min(ts - last, 400)) / 650.0);
            last = ts;
            boolean more = false;
            for (Pin p : pins.values()) {
                if (!p.glide || p.m == null) continue;
                double lat = p.lat, lng = p.lng, age = (now - p.at) / 1000.0;
                if (p.mv && p.spd >= 2 && !Double.isNaN(p.hdg) && age > 0) {
                    double s = Math.min(age, 10) * p.spd, hr = Math.toRadians(p.hdg);
                    lat += s * Math.cos(hr) / 111320; lng += s * Math.sin(hr) / (111320 * Math.cos(Math.toRadians(p.lat)));
                    if (age < 10) more = true;
                }
                LatLng c = p.m.getPosition();
                double dl = lat - c.latitude, dg = lng - c.longitude;
                if (Math.abs(dl) < 3e-7 && Math.abs(dg) < 3e-7) continue;
                more = true;
                p.m.setPosition(new LatLng(c.latitude + dl * k, c.longitude + dg * k));
            }
            if (follow != null) {
                Pin f = pins.get(follow);
                /* battery (build 81): only when the rider really moved. This used to pan once a second for ever, so the whole
                   map was drawn again and again for a rider standing still */
                if (f != null && f.m != null) {
                    LatLng at = f.m.getPosition();
                    if (panTo == null || dist(panTo.latitude, panTo.longitude, at.latitude, at.longitude) > 2) {
                        if (ts - panAt > 1000) {
                            panAt = ts; panTo = at;
                            try { gm.animateCamera(CameraUpdateFactory.newLatLng(at), 900, null); } catch (Throwable ignored) { }
                        } else more = true;   /* the rest of this move, a moment later */
                    }
                }
            }
            if (more) { looping = true; h.postDelayed(this, 80); }
        }
    };

    /* ---------- the app's lifecycle (Google's map needs every step) ---------- */
    void onResume() { resumed = true; if (mv != null) { try { mv.onResume(); } catch (Throwable ignored) { } loop(); } }
    void onPause() { resumed = false; if (mv != null) try { mv.onPause(); } catch (Throwable ignored) { } }
    void onStart() { if (mv != null) try { mv.onStart(); } catch (Throwable ignored) { } }
    void onStop() { if (mv != null) try { mv.onStop(); } catch (Throwable ignored) { } }
    void onLowMemory() { if (mv != null) try { mv.onLowMemory(); } catch (Throwable ignored) { } }
    void onDestroy() { destroyed = true; hide(); }

    /* ---------- small helpers ---------- */
    private static int color(String s, int dflt) { try { return s == null || s.isEmpty() ? dflt : Color.parseColor(s); } catch (Exception e) { return dflt; } }
    private static void put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (Exception ignored) { } }
    private static double dist(double a1, double o1, double a2, double o2) {
        double r = 6371000, dl = Math.toRadians(a2 - a1), dg = Math.toRadians(o2 - o1);
        double x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(Math.toRadians(a1)) * Math.cos(Math.toRadians(a2)) * Math.sin(dg / 2) * Math.sin(dg / 2);
        return 2 * r * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    }

    /* a calm night map (the app's dark theme): dark land, muted roads, readable labels */
    private static final String NIGHT = "["
        + "{\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#1d1b19\"}]},"
        + "{\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#a39b93\"}]},"
        + "{\"elementType\":\"labels.text.stroke\",\"stylers\":[{\"color\":\"#151312\"}]},"
        + "{\"featureType\":\"administrative\",\"elementType\":\"geometry.stroke\",\"stylers\":[{\"color\":\"#4a443f\"}]},"
        + "{\"featureType\":\"administrative.locality\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#d9cfc5\"}]},"
        + "{\"featureType\":\"poi\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#8f8780\"}]},"
        + "{\"featureType\":\"poi.park\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#1f2a1d\"}]},"
        + "{\"featureType\":\"poi.park\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#6b8f63\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#34302c\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"geometry.stroke\",\"stylers\":[{\"color\":\"#1a1816\"}]},"
        + "{\"featureType\":\"road\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#a39b93\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#6b4a30\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"geometry.stroke\",\"stylers\":[{\"color\":\"#2a1d14\"}]},"
        + "{\"featureType\":\"road.highway\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#e8c9a8\"}]},"
        + "{\"featureType\":\"transit\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#2a2623\"}]},"
        + "{\"featureType\":\"water\",\"elementType\":\"geometry\",\"stylers\":[{\"color\":\"#0e1a24\"}]},"
        + "{\"featureType\":\"water\",\"elementType\":\"labels.text.fill\",\"stylers\":[{\"color\":\"#4e6d84\"}]}"
        + "]";
}
