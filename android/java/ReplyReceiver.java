package com.sirbigsad.orbitmessages;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/** Handles Reply and Mark as read from a message notification. */
public class ReplyReceiver extends BroadcastReceiver {
    static final String REPLY = "com.sirbigsad.orbitmessages.REPLY";
    static final String READ = "com.sirbigsad.orbitmessages.READ";

    @Override public void onReceive(Context c, Intent intent) {
        final OrbitApp app = OrbitApp.get(c);
        final String conv = intent.getStringExtra("conv");
        if (conv == null) return;
        final PendingResult done = goAsync();
        if (REPLY.equals(intent.getAction())) {
            Bundle in = RemoteInput.getResultsFromIntent(intent);
            CharSequence cs = in == null ? null : in.getCharSequence(Notifier.KEY_REPLY);
            final String text = cs == null ? "" : cs.toString().trim();
            if (text.isEmpty()) { done.finish(); return; }
            app.io.execute(() -> {
                boolean ok = false;
                try {
                    app.startBlocking();
                    app.engine.send(conv, text, "");
                    ok = true;
                } catch (Exception ignored) {
                } finally {
                    app.notifier.replied(conv, text, ok);
                    done.finish();
                }
            });
        } else if (READ.equals(intent.getAction())) {
            final String msg = intent.getStringExtra("msg");
            app.io.execute(() -> {
                try {
                    app.startBlocking();
                    if (msg != null) app.engine.markRead(conv, msg);
                } catch (Exception ignored) {
                } finally {
                    app.notifier.cancel(conv);
                    done.finish();
                }
            });
        } else {
            done.finish();
        }
    }
}
