package in.roninwb.twa;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;

import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.model.BitmapDescriptorFactory;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.Marker;
import com.google.android.gms.maps.model.MarkerOptions;
import com.google.android.libraries.navigation.NavigationView;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * "Start ride on phone" (Dec 2026): Google's turn-by-turn navigation inside the RWB app, for riders without an Android
 * Auto screen. Same Navigator as the car screen (RwbNav: motorcycle routing, voice, the server's monthly cap first,
 * file 114/117), Google's own navigation look (directions at the top, time/km left at the bottom, re-centre), and every
 * RWB rider sharing on Track as a pin on the map (the same track_car view as the car, every 10 s while this shows).
 * End (button or phone Back) stops the directions. If RWB can't navigate (cap reached, no key, Google refuses) the
 * trip opens in Google Maps instead, like the car screen.
 */
public class NavActivity extends AppCompatActivity {
    private NavigationView nav;
    private GoogleMap gmap;
    private final Map<Long, Marker> pins = new HashMap<>();
    private final Map<Long, String> pinLook = new HashMap<>();
    private final Handler h = new Handler(Looper.getMainLooper());
    private boolean shown = false, started = false;
    private float density = 1f;
    private Intent waiting;   /* a trip asked for before location permission was given */

    static Intent intent(Context c, String name, double lat, double lng, String placeId, String routeToken, long rider) {
        return new Intent(c, NavActivity.class)
            .putExtra("name", name == null || name.isEmpty() ? "Destination" : name).putExtra("lat", lat).putExtra("lng", lng)
            .putExtra("placeId", placeId).putExtra("routeToken", routeToken).putExtra("rider", rider)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        density = getResources().getDisplayMetrics().density;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout root = new FrameLayout(this);
        nav = new NavigationView(this);
        root.addView(nav, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        Button end = new Button(this);
        end.setText("End");
        end.setAllCaps(false);
        end.setTextColor(Color.WHITE);
        end.setTextSize(16);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFFE53935); bg.setCornerRadius(28 * density);
        end.setBackground(bg);
        end.setPadding(px(22), 0, px(22), 0);
        end.setMinHeight(px(48)); end.setMinimumHeight(px(48));
        end.setElevation(6 * density);
        end.setOnClickListener(v -> askEnd());
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(48), Gravity.BOTTOM | Gravity.END);
        lp.setMargins(0, 0, px(16), px(120));
        root.addView(end, lp);
        setContentView(root);
        nav.onCreate(b);
        nav.getMapAsync(m -> {
            gmap = m;
            pins.clear(); pinLook.clear();
            if (CarApi.cache != null) riders(CarApi.cache);
        });
        RwbNav.phone = () -> { if (started && !RwbNav.active()) finish(); };   /* arrived, or ended on the car screen */
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { askEnd(); }
        });
        if (b == null || !RwbNav.active()) begin(getIntent());
        else started = true;
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); begin(i); }

    private int px(int dp) { return Math.round(dp * density); }

    private void begin(Intent i) {
        if (i == null) return;
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            waiting = i;
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, 71);
            return;
        }
        final String name = i.getStringExtra("name"), placeId = i.getStringExtra("placeId"), token = i.getStringExtra("routeToken");
        final double lat = i.getDoubleExtra("lat", Double.NaN), lng = i.getDoubleExtra("lng", Double.NaN);
        final long rider = i.getLongExtra("rider", 0);
        if (Double.isNaN(lat) || Double.isNaN(lng)) { finish(); return; }
        /* already riding there (opened again from the app): just show it */
        if (RwbNav.active() && Math.abs(RwbNav.destLat - lat) < 0.0005 && Math.abs(RwbNav.destLng - lng) < 0.0005) { started = true; return; }
        CarApi.View v = CarApi.cache;
        if (v != null && !v.navOn) { maps(lat, lng, "Opening Google Maps"); return; }
        RwbNav.askTerms(this, () -> {
            if (!RwbNav.termsOk(this)) { maps(lat, lng, "Accept Google's terms to use RWB navigation. Opening Google Maps"); return; }
            Toast.makeText(this, "Finding a route to " + name + "…", Toast.LENGTH_SHORT).show();
            RwbNav.start(getApplicationContext(), name, lat, lng, rider, placeId == null || placeId.isEmpty() ? null : placeId,
                token == null || token.isEmpty() ? null : token, (ok, why) -> {
                if (ok) { started = true; return; }
                String msg = "month".equals(why) ? "RWB navigation is resting for this month: opening Google Maps"
                    : "rider".equals(why) ? "That's today's RWB navigation limit: opening Google Maps"
                    : "signin".equals(why) ? "Open RWB and sign in again: opening Google Maps"
                    : "net".equals(why) ? "No internet: opening Google Maps"
                    : why != null && why.startsWith("route") ? "No route found: opening Google Maps" : "Opening Google Maps";
                maps(lat, lng, msg);
            });
        });
    }

    @Override public void onRequestPermissionsResult(int code, @NonNull String[] perms, @NonNull int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code != 71) return;
        Intent i = waiting; waiting = null;
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) begin(i);
        else { Toast.makeText(this, "RWB needs your location to give directions", Toast.LENGTH_LONG).show(); finish(); }
    }

    private void maps(double lat, double lng, String msg) {
        if (msg != null) Toast.makeText(this, msg, Toast.LENGTH_LONG).show();
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=" + lat + "," + lng + "&mode=l")).setPackage("com.google.android.apps.maps"));
        } catch (Exception e) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/dir/?api=1&travelmode=two-wheeler&destination=" + lat + "," + lng))); } catch (Exception ignored) { }
        }
        finish();
    }

    private void askEnd() {
        if (!RwbNav.active()) { finish(); return; }
        new AlertDialog.Builder(this).setTitle("End directions?")
            .setMessage("Your live location sharing on Track keeps going.")
            .setPositiveButton("End", (d, w) -> { RwbNav.stop(getApplicationContext()); finish(); })
            .setNegativeButton("Keep riding", null).show();
    }

    /* ---------- RWB riders on the map, every 10 s while this shows ---------- */
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!shown) return;
            CarApi.view(getApplicationContext(), v -> {
                riders(v);
                RwbNav.follow(getApplicationContext(), v);
                if (!shown) return;
                boolean moving = false; for (CarApi.Rider r : v.riders) if (r.moving()) { moving = true; break; }
                h.removeCallbacks(tick);
                h.postDelayed(tick, v.error != null ? 20000 : moving ? 10000 : 20000);
            });
        }
    };

    private void riders(CarApi.View v) {
        if (gmap == null || v == null || v.error != null) return;
        Set<Long> keep = new HashSet<>();
        Set<Long> sosIds = new HashSet<>(); for (CarApi.Rider s : v.sos) sosIds.add(s.id);
        List<CarApi.Rider> all = new ArrayList<>(v.sos);
        for (CarApi.Rider r : v.riders) if (!r.me && !sosIds.contains(r.id)) all.add(r);
        for (CarApi.Rider r : all) {
            keep.add(r.id);
            int colour = r.sos ? 0xFFE53935 : r.mine ? 0xFF1E88E5 : r.moving() ? 0xFF2E9E4F : 0xFFF0A020;
            String text = CarService.initials(r.name), look = text + colour;
            LatLng at = new LatLng(r.lat, r.lng);
            Marker mk = pins.get(r.id);
            try {
                if (mk == null) {
                    mk = gmap.addMarker(new MarkerOptions().position(at).title(r.name).snippet(CarService.status(r, v.fam)).anchor(0.5f, 0.5f)
                        .icon(BitmapDescriptorFactory.fromBitmap(pin(text, colour))).zIndex(r.sos ? 3 : r.mine ? 2 : 1));
                    if (mk != null) { pins.put(r.id, mk); pinLook.put(r.id, look); }
                } else {
                    mk.setPosition(at);
                    mk.setSnippet(CarService.status(r, v.fam));
                    if (!look.equals(pinLook.get(r.id))) { mk.setIcon(BitmapDescriptorFactory.fromBitmap(pin(text, colour))); pinLook.put(r.id, look); }
                }
            } catch (Throwable ignored) { }
        }
        for (Iterator<Map.Entry<Long, Marker>> it = pins.entrySet().iterator(); it.hasNext(); ) {
            Map.Entry<Long, Marker> e = it.next();
            if (!keep.contains(e.getKey())) { try { e.getValue().remove(); } catch (Throwable ignored) { } it.remove(); pinLook.remove(e.getKey()); }
        }
    }

    private Bitmap pin(String text, int colour) {
        int s = Math.round(34 * density);
        Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xFFFFFFFF); cv.drawCircle(s / 2f, s / 2f, s / 2f, p);
        p.setColor(colour); cv.drawCircle(s / 2f, s / 2f, s / 2f - 2.5f * density, p);
        p.setColor(0xFFFFFFFF); p.setTextAlign(Paint.Align.CENTER); p.setFakeBoldText(true); p.setTextSize(13 * density);
        cv.drawText(text.toUpperCase(Locale.ROOT), s / 2f, s / 2f - (p.descent() + p.ascent()) / 2, p);
        return b;
    }

    /* ---------- Google's view needs every lifecycle step ---------- */
    @Override protected void onStart() { super.onStart(); nav.onStart(); }
    @Override protected void onResume() { super.onResume(); nav.onResume(); shown = true; h.removeCallbacks(tick); h.post(tick); }
    @Override protected void onPause() { shown = false; h.removeCallbacks(tick); nav.onPause(); super.onPause(); }
    @Override protected void onStop() { nav.onStop(); super.onStop(); }
    @Override protected void onDestroy() {
        if (RwbNav.phone != null) RwbNav.phone = null;
        h.removeCallbacksAndMessages(null);
        try { nav.onDestroy(); } catch (Throwable ignored) { }
        super.onDestroy();
    }
    @Override protected void onSaveInstanceState(@NonNull Bundle out) { super.onSaveInstanceState(out); nav.onSaveInstanceState(out); }
    @Override public void onConfigurationChanged(@NonNull Configuration c) { super.onConfigurationChanged(c); nav.onConfigurationChanged(c); }
    @Override public void onTrimMemory(int level) { super.onTrimMemory(level); nav.onTrimMemory(level); }
}
