package in.roninwb.twa;

import android.content.Intent;
import android.os.Bundle;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TrackPlugin.class);   /* RWB Track: live location with the screen off */
        /* Edge-to-edge on every Android version, not only 15+ (Play Console, Dec 2026): the page already pads itself with
           the safe-area insets Capacitor's SystemBars passes in, so older phones now look the same as new ones. */
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
        NavPlaces.take(getIntent());         /* opened by Share → RWB or a geo: link (Ride to…) */
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        NavPlaces.take(intent);
    }
}
