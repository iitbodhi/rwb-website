package in.roninwb.twa;

import android.app.Activity;
import android.app.Presentation;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.FrameLayout;

import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.GoogleMapOptions;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.MapColorScheme;
import com.google.android.gms.maps.model.MapStyleOptions;
import com.google.android.libraries.navigation.NavigationApi;
import com.google.android.libraries.navigation.NavigationViewForAuto;
import com.google.android.libraries.navigation.Navigator;
import com.google.android.libraries.navigation.SimulationOptions;
import com.google.android.libraries.navigation.Waypoint;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;

/** TEST ONLY (never in a rider's build): Google's car map on a pretend car screen, day and night, with and without a trip. */
public class NightTestActivity extends Activity {
    static final int W = 1280, H = 720, DPI = 160;
    final Handler h = new Handler(Looper.getMainLooper());
    ImageReader reader; VirtualDisplay vd; Presentation pres; NavigationViewForAuto view; GoogleMap gm; Navigator nav;
    interface Step { void run() throws Throwable; }
    final List<Object[]> steps = new ArrayList<>();

    static void log(String s) { Log.i("RwbNight", s); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        RwbNav.askTerms(this, () -> { log("terms " + RwbNav.termsOk(this)); getNav(); });
    }
    void getNav() {
        NavigationApi.getNavigator(getApplication(), new NavigationApi.NavigatorListener() {
            @Override public void onNavigatorReady(Navigator n) { nav = n; log("navigator ready"); try { n.setAudioGuidance(Navigator.AudioGuidance.SILENT); } catch (Throwable ignored) { }
                n.getSimulator().setUserLocation(new LatLng(22.5448, 88.3426)); plan(); next(0); }
            @Override public void onError(int code) { log("navigator error " + code); done(); }
        });
    }
    void close() {
        try { view.onPause(); view.onStop(); view.onDestroy(); } catch (Throwable ignored) { }
        try { pres.dismiss(); vd.release(); reader.close(); } catch (Throwable ignored) { }
        view = null; gm = null;
    }
    /* the same steps as CarService.MapScreen.onSurfaceAvailable */
    void open(boolean dark) {
        reader = ImageReader.newInstance(W, H, PixelFormat.RGBA_8888, 3);
        vd = getSystemService(DisplayManager.class).createVirtualDisplay("night-test", W, H, DPI, reader.getSurface(), DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY);
        pres = new Presentation(this, vd.getDisplay());
        view = new NavigationViewForAuto(this, new GoogleMapOptions().mapColorScheme(dark ? MapColorScheme.DARK : MapColorScheme.LIGHT));
        view.onCreate(null); view.onStart(); view.onResume();
        RwbNav.forceNight(view, dark);
        FrameLayout box = new FrameLayout(this); box.addView(view, new FrameLayout.LayoutParams(-1, -1));
        pres.setContentView(box); pres.show();
        view.getMapAsync(m -> { gm = m; RwbNav.forceNight(view, dark); RwbNav.mapNight(m, dark);
            try { m.setMyLocationEnabled(true); } catch (Throwable t) { log("loc " + t); }
            m.setTrafficEnabled(true); m.followMyLocation(GoogleMap.CameraPerspective.TILTED); log("map ready"); });
    }
    /* the same as CarService's day/night change */
    void night(boolean dark) {
        Configuration c = new Configuration(getResources().getConfiguration());
        c.uiMode = (c.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) | (dark ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO);
        view.onConfigurationChanged(c);
        RwbNav.forceNight(view, dark); RwbNav.mapNight(gm, dark);
    }
    void go() {
        Waypoint w = Waypoint.builder().setLatLng(22.6420, 88.4312).setTitle("Test").build();
        nav.setDestination(w).setOnResultListener(r -> { log("route " + r); if (r == Navigator.RouteStatus.OK) { nav.startGuidance();
            nav.getSimulator().simulateLocationsAlongExistingRoute(new SimulationOptions().speedMultiplier(2f)); gm.followMyLocation(GoogleMap.CameraPerspective.TILTED); } });
    }
    void add(String name, Step s, int... wait) { steps.add(new Object[] { name, s, wait }); }
    void plan() {
        add("01-idle-day", () -> open(false), 25, 5);
        add("02-idle-night", () -> night(true), 3, 6);
        add("03-trip-started-at-night", this::go, 6, 15, 20);
        add("04-trip-day", () -> night(false), 3, 10);
        add("05-trip-night-again", () -> night(true), 3, 10);
        add("06-trip-style-removed-only", () -> gm.setMapStyle(null), 5);
        add("07-trip-only-scheme-light", () -> gm.setMapColorScheme(MapColorScheme.LIGHT), 5);
        add("08-trip-only-force-day", () -> { RwbNav.forceNight(view, false); gm.setMapColorScheme(MapColorScheme.DARK); }, 5);
        add("09-trip-only-style", () -> { gm.setMapColorScheme(MapColorScheme.LIGHT); RwbNav.forceNight(view, false); RwbNav.mapNight(gm, true); gm.setMapColorScheme(MapColorScheme.LIGHT); }, 5);
        add("10-screen-reopened-night-in-trip", () -> { close(); open(true); }, 15, 10);
        add("11-day-again", () -> night(false), 5);
        add("12-trip-ended-day", () -> { nav.stopGuidance(); nav.clearDestinations(); }, 5);
        add("13-idle-night", () -> night(true), 5);
        add("14-trip-from-day-to-night-start", () -> { night(false); go(); }, 10);
        add("15-then-night", () -> night(true), 3, 10);
    }
    void next(int i) {
        if (i >= steps.size()) { done(); return; }
        Object[] s = steps.get(i);
        try { ((Step) s[1]).run(); } catch (Throwable t) { log("step " + s[0] + " failed " + t); }
        shots(i, 0);
    }
    void shots(int i, int k) {
        int[] w = (int[]) steps.get(i)[2];
        if (k >= w.length) { next(i + 1); return; }
        h.postDelayed(() -> { shot(steps.get(i)[0] + "-" + (char) ('a' + k)); shots(i, k + 1); }, w[k] * 1000L);
    }
    Bitmap last;
    void shot(String name) {
        try {
            Image im = reader.acquireLatestImage();
            if (im != null) {
                Image.Plane p = im.getPlanes()[0];
                Bitmap b = Bitmap.createBitmap(p.getRowStride() / p.getPixelStride(), H, Bitmap.Config.ARGB_8888);
                b.copyPixelsFromBuffer(p.getBuffer()); im.close(); last = b;
            }
            if (last == null) { log(name + " no picture"); return; }
            long sum = 0; int n = 0;
            for (int y = 40; y < H - 40; y += 9) for (int x = 40; x < W - 40; x += 9) { int c = last.getPixel(x, y); sum += (((c >> 16) & 255) * 3 + ((c >> 8) & 255) * 6 + (c & 255)) / 10; n++; }
            log(name + " brightness " + (sum / n) + " scheme " + (gm == null ? "-" : gm.getMapColorScheme()) + (im == null ? " (no new frame)" : ""));
            try (FileOutputStream o = new FileOutputStream(new File(getExternalFilesDir(null), name + ".jpg"))) { Bitmap.createScaledBitmap(last, last.getWidth() * 2 / 3, H * 2 / 3, true).compress(Bitmap.CompressFormat.JPEG, 82, o); }
        } catch (Throwable t) { log(name + " " + t); }
    }
    void done() { try { nav.stopGuidance(); nav.clearDestinations(); nav.cleanup(); } catch (Throwable ignored) { } log("ALL DONE"); }
}
