package in.roninwb.twa;

import android.content.Intent;
import android.os.Bundle;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TrackPlugin.class);   /* RWB Track: live location with the screen off */
        super.onCreate(savedInstanceState);
        /* Edge-to-edge on every Android version, not only 15+ (Play Console, Dec 2026): the page already pads itself with
           the safe-area insets Capacitor's SystemBars passes in, so older phones now look the same as new ones.
           Must run AFTER super.onCreate: BridgeActivity swaps the splash theme for AppTheme.NoActionBar there. Calling it
           before (build 67) built the window with the splash theme: a black "RWB" title bar with the squashed splash image. */
        EdgeToEdge.enable(this);
        voice(getIntent());
        NavPlaces.take(getIntent());         /* opened by Share → RWB or a geo: link (Ride to…) */
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        voice(intent);
        NavPlaces.take(intent);
    }

    /** "Mute" / "exit navigation" said to Gemini or Google Assistant with no bike screen connected (rule VC-1) */
    private void voice(Intent i) {
        if (i == null || i.getData() == null || !String.valueOf(i.getData().getScheme()).startsWith("geo.action")) return;
        String act = String.valueOf(CarService.RwbSession.param(i.getData(), "act")), say = "RWB can't do that yet";
        if ("mute".equals(act)) { RwbVoice.setOn(this, false); say = "Voice directions off"; }
        else if ("unmute".equals(act)) { RwbVoice.setOn(this, true); say = "Voice directions on"; }
        else if ("exit_navigation".equals(act)) { say = RwbNav.active() ? "Directions ended" : "No directions running"; if (RwbNav.active()) RwbNav.stop(this); }
        android.widget.Toast.makeText(this, say, android.widget.Toast.LENGTH_LONG).show();
    }
}
