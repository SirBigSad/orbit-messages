package com.sirbigsad.orbitmessages;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONObject;

/** Keeps the link to Google Messages running in the background, so texts and notifications arrive. */
public class LinkService extends Service {
    static final String CHANNEL = "link";
    static final int ID = 1;
    static volatile boolean running;

    static void start(Context c) {
        Intent i = new Intent(c, LinkService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception ignored) { }
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, LinkService.class));
    }

    static void channel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Staying linked", NotificationManager.IMPORTANCE_MIN);
            ch.setDescription("The quiet notification that keeps Orbit Messages linked to Google Messages.");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
    }

    static Notification build(Context c, String text) {
        channel(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle("Orbit Messages")
                .setContentText(text)
                .setContentIntent(pi)
                .setOngoing(true)
                .setShowWhen(false)
                .setColor(0xFFFF7A1A)
                .build();
    }

    static String words(String stateJson) {
        try {
            String s = new JSONObject(stateJson).optString("state");
            switch (s) {
                case "connected": return "Linked to Google Messages";
                case "connecting": case "starting": return "Connecting to Google Messages…";
                case "phone_offline": return "Waiting for your phone's connection";
                case "other_session": return "Messages for Web is open somewhere else";
                case "logged_out": case "unlinked": return "Not linked. Open the app to link again.";
                case "error": return "Can't reach Google Messages right now";
                default: return "Linked to Google Messages";
            }
        } catch (Exception e) {
            return "Linked to Google Messages";
        }
    }

    static void update(Context c, String stateJson) {
        try {
            c.getSystemService(NotificationManager.class).notify(ID, build(c, words(stateJson)));
        } catch (Exception ignored) { }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        OrbitApp app = OrbitApp.get(this);
        Notification n = build(this, words(app.engine.state()));
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            else startForeground(ID, n);
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        running = true;
        app.ensureStarted();
        return START_STICKY;
    }

    @Override public void onDestroy() {
        running = false;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
