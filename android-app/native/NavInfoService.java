package in.roninwb.twa;

import android.app.Service;
import android.content.Intent;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.Process;

import com.google.android.libraries.mapsplatform.turnbyturn.TurnByTurnManager;

/** Receives the turn-by-turn steps from Google's Navigation SDK and hands them to the car screen (RwbNav). */
public class NavInfoService extends Service {
    private Messenger incoming;
    private TurnByTurnManager tbt;

    private final class Steps extends Handler {
        Steps(Looper l) { super(l); }
        @Override public void handleMessage(Message msg) {
            if (msg.what == TurnByTurnManager.MSG_NAV_INFO) {
                try { RwbNav.onInfo(tbt.readNavInfoFromBundle(msg.getData())); } catch (Throwable ignored) { }
            }
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        tbt = TurnByTurnManager.createInstance();
        HandlerThread t = new HandlerThread("rwb-nav-steps", Process.THREAD_PRIORITY_DEFAULT);
        t.start();
        incoming = new Messenger(new Steps(t.getLooper()));
    }

    @Override public IBinder onBind(Intent intent) { return incoming.getBinder(); }
}
