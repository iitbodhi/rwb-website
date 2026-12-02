package in.roninwb.twa;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TrackPlugin.class);   /* RWB Track: live location with the screen off */
        super.onCreate(savedInstanceState);
        NavPlaces.take(getIntent());         /* opened by Share → RWB or a geo: link (Ride to…) */
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        NavPlaces.take(intent);
    }
}
