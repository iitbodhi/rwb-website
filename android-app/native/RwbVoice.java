package in.roninwb.twa;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.google.android.libraries.mapsplatform.turnbyturn.model.NavInfo;
import com.google.android.libraries.mapsplatform.turnbyturn.model.StepInfo;

import java.util.Locale;

/**
 * RWB's own voice directions (Dec 3 2026, Bodhi: "Google's voice pauses my music and lags; make it like Google Maps").
 *
 * Google's Navigation SDK voice is switched to SILENT (RwbNav) and this speaks the same turn-by-turn steps instead,
 * the way Google Maps does it:
 *  - audio focus GAIN_TRANSIENT_MAY_DUCK with USAGE_ASSISTANCE_NAVIGATION_GUIDANCE: music keeps playing, only quieter
 *    while a direction is spoken, then back to full volume (focus is given back the moment the sentence ends);
 *  - the speech engine is started when the Navigator is ready (and kept), so the first direction isn't late;
 *  - plays as normal media audio (A2DP on a Bluetooth helmet set / the bike screen), never as a phone call (HFP), which is
 *    what pauses music and adds a 1–2 s delay.
 * When it speaks (per step): "Continue for N km" when the next turn is far, "In N metres, <turn>" at ~700 m, and the turn
 * itself at ~90 m. Voice on/off: the speaker button on the phone's directions and on the bike screen map; kept in
 * SharedPreferences rwb_nav / voice_off.
 */
final class RwbVoice {
    private static TextToSpeech tts;
    private static boolean ready = false;
    private static Context app;
    private static AudioManager am;
    private static AudioFocusRequest focusReq;
    private static final AudioManager.OnAudioFocusChangeListener NOOP = f -> { };
    private static final Handler main = new Handler(Looper.getMainLooper());

    /* the step we're on and what was already said for it */
    private static String stepKey = null;
    private static boolean saidFar = false, saidNear = false, saidNow = false;
    private static int lastSpoken = 0;

    static boolean on(Context c) { return !c.getSharedPreferences("rwb_nav", 0).getBoolean("voice_off", false); }

    static void setOn(Context c, boolean on) {
        c.getSharedPreferences("rwb_nav", 0).edit().putBoolean("voice_off", !on).apply();
        if (!on) { try { if (tts != null) tts.stop(); } catch (Throwable ignored) { } release(); }
        else say(c, "Voice directions on");
    }

    /** Starts the speech engine early (when navigation is getting ready) so the first direction isn't late. */
    static void warm(Context c) {
        if (tts != null) return;
        app = c.getApplicationContext();
        am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        try {
            tts = new TextToSpeech(app, status -> {
                if (status != TextToSpeech.SUCCESS) { tts = null; return; }
                ready = true;
                try {
                    int r = tts.setLanguage(new Locale("en", "IN"));
                    if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(Locale.UK);
                } catch (Throwable ignored) { }
                try { tts.setSpeechRate(1.05f); } catch (Throwable ignored) { }
                try { tts.setAudioAttributes(attrs()); } catch (Throwable ignored) { }
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { }
                    @Override public void onDone(String id) { main.postDelayed(RwbVoice::releaseIfQuiet, 250); }
                    @Override public void onError(String id) { main.post(RwbVoice::release); }
                });
            });
        } catch (Throwable t) { tts = null; }
    }

    private static AudioAttributes attrs() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    }

    /** No trip and no map: give the phone's speech engine back (it was kept in memory for good). */
    static void rest() {
        try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Throwable ignored) { }
        tts = null; ready = false; release();
    }

    /** New directions: forget what was said for the old route. */
    static void reset() { stepKey = null; saidFar = saidNear = saidNow = false; }

    /** Every turn-by-turn update from Google (RwbNav.onInfo, main thread). */
    static void onInfo(NavInfo i) {
        if (app == null || i == null || !on(app)) return;
        StepInfo s;
        try { s = i.getCurrentStep(); } catch (Throwable t) { return; }
        if (s == null) return;
        String text = s.getFullInstructionText();
        if (text == null || text.trim().isEmpty()) return;
        Integer dm = i.getDistanceToCurrentStepMeters();
        int d = dm == null ? -1 : Math.max(0, dm);
        String key = text + "|" + s.getFullRoadName();
        if (!key.equals(stepKey)) {   /* a new step */
            stepKey = key; saidFar = saidNear = saidNow = false;
            if (d > 2500) { say(app, "Continue for " + dist(d) + "."); saidFar = true; return; }
            if (d >= 0 && d <= 150) { say(app, text); saidFar = saidNear = saidNow = true; return; }
        }
        if (d < 0) return;
        if (!saidNear && d <= 800 && d > 250) { say(app, "In " + dist(d) + ", " + lower(text)); saidNear = saidFar = true; return; }
        if (!saidNow && d <= 90) { say(app, text); saidNow = saidNear = saidFar = true; }
    }

    /** One sentence after whatever is being said (flyover, faster route): never cuts a turn short. */
    static void add(String text) { if (app != null) say(app, text, TextToSpeech.QUEUE_ADD); }
    /** One sentence, music ducked while it plays. */
    static void say(Context c, String text) { say(c, text, TextToSpeech.QUEUE_FLUSH); }
    private static void say(Context c, String text, int queue) {
        if (c != null && app == null) warm(c);
        if (tts == null || !ready || text == null) { if (c != null) warm(c); return; }
        if (app != null && !on(app)) return;
        duck();
        Bundle p = new Bundle();
        p.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1f);
        try { tts.speak(text, queue, p, "rwb" + (++lastSpoken)); } catch (Throwable t) { release(); }
    }

    private static void duck() {
        if (am == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                if (focusReq == null) focusReq = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs()).setWillPauseWhenDucked(false).setOnAudioFocusChangeListener(NOOP).build();
                am.requestAudioFocus(focusReq);
            } else {
                am.requestAudioFocus(NOOP, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            }
        } catch (Throwable ignored) { }
    }

    private static void releaseIfQuiet() { try { if (tts == null || !tts.isSpeaking()) release(); } catch (Throwable t) { release(); } }

    @SuppressWarnings("deprecation")
    private static void release() {
        if (am == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 26) { if (focusReq != null) am.abandonAudioFocusRequest(focusReq); }
            else am.abandonAudioFocus(NOOP);
        } catch (Throwable ignored) { }
    }

    static String dist(int m) {
        if (m < 1000) { int r = m < 100 ? Math.max(10, Math.round(m / 10f) * 10) : Math.round(m / 50f) * 50; return r + " metres"; }
        if (m < 9500) { float k = Math.round(m / 100f) / 10f; return (k == Math.floor(k) ? String.valueOf((int) k) : String.valueOf(k)) + (k == 1f ? " kilometre" : " kilometres"); }
        return Math.round(m / 1000f) + " kilometres";
    }
    private static String lower(String t) { return t.isEmpty() ? t : Character.toLowerCase(t.charAt(0)) + t.substring(1); }

    private RwbVoice() { }
}
