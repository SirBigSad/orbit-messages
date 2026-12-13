package com.sirbigsad.orbitmessages;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Starts the link again after the phone restarts or the app updates. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        OrbitApp app = OrbitApp.get(c);
        if (!app.local.active() && OrbitApp.keepAlive(c) && app.engine.hasSession()) LinkService.start(c);
    }
}
