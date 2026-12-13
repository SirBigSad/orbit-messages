package com.sirbigsad.orbitmessages;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/** The app's one screen: a WebView showing the Orbit screens, talking to the engine through "Native". */
public class MainActivity extends Activity implements OrbitApp.Sink {
    static final String ORIGIN = "https://orbit.messages";
    /** The same system bar color as the Ticker launcher. */
    static final int BG = 0xFF0B0E11;
    static final int REQ_LOGIN = 11, REQ_PICK = 12, REQ_CAMERA = 13, REQ_NOTIF = 14, REQ_PHONE = 15;
    private static final String PASS = new String("pass");

    private WebView web;
    private OrbitApp app;
    private boolean ready;
    private String pendingConv;
    private String pickCall, pickConv, pickReply;
    private Uri cameraUri;
    private String shared;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        app = OrbitApp.get(this);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setVerticalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (u.toString().startsWith(ORIGIN)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return serve(r.getUrl());
            }

            @Override public void onPageFinished(WebView v, String url) {
                ready = true;
                flushIntent();
            }
        });
        handleIntent(getIntent());
        web.loadUrl(ORIGIN + "/index.html");
        app.sink = this;
        app.ensureStarted();
        if (!app.local.active() && OrbitApp.keepAlive(this) && app.engine.hasSession()) LinkService.start(this);
    }

    // ---------- files for the WebView ----------

    private WebResourceResponse serve(Uri u) {
        String url = u.toString();
        if (!url.startsWith(ORIGIN)) return null;
        String path = u.getPath() == null ? "/" : u.getPath();
        try {
            if (path.equals("/media")) {
                String id = u.getQueryParameter("id"), key = u.getQueryParameter("key");
                String mime = u.getQueryParameter("mime");
                InputStream body = id != null && id.startsWith("part:") ? app.local.media(id) : new ByteArrayInputStream(app.engine.media(id, key));
                WebResourceResponse res = new WebResourceResponse(mime == null ? "application/octet-stream" : mime, null, body);
                Map<String, String> hd = new HashMap<>();
                hd.put("Cache-Control", "max-age=86400");
                hd.put("Access-Control-Allow-Origin", ORIGIN);
                res.setResponseHeaders(hd);
                return res;
            }
            String name = path.equals("/") ? "index.html" : path.substring(1);
            if (name.contains("..")) return null;
            InputStream in = getAssets().open(name);
            String ext = MimeTypeMap.getFileExtensionFromUrl(name);
            String mime = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css"
                    : name.endsWith(".html") ? "text/html" : name.endsWith(".ttf") ? "font/ttf"
                    : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            return new WebResourceResponse(mime == null ? "application/octet-stream" : mime, "utf-8", in);
        } catch (Exception e) {
            WebResourceResponse res = new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            res.setStatusCodeAndReasonPhrase(404, "Not found");
            return res;
        }
    }

    // ---------- talking to the page ----------

    private void js(String code) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    static String q(String s) { return JSONObject.quote(s == null ? "" : s); }

    private void done(String id, boolean ok, String result) {
        if (id == null) return;
        js("window.App&&App.done(" + q(id) + "," + ok + "," + q(result) + ")");
    }

    @Override public void onEngineEvent(String kind, String data) {
        js("window.App&&App.event(" + q(kind) + "," + q(data) + ")");
    }

    // ---------- the bridge the page calls ----------

    class Bridge {
        @JavascriptInterface public void call(String id, String method, String argsJson) {
            app.io.execute(() -> {
                try {
                    JSONObject a = argsJson == null || argsJson.isEmpty() ? new JSONObject() : new JSONObject(argsJson);
                    String r = run(id, method, a);
                    if (r != null) done(id, true, r);
                } catch (Throwable t) {
                    String msg = t.getMessage();
                    done(id, false, msg == null ? t.getClass().getSimpleName() : msg);
                }
            });
        }

        @JavascriptInterface public String stateNow() { return app.local.active() ? app.local.state() : app.engine.state(); }

        @JavascriptInterface public String prefs() {
            JSONObject o = new JSONObject();
            try {
                o.put("keepAlive", OrbitApp.keepAlive(MainActivity.this));
                o.put("notify", OrbitApp.prefs(MainActivity.this).getBoolean("notify", true));
                o.put("notifReply", OrbitApp.prefs(MainActivity.this).getBoolean("notifReply", true));
                o.put("hideText", OrbitApp.prefs(MainActivity.this).getBoolean("hideText", false));
                o.put("hideGoogle", OrbitApp.prefs(MainActivity.this).getBoolean("hideGoogle", false));
                o.put("batteryFree", batteryFree());
                o.put("notifAllowed", notifAllowed());
                o.put("sdk", Build.VERSION.SDK_INT);
            } catch (Exception ignored) { }
            return o.toString();
        }

        /** Same feel as the Ticker launcher: kind is tick, click or heavy; mode is light or strong. */
        @JavascriptInterface public void haptic(String kind, String mode) {
            runOnUiThread(() -> vibrate(kind, mode));
        }
    }

    /** Actions that work the same in both modes, for setting up "on this phone". */
    private String runSetup(String m, JSONObject a) throws Exception {
        switch (m) {
            case "phoneStatus": return app.local.status();
            case "usePhone":
                LinkService.stop(this);
                app.local.enable();
                return app.local.state();
            case "grantListener":
                runOnUiThread(() -> {
                    try { startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)); }
                    catch (Exception ex) { try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Exception ignored) { } }
                });
                return "ok";
            case "grantPerms":
                runOnUiThread(() -> requestPermissions(Build.VERSION.SDK_INT >= 33
                        ? new String[]{Manifest.permission.READ_SMS, Manifest.permission.SEND_SMS, Manifest.permission.READ_CONTACTS, Manifest.permission.POST_NOTIFICATIONS}
                        : new String[]{Manifest.permission.READ_SMS, Manifest.permission.SEND_SMS, Manifest.permission.READ_CONTACTS}, REQ_PHONE));
                return "ok";
            case "appInfo":
                runOnUiThread(() -> {
                    try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
                });
                return "ok";
        }
        return PASS;
    }

    /** The same actions the screens always use, answered from this phone instead of a Google link. */
    private String runLocal(String m, JSONObject a) throws Exception {
        LocalEngine l = app.local;
        switch (m) {
            case "state": case "start": case "reconnect": l.start(); return l.state();
            case "useHere": case "typing": case "clearMedia": case "cancelLink": return "ok";
            case "unlink": l.disable(); return "ok";
            case "convs": return l.conversations(a.optString("folder", "inbox"), a.optInt("count", 60), a.optString("cursor", ""));
            case "conv": return l.conversation(a.getString("id"));
            case "msgs": return l.messages(a.getString("conv"), a.optInt("count", 40), a.optString("cursor", ""));
            case "send": return l.send(a.getString("conv"), a.getString("text"));
            case "route": return l.route(a.getString("conv"));
            case "read": l.seen(a.getString("conv"), false); app.notifier.cancel(a.getString("conv")); return "ok";
            case "contacts": return l.contacts();
            case "startChat": return l.startChat(a.getJSONArray("numbers").toString());
            case "log": return l.logTail();
            case "react": throw new Exception("Reactions need Google pairing. Use Google Messages for this one.");
            case "delete": throw new Exception("Delete it in Google Messages");
            case "pick": throw new Exception("Photos can't be sent from here yet. Use Google Messages for this one.");
        }
        return PASS;
    }

    private String run(String id, String m, JSONObject a) throws Exception {
        String setup = runSetup(m, a);
        if (setup != PASS) return setup;
        if (app.local.active()) {
            String r = runLocal(m, a);
            if (r != PASS) return r;
        }
        gm.Engine e = app.engine;
        switch (m) {
            case "state": return e.state();
            case "start": e.start(); return e.state();
            case "reconnect": e.reconnect(); return e.state();
            case "useHere": e.useHere(); return "ok";
            case "login":
                runOnUiThread(() -> startActivityForResult(new Intent(this, LoginActivity.class), REQ_LOGIN));
                return "ok";
            case "linkCookies": e.startLink(a.getString("cookies")); return "ok";
            case "cancelLink": e.cancelLink(); return "ok";
            case "retryLink": e.retryLink(); return "ok";
            case "canRetry": return e.canRetryLink() ? "yes" : "no";
            case "unlink":
                try { e.unlink(); } finally { LinkService.stop(this); }
                return "ok";
            case "convs": return e.conversations(a.optString("folder", "inbox"), a.optInt("count", 60), a.optString("cursor", ""));
            case "conv": return e.conversation(a.getString("id"));
            case "msgs": return e.messages(a.getString("conv"), a.optInt("count", 40), a.optString("cursor", ""));
            case "send": return e.send(a.getString("conv"), a.getString("text"), a.optString("reply", ""));
            case "react": e.react(a.getString("conv"), a.getString("msg"), a.getString("emoji"), a.optString("action", "add")); return "ok";
            case "read": e.markRead(a.getString("conv"), a.getString("msg")); return "ok";
            case "typing": e.typing(a.getString("conv"), a.optBoolean("on")); return "ok";
            case "delete": e.deleteMessage(a.getString("msg")); return "ok";
            case "contacts": return e.contacts();
            case "startChat": return e.startChat(a.getJSONArray("numbers").toString(), a.optString("name", ""));
            case "log": return e.logTail(80000);
            case "clearMedia": e.clearMediaCache(); return "ok";
            case "active":
                app.notifier.setActive(a.optString("conv", ""));
                return "ok";
            case "pick": {
                pickCall = id; pickConv = a.getString("conv"); pickReply = a.optString("reply", "");
                String kind = a.optString("kind", "gallery");
                runOnUiThread(() -> {
                    try {
                        if ("camera".equals(kind)) openCamera();
                        else {
                            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE);
                            if ("file".equals(kind)) i.setType("*/*");
                            else { i.setType("*/*"); i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"}); }
                            startActivityForResult(Intent.createChooser(i, "Send"), REQ_PICK);
                        }
                    } catch (Exception ex) {
                        done(pickCall, false, "Couldn't open the picker");
                        pickCall = null;
                    }
                });
                return null;
            }
            case "copy": {
                String text = a.optString("text");
                runOnUiThread(() -> ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE))
                        .setPrimaryClip(ClipData.newPlainText("Message", text)));
                return "ok";
            }
            case "dial":
                startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + a.optString("number"))));
                return "ok";
            case "open":
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(a.getString("url"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return "ok";
            case "save": return saveMedia(a);
            case "setPref": {
                String key = a.getString("key");
                boolean v = a.getBoolean("value");
                OrbitApp.prefs(this).edit().putBoolean(key, v).apply();
                if ("keepAlive".equals(key)) {
                    if (v && e.hasSession()) LinkService.start(this); else LinkService.stop(this);
                }
                return "ok";
            }
            case "askNotifications":
                if (Build.VERSION.SDK_INT >= 33 && !notifAllowed())
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF));
                return "ok";
            case "askBattery":
                if (!batteryFree()) {
                    runOnUiThread(() -> {
                        try {
                            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                        } catch (Exception ex) {
                            try { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (Exception ignored) { }
                        }
                    });
                }
                return "ok";
            case "openNotifSettings": {
                String pkg = a.optString("pkg", getPackageName());
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg));
                    } catch (Exception ex) {
                        try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg))); } catch (Exception ignored) { }
                    }
                });
                return "ok";
            }
            case "openGoogleMessages": {
                Intent i = getPackageManager().getLaunchIntentForPackage("com.google.android.apps.messaging");
                if (i == null) throw new Exception("Google Messages isn't installed");
                startActivity(i);
                return "ok";
            }
            case "shareText": {
                Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, a.getString("text"));
                startActivity(Intent.createChooser(i, a.optString("title", "Share")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return "ok";
            }
            case "exit":
                runOnUiThread(() -> moveTaskToBack(true));
                return "ok";
        }
        throw new Exception("Unknown action " + m);
    }

    /** "light": the phone's own touch feedback (falls back to a short buzz). "strong": always a firmer buzz. Copied from the launcher. */
    private void vibrate(String kind, String mode) {
        boolean strong = "strong".equals(mode);
        if (!strong && web != null) {
            int c = "heavy".equals(kind) ? HapticFeedbackConstants.LONG_PRESS
                : "click".equals(kind) ? HapticFeedbackConstants.VIRTUAL_KEY : HapticFeedbackConstants.KEYBOARD_TAP;
            if (web.performHapticFeedback(c, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING)) return;
        }
        try {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            long ms = "heavy".equals(kind) ? (strong ? 60 : 35) : "click".equals(kind) ? (strong ? 40 : 22) : (strong ? 26 : 12);
            int amp = strong && v.hasAmplitudeControl() ? 255 : VibrationEffect.DEFAULT_AMPLITUDE;
            VibrationEffect ef = VibrationEffect.createOneShot(ms, amp);
            if (!strong && Build.VERSION.SDK_INT >= 33) v.vibrate(ef, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
            else v.vibrate(ef);
        } catch (Exception ignored) { }
    }

    private boolean batteryFree() {
        PowerManager pm = getSystemService(PowerManager.class);
        return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
    }

    private boolean notifAllowed() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    // ---------- photos and files ----------

    private void openCamera() throws Exception {
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        cameraUri = null;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Images.Media.DISPLAY_NAME, "Orbit_" + System.currentTimeMillis() + ".jpg");
            cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            cv.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Orbit Messages");
            cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
            if (cameraUri != null) i.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
        }
        startActivityForResult(i, REQ_CAMERA);
    }

    private void sendPicked(Uri uri, byte[] direct, String directMime) {
        final String call = pickCall, conv = pickConv, reply = pickReply;
        pickCall = null;
        app.io.execute(() -> {
            try {
                byte[] data = direct;
                String mime = directMime, name = "photo.jpg";
                if (uri != null) {
                    mime = getContentResolver().getType(uri);
                    try (Cursor cur = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                        if (cur != null && cur.moveToFirst()) name = cur.getString(0);
                    } catch (Exception ignored) { }
                    try (InputStream in = getContentResolver().openInputStream(uri)) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] buf = new byte[65536];
                        int n;
                        long total = 0;
                        while ((n = in.read(buf)) > 0) {
                            total += n;
                            if (total > 100L * 1024 * 1024) throw new Exception("That file is over 100 MB");
                            out.write(buf, 0, n);
                        }
                        data = out.toByteArray();
                    }
                }
                if (data == null || data.length == 0) throw new Exception("Nothing to send");
                if (mime == null) mime = "application/octet-stream";
                done(call, true, "uploading");
                String tmp = app.engine.sendMedia(conv, data, name, mime, "", reply);
                onEngineEvent("sent_media", new JSONObject().put("conv", conv).put("tmp", tmp).toString());
            } catch (Exception ex) {
                if (call != null) done(call, false, ex.getMessage() == null ? "Couldn't send it" : ex.getMessage());
                onEngineEvent("send_failed", "{\"conv\":" + q(conv) + ",\"error\":" + q(ex.getMessage()) + "}");
            }
        });
    }

    private String saveMedia(JSONObject a) throws Exception {
        if (Build.VERSION.SDK_INT < 29) throw new Exception("Saving needs Android 10 or newer");
        byte[] data;
        if (a.getString("id").startsWith("part:")) {
            try (InputStream in = app.local.media(a.getString("id"))) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                data = bo.toByteArray();
            }
        } else {
            data = app.engine.media(a.getString("id"), a.getString("key"));
        }
        String mime = a.optString("mime", "application/octet-stream");
        String name = a.optString("name", "");
        if (name.isEmpty()) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
            name = "Orbit_" + System.currentTimeMillis() + (ext == null ? "" : "." + ext);
        }
        boolean image = mime.startsWith("image/"), video = mime.startsWith("video/");
        Uri coll = image ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                : video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        ContentValues cv = new ContentValues();
        cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        cv.put(MediaStore.MediaColumns.RELATIVE_PATH, (image ? Environment.DIRECTORY_PICTURES : video ? Environment.DIRECTORY_MOVIES
                : Environment.DIRECTORY_DOWNLOADS) + "/Orbit Messages");
        Uri out = getContentResolver().insert(coll, cv);
        if (out == null) throw new Exception("Couldn't save it");
        try (OutputStream os = getContentResolver().openOutputStream(out)) { os.write(data); }
        return image ? "Saved to Pictures" : video ? "Saved to Movies" : "Saved to Downloads";
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_LOGIN) {
            if (res == RESULT_OK && data != null) {
                String cookies = data.getStringExtra("cookies");
                app.io.execute(() -> {
                    try {
                        app.engine.startLink(cookies);
                        onEngineEvent("login_ok", "{}");
                    } catch (Exception ex) {
                        onEngineEvent("pair_failed", "{\"reason\":\"start\",\"error\":" + q(ex.getMessage()) + "}");
                    }
                });
            } else {
                onEngineEvent("login_cancelled", "{}");
            }
        } else if (req == REQ_PICK) {
            if (res == RESULT_OK && data != null && data.getData() != null) sendPicked(data.getData(), null, null);
            else { done(pickCall, false, "cancelled"); pickCall = null; }
        } else if (req == REQ_CAMERA) {
            if (res == RESULT_OK) {
                if (cameraUri != null) sendPicked(cameraUri, null, null);
                else if (data != null && data.getExtras() != null && data.getExtras().get("data") instanceof android.graphics.Bitmap) {
                    android.graphics.Bitmap bm = (android.graphics.Bitmap) data.getExtras().get("data");
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    bm.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, out);
                    sendPicked(null, out.toByteArray(), "image/jpeg");
                } else { done(pickCall, false, "cancelled"); pickCall = null; }
            } else {
                if (cameraUri != null) try { getContentResolver().delete(cameraUri, null, null); } catch (Exception ignored) { }
                done(pickCall, false, "cancelled");
                pickCall = null;
            }
        }
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        onEngineEvent("prefs", new Bridge().prefs());
        if (req == REQ_PHONE) {
            app.local.start();
            onEngineEvent("phone_status", app.local.status());
        }
    }

    // ---------- opening from a notification or a share ----------

    private void handleIntent(Intent i) {
        if (i == null) return;
        String conv = i.getStringExtra("conv");
        if (conv != null) pendingConv = conv;
        if (Intent.ACTION_SEND.equals(i.getAction())) {
            String text = i.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null) shared = text;
        }
    }

    private void flushIntent() {
        if (!ready) return;
        if (pendingConv != null) { js("window.App&&App.openConv(" + q(pendingConv) + ")"); pendingConv = null; }
        if (shared != null) { js("window.App&&App.shareIn(" + q(shared) + ")"); shared = null; }
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        handleIntent(i);
        flushIntent();
    }

    @Override protected void onResume() {
        super.onResume();
        app.notifier.visible = true;
        app.sink = this;
        app.ensureStarted();
        if (app.local.active()) app.local.changed();
        if (ready) {
            onEngineEvent("phone_status", app.local.status());
            js("window.App&&App.resumed()");
        }
    }

    @Override protected void onPause() {
        app.notifier.visible = false;
        if (ready) js("window.App&&App.paused()");
        super.onPause();
    }

    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("window.App?App.back():false", v -> {
            if (!"true".equals(v)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        if (app.sink == this) app.sink = null;
        if (web != null) web.destroy();
        web = null;
        super.onDestroy();
    }
}
