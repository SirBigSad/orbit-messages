package com.sirbigsad.orbitmessages;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.util.Collections;

/**
 * Google sign-in, the same page Google Messages for Web uses. When Google has set the
 * sign-in cookies for messages.google.com, they go back to the app, which hands them
 * to the engine to pair with the phone. The password never passes through the app.
 */
public class LoginActivity extends Activity {
    static final String START = "https://accounts.google.com/AccountChooser?continue=https://messages.google.com/web/config";
    static final String COOKIE_URL = "https://messages.google.com/web/config";
    static final String[] NEEDED = {"SID", "HSID", "SSID", "APISID", "SAPISID", "OSID"};

    private WebView web;
    private TextView status;
    private final Handler h = new Handler(Looper.getMainLooper());
    private boolean finished;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            if (finished) return;
            check();
            h.postDelayed(this, 1200);
        }
    };

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(MainActivity.BG);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(MainActivity.BG);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(16), dp(10), dp(8), dp(10));
        LinearLayout words = new LinearLayout(this);
        words.setOrientation(LinearLayout.VERTICAL);
        TextView title = new TextView(this);
        title.setText("Sign in to Google");
        title.setTextColor(Color.WHITE);
        title.setTextSize(17);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        status = new TextView(this);
        status.setText("Use the account that Google Messages uses on this phone");
        status.setTextColor(0xFFA9AEC0);
        status.setTextSize(12);
        words.addView(title);
        words.addView(status);
        bar.addView(words, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button cancel = new Button(this);
        cancel.setText("Cancel");
        cancel.setAllCaps(false);
        cancel.setTextColor(0xFFFF8A3D);
        cancel.setBackgroundColor(Color.TRANSPARENT);
        cancel.setOnClickListener(v -> { setResult(RESULT_CANCELED); finish(); });
        bar.addView(cancel);
        root.addView(bar);

        web = new WebView(this);
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        // Look like the phone's own Chrome, not an app's built-in browser.
        String ua = s.getUserAgentString().replace("; wv)", ")").replaceAll("Version/[0-9.]+ ", "");
        s.setUserAgentString(ua);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            try { WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, Collections.emptySet()); } catch (Exception ignored) { }
        }
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                check();
            }
        });
        // Start from a clean sign-in each time.
        cm.removeAllCookies(ok -> {
            cm.flush();
            web.loadUrl(START);
            h.postDelayed(poll, 1500);
        });
    }

    private void check() {
        if (finished) return;
        String raw = CookieManager.getInstance().getCookie(COOKIE_URL);
        if (raw == null) return;
        JSONObject out = new JSONObject();
        try {
            for (String part : raw.split(";")) {
                int eq = part.indexOf('=');
                if (eq <= 0) continue;
                out.put(part.substring(0, eq).trim(), part.substring(eq + 1).trim());
            }
        } catch (Exception e) {
            return;
        }
        for (String need : NEEDED) {
            if (out.optString(need).isEmpty()) {
                if (out.has("SID")) status.setText("Almost there…");
                return;
            }
        }
        finished = true;
        h.removeCallbacks(poll);
        status.setText("Signed in. Linking…");
        setResult(RESULT_OK, new Intent().putExtra("cookies", out.toString()));
        finish();
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else { setResult(RESULT_CANCELED); super.onBackPressed(); }
    }

    @Override protected void onDestroy() {
        finished = true;
        h.removeCallbacks(poll);
        if (web != null) {
            ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
