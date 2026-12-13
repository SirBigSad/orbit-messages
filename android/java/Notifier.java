package com.sirbigsad.orbitmessages;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.Map;

/** Shows a notification for each new text, with Reply and Mark as read. */
public class Notifier {
    static final String CHANNEL = "messages";
    static final String KEY_REPLY = "reply";

    private final Context c;
    private final NotificationManager nm;
    private final Map<String, String> names = new HashMap<>();
    private final Map<String, Boolean> groups = new HashMap<>();
    private final Map<String, ArrayDeque<String[]>> lines = new HashMap<>();
    private final Map<String, String> lastId = new HashMap<>();
    private final LinkedHashSet<String> seen = new LinkedHashSet<>();
    volatile String activeConv = "";
    volatile boolean visible;

    Notifier(Context c) {
        this.c = c.getApplicationContext();
        this.nm = this.c.getSystemService(NotificationManager.class);
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
        if (ch == null) {
            ch = new NotificationChannel(CHANNEL, "Messages", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("New texts");
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
    }

    static int idFor(String conv) { return 1000 + (conv.hashCode() & 0x3fffffff); }

    synchronized void onEvent(String kind, String data) throws Exception {
        if ("conv".equals(kind)) {
            JSONObject o = new JSONObject(data);
            String id = o.optString("id");
            if (id.isEmpty()) return;
            names.put(id, o.optString("name"));
            groups.put(id, o.optBoolean("group"));
            if (!o.optBoolean("unread") && lines.containsKey(id)) cancel(id);
        } else if ("msg".equals(kind)) {
            JSONObject m = new JSONObject(data);
            String conv = m.optString("conv");
            String id = m.optString("id");
            if (conv.isEmpty() || id.isEmpty()) return;
            if (m.optBoolean("fromMe")) {
                if (!m.optBoolean("old")) cancel(conv);
                return;
            }
            if (m.optBoolean("old") || m.optBoolean("notice")) return;
            if (seen.contains(id)) return;
            seen.add(id);
            if (seen.size() > 600) { Iterator<String> it = seen.iterator(); it.next(); it.remove(); }
            if (visible && conv.equals(activeConv)) return;
            SharedPreferences p = OrbitApp.prefs(c);
            if (!p.getBoolean("notify", true)) return;
            ArrayDeque<String[]> q = lines.get(conv);
            if (q == null) { q = new ArrayDeque<>(); lines.put(conv, q); }
            String sender = m.optString("sender");
            if (sender.isEmpty()) sender = names.containsKey(conv) ? names.get(conv) : "New message";
            q.add(new String[]{sender, preview(m), String.valueOf(m.optLong("ts", System.currentTimeMillis()))});
            while (q.size() > 7) q.removeFirst();
            lastId.put(conv, id);
            post(conv, true);
        } else if ("state".equals(kind)) {
            JSONObject o = new JSONObject(data);
            if ("logged_out".equals(o.optString("state"))) linkEnded();
        }
    }

    static String preview(JSONObject m) {
        String text = m.optString("text");
        JSONArray media = m.optJSONArray("media");
        if (media != null && media.length() > 0) {
            String mime = media.optJSONObject(0).optString("mime");
            String what = mime.startsWith("image/") ? "Photo" : mime.startsWith("video/") ? "Video"
                    : mime.startsWith("audio/") ? "Voice message" : "File";
            return text.isEmpty() ? what : what + " · " + text;
        }
        return text.isEmpty() ? "New message" : text;
    }

    void setActive(String conv) {
        activeConv = conv == null ? "" : conv;
        if (!activeConv.isEmpty()) synchronized (this) { cancel(activeConv); }
    }

    synchronized void cancel(String conv) {
        lines.remove(conv);
        nm.cancel(idFor(conv));
    }

    @SuppressWarnings("deprecation")
    private void post(String conv, boolean alert) {
        ArrayDeque<String[]> q = lines.get(conv);
        if (q == null || q.isEmpty()) return;
        SharedPreferences p = OrbitApp.prefs(c);
        String title = names.containsKey(conv) && !names.get(conv).isEmpty() ? names.get(conv) : q.getLast()[0];
        boolean group = Boolean.TRUE.equals(groups.get(conv));

        Notification.MessagingStyle style;
        if (Build.VERSION.SDK_INT >= 28) {
            style = new Notification.MessagingStyle(new Person.Builder().setName("You").build());
            for (String[] l : q) {
                style.addMessage(new Notification.MessagingStyle.Message(l[1], Long.parseLong(l[2]),
                        new Person.Builder().setName(l[0]).build()));
            }
            style.setGroupConversation(group);
        } else {
            style = new Notification.MessagingStyle("You");
            for (String[] l : q) style.addMessage(l[1], Long.parseLong(l[2]), l[0]);
        }
        if (group) style.setConversationTitle(title);

        Intent open = new Intent(c, MainActivity.class).putExtra("conv", conv)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(c, idFor(conv), open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification.Builder b = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(0xFFFF7A1A)
                .setStyle(style)
                .setContentTitle(title)
                .setContentText(q.getLast()[1])
                .setContentIntent(openPi)
                .setAutoCancel(true)
                .setOnlyAlertOnce(!alert)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setWhen(Long.parseLong(q.getLast()[2]))
                .setShowWhen(true);

        if (p.getBoolean("notifReply", true)) {
            Intent reply = new Intent(c, ReplyReceiver.class).setAction(ReplyReceiver.REPLY).putExtra("conv", conv);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent replyPi = PendingIntent.getBroadcast(c, idFor(conv), reply, flags);
            RemoteInput ri = new RemoteInput.Builder(KEY_REPLY).setLabel("Reply to " + title).build();
            b.addAction(new Notification.Action.Builder(null, "Reply", replyPi).addRemoteInput(ri).setAllowGeneratedReplies(true).build());
        }
        Intent read = new Intent(c, ReplyReceiver.class).setAction(ReplyReceiver.READ)
                .putExtra("conv", conv).putExtra("msg", lastId.get(conv));
        PendingIntent readPi = PendingIntent.getBroadcast(c, idFor(conv) + 1, read,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        b.addAction(new Notification.Action.Builder(null, "Mark as read", readPi).build());

        if (p.getBoolean("hideText", false)) {
            b.setVisibility(Notification.VISIBILITY_PRIVATE);
            b.setPublicVersion(new Notification.Builder(c, CHANNEL)
                    .setSmallIcon(R.drawable.ic_notify).setColor(0xFFFF7A1A)
                    .setContentTitle("New message").setContentText("Unlock to read it").build());
        }
        try { nm.notify(idFor(conv), b.build()); } catch (SecurityException ignored) { }
    }

    /** After a reply from the notification. */
    synchronized void replied(String conv, String text, boolean ok) {
        if (ok) { cancel(conv); return; }
        ArrayDeque<String[]> q = lines.get(conv);
        if (q == null) { q = new ArrayDeque<>(); lines.put(conv, q); }
        q.add(new String[]{"You", "Not sent: " + text, String.valueOf(System.currentTimeMillis())});
        post(conv, false);
    }

    private void linkEnded() {
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, 7, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify).setColor(0xFFFF7A1A)
                .setContentTitle("Orbit Messages was unlinked")
                .setContentText("Open the app to link it to Google Messages again.")
                .setContentIntent(pi).setAutoCancel(true).build();
        try { nm.notify(7, n); } catch (SecurityException ignored) { }
    }
}
