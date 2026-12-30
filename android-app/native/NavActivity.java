package in.roninwb.twa;

import android.Manifest;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.app.Dialog;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.location.Location;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;

import com.google.android.gms.location.LocationServices;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.model.BitmapDescriptorFactory;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.LatLngBounds;
import com.google.android.gms.maps.model.Marker;
import com.google.android.gms.maps.model.MarkerOptions;
import com.google.android.libraries.navigation.NavigationView;

import org.json.JSONArray;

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
 * file 114/117), Google's own navigation look, and every RWB rider sharing on Track as a pin (track_car view every
 * 10 s while this shows).
 *
 * Dec 3 2026 (Bodhi): a button column on the right, above Google's report button: Minimize (picture-in-picture, a small
 * window in the corner like Google Maps; also on Home and Back, so riders can use RWB or any app while directions keep
 * going), See everyone (camera over all riders + the destination; Google's Re-centre goes back to the route), Riders
 * (list sorted SOS → nearest: show on map, Ride to them, Call the team), RWB team (Call, 112), SOS (hold 2 s, the same
 * alert as the app, file 119) and End (asks first, in RWB's own card). The window runs in its own task (manifest:
 * taskAffinity .nav, singleTask, supportsPictureInPicture) so the RWB app stays usable behind it. Closing the small
 * window keeps the directions going; the app shows "Back to directions".
 * If RWB can't navigate (cap reached, no key, Google refuses) the trip opens in Google Maps instead, like the car screen.
 * Dec 7 2026 (Bodhi): column = SOS, Riders (the lineup: tap = next rider nearest first with a name card, then everyone,
 * then you; hold = list), RWB team, My location, End. Minimize sits by the voice button. Google's Report and Re-centre
 * buttons are off (Report's sheet hid its ✕ behind the column; My location re-centres).
 */
@SuppressLint("NewApi")   /* picture-in-picture calls are behind canPip() (Android 8+) */
public class NavActivity extends AppCompatActivity {
    private NavigationView nav;
    private GoogleMap gmap;
    private final Map<Long, Marker> pins = new HashMap<>();
    private final Map<Long, String> pinLook = new HashMap<>();
    private final Handler h = new Handler(Looper.getMainLooper());
    private boolean shown = false, started = false, inPip = false, ended = false;
    private float density = 1f;
    private Intent waiting;   /* a trip asked for before location permission was given */

    private FrameLayout root, panelHost;
    private LinearLayout column;
    private TextView riderBadge;
    private Runnable panelRefresh;   /* redraws the open panel when riders update */

    static Intent intent(Context c, String name, double lat, double lng, String placeId, String routeToken, long rider) {
        return new Intent(c, NavActivity.class)
            .putExtra("name", name == null || name.isEmpty() ? "Destination" : name).putExtra("lat", lat).putExtra("lng", lng)
            .putExtra("placeId", placeId).putExtra("routeToken", routeToken).putExtra("rider", rider)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    /* One screen at a time (Bodhi, 22 Dec 2026): when RWB opens on the bike screen this one closes; the trip carries on
       there. "Show on this phone too" (extra both) and Google's notification open it on purpose. */
    private static NavActivity me;
    static void toBike() {
        NavActivity a = me; if (a == null || a.isFinishing()) return;
        if (!a.started || !RwbNav.active()) return;   /* still finding a route: closes when it's found (go) */
        a.leave();
    }
    private void leave() {
        ended = true; RwbNav.fromCar = true;   /* comes back to the phone when the bike screen goes */
        Toast.makeText(getApplicationContext(), "Directions are on your bike screen", Toast.LENGTH_LONG).show();
        finish();
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        me = this;
        androidx.activity.EdgeToEdge.enable(this);   /* same full-screen look on every Android version; after super.onCreate (see MainActivity) */
        density = getResources().getDisplayMetrics().density;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        PhoneMap.calmScreen(this, true);   /* 60 pictures a second at most: less heat on 120 Hz phones */
        RwbNav.setNote(this);   /* before Google's view exists: its notification opens this screen */
        root = new FrameLayout(this);
        nav = new NavigationView(this);
        RwbNav.forceNight(nav, night());   /* follows the phone's dark mode, like the rest of this screen */
        root.addView(nav, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        buildColumn();
        panelHost = new FrameLayout(this);
        panelHost.setVisibility(View.GONE);
        root.addView(panelHost, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        nav.onCreate(b);
        slimHeader();
        navOpt("setReportIncidentButtonEnabled", false);   /* Bodhi, 7 Dec 2026: its sheet's ✕ hid behind the RWB buttons */
        navOpt("setRecenterButtonEnabled", false);         /* our My location does it (two re-centre buttons looked untidy) */
        alertsOn(true);
        RwbVoice.warm(getApplicationContext());
        nav.getMapAsync(m -> {
            gmap = m;
            try { m.setTrafficEnabled(true); } catch (Throwable ignored) { }   /* live traffic colours on every road (was only on the bike screen) */
            RouteWatch.show(this, m, density);
            pins.clear(); pinLook.clear();
            m.setOnMarkerClickListener(mk -> {   /* tap a rider on the map = up close on them (Bodhi, 20 Dec 2026) */
                for (Map.Entry<Long, Marker> e : pins.entrySet()) if (e.getValue().equals(mk)) { pinTapped(e.getKey()); return true; }
                mk.showInfoWindow(); return true;
            });
            if (CarApi.cache != null) riders(CarApi.cache);
        });
        RwbNav.phone = () -> { if (started && !RwbNav.active()) { ended = true; finish(); } };   /* arrived, or ended on the car screen */
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (panelHost.getVisibility() == View.VISIBLE) { closePanel(); return; }
                if (RwbNav.active()) minimize(); else finish();
            }
        });
        CarApi.team(getApplicationContext(), l -> { });   /* ready for the Team panel */
        if (b == null || !RwbNav.active()) begin(getIntent());
        else started = true;
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); begin(i); }

    private int px(float dp) { return Math.round(dp * density); }
    private boolean night() { return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }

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
        JSONArray via0 = null;   /* the RWB team's route for an event ride (file 121) */
        try { String vs = i.getStringExtra("via"); if (vs != null && !vs.isEmpty()) via0 = NavPlaces.cleanStops(new JSONArray(vs)); } catch (Exception ignored) { }
        final JSONArray via = via0;
        if (Double.isNaN(lat) || Double.isNaN(lng)) { if (RwbNav.active()) { started = true; pipReady(); return; } finish(); return; }
        /* already riding there (opened again from the app, "Back to directions"): just show it */
        if (RwbNav.active() && Math.abs(RwbNav.destLat - lat) < 0.0005 && Math.abs(RwbNav.destLng - lng) < 0.0005) { started = true; pipReady(); return; }
        go(name, lat, lng, placeId, token, rider, via);
    }

    private void go(String name, double lat, double lng, String placeId, String token, long rider, JSONArray via) {
        CarApi.View v = CarApi.cache;
        if (v != null && !v.navOn) { maps(lat, lng, "Opening Google Maps"); return; }
        RwbNav.askTerms(this, () -> {
            if (!RwbNav.termsOk(this)) { maps(lat, lng, "Accept Google's terms to use RWB navigation. Opening Google Maps"); return; }
            Toast.makeText(this, "Finding a route to " + name + "…", Toast.LENGTH_SHORT).show();
            RwbNav.start(getApplicationContext(), name, lat, lng, rider, placeId == null || placeId.isEmpty() ? null : placeId,
                token == null || token.isEmpty() ? null : token, via, (ok, why) -> {
                if (ok && RwbNav.onBike() && !getIntent().getBooleanExtra("both", false)) { started = true; leave(); return; }
                if (ok) { started = true; pipReady(); h.postDelayed(this::myView, 900); return; }   /* open on the turn-by-turn view, never the overview */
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
        ended = true;
        finish();
    }

    /* End (Bodhi, 3 Dec 2026): ending the ride on the phone switches off EVERYTHING: directions here and on the bike
       screen, and live location sharing on Track (the phone's sharing service, the server, the car's Share button) */
    private void askEnd() {
        boolean sharing = TrackService.running || (CarApi.cache != null && CarApi.cache.myUntil > System.currentTimeMillis());
        if (!RwbNav.active() && !sharing) { ended = true; finish(); return; }
        confirm("End ride?", sharing ? "Directions stop and your live location stops sharing on Track, on the phone and the bike screen."
                : "Directions stop on the phone and the bike screen.", "End ride", "Keep riding", true, () -> {
            ended = true; endAll(getApplicationContext()); finish();
        });
    }
    static void endAll(Context c) {
        RwbNav.stop(c);
        boolean svc = TrackService.running || c.getSharedPreferences(TrackService.PREFS, 0).getString("key", null) != null;
        if (svc) TrackService.stopFrom(c, "ended the ride with directions on the phone");
        CarApi.call(c, "stop", null, o -> { });   /* the server, also when the share was started on the bike screen */
        if (CarApi.cache != null) CarApi.cache.myUntil = 0;
        Toast.makeText(c, "Ride ended. Sharing stopped.", Toast.LENGTH_SHORT).show();
    }

    /* My location (Bodhi, 3 Dec 2026): one tap back to your own turn-by-turn view (after See everyone, a rider, or dragging the map) */
    @SuppressLint("MissingPermission")
    private void myView() {
        closePanel();
        hideChip();
        if (gmap == null) return;
        try { gmap.followMyLocation(GoogleMap.CameraPerspective.TILTED); } catch (Throwable ignored) { }
    }

    /* ---------- the button column (right side, above Google's report button) ---------- */
    private void buildColumn() {
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.END);
        int hDp = Math.round(getResources().getDisplayMetrics().heightPixels / density);
        float size = hDp < 700 ? 44 : 50, gap = hDp < 700 ? 8 : 10;
        column.addView(round(0, "SOS", size, true, v -> showSos()), lpGap(size, gap + 4));   /* order (Bodhi, 3 Dec 2026): SOS on top, My location just above End */
        /* Riders = the lineup (Bodhi, 7 Dec 2026): each tap jumps to the next rider, nearest first, then everyone, then
           back to you; hold for the full list (Call / Ride to). "See everyone" and Minimize left the column (fewer buttons). */
        /* Bodhi, 8 Dec 2026: tap = the riders list over the bottom of the map (map stays live above it, tap a name = jump
           to them); hold = the lineup (next rider, then everyone, then you) */
        FrameLayout riders = round(R.drawable.rwb_car_riders, "Riders list. Hold to jump to the next rider", size, false, v -> showRiders());
        riders.getChildAt(0).setOnLongClickListener(v -> { nextRider(); return true; });
        riderBadge = new TextView(this);
        riderBadge.setTextColor(Color.WHITE); riderBadge.setTextSize(11); riderBadge.setTypeface(Typeface.DEFAULT_BOLD); riderBadge.setGravity(Gravity.CENTER);
        GradientDrawable bb = new GradientDrawable(); bb.setColor(0xFFF0712F); bb.setCornerRadius(px(10)); bb.setStroke(px(2), Color.WHITE);
        riderBadge.setBackground(bb); riderBadge.setMinWidth(px(20)); riderBadge.setPadding(px(5), 0, px(5), 0); riderBadge.setVisibility(View.GONE);
        riderBadge.setElevation(px(10));   /* above the round button (its elevation is 5): the count was drawn behind it (Bodhi, 3 Dec 2026) */
        riders.addView(riderBadge, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(20), Gravity.TOP | Gravity.END));
        column.addView(riders, lpGap(size, gap));
        column.addView(round(R.drawable.rwb_car_call, "RWB team", size, false, v -> showTeam()), lpGap(size, gap));
        column.addView(round(R.drawable.rwb_car_center, "My location", size, false, v -> myView()), lpGap(size, gap + 4));
        TextView end = new TextView(this);
        end.setText("End"); end.setTextColor(Color.WHITE); end.setTextSize(15); end.setTypeface(Typeface.DEFAULT_BOLD); end.setGravity(Gravity.CENTER);
        GradientDrawable eb = new GradientDrawable(); eb.setColor(0xFFDC2626); eb.setCornerRadius(px(24));
        end.setBackground(eb); end.setElevation(px(6)); end.setPadding(px(20), 0, px(20), 0);
        end.setContentDescription("End directions"); end.setOnClickListener(v -> askEnd());
        column.addView(end, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(46)));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        lp.setMargins(0, 0, px(12), px(hDp < 700 ? 92 : 104));   /* just above the time/km card: Google's Report button is off (its sheet's ✕ hid behind this column) */
        root.addView(column, lp);
        /* Voice on/off (Bodhi, 3 Dec 2026): bottom-left, above Google's speedometer, like Google Maps' sound button */
        voiceBtn = round(RwbVoice.on(this) ? R.drawable.rwb_nav_voice_on : R.drawable.rwb_nav_voice_off, "Voice directions", size, false, v -> toggleVoice());
        FrameLayout.LayoutParams vl = new FrameLayout.LayoutParams(px(size + 6), px(size + 6), Gravity.BOTTOM | Gravity.START);
        vl.setMargins(px(10), 0, 0, px(hDp < 700 ? 236 : 272));
        root.addView(voiceBtn, vl);
        /* Minimize sits beside the voice button (bottom left), out of the way of the ride buttons */
        pipBtn = round(R.drawable.rwb_nav_pip, "Minimize directions", size, false, v -> minimize());
        FrameLayout.LayoutParams pl = new FrameLayout.LayoutParams(px(size + 6), px(size + 6), Gravity.BOTTOM | Gravity.START);
        pl.setMargins(px(10 + size + 14), 0, 0, px(hDp < 700 ? 236 : 272));
        root.addView(pipBtn, pl);
        buildChip();
    }
    private FrameLayout pipBtn;

    /* ---------- the lineup: one rider at a time (Bodhi, 7 Dec 2026) ----------
       Tap Riders: the camera shows you and the nearest rider, and a card names them (distance, moving/stopped, their
       event) with Call and Ride to. Tap again: the next nearest, … then everyone on one screen, then back to your
       turn-by-turn view. The view goes back by itself 15 s after the last tap, like Google Maps after you look around. */
    private long lineId = 0; private boolean lineAll = false;
    private LinearLayout chip; private LinearLayout chipBtns; private ImageView chipFace; private TextView chipTitle, chipSub, chipNo;
    private final Runnable chipBack = () -> { if (chip != null && chip.getVisibility() == View.VISIBLE && !inPip) myView(); };
    private List<CarApi.Rider> lineup() {
        List<CarApi.Rider> l = new ArrayList<>();
        CarApi.View v = CarApi.cache; if (v == null) return l;
        for (CarApi.Rider r : CarService.ordered(v, CarService.here(this))) if (!r.me) l.add(r);
        return l;
    }
    private void nextRider() {
        closePanel();
        List<CarApi.Rider> l = lineup();
        if (l.isEmpty()) { Toast.makeText(this, CarApi.cache != null && CarApi.cache.fam ? "Your rider isn't sharing right now" : "Nobody else is sharing on Track right now", Toast.LENGTH_SHORT).show(); return; }
        int at = -1;
        if (lineAll) at = l.size();
        else if (lineId != 0) for (int k = 0; k < l.size(); k++) if (l.get(k).id == lineId) { at = k; break; }
        int next = at + 1;
        if (next == l.size() && l.size() < 2) next++;   /* one rider: "everyone" would show the same */
        if (next > l.size()) { myView(); return; }
        if (next == l.size()) { lineAll = true; lineId = 0; seeAll(); fillChip(null, l); }
        else { lineAll = false; CarApi.Rider r = l.get(next); lineId = r.id; frameRider(r); fillChip(r, l); }
        h.removeCallbacks(chipBack); h.postDelayed(chipBack, 15000);
    }
    /** you and the rider on one screen (close by: the rider up close) */
    private void frameRider(CarApi.Rider r) {
        if (gmap == null) return;
        Location me = CarService.here(this);
        float m = CarService.metres(me, r);
        try {
            if (me == null || (m >= 0 && m < 300)) gmap.animateCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(r.lat, r.lng), 16), 600, null);
            else {
                LatLngBounds b = LatLngBounds.builder().include(new LatLng(r.lat, r.lng)).include(new LatLng(me.getLatitude(), me.getLongitude())).build();
                gmap.animateCamera(CameraUpdateFactory.newLatLngBounds(b, px(livePanel ? 48 : 90)), 600, null);
            }
        } catch (Throwable ignored) { }
        Marker mk = pins.get(r.id); if (mk != null) { try { mk.showInfoWindow(); } catch (Throwable ignored) { } }
    }
    private void buildChip() {
        chip = new LinearLayout(this);
        chip.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable cb = new GradientDrawable(); cb.setColor(bg()); cb.setCornerRadius(px(20));
        chip.setBackground(cb); chip.setElevation(px(10)); chip.setPadding(px(14), px(12), px(10), px(12)); chip.setClickable(true);
        LinearLayout top = new LinearLayout(this); top.setGravity(Gravity.CENTER_VERTICAL);
        chipFace = new ImageView(this);
        LinearLayout.LayoutParams fl = new LinearLayout.LayoutParams(px(40), px(40)); fl.rightMargin = px(12);
        top.addView(chipFace, fl);
        LinearLayout txt = new LinearLayout(this); txt.setOrientation(LinearLayout.VERTICAL);
        LinearLayout tl = new LinearLayout(this); tl.setGravity(Gravity.CENTER_VERTICAL);
        chipTitle = text("", 17, true, ink()); chipTitle.setSingleLine(true); chipTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        tl.addView(chipTitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        chipNo = text("", 13, true, 0xFFF0712F); chipNo.setPadding(px(8), 0, px(2), 0);
        tl.addView(chipNo);
        txt.addView(tl);
        chipSub = text("", 13, false, muted()); chipSub.setMaxLines(2); chipSub.setEllipsize(android.text.TextUtils.TruncateAt.END);
        txt.addView(chipSub);
        top.addView(txt, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView x = text("✕", 18, false, muted()); x.setPadding(px(12), px(6), px(6), px(6)); x.setContentDescription("Back to my view"); x.setOnClickListener(v -> myView());
        top.addView(x);
        chip.addView(top);
        chipBtns = new LinearLayout(this); chipBtns.setGravity(Gravity.END); chipBtns.setPadding(0, px(10), px(4), 0);
        chip.addView(chipBtns);
        chip.setOnClickListener(v -> {   /* tap the card: look at that rider again, and keep the card a little longer */
            CarApi.Rider r = CarApi.cache == null || lineId == 0 ? null : CarApi.cache.find(lineId);
            if (r != null) frameRider(r); else if (lineAll) seeAll();
            h.removeCallbacks(chipBack); h.postDelayed(chipBack, 20000);
        });
        chip.setVisibility(View.GONE);
        int hDp = Math.round(getResources().getDisplayMetrics().heightPixels / density);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        lp.setMargins(px(12), 0, px(hDp < 700 ? 70 : 78), px(hDp < 700 ? 92 : 104));   /* left of the button column, above the time/km card */
        root.addView(chip, lp);
    }
    private void fillChip(CarApi.Rider r, List<CarApi.Rider> l) {
        if (chip == null) return;
        chipBtns.removeAllViews();
        CarApi.View v = CarApi.cache; boolean fam = v != null && v.fam;
        if (r == null) {
            chipFace.setImageBitmap(pin(String.valueOf(l.size()), 0xFFF0712F));
            chipTitle.setText("Everyone"); chipNo.setText("");
            chipSub.setText(l.size() + " riders sharing on Track" + (RwbNav.active() ? " · and where you're going" : ""));
            addChipBtn(pill("All riders", night() ? 0xFF33312E : 0xFFF1EEEA, ink(), x -> showRiders()));
            addChipBtn(pill("My view", 0xFFF0712F, Color.WHITE, x -> myView()));
        } else {
            int idx = 0; for (int k = 0; k < l.size(); k++) if (l.get(k).id == r.id) { idx = k; break; }
            float m = CarService.metres(CarService.here(this), r);
            chipFace.setImageBitmap(pin(CarService.initials(r.name), colour(r)));
            chipTitle.setText(r.sos ? r.name + " · SOS" : r.name);
            chipNo.setText((idx + 1) + "/" + l.size());
            String sub = (m < 0 ? "" : km(m) + " away · ") + CarService.status(r, fam);
            if (r.event != null && !r.sos) sub += " · " + r.event;
            chipSub.setText(sub);
            final CarApi.Rider rr = r;
            if (r.phone != null && !r.phone.isEmpty()) addChipBtn(pill("Call", night() ? 0xFF33312E : 0xFFF1EEEA, ink(), x -> call(CarApi.tel(rr.phone))));
            addChipBtn(pill(r.sos ? "Go help" : "Ride to", r.sos ? 0xFFDC2626 : 0xFFF0712F, Color.WHITE, x -> askRideTo(rr)));
        }
        if (chip.getVisibility() != View.VISIBLE) {
            chip.setVisibility(View.VISIBLE); chip.setAlpha(0f); chip.setTranslationY(px(24));
            chip.animate().alpha(1f).translationY(0).setDuration(160).start();
        }
        navOpt("setSpeedometerEnabled", false);   /* the card sits where Google's speed circle is */
    }
    private void addChipBtn(View b) {
        LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(40)); l.leftMargin = px(8);
        chipBtns.addView(b, l);
    }
    private void hideChip() {
        h.removeCallbacks(chipBack);
        lineId = 0; lineAll = false;
        if (chip != null && chip.getVisibility() == View.VISIBLE) { chip.setVisibility(View.GONE); if (!inPip) navOpt("setSpeedometerEnabled", true); }
        for (Marker mk : pins.values()) { try { mk.hideInfoWindow(); } catch (Throwable ignored) { } }
    }
    private FrameLayout voiceBtn;
    private void toggleVoice() {
        boolean on = !RwbVoice.on(this);
        RwbVoice.setOn(getApplicationContext(), on);
        try {
            ImageView iv = (ImageView) voiceBtn.getChildAt(0);
            Drawable d = getDrawable(on ? R.drawable.rwb_nav_voice_on : R.drawable.rwb_nav_voice_off);
            if (d != null) { d = d.mutate(); d.setTint(night() ? 0xFFE8EAED : 0xFF3C4043); }
            iv.setImageDrawable(d);
        } catch (Throwable ignored) { }
        Toast.makeText(this, on ? "Voice directions on" : "Voice directions off", Toast.LENGTH_SHORT).show();
    }

    /* A slimmer turn banner (Bodhi, 3 Dec 2026: "the turn prompt is too big, give the map the room"): smaller text and
       icons in Google's header. StylingOptions setters are called by name so a missing one in this SDK is just skipped. */
    private void slimHeader() {
        try {
            Class<?> so = Class.forName("com.google.android.libraries.navigation.StylingOptions");
            Object o = so.getConstructor().newInstance();
            String[][] f = { { "headerInstructionsFirstRowTextSize", "20" }, { "headerInstructionsSecondRowTextSize", "16" },
                { "headerDistanceValueTextSize", "18" }, { "headerDistanceUnitsTextSize", "13" }, { "headerNextStepTextSize", "13" } };
            for (String[] x : f) { try { so.getMethod(x[0], Float.class).invoke(o, Float.valueOf(x[1])); } catch (Throwable ignored) { } }
            NavigationView.class.getMethod("setStylingOptions", so).invoke(nav, o);
        } catch (Throwable ignored) { }
    }
    private LinearLayout.LayoutParams lpGap(float size, float gap) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(px(size + 6), px(size + 6));
        lp.bottomMargin = px(gap - 6); lp.gravity = Gravity.END;
        return lp;
    }
    /** a round map button: white with a dark icon (Google's look), or red "SOS" */
    private FrameLayout round(int icon, String desc, float size, boolean sos, View.OnClickListener click) {
        FrameLayout f = new FrameLayout(this);
        f.setClipChildren(false); f.setClipToPadding(false);
        View face;
        if (sos) {
            TextView t = new TextView(this);
            t.setText("SOS"); t.setTextColor(Color.WHITE); t.setTypeface(Typeface.DEFAULT_BOLD); t.setTextSize(13); t.setGravity(Gravity.CENTER);
            face = t;
        } else {
            ImageView iv = new ImageView(this);
            Drawable d = getDrawable(icon);
            if (d != null) { d = d.mutate(); d.setTint(night() ? 0xFFE8EAED : 0xFF3C4043); }
            iv.setImageDrawable(d); iv.setScaleType(ImageView.ScaleType.CENTER_INSIDE); iv.setPadding(px(size * .26f), px(size * .26f), px(size * .26f), px(size * .26f));
            face = iv;
        }
        GradientDrawable bg = new GradientDrawable(); bg.setShape(GradientDrawable.OVAL);
        bg.setColor(sos ? 0xFFDC2626 : night() ? 0xFF2B2D30 : 0xFFFFFFFF);
        if (sos) bg.setStroke(px(2.5f), Color.WHITE);
        face.setBackground(bg); face.setElevation(px(5)); face.setContentDescription(desc); face.setOnClickListener(click);
        face.setClickable(true); face.setFocusable(true);
        f.addView(face, new FrameLayout.LayoutParams(px(size), px(size), Gravity.CENTER));
        return f;
    }

    /* ---------- Minimize: a small window in the corner (picture-in-picture), directions keep going ---------- */
    private boolean canPip() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }
    @SuppressLint("NewApi")
    private PictureInPictureParams pipParams() {
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(3, 4));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) { b.setAutoEnterEnabled(RwbNav.active()); b.setSeamlessResizeEnabled(false); }
        return b.build();
    }
    /** Home (swipe up) shrinks the directions into the corner by itself while a trip is on (Android 12+) */
    private void pipReady() {
        if (!canPip()) return;
        try { setPictureInPictureParams(pipParams()); } catch (Throwable ignored) { }
    }
    private void minimize() {
        closePanel();
        if (canPip()) {
            try { if (enterPictureInPictureMode(pipParams())) return; } catch (Throwable ignored) { }
        }
        moveTaskToBack(true);   /* no small windows on this phone: back to the app, directions and voice keep going */
        Toast.makeText(this, "Directions keep going. Tap \"Back to directions\" in RWB to see them.", Toast.LENGTH_LONG).show();
    }
    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && RwbNav.active() && canPip() && !isFinishing()) {
            try { enterPictureInPictureMode(pipParams()); } catch (Throwable ignored) { }
        }
    }
    @Override public void onPictureInPictureModeChanged(boolean pip, @NonNull Configuration c) {
        super.onPictureInPictureModeChanged(pip, c);
        inPip = pip;
        column.setVisibility(pip ? View.GONE : View.VISIBLE);
        if (voiceBtn != null) voiceBtn.setVisibility(pip ? View.GONE : View.VISIBLE);
        if (pipBtn != null) pipBtn.setVisibility(pip ? View.GONE : View.VISIBLE);
        if (pip) { closePanel(); hideChip(); }
        /* the small window shows the turn and the map only */
        navOpt("setEtaCardEnabled", !pip);
        navOpt("setSpeedometerEnabled", !pip);
        navOpt("setRecenterButtonEnabled", false);
        navOpt("setReportIncidentButtonEnabled", false);
        alertsOn(!pip);
    }
    /** Google's own alerts: accidents, police, road works and closures on the way, the cards behind them, the speed limit */
    private void alertsOn(boolean on) {
        navOpt("setTrafficPromptsEnabled", on);
        navOpt("setTrafficIncidentCardsEnabled", on);
        navOpt("setSpeedLimitIconEnabled", on);
    }
    /** Navigation SDK switches that may not exist in every version: called by name, skipped if missing */
    private void navOpt(String method, boolean on) {
        try { NavigationView.class.getMethod(method, boolean.class).invoke(nav, on); } catch (Throwable ignored) { }
    }

    /* ---------- See everyone: all riders + you + the destination on screen ---------- */
    private void seeAll() {
        if (gmap == null) return;
        LatLngBounds.Builder bb = LatLngBounds.builder(); int n = 0;
        CarApi.View v = CarApi.cache;
        if (v != null) { for (CarApi.Rider r : v.riders) { bb.include(new LatLng(r.lat, r.lng)); n++; } for (CarApi.Rider r : v.sos) { bb.include(new LatLng(r.lat, r.lng)); n++; } }
        Location me = CarService.here(this);
        if (me != null) { bb.include(new LatLng(me.getLatitude(), me.getLongitude())); n++; }
        if (RwbNav.active()) { bb.include(new LatLng(RwbNav.destLat, RwbNav.destLng)); n++; }
        try {
            if (n >= 2) gmap.animateCamera(CameraUpdateFactory.newLatLngBounds(bb.build(), px(70)), 700, null);
            else if (n == 1) gmap.animateCamera(CameraUpdateFactory.newLatLngZoom(bb.build().getCenter(), 13), 700, null);
            else { Toast.makeText(this, "Nobody is sharing on Track right now", Toast.LENGTH_SHORT).show(); return; }
        } catch (Throwable ignored) { }
    }

    /* ---------- panels (Riders, RWB team, SOS): a card that slides up from the bottom ---------- */
    private LinearLayout openPanel(String title) { return openPanel(title, false); }
    private boolean livePanel = false;
    private LinearLayout openPanel(String title, boolean live) {
        panelHost.removeAllViews();
        livePanel = live;
        if (!live) {
            View scrim = new View(this); scrim.setBackgroundColor(0x66000000); scrim.setOnClickListener(v -> closePanel());
            panelHost.addView(scrim, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable cb = new GradientDrawable(); cb.setColor(bg());
        float r = px(24); cb.setCornerRadii(new float[] { r, r, r, r, 0, 0, 0, 0 });
        card.setBackground(cb); card.setElevation(px(12)); card.setPadding(px(18), px(10), px(18), px(18)); card.setClickable(true);
        View grip = new View(this); GradientDrawable gb = new GradientDrawable(); gb.setColor(0x33888888); gb.setCornerRadius(px(3)); grip.setBackground(gb);
        LinearLayout.LayoutParams glp = new LinearLayout.LayoutParams(px(40), px(5)); glp.gravity = Gravity.CENTER_HORIZONTAL; glp.bottomMargin = px(10);
        card.addView(grip, glp);
        LinearLayout head = new LinearLayout(this); head.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = text(title, 19, true, ink()); head.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (live) {   /* the side buttons are hidden behind the list: My location sits in its header */
            FrameLayout gps = round(R.drawable.rwb_car_center, "My location", 40, false, v -> myView());
            LinearLayout.LayoutParams gl = new LinearLayout.LayoutParams(px(46), px(46)); gl.rightMargin = px(4);
            head.addView(gps, gl);
        }
        TextView x = text("✕", 20, false, muted()); x.setPadding(px(12), px(4), px(4), px(4)); x.setContentDescription("Close"); x.setOnClickListener(v -> closePanel());
        head.addView(x);
        card.addView(head);
        ScrollView sv = new ScrollView(this);
        LinearLayout body = new LinearLayout(this); body.setOrientation(LinearLayout.VERTICAL); body.setPadding(0, px(8), 0, 0);
        sv.addView(body);
        card.addView(sv, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        int maxH = Math.round(getResources().getDisplayMetrics().heightPixels * (live ? .45f : .62f));
        FrameLayout.LayoutParams clp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        panelHost.addView(card, clp);
        card.post(() -> {
            if (card.getHeight() > maxH) { ViewGroup.LayoutParams l = card.getLayoutParams(); l.height = maxH; card.setLayoutParams(l); }
            if (live) card.post(() -> { try { if (gmap != null) gmap.setPadding(0, 0, 0, card.getHeight()); } catch (Throwable ignored) { } });   /* riders show above the list */
        });
        panelHost.setVisibility(View.VISIBLE);
        column.setVisibility(View.GONE);
        hideChip();   /* a list or a call panel ends the lineup */
        card.setTranslationY(px(300)); card.setAlpha(0f);
        card.animate().translationY(0).alpha(1f).setDuration(180).start();
        return body;
    }
    private void closePanel() {
        if (panelHost == null || panelHost.getVisibility() != View.VISIBLE) return;
        panelRefresh = null; sosCancel();
        panelHost.setVisibility(View.GONE); panelHost.removeAllViews();
        if (!inPip) column.setVisibility(View.VISIBLE);
        if (livePanel) { livePanel = false; try { if (gmap != null) gmap.setPadding(0, 0, 0, 0); } catch (Throwable ignored) { } myView(); }
    }
    private int bg() { return night() ? 0xFF1F1E1C : 0xFFFFFFFF; }
    private int ink() { return night() ? 0xFFF1EFEC : 0xFF16130F; }
    private int muted() { return night() ? 0xFFA9A39C : 0xFF6B6864; }
    private TextView text(String s, float sp, boolean bold, int colour) {
        TextView t = new TextView(this); t.setText(s); t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp); t.setTextColor(colour);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }
    private TextView pill(String s, int fill, int colour, View.OnClickListener click) {
        TextView b = text(s, 14, true, colour); b.setGravity(Gravity.CENTER); b.setPadding(px(16), 0, px(16), 0);
        GradientDrawable d = new GradientDrawable(); d.setColor(fill); d.setCornerRadius(px(20)); b.setBackground(d);
        b.setMinHeight(px(40)); b.setOnClickListener(click);
        return b;
    }
    private LinearLayout row(Bitmap face, String title, String sub, View... buttons) {
        LinearLayout r = new LinearLayout(this); r.setGravity(Gravity.CENTER_VERTICAL); r.setPadding(0, px(9), 0, px(9));
        if (face != null) { ImageView iv = new ImageView(this); iv.setImageBitmap(face); LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(px(38), px(38)); l.rightMargin = px(12); r.addView(iv, l); }
        LinearLayout txt = new LinearLayout(this); txt.setOrientation(LinearLayout.VERTICAL);
        txt.addView(text(title, 16, true, ink()));
        if (sub != null && !sub.isEmpty()) txt.addView(text(sub, 13, false, muted()));
        r.addView(txt, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        for (View b : buttons) { if (b == null) continue; LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(40)); l.leftMargin = px(8); r.addView(b, l); }
        return r;
    }
    private void whatsapp(String phone) {
        String d = CarApi.last10(phone);
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/91" + d))); }
        catch (Exception e) { Toast.makeText(this, "Couldn't open WhatsApp", Toast.LENGTH_SHORT).show(); }
    }
    private void call(String tel) {
        try { startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse(tel))); } catch (Exception e) { Toast.makeText(this, "Couldn't start the call", Toast.LENGTH_SHORT).show(); }
    }

    /* Riders: SOS first, then nearest; tap = show on the map, Ride to = directions to them (follows them as they move) */
    private long riderSel = 0; private boolean riderNear = false;
    /** the same three steps as the bike screen: a name once = you and them, again = up close, My location = back to you */
    private void picked(CarApi.Rider r, boolean onMap) {
        riderNear = onMap || (r.id == riderSel && !riderNear);
        riderSel = r.id;
        if (riderNear) showOnMap(r); else frameRider(r);
        if (panelRefresh != null) panelRefresh.run();
    }
    private void pinTapped(long id) {
        CarApi.Rider r = CarApi.cache == null ? null : CarApi.cache.find(id);
        if (r == null || inPip) return;
        if (livePanel) { picked(r, true); return; }
        lineAll = false; lineId = id;
        showOnMap(r); fillChip(r, lineup());
        h.removeCallbacks(chipBack); h.postDelayed(chipBack, 15000);
    }
    private void showRiders() {
        riderSel = 0; riderNear = false;
        LinearLayout body = openPanel("Riders sharing", true);
        panelRefresh = () -> fillRiders(body);
        fillRiders(body);
    }
    private void fillRiders(LinearLayout body) {
        body.removeAllViews();
        CarApi.View v = CarApi.cache;
        if (v == null) { body.addView(text("Loading riders…", 15, false, muted())); return; }
        Location me = CarService.here(this);
        List<CarApi.Rider> list = new ArrayList<>();
        list.addAll(CarService.byDistance(v, me));   /* SOS first, then nearest; by name without your position */
        if (list.isEmpty()) { body.addView(text(v.fam ? "Your rider isn't sharing right now" : "Nobody else is sharing on Track right now", 15, false, muted())); return; }
        for (CarApi.Rider r : list) {
            float m = CarService.metres(me, r);
            String sub = (m < 0 ? "" : km(m) + " away · ") + CarService.status(r, v.fam);
            if (r.event != null && !r.sos) sub += " · " + r.event;
            final CarApi.Rider rr = r;
            /* Call / Message / Ride to only where the server gave a number: riders on your RWB event, or anyone for the team */
            boolean may = r.phone != null && !r.phone.isEmpty();
            int soft = night() ? 0xFF33312E : 0xFFF1EEEA;
            TextView callB = may ? pill("Call", soft, ink(), x -> call(CarApi.tel(rr.phone))) : null;
            TextView msgB = may ? pill("Message", soft, ink(), x -> whatsapp(rr.phone)) : null;
            TextView goB = r.sos ? pill("Go help", 0xFFDC2626, Color.WHITE, x -> askRideTo(rr)) : may ? pill("Ride to", 0xFFF0712F, Color.WHITE, x -> askRideTo(rr)) : null;
            LinearLayout one = new LinearLayout(this); one.setOrientation(LinearLayout.VERTICAL);
            LinearLayout top = row(pin(CarService.initials(r.name), colour(r)), (r.id == riderSel ? "▸ " : "") + (r.sos ? r.name + " · SOS" : r.name), sub);
            one.addView(top);
            if (callB != null || msgB != null || goB != null) {
                LinearLayout btns = new LinearLayout(this); btns.setGravity(Gravity.START); btns.setPadding(px(42), 0, 0, px(8));
                for (View b : new View[] { callB, msgB, goB }) { if (b == null) continue; LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(38)); l.rightMargin = px(8); btns.addView(b, l); }
                one.addView(btns);
            }
            if (r.id == riderSel) { GradientDrawable hl = new GradientDrawable(); hl.setColor(0x22F0712F); hl.setCornerRadius(px(14)); one.setBackground(hl); }
            one.setOnClickListener(x -> picked(rr, false));
            body.addView(one);
        }
    }
    private static String km(float m) {
        return m < 1000 ? Math.max(10, Math.round(m / 10f) * 10) + " m" : m < 10000 ? String.format(Locale.US, "%.1f km", m / 1000f) : Math.round(m / 1000f) + " km";
    }
    private void showOnMap(CarApi.Rider r) {
        if (gmap == null) return;
        try { gmap.animateCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(r.lat, r.lng), 16), 600, null); } catch (Throwable ignored) { }
        Marker mk = pins.get(r.id); if (mk != null) mk.showInfoWindow();
    }
    private void askRideTo(CarApi.Rider r) {
        String now = RwbNav.active() ? " instead of " + RwbNav.destName : "";
        confirm("Ride to " + r.name + now + "?", r.sos ? "Directions to where they asked for help." : "Directions follow " + r.name + " as they ride.",
            "Ride to " + r.name, "Not now", r.sos, () -> { closePanel(); go(r.name, r.lat, r.lng, null, null, r.sos ? 0 : r.id, null); });
    }

    /* RWB team: coordinators first, then admins; 112 on top */
    private void showTeam() {
        LinearLayout body = openPanel(CarApi.eventMates(CarApi.cache).isEmpty() ? "Call the RWB team" : "Call riders and the RWB team");
        fillTeam(body, CarApi.team);
        CarApi.team(getApplicationContext(), l -> { if (panelHost.getVisibility() == View.VISIBLE && body.isAttachedToWindow()) fillTeam(body, l); });
    }
    private void fillTeam(LinearLayout body, List<CarApi.Team> team) {
        body.removeAllViews();
        body.addView(row(pin("112", 0xFFDC2626), "Emergency 112", "Police, ambulance, fire", pill("Call", 0xFFDC2626, Color.WHITE, x -> call("tel:112"))));
        if (team == null) { body.addView(text("Loading the RWB team…", 15, false, muted())); return; }
        if (team.isEmpty()) { body.addView(text("Couldn't load the RWB team. Check your internet.", 15, false, muted())); return; }
        /* riders on my RWB event first, then the admins, then the coordinators (Bodhi, 3 Dec 2026) */
        Set<String> shown = new HashSet<>();
        for (CarApi.Rider r : CarApi.eventMates(CarApi.cache)) {
            shown.add(CarApi.last10(r.phone));
            final String tel = CarApi.tel(r.phone);
            body.addView(row(pin(CarService.initials(r.name), colour(r)), r.name, "On your ride · " + r.event,
                pill("Call", night() ? 0xFF33312E : 0xFFF1EEEA, ink(), x -> call(tel))));
        }
        for (CarApi.Team t : team) {
            if (!shown.add(CarApi.last10(t.phone))) continue;
            body.addView(row(pin(CarService.initials(t.name), 0xFFF0712F), t.name, CarApi.roleName(t.role),
                pill("Call", night() ? 0xFF33312E : 0xFFF1EEEA, ink(), x -> call(CarApi.tel(t.phone)))));
        }
    }

    /* SOS: hold 2 s (like the app), the same alert to every admin and coordinator with your location */
    private ValueAnimator sosAnim;
    private void sosCancel() { if (sosAnim != null) { sosAnim.cancel(); sosAnim = null; } }
    @SuppressLint("ClickableViewAccessibility")
    private void showSos() {
        CarApi.View v = CarApi.cache;
        LinearLayout body = openPanel("SOS");
        if (v != null && v.fam) {
            body.addView(text("SOS is for RWB members. Call the RWB team or 112 if someone needs help.", 15, false, ink()));
            body.addView(row(null, "Call the RWB team", null, pill("Open", 0xFFF0712F, Color.WHITE, x -> showTeam())));
            return;
        }
        TextView info = text("Sends an urgent alert with your location to every RWB admin and coordinator. Use it only in a real emergency.", 15, false, ink());
        info.setPadding(0, 0, 0, px(14));
        body.addView(info);
        TextView hold = text("Hold for 2 seconds to send SOS", 17, true, Color.WHITE);
        hold.setGravity(Gravity.CENTER);
        GradientDrawable base = new GradientDrawable(); base.setColor(0xFFB91C1C); base.setCornerRadius(px(18));
        GradientDrawable fill = new GradientDrawable(); fill.setColor(0xFFEF4444); fill.setCornerRadius(px(18));
        ClipDrawable clip = new ClipDrawable(fill, Gravity.START, ClipDrawable.HORIZONTAL);
        LayerDrawable ld = new LayerDrawable(new Drawable[] { base, clip });
        hold.setBackground(ld);
        body.addView(hold, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(64)));
        TextView status = text("", 14, false, muted()); status.setPadding(0, px(10), 0, 0);
        body.addView(status);
        body.addView(row(pin("112", 0xFFDC2626), "In danger right now?", "Call 112 (emergency)", pill("Call 112", 0xFFDC2626, Color.WHITE, x -> call("tel:112"))));
        hold.setOnTouchListener((view, e) -> {
            int a = e.getActionMasked();
            if (a == MotionEvent.ACTION_DOWN) {
                view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                sosCancel();
                sosAnim = ValueAnimator.ofInt(0, 10000); sosAnim.setDuration(2000);
                sosAnim.addUpdateListener(an -> clip.setLevel((int) an.getAnimatedValue()));
                sosAnim.addListener(new android.animation.AnimatorListenerAdapter() {
                    boolean cancelled = false;
                    @Override public void onAnimationCancel(android.animation.Animator x) { cancelled = true; }
                    @Override public void onAnimationEnd(android.animation.Animator x) {
                        if (cancelled) { clip.setLevel(0); return; }
                        hold.setEnabled(false); hold.setOnTouchListener(null); hold.setText("Sending SOS…");
                        sendSos(status, hold);
                    }
                });
                sosAnim.start();
                return true;
            }
            if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) { sosCancel(); clip.setLevel(0); return true; }
            return true;
        });
    }
    @SuppressLint("MissingPermission")
    private void sendSos(TextView status, TextView hold) {
        Location now = CarService.here(this);
        Runnable fail = () -> { hold.setText("Not sent"); status.setText("SOS not sent. Call 112 or the RWB team from here."); };
        if (now != null) { postSos(now, status, hold, fail); return; }
        try {
            LocationServices.getFusedLocationProviderClient(this).getLastLocation()
                .addOnSuccessListener(l -> { if (l != null) postSos(l, status, hold, fail); else { status.setText("No location yet. Step into the open, or call."); fail.run(); } })
                .addOnFailureListener(e -> fail.run());
        } catch (Throwable t) { fail.run(); }
    }
    private void postSos(Location l, TextView status, TextView hold, Runnable fail) {
        CarApi.sos(getApplicationContext(), l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : 0, o -> {
            if (o.has("id")) {
                hold.setText("🆘 SOS sent");
                status.setText("The RWB team has your location. Keep your phone with you; they'll call you.");
                root.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            } else {
                fail.run();
                String why = "net".equals(o.optString("error")) ? "No internet." : o.optString("msg", "");
                if (!why.isEmpty()) status.setText(why + " Call 112 or the RWB team from here.");
            }
        });
    }

    /* ---------- RWB's own "Are you sure?" card (same look as the app's) ---------- */
    private void confirm(String title, String msg, String ok, String no, boolean danger, Runnable yes) {
        Dialog d = new Dialog(this);
        d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout card = new LinearLayout(this); card.setOrientation(LinearLayout.VERTICAL); card.setGravity(Gravity.CENTER_HORIZONTAL);
        GradientDrawable cb = new GradientDrawable(); cb.setColor(bg()); cb.setCornerRadius(px(24)); card.setBackground(cb);
        card.setPadding(px(22), px(24), px(22), px(18));
        TextView t = text(title, 18, true, ink()); t.setGravity(Gravity.CENTER); card.addView(t);
        if (msg != null) { TextView m = text(msg, 14, false, muted()); m.setGravity(Gravity.CENTER); m.setPadding(0, px(8), 0, 0); card.addView(m); }
        LinearLayout btns = new LinearLayout(this); btns.setPadding(0, px(20), 0, 0);
        TextView n = pill(no, night() ? 0xFF33312E : 0xFFF1EEEA, ink(), v -> d.dismiss());
        TextView y = pill(ok, danger ? 0xFFDC2626 : 0xFFF0712F, Color.WHITE, v -> { d.dismiss(); yes.run(); });
        n.setMinHeight(px(48)); y.setMinHeight(px(48));
        LinearLayout.LayoutParams l1 = new LinearLayout.LayoutParams(0, px(48), 1); l1.rightMargin = px(6);
        LinearLayout.LayoutParams l2 = new LinearLayout.LayoutParams(0, px(48), 1); l2.leftMargin = px(6);
        btns.addView(n, l1); btns.addView(y, l2);
        card.addView(btns, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        d.setContentView(card);
        Window w = d.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            w.setLayout(Math.min(px(360), Math.round(getResources().getDisplayMetrics().widthPixels * .9f)), ViewGroup.LayoutParams.WRAP_CONTENT);
            w.setDimAmount(.5f);
        }
        d.show();
    }

    /* ---------- RWB riders on the map, every 10 s while this shows (also in the small window) ---------- */
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!shown) return;
            CarService.refreshHere(getApplicationContext());   /* for distances and See everyone */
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

    private int colour(CarApi.Rider r) { return r.sos ? 0xFFE53935 : r.mine ? 0xFF1E88E5 : r.moving() ? 0xFF2E9E4F : 0xFFF0A020; }

    private void riders(CarApi.View v) {
        if (v == null || v.error != null) return;
        int others = CarApi.riderCount(v);
        if (riderBadge != null) { riderBadge.setText(String.valueOf(Math.min(others, 99))); riderBadge.setVisibility(others > 0 ? View.VISIBLE : View.GONE); }
        if (panelRefresh != null) panelRefresh.run();
        if (chip != null && chip.getVisibility() == View.VISIBLE) {   /* keep the card's distance/status fresh */
            List<CarApi.Rider> l = lineup(); CarApi.Rider cur = lineId == 0 ? null : v.find(lineId);
            if (lineAll) fillChip(null, l); else if (cur != null) fillChip(cur, l); else myView();
        }
        if (gmap == null) return;
        Set<Long> keep = new HashSet<>();
        Set<Long> sosIds = new HashSet<>(); for (CarApi.Rider s : v.sos) sosIds.add(s.id);
        List<CarApi.Rider> all = new ArrayList<>(v.sos);
        for (CarApi.Rider r : v.riders) if (!r.me && !sosIds.contains(r.id)) all.add(r);
        for (CarApi.Rider r : all) {
            keep.add(r.id);
            int colour = colour(r);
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
        p.setColor(0xFFFFFFFF); p.setTextAlign(Paint.Align.CENTER); p.setFakeBoldText(true); p.setTextSize((text.length() > 2 ? 11 : 13) * density);
        cv.drawText(text.toUpperCase(Locale.ROOT), s / 2f, s / 2f - (p.descent() + p.ascent()) / 2, p);
        return b;
    }

    /* ---------- Google's view needs every lifecycle step (kept running in the small window) ---------- */
    private boolean navResumed = false;
    private void resumeNav() { if (!navResumed) { nav.onResume(); navResumed = true; } }
    private void pauseNav() { if (navResumed) { nav.onPause(); navResumed = false; } }
    @Override protected void onStart() { super.onStart(); nav.onStart(); shown = true; h.removeCallbacks(tick); h.post(tick); }
    @Override protected void onResume() { super.onResume(); resumeNav(); if (started) pipReady(); }
    @Override protected void onPause() { if (!isInPictureInPictureMode()) pauseNav(); super.onPause(); }   /* the small window keeps drawing */
    @Override protected void onStop() { shown = false; h.removeCallbacks(tick); pauseNav(); nav.onStop(); super.onStop(); }
    @Override protected void onDestroy() {
        if (me == this) { me = null; RwbNav.phone = null; }
        RouteWatch.hide(this);
        RwbNav.restSoon();
        h.removeCallbacksAndMessages(null);
        try { nav.onDestroy(); } catch (Throwable ignored) { }
        /* the small window was closed: directions keep going, the app has "Back to directions" */
        if (!ended && !isChangingConfigurations() && RwbNav.active())
            Toast.makeText(getApplicationContext(), "Directions keep going. Tap \"Back to directions\" in RWB to see them.", Toast.LENGTH_LONG).show();
        super.onDestroy();
    }
    @Override protected void onSaveInstanceState(@NonNull Bundle out) { super.onSaveInstanceState(out); nav.onSaveInstanceState(out); }
    @Override public void onConfigurationChanged(@NonNull Configuration c) { super.onConfigurationChanged(c); nav.onConfigurationChanged(c); RwbNav.forceNight(nav, night()); }
    @Override public void onTrimMemory(int level) { super.onTrimMemory(level); nav.onTrimMemory(level); }
}
