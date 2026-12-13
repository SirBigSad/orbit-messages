package com.sirbigsad.orbitmessages;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.net.Uri;
import android.os.Build;
import android.provider.ContactsContract;
import android.telephony.SmsManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * "On this phone" mode: no Google sign-in and no pairing.
 * Texts come from two places on the phone itself: Google Messages' notifications (RCS and SMS as they arrive)
 * and the phone's own store of SMS and picture messages (history). Replies go back out through the
 * notification when there is one, so Google Messages sends them; otherwise as a plain SMS.
 * It hands the screens the same shapes of data as the pairing engine, so the screens don't change.
 */
public class LocalEngine {
    static class Incoming { String sender = "", text = "", mime; boolean me, photo; long ts; }

    private static class Conv {
        String key, name = "", preview = "", previewName = "", raw;
        boolean group, rcs, fromMe, threadUnread;
        long ts, tid = -1, lastIn;
        List<String[]> people = new ArrayList<>(); // {name, number}
    }

    private static class Db extends SQLiteOpenHelper {
        Db(Context c) { super(c, "local.db", null, 1); }
        @Override public void onCreate(SQLiteDatabase d) {
            d.execSQL("CREATE TABLE cap(id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, sender TEXT, body TEXT, ts INTEGER, me INTEGER, st TEXT, mime TEXT, h TEXT UNIQUE)");
            d.execSQL("CREATE INDEX cap_conv ON cap(conv, ts)");
            d.execSQL("CREATE TABLE nconv(k TEXT PRIMARY KEY, title TEXT, grp INTEGER, ts INTEGER, seen INTEGER, number TEXT)");
        }
        @Override public void onUpgrade(SQLiteDatabase d, int a, int b) { }
    }

    private static final Uri SMS = Uri.parse("content://sms");
    private static final Uri MMS = Uri.parse("content://mms");
    private static final long NEAR = 180000;

    private final Context c;
    private final OrbitApp app;
    private final Db db;
    private final Map<String, Long> threadOf = new ConcurrentHashMap<>();
    private final Map<String, String> rawOf = new ConcurrentHashMap<>();
    private final Map<String, String> nameCache = new ConcurrentHashMap<>();
    private final Map<String, String> canon = new ConcurrentHashMap<>();
    private final StringBuilder logBuf = new StringBuilder();
    private boolean observing;
    private long lastResync;

    LocalEngine(OrbitApp app) {
        this.app = app;
        this.c = app;
        this.db = new Db(app);
    }

    // ---------- mode and setup ----------

    boolean active() { return "phone".equals(OrbitApp.prefs(c).getString("mode", "")); }

    void enable() {
        if (OrbitApp.prefs(c).getLong("since", 0) == 0) OrbitApp.prefs(c).edit().putLong("since", System.currentTimeMillis()).apply();
        OrbitApp.prefs(c).edit().putString("mode", "phone").apply();
        start();
        changed();
    }

    void disable() {
        OrbitApp.prefs(c).edit().remove("mode").apply();
    }

    private long since() { return OrbitApp.prefs(c).getLong("since", 0); }

    private boolean has(String perm) { return c.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED; }

    String status() {
        JSONObject o = new JSONObject();
        try {
            o.put("listener", NotifListener.enabled(c));
            o.put("sms", has(Manifest.permission.READ_SMS));
            o.put("send", has(Manifest.permission.SEND_SMS));
            o.put("contacts", has(Manifest.permission.READ_CONTACTS));
            boolean gm = false;
            try { c.getPackageManager().getPackageInfo(NotifListener.GM, 0); gm = true; } catch (Exception ignored) { }
            o.put("gm", gm);
        } catch (Exception ignored) { }
        return o.toString();
    }

    String state() {
        JSONObject o = new JSONObject();
        try {
            boolean ok = NotifListener.enabled(c);
            o.put("state", ok ? "connected" : "needs");
            o.put("detail", ok ? "" : "Notification access is off");
            o.put("email", "");
            o.put("linked", true);
            o.put("mode", "phone");
        } catch (Exception ignored) { }
        return o.toString();
    }

    void changed() { if (active()) app.onEvent("state", state()); }

    /** Watches the phone's text store so new SMS show up right away. */
    void start() {
        if (observing || !has(Manifest.permission.READ_SMS)) return;
        try {
            c.getContentResolver().registerContentObserver(Uri.parse("content://mms-sms/"), true, new ContentObserver(app.main) {
                @Override public void onChange(boolean self) {
                    long now = System.currentTimeMillis();
                    if (now - lastResync < 700) return;
                    lastResync = now;
                    app.main.postDelayed(() -> { if (active()) app.onEvent("resync", "{}"); }, 600);
                }
            });
            observing = true;
        } catch (Exception e) { log("observer: " + e); }
    }

    synchronized void log(String line) {
        logBuf.append(new java.text.SimpleDateFormat("MM-dd HH:mm:ss", java.util.Locale.US).format(new java.util.Date())).append(' ').append(line).append('\n');
        if (logBuf.length() > 60000) logBuf.delete(0, logBuf.length() - 40000);
    }

    synchronized String logTail() { return "On-this-phone mode\n" + status() + "\n" + logBuf; }

    // ---------- small helpers ----------

    static String norm(String number) {
        if (number == null) return "";
        String s = number.trim();
        boolean letters = false;
        StringBuilder d = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= '0' && ch <= '9') d.append(ch);
            else if (Character.isLetter(ch)) letters = true;
        }
        if (letters || d.length() < 3) return s.toLowerCase();
        return d.length() > 10 ? d.substring(d.length() - 10) : d.toString();
    }

    private static boolean looksNumber(String s) {
        if (s == null) return false;
        int digits = 0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= '0' && ch <= '9') digits++;
            else if (" +()-.".indexOf(ch) < 0) return false;
        }
        return digits >= 3;
    }

    private static String first(String name) {
        if (name == null) return "";
        int i = name.trim().indexOf(' ');
        return i > 0 ? name.trim().substring(0, i) : name.trim();
    }

    private String contactName(String number) {
        if (number == null || number.isEmpty()) return "";
        String k = norm(number);
        String hit = nameCache.get(k);
        if (hit != null) return hit;
        String name = "";
        if (has(Manifest.permission.READ_CONTACTS)) {
            try (Cursor cur = c.getContentResolver().query(Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number)),
                    new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME}, null, null, null)) {
                if (cur != null && cur.moveToFirst() && cur.getString(0) != null) name = cur.getString(0);
            } catch (Exception ignored) { }
        }
        nameCache.put(k, name);
        return name;
    }

    private String numberForName(String name) {
        if (name == null || name.isEmpty() || !has(Manifest.permission.READ_CONTACTS)) return null;
        Set<String> seen = new HashSet<>();
        String raw = null;
        try (Cursor cur = c.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{ContactsContract.CommonDataKinds.Phone.NUMBER},
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + "=?", new String[]{name}, null)) {
            while (cur != null && cur.moveToNext()) {
                String n = cur.getString(0);
                if (n == null) continue;
                if (seen.add(norm(n))) raw = n;
            }
        } catch (Exception ignored) { }
        return seen.size() == 1 ? raw : null;
    }

    private static String str(Cursor cur, String col) {
        int i = cur.getColumnIndex(col);
        if (i < 0 || cur.isNull(i)) return "";
        String s = cur.getString(i);
        return s == null ? "" : s;
    }

    private static long num(Cursor cur, String col) {
        int i = cur.getColumnIndex(col);
        return i < 0 || cur.isNull(i) ? 0 : cur.getLong(i);
    }

    // ---------- from Google Messages' notifications ----------

    /** Which chat a notification belongs to. One person with a known number shares a chat with their SMS history. */
    String convFor(String title, boolean group, String tel) {
        if (group) return "n" + Integer.toHexString(("g:" + title).hashCode());
        String number = tel;
        if (number == null && looksNumber(title)) number = title;
        if (number == null) number = numberForName(title);
        if (number != null) {
            String k = "p" + norm(number);
            if (!rawOf.containsKey(k)) rawOf.put(k, number);
            return k;
        }
        return "n" + Integer.toHexString(("d:" + title).hashCode());
    }

    /** Looks for the same text in the phone's SMS store. Returns its id, or -1. */
    private long findSms(String body, long ts, boolean me) {
        if (!has(Manifest.permission.READ_SMS) || body == null || body.isEmpty()) return -1;
        try (Cursor cur = c.getContentResolver().query(SMS, new String[]{"_id", "type"},
                "body=? AND date>? AND date<?", new String[]{body, String.valueOf(ts - NEAR), String.valueOf(ts + NEAR)}, "date DESC")) {
            while (cur != null && cur.moveToNext()) {
                boolean inbox = cur.getInt(1) == 1;
                if (inbox != me) return cur.getLong(0);
            }
        } catch (Exception ignored) { }
        return -1;
    }

    /** Stores what a notification showed. Returns true if anything in it was new. */
    synchronized boolean capture(String conv, String title, boolean group, List<Incoming> list, boolean startup) {
        SQLiteDatabase d = db.getWritableDatabase();
        boolean any = false, waited = startup;
        long newest = 0;
        List<JSONObject> out = new ArrayList<>();
        for (Incoming in : list) {
            String body = in.text.isEmpty() && in.photo ? "Photo. Open Google Messages to see it." : in.text;
            String h = conv + "|" + in.ts + "|" + (in.me ? 1 : 0) + "|" + body.hashCode();
            try (Cursor cur = d.rawQuery("SELECT 1 FROM cap WHERE h=?", new String[]{h})) {
                if (cur.moveToFirst()) continue;
            }
            if (in.me) {
                // Our own reply coming back in the notification: it's already on screen.
                try (Cursor cur = d.rawQuery("SELECT id FROM cap WHERE conv=? AND me=1 AND body=? AND ts>?",
                        new String[]{conv, body, String.valueOf(in.ts - NEAR)})) {
                    if (cur.moveToFirst()) continue;
                }
                if (findSms(body, in.ts, true) >= 0) continue;
            } else {
                if (!waited) { waited = true; try { Thread.sleep(700); } catch (InterruptedException ignored) { } }
                long sms = findSms(body, in.ts, false);
                if (sms >= 0) {
                    // A plain SMS: the phone's own store has it, so don't keep a second copy.
                    any = true;
                    newest = Math.max(newest, in.ts);
                    boolean old = startup || in.ts < since();
                    try {
                        JSONObject m = new JSONObject();
                        m.put("id", "s" + sms); m.put("conv", conv); m.put("ts", in.ts); m.put("fromMe", false);
                        m.put("sender", in.sender); m.put("status", "received"); m.put("text", body); m.put("sms", true);
                        if (old) m.put("old", true);
                        out.add(m);
                    } catch (Exception ignored) { }
                    continue;
                }
            }
            ContentValues v = new ContentValues();
            v.put("conv", conv); v.put("sender", in.sender); v.put("body", body); v.put("ts", in.ts);
            v.put("me", in.me ? 1 : 0); v.put("st", in.me ? "sent" : "received"); v.put("h", h);
            if (in.mime != null) v.put("mime", in.mime);
            long id = d.insertWithOnConflict("cap", null, v, SQLiteDatabase.CONFLICT_IGNORE);
            if (id < 0) continue;
            any = true;
            newest = Math.max(newest, in.ts);
            try {
                JSONObject m = capJson("c" + id, conv, in.sender, body, in.ts, in.me, in.me ? "sent" : "received");
                if (startup || in.ts < since()) m.put("old", true);
                out.add(m);
            } catch (Exception ignored) { }
        }
        if (!any) return false;
        touch(conv, title, group, newest, rawOf.get(conv));
        emitConv(conv);
        for (JSONObject m : out) app.onEvent("msg", m.toString());
        return true;
    }

    private void touch(String conv, String title, boolean group, long ts, String number) {
        SQLiteDatabase d = db.getWritableDatabase();
        ContentValues v = new ContentValues();
        v.put("k", conv);
        v.put("seen", 0);
        v.put("ts", 0);
        d.insertWithOnConflict("nconv", null, v, SQLiteDatabase.CONFLICT_IGNORE);
        ContentValues u = new ContentValues();
        if (title != null && !title.isEmpty()) u.put("title", title);
        u.put("grp", group ? 1 : 0);
        if (number != null) u.put("number", number);
        d.update("nconv", u, "k=?", new String[]{conv});
        d.execSQL("UPDATE nconv SET ts=MAX(IFNULL(ts,0), ?) WHERE k=?", new Object[]{ts, conv});
    }

    /** Marks a chat as read in this app. */
    void seen(String conv, boolean fromGoogle) {
        if (conv == null || conv.isEmpty()) return;
        SQLiteDatabase d = db.getWritableDatabase();
        ContentValues v = new ContentValues();
        v.put("k", conv); v.put("seen", 0); v.put("ts", 0);
        d.insertWithOnConflict("nconv", null, v, SQLiteDatabase.CONFLICT_IGNORE);
        d.execSQL("UPDATE nconv SET seen=? WHERE k=?", new Object[]{System.currentTimeMillis(), conv});
        emitConv(conv);
    }

    private JSONObject capJson(String id, String conv, String sender, String body, long ts, boolean me, String st) throws Exception {
        JSONObject m = new JSONObject();
        m.put("id", id); m.put("conv", conv); m.put("ts", ts); m.put("fromMe", me);
        if (!me && sender != null && !sender.isEmpty()) m.put("sender", sender);
        m.put("status", st == null ? (me ? "sent" : "received") : st);
        m.put("code", 0);
        m.put("text", body == null ? "" : body);
        return m;
    }

    private void emitConv(String conv) {
        try {
            JSONObject o = find(conv);
            if (o != null) app.onEvent("conv", o.toString());
        } catch (Exception e) { log("emitConv: " + e); }
    }

    // ---------- the chat list ----------

    private String canonical(String id) {
        String hit = canon.get(id);
        if (hit != null) return hit;
        String a = "";
        try (Cursor cur = c.getContentResolver().query(Uri.parse("content://mms-sms/canonical-address/" + id), null, null, null, null)) {
            if (cur != null && cur.moveToFirst()) a = str(cur, "address");
        } catch (Exception ignored) { }
        if (!a.isEmpty()) canon.put(id, a);
        return a;
    }

    /** Latest SMS per thread: {date, type, body, address}. */
    private Map<Long, String[]> smsScan() {
        Map<Long, String[]> out = new HashMap<>();
        String[] proj = {"thread_id", "address", "body", "date", "type"};
        Cursor cur = null;
        try {
            try { cur = c.getContentResolver().query(SMS, proj, null, null, "date DESC LIMIT 1500"); }
            catch (Exception e) { cur = c.getContentResolver().query(SMS, proj, null, null, "date DESC"); }
            int rows = 0;
            while (cur != null && cur.moveToNext() && rows++ < 1500) {
                long tid = cur.getLong(0);
                if (out.containsKey(tid)) continue;
                out.put(tid, new String[]{String.valueOf(cur.getLong(3)), String.valueOf(cur.getInt(4)),
                        cur.getString(2) == null ? "" : cur.getString(2), cur.getString(1) == null ? "" : cur.getString(1)});
            }
        } catch (Exception e) { log("sms scan: " + e);
        } finally { if (cur != null) cur.close(); }
        return out;
    }

    private void addPerson(Conv cv, String address) {
        String name = contactName(address);
        cv.people.add(new String[]{name.isEmpty() ? address : name, address});
    }

    private void finishThread(Map<String, Conv> map, Conv cv) {
        if (cv.people.isEmpty()) return;
        if (cv.people.size() == 1) {
            cv.raw = cv.people.get(0)[1];
            cv.key = "p" + norm(cv.raw);
            cv.name = cv.people.get(0)[0];
        } else {
            cv.group = true;
            cv.key = "g" + cv.tid;
            StringBuilder sb = new StringBuilder();
            for (String[] p : cv.people) { if (sb.length() > 0) sb.append(", "); sb.append(first(p[0])); }
            cv.name = sb.toString();
        }
        Conv was = map.get(cv.key);
        if (was != null && was.ts >= cv.ts) return;
        map.put(cv.key, cv);
        threadOf.put(cv.key, cv.tid);
        if (cv.raw != null) rawOf.put(cv.key, cv.raw);
    }

    private void loadThreads(Map<String, Conv> map) {
        if (!has(Manifest.permission.READ_SMS)) return;
        Map<Long, String[]> latest = smsScan();
        boolean ok = false;
        try (Cursor cur = c.getContentResolver().query(Uri.parse("content://mms-sms/conversations?simple=true"), null, null, null, "date DESC")) {
            int rows = 0;
            while (cur != null && cur.moveToNext() && rows++ < 400) {
                ok = true;
                Conv cv = new Conv();
                cv.tid = num(cur, "_id");
                cv.ts = num(cur, "date");
                if (cv.ts > 0 && cv.ts < 100000000000L) cv.ts *= 1000;
                cv.preview = str(cur, "snippet");
                cv.threadUnread = cur.getColumnIndex("read") >= 0 && num(cur, "read") == 0;
                for (String id : str(cur, "recipient_ids").trim().split("\\s+")) {
                    if (id.isEmpty()) continue;
                    String a = canonical(id);
                    if (!a.isEmpty()) addPerson(cv, a);
                }
                String[] l = latest.get(cv.tid);
                if (l != null && Math.abs(Long.parseLong(l[0]) - cv.ts) < 5000) {
                    cv.fromMe = !"1".equals(l[1]);
                    cv.preview = l[2];
                } else if (cv.preview.isEmpty()) {
                    cv.preview = "Picture message";
                }
                if (cv.people.isEmpty() && l != null && !l[3].isEmpty()) addPerson(cv, l[3]);
                if (cv.threadUnread && !cv.fromMe) cv.lastIn = cv.ts;
                finishThread(map, cv);
            }
        } catch (Exception e) { log("threads: " + e); }
        if (ok) return;
        // Some phones don't offer the thread list: build it from the texts themselves.
        for (Map.Entry<Long, String[]> e : latest.entrySet()) {
            String[] l = e.getValue();
            if (l[3].isEmpty()) continue;
            Conv cv = new Conv();
            cv.tid = e.getKey();
            cv.ts = Long.parseLong(l[0]);
            cv.fromMe = !"1".equals(l[1]);
            cv.preview = l[2];
            addPerson(cv, l[3]);
            finishThread(map, cv);
        }
    }

    private synchronized List<Conv> build() {
        Map<String, Conv> map = new LinkedHashMap<>();
        loadThreads(map);
        SQLiteDatabase d = db.getReadableDatabase();
        Map<String, Object[]> last = new HashMap<>();
        try (Cursor cur = d.rawQuery("SELECT conv, body, MAX(ts), me, sender FROM cap GROUP BY conv", null)) {
            while (cur.moveToNext()) last.put(cur.getString(0), new Object[]{cur.getString(1), cur.getLong(2), cur.getInt(3) == 1, cur.getString(4)});
        }
        Map<String, Long> lastIn = new HashMap<>();
        try (Cursor cur = d.rawQuery("SELECT conv, MAX(ts) FROM cap WHERE me=0 GROUP BY conv", null)) {
            while (cur.moveToNext()) lastIn.put(cur.getString(0), cur.getLong(1));
        }
        Map<String, Long> seen = new HashMap<>();
        try (Cursor cur = d.rawQuery("SELECT k, title, grp, ts, seen, number FROM nconv", null)) {
            while (cur.moveToNext()) {
                String k = cur.getString(0);
                seen.put(k, cur.isNull(4) ? 0 : cur.getLong(4));
                Conv cv = map.get(k);
                Object[] l = last.get(k);
                if (cv == null) {
                    if (l == null) continue;
                    cv = new Conv();
                    cv.key = k;
                    cv.name = cur.getString(1) == null ? "" : cur.getString(1);
                    cv.group = cur.getInt(2) == 1;
                    String number = cur.getString(5);
                    if (number != null && !number.isEmpty()) { cv.raw = number; rawOf.put(k, number); }
                    if (cv.group) {
                        try (Cursor pc = d.rawQuery("SELECT DISTINCT sender FROM cap WHERE conv=? AND me=0 AND sender<>'' LIMIT 6", new String[]{k})) {
                            while (pc.moveToNext()) cv.people.add(new String[]{pc.getString(0), ""});
                        }
                    } else {
                        cv.people.add(new String[]{cv.name, cv.raw == null ? "" : cv.raw});
                    }
                    map.put(k, cv);
                }
                if (l != null && (Long) l[1] > cv.ts + 3000) {
                    cv.ts = (Long) l[1];
                    cv.preview = (String) l[0];
                    cv.fromMe = (Boolean) l[2];
                    cv.rcs = true;
                    if (cv.group && !cv.fromMe && l[3] != null) cv.previewName = (String) l[3];
                }
                Long in = lastIn.get(k);
                if (in != null && in > cv.lastIn) cv.lastIn = in;
            }
        }
        List<Conv> list = new ArrayList<>(map.values());
        long base = since();
        for (Conv cv : list) {
            Long s = seen.get(cv.key);
            cv.threadUnread = cv.lastIn > Math.max(base, s == null ? 0 : s);
        }
        Collections.sort(list, (a, b) -> Long.compare(b.ts, a.ts));
        return list;
    }

    private JSONObject json(Conv cv) throws Exception {
        JSONObject o = new JSONObject();
        o.put("id", cv.key);
        o.put("name", cv.name.isEmpty() ? "Unknown" : cv.name);
        o.put("group", cv.group);
        o.put("rcs", cv.rcs);
        o.put("unread", cv.threadUnread);
        o.put("ts", cv.ts);
        o.put("preview", cv.preview == null ? "" : cv.preview);
        if (!cv.previewName.isEmpty()) o.put("previewName", cv.previewName);
        if (cv.fromMe) o.put("fromMe", true);
        JSONArray people = new JSONArray();
        people.put(new JSONObject().put("id", "me").put("name", "Me").put("me", true));
        for (String[] p : cv.people) {
            JSONObject j = new JSONObject().put("id", p[1].isEmpty() ? p[0] : p[1]).put("name", p[0]).put("first", first(p[0]));
            if (!p[1].isEmpty()) j.put("number", p[1]);
            people.put(j);
        }
        o.put("people", people);
        return o;
    }

    String conversations(String folder, int count, String cursor) throws Exception {
        JSONObject out = new JSONObject();
        JSONArray arr = new JSONArray();
        if (!"archive".equals(folder) && (cursor == null || cursor.isEmpty() || "null".equals(cursor))) {
            for (Conv cv : build()) arr.put(json(cv));
        }
        out.put("convs", arr);
        out.put("cursor", JSONObject.NULL);
        return out.toString();
    }

    private JSONObject find(String id) throws Exception {
        for (Conv cv : build()) if (cv.key.equals(id)) return json(cv);
        String raw = rawOf.get(id);
        if (raw == null) return null;
        Conv cv = new Conv();
        cv.key = id; cv.raw = raw;
        addPerson(cv, raw);
        cv.name = cv.people.get(0)[0];
        return json(cv);
    }

    String conversation(String id) throws Exception {
        JSONObject o = find(id);
        if (o == null) throw new Exception("That chat isn't on this phone");
        return o.toString();
    }

    // ---------- messages in one chat ----------

    private JSONObject mmsJson(String conv, long id, long ts, boolean me, boolean group) throws Exception {
        JSONObject m = new JSONObject();
        m.put("id", "m" + id); m.put("conv", conv); m.put("ts", ts); m.put("fromMe", me);
        m.put("status", me ? "sent" : "received"); m.put("code", 0); m.put("sms", true);
        StringBuilder text = new StringBuilder();
        JSONArray media = new JSONArray();
        try (Cursor cur = c.getContentResolver().query(Uri.parse("content://mms/part"), new String[]{"_id", "ct", "text", "name"},
                "mid=?", new String[]{String.valueOf(id)}, null)) {
            while (cur != null && cur.moveToNext()) {
                String ct = cur.getString(1) == null ? "" : cur.getString(1);
                if (ct.equals("text/plain")) {
                    if (cur.getString(2) != null) { if (text.length() > 0) text.append('\n'); text.append(cur.getString(2)); }
                } else if (ct.startsWith("image/") || ct.startsWith("video/") || ct.startsWith("audio/")) {
                    JSONObject one = new JSONObject().put("id", "part:" + cur.getLong(0)).put("key", "local").put("mime", ct);
                    if (cur.getString(3) != null) one.put("name", cur.getString(3));
                    media.put(one);
                }
            }
        } catch (Exception ignored) { }
        if (text.length() > 0) m.put("text", text.toString());
        if (media.length() > 0) m.put("media", media);
        if (!me && group) {
            try (Cursor cur = c.getContentResolver().query(Uri.parse("content://mms/" + id + "/addr"), new String[]{"address", "type"}, "type=137", null, null)) {
                if (cur != null && cur.moveToFirst() && cur.getString(0) != null) {
                    String a = cur.getString(0);
                    String n = contactName(a);
                    m.put("sender", n.isEmpty() ? a : n);
                    m.put("from", a);
                }
            } catch (Exception ignored) { }
        }
        if (text.length() == 0 && media.length() == 0) m.put("text", "Picture message. Open Google Messages to see it.");
        return m;
    }

    String messages(String conv, int count, String cursor) throws Exception {
        long before = Long.MAX_VALUE;
        if (cursor != null && cursor.startsWith("{")) before = new JSONObject(cursor).optLong("ts", Long.MAX_VALUE);
        if (count <= 0) count = 40;
        if (threadOf.isEmpty()) build();
        List<JSONObject> all = new ArrayList<>();
        Long tid = threadOf.get(conv);
        boolean group = conv.startsWith("g") || conv.startsWith("n");
        if (tid != null && has(Manifest.permission.READ_SMS)) {
            ContentResolver cr = c.getContentResolver();
            Cursor cur = null;
            try {
                String[] proj = {"_id", "body", "date", "type"};
                String[] args = {String.valueOf(tid), String.valueOf(before)};
                try { cur = cr.query(SMS, proj, "thread_id=? AND date<?", args, "date DESC LIMIT " + count); }
                catch (Exception e) { cur = cr.query(SMS, proj, "thread_id=? AND date<?", args, "date DESC"); }
                int rows = 0;
                while (cur != null && cur.moveToNext() && rows++ < count) {
                    int type = cur.getInt(3);
                    JSONObject m = new JSONObject();
                    m.put("id", "s" + cur.getLong(0)); m.put("conv", conv); m.put("ts", cur.getLong(2));
                    m.put("fromMe", type != 1);
                    m.put("status", type == 1 ? "received" : type == 5 ? "failed" : type == 4 || type == 6 ? "sending" : "sent");
                    m.put("code", 0); m.put("sms", true);
                    m.put("text", cur.getString(1) == null ? "" : cur.getString(1));
                    all.add(m);
                }
            } catch (Exception e) { log("sms read: " + e);
            } finally { if (cur != null) cur.close(); }
            cur = null;
            try {
                String[] proj = {"_id", "date", "msg_box"};
                String[] args = {String.valueOf(tid), String.valueOf(before == Long.MAX_VALUE ? Long.MAX_VALUE / 2000 : before / 1000)};
                try { cur = cr.query(MMS, proj, "thread_id=? AND date<?", args, "date DESC LIMIT " + count); }
                catch (Exception e) { cur = cr.query(MMS, proj, "thread_id=? AND date<?", args, "date DESC"); }
                int rows = 0;
                while (cur != null && cur.moveToNext() && rows++ < count) {
                    all.add(mmsJson(conv, cur.getLong(0), cur.getLong(1) * 1000, cur.getInt(2) != 1, conv.startsWith("g")));
                }
            } catch (Exception e) { log("mms read: " + e);
            } finally { if (cur != null) cur.close(); }
        }
        List<JSONObject> fromStore = new ArrayList<>(all);
        try (Cursor cur = db.getReadableDatabase().rawQuery("SELECT id, sender, body, ts, me, st FROM cap WHERE conv=? AND ts<? ORDER BY ts DESC LIMIT " + count,
                new String[]{conv, String.valueOf(before)})) {
            while (cur.moveToNext()) {
                String body = cur.getString(2) == null ? "" : cur.getString(2);
                long ts = cur.getLong(3);
                boolean me = cur.getInt(4) == 1;
                boolean dup = false;
                for (JSONObject s : fromStore) {
                    if (s.optBoolean("fromMe") == me && body.trim().equals(s.optString("text").trim()) && Math.abs(s.optLong("ts") - ts) < NEAR) { dup = true; break; }
                }
                if (dup) continue;
                JSONObject m = capJson("c" + cur.getLong(0), conv, group ? cur.getString(1) : "", body, ts, me, cur.getString(5));
                all.add(m);
            }
        }
        Collections.sort(all, (a, b) -> Long.compare(b.optLong("ts"), a.optLong("ts")));
        boolean more = all.size() >= count;
        if (all.size() > count) all = all.subList(0, count);
        Collections.reverse(all);
        JSONObject out = new JSONObject();
        JSONArray arr = new JSONArray();
        for (JSONObject m : all) arr.put(m);
        out.put("msgs", arr);
        out.put("cursor", more && !all.isEmpty() ? new JSONObject().put("ts", all.get(0).optLong("ts")) : JSONObject.NULL);
        out.put("total", arr.length());
        return out.toString();
    }

    InputStream media(String id) throws Exception {
        if (id == null || !id.startsWith("part:")) throw new Exception("That file isn't on this phone");
        return c.getContentResolver().openInputStream(Uri.parse("content://mms/part/" + Long.parseLong(id.substring(5))));
    }

    // ---------- sending ----------

    /** Returns a temporary id; the real message follows as an event. */
    String send(String conv, String text) throws Exception {
        final String tmp = "t" + System.nanoTime();
        final long now = System.currentTimeMillis();
        if (NotifListener.reply(c, conv, text)) {
            ContentValues v = new ContentValues();
            v.put("conv", conv); v.put("sender", ""); v.put("body", text); v.put("ts", now); v.put("me", 1); v.put("st", "sent");
            v.put("h", conv + "|" + now + "|1|" + text.hashCode());
            long id = db.getWritableDatabase().insert("cap", null, v);
            touch(conv, null, conv.startsWith("n") && isGroup(conv), now, rawOf.get(conv));
            seenQuiet(conv, now);
            JSONObject m = capJson("c" + id, conv, "", text, now, true, "sent");
            m.put("tmp", tmp);
            app.onEvent("msg", m.toString());
            log("sent through Google Messages' notification");
            return tmp;
        }
        final String raw = rawOf.get(conv);
        if (conv.startsWith("p") && raw != null) {
            if (!has(Manifest.permission.SEND_SMS)) throw new Exception("Allow Orbit to send texts first: Settings, then Check setup");
            SmsManager sm = Build.VERSION.SDK_INT >= 31 ? c.getSystemService(SmsManager.class) : SmsManager.getDefault();
            ArrayList<String> parts = sm.divideMessage(text);
            sm.sendMultipartTextMessage(raw, null, parts, null, null);
            seenQuiet(conv, now);
            log("sent as a plain SMS");
            app.io.execute(() -> {
                long id = -1;
                for (int i = 0; i < 10 && id < 0; i++) {
                    try { Thread.sleep(400); } catch (InterruptedException ignored) { }
                    id = findSms(text, System.currentTimeMillis(), true);
                }
                try {
                    JSONObject m = capJson(id >= 0 ? "s" + id : "x" + tmp, conv, "", text, now, true, "sent");
                    m.put("tmp", tmp); m.put("sms", true);
                    app.onEvent("msg", m.toString());
                } catch (Exception ignored) { }
            });
            return tmp;
        }
        throw new Exception("There's no fresh alert from this chat to reply through. Open it in Google Messages.");
    }

    private boolean isGroup(String conv) {
        try (Cursor cur = db.getReadableDatabase().rawQuery("SELECT grp FROM nconv WHERE k=?", new String[]{conv})) {
            return cur.moveToFirst() && cur.getInt(0) == 1;
        }
    }

    private void seenQuiet(String conv, long ts) {
        SQLiteDatabase d = db.getWritableDatabase();
        ContentValues v = new ContentValues();
        v.put("k", conv); v.put("seen", 0); v.put("ts", 0);
        d.insertWithOnConflict("nconv", null, v, SQLiteDatabase.CONFLICT_IGNORE);
        d.execSQL("UPDATE nconv SET seen=? WHERE k=?", new Object[]{ts, conv});
    }

    /** "rcs" when a reply would go through Google Messages, "sms" when it would go as a plain text, "" when it can't. */
    String route(String conv) {
        if (NotifListener.canReply(conv)) return "gm";
        return conv.startsWith("p") && rawOf.get(conv) != null ? "sms" : "";
    }

    // ---------- people ----------

    String contacts() throws Exception {
        JSONArray all = new JSONArray(), top = new JSONArray();
        if (has(Manifest.permission.READ_CONTACTS)) {
            Set<String> seen = new HashSet<>();
            try (Cursor cur = c.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER,
                            ContactsContract.CommonDataKinds.Phone.STARRED},
                    null, null, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " COLLATE NOCASE")) {
                while (cur != null && cur.moveToNext()) {
                    String name = cur.getString(0), number = cur.getString(1);
                    if (number == null || number.isEmpty()) continue;
                    if (name == null || name.isEmpty()) name = number;
                    if (!seen.add(name + "|" + norm(number))) continue;
                    JSONObject o = new JSONObject().put("name", name).put("raw", number).put("number", number);
                    all.put(o);
                    if (cur.getInt(2) == 1 && top.length() < 12) top.put(o);
                }
            }
        }
        return new JSONObject().put("top", top).put("all", all).toString();
    }

    String startChat(String numbersJson) throws Exception {
        JSONArray a = new JSONArray(numbersJson);
        if (a.length() != 1) throw new Exception("Start group chats in Google Messages. They show up here once someone texts.");
        String number = a.getString(0);
        String k = "p" + norm(number);
        rawOf.put(k, number);
        JSONObject o = find(k);
        if (o == null) throw new Exception("Couldn't open that chat");
        return o.toString();
    }
}
