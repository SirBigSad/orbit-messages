package com.sirbigsad.orbitmessages;

import android.app.Application;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Holds the one engine for the whole app and passes its live updates on. */
public class OrbitApp extends Application implements gm.Listener {
    public interface Sink { void onEngineEvent(String kind, String data); }

    static OrbitApp self;
    gm.Engine engine;
    LocalEngine local;
    Notifier notifier;
    final ExecutorService io = Executors.newFixedThreadPool(4);
    final Handler main = new Handler(Looper.getMainLooper());
    volatile Sink sink;
    private volatile boolean starting;

    @Override public void onCreate() {
        super.onCreate();
        self = this;
        engine = gm.Gm.newEngine(new File(getFilesDir(), "engine").getAbsolutePath(), this);
        notifier = new Notifier(this);
        local = new LocalEngine(this);
        if (local.active()) local.start();
        if (!"phone".equals(prefs(this).getString("mode", "")) && keepAlive(this) && engine.hasSession()) LinkService.start(this);
    }

    static OrbitApp get(Context c) { return (OrbitApp) c.getApplicationContext(); }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("orbit", Context.MODE_PRIVATE);
    }

    static boolean keepAlive(Context c) { return prefs(c).getBoolean("keepAlive", true); }

    /** Called by the engine on its own threads. */
    @Override public void onEvent(String kind, String data) {
        try { notifier.onEvent(kind, data); } catch (Throwable ignored) { }
        if ("state".equals(kind) && LinkService.running) LinkService.update(this, data);
        Sink s = sink;
        if (s != null) s.onEngineEvent(kind, data);
    }

    /** Sends a text whichever way the app is connected. */
    void send(String conv, String text) throws Exception {
        if (local.active()) local.send(conv, text);
        else { startBlocking(); engine.send(conv, text, ""); }
    }

    void markRead(String conv, String msg) throws Exception {
        if (local.active()) local.seen(conv, false);
        else { startBlocking(); if (msg != null) engine.markRead(conv, msg); }
    }

    /** Connects if there's a saved link and we're not connected yet. Safe to call often. */
    void ensureStarted() {
        if (starting || local.active() || !engine.hasSession()) return;
        starting = true;
        io.execute(() -> {
            try { engine.start(); } catch (Exception ignored) { } finally { starting = false; }
        });
    }

    /** Same as ensureStarted, but waits for it (for replies from a notification). */
    void startBlocking() {
        if (!engine.hasSession()) return;
        try { engine.start(); } catch (Exception ignored) { }
    }
}
