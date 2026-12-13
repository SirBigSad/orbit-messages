package com.sirbigsad.orbitmessages;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Reads Google Messages' own notifications on this phone, and replies through them.
 * This is the same door Android Auto and watches use, so replies leave as RCS when the chat is RCS.
 */
public class NotifListener extends NotificationListenerService {
    static final String GM = "com.google.android.apps.messaging";

    /** A way to answer one chat: the Reply button of its Google Messages notification. */
    static class Handle {
        PendingIntent intent;
        RemoteInput[] inputs;
        PendingIntent markRead;
        String sbnKey;
        boolean live;
    }

    static volatile NotifListener self;
    static final Map<String, Handle> handles = new ConcurrentHashMap<>();

    static boolean enabled(Context c) {
        String flat = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        if (flat == null) return false;
        String me = new ComponentName(c, NotifListener.class).flattenToString();
        String shortMe = new ComponentName(c, NotifListener.class).flattenToShortString();
        for (String s : flat.split(":")) if (s.equals(me) || s.equals(shortMe)) return true;
        return false;
    }

    @Override public void onListenerConnected() {
        self = this;
        final OrbitApp app = OrbitApp.get(this);
        app.io.execute(() -> {
            try {
                StatusBarNotification[] now = getActiveNotifications();
                if (now != null) for (StatusBarNotification s : now) handle(s, true);
            } catch (Throwable t) { app.local.log("listener start: " + t); }
            app.local.changed();
        });
    }

    @Override public void onListenerDisconnected() {
        self = null;
        OrbitApp.get(this).local.changed();
    }

    @Override public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !GM.equals(sbn.getPackageName())) return;
        final OrbitApp app = OrbitApp.get(this);
        app.io.execute(() -> {
            try { handle(sbn, false); } catch (Throwable t) { app.local.log("notification: " + t); }
        });
    }

    @Override public void onNotificationRemoved(StatusBarNotification sbn, RankingMap map, int reason) {
        if (sbn == null || !GM.equals(sbn.getPackageName())) return;
        String key = sbn.getKey();
        for (Map.Entry<String, Handle> e : handles.entrySet()) {
            if (key.equals(e.getValue().sbnKey)) {
                e.getValue().live = false;
                // Google Messages took it away itself, or you tapped it: you've read that chat there.
                if (reason == REASON_APP_CANCEL || reason == REASON_CLICK) {
                    final String conv = e.getKey();
                    final OrbitApp app = OrbitApp.get(this);
                    app.io.execute(() -> app.local.seen(conv, true));
                }
            }
        }
    }

    private void handle(StatusBarNotification sbn, boolean startup) {
        Notification n = sbn.getNotification();
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle ex = n.extras;
        if (ex == null) return;
        Parcelable[] arr = ex.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (arr == null || arr.length == 0) return;
        List<Notification.MessagingStyle.Message> msgs = Notification.MessagingStyle.Message.getMessagesFromBundleArray(arr);
        if (msgs == null || msgs.isEmpty()) return;

        boolean group = ex.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false);
        CharSequence ct = ex.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE);
        CharSequence tt = ex.getCharSequence(Notification.EXTRA_TITLE);
        String title = ct != null && ct.length() > 0 ? ct.toString() : tt == null ? "" : tt.toString();

        List<LocalEngine.Incoming> list = new ArrayList<>();
        String tel = null;
        for (Notification.MessagingStyle.Message m : msgs) {
            LocalEngine.Incoming in = new LocalEngine.Incoming();
            CharSequence who = null;
            if (Build.VERSION.SDK_INT >= 28 && m.getSenderPerson() != null) {
                who = m.getSenderPerson().getName();
                String uri = m.getSenderPerson().getUri();
                if (!group && uri != null && uri.startsWith("tel:")) tel = uri.substring(4);
            } else {
                who = m.getSender();
            }
            in.sender = who == null ? "" : who.toString();
            in.me = in.sender.isEmpty();
            in.text = m.getText() == null ? "" : m.getText().toString();
            in.ts = m.getTimestamp();
            in.photo = m.getDataMimeType() != null && m.getDataUri() != null;
            in.mime = m.getDataMimeType();
            if (in.text.isEmpty() && !in.photo) continue;
            list.add(in);
        }
        if (title.isEmpty() && !list.isEmpty()) title = list.get(list.size() - 1).sender;
        if (title.isEmpty()) return;

        OrbitApp app = OrbitApp.get(this);
        String conv = app.local.convFor(title, group, tel);

        Handle h = new Handle();
        h.sbnKey = sbn.getKey();
        h.live = true;
        if (n.actions != null) {
            for (Notification.Action a : n.actions) {
                RemoteInput[] ins = a.getRemoteInputs();
                if (ins != null && ins.length > 0 && a.actionIntent != null) {
                    boolean free = false;
                    for (RemoteInput ri : ins) if (ri.getAllowFreeFormInput()) free = true;
                    if (free && h.intent == null) { h.intent = a.actionIntent; h.inputs = ins; }
                } else if (Build.VERSION.SDK_INT >= 28 && a.getSemanticAction() == Notification.Action.SEMANTIC_ACTION_MARK_AS_READ) {
                    h.markRead = a.actionIntent;
                }
            }
        }
        if (h.intent != null) handles.put(conv, h);

        boolean any = app.local.capture(conv, title, group, list, startup);
        if (any && !startup && OrbitApp.prefs(this).getBoolean("hideGoogle", false)) {
            try { cancelNotification(sbn.getKey()); } catch (Throwable ignored) { }
        }
    }

    /** Sends text through the chat's Google Messages notification. False when there's none to use. */
    static boolean reply(Context c, String conv, String text) {
        Handle h = handles.get(conv);
        if (h == null || h.intent == null || h.inputs == null) return false;
        try {
            Intent fill = new Intent();
            Bundle b = new Bundle();
            for (RemoteInput ri : h.inputs) b.putCharSequence(ri.getResultKey(), text);
            RemoteInput.addResultsToIntent(h.inputs, fill, b);
            h.intent.send(c, 0, fill);
            return true;
        } catch (PendingIntent.CanceledException e) {
            handles.remove(conv);
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    static boolean canReply(String conv) {
        Handle h = handles.get(conv);
        return h != null && h.intent != null;
    }
}
