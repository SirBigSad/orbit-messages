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
        if (keepAlive(this) && engine.hasSession()) LinkService.start(this);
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

    /** Connects if there's a saved link and we're not connected yet. Safe to call often. */
    void ensureStarted() {
        if (starting || !engine.hasSession()) return;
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
