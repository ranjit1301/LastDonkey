package com.lastdonkey.game;

import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String ALLOWED_HOST = "lastdonkey.onrender.com";
    private static final long DEEP_LINK_DEDUPE_MS = 750L;

    private boolean pausedOnce = false;
    private String lastHandledDeepLinkUrl = null;
    private long lastHandledDeepLinkAtMs = 0L;

    @Override
    public void onPause() {
        pausedOnce = true;
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (pausedOnce && this.bridge != null) {
            final WebView webView = this.bridge.getWebView();
            if (webView != null) {
                webView.onResume();
                webView.resumeTimers();
                webView.post(() -> webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('lastdonkey:app-resume'));",
                    null
                ));
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleInviteDeepLink(intent);
    }

    private void handleInviteDeepLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (data == null) {
            return;
        }
        if (!"https".equalsIgnoreCase(data.getScheme()) || !ALLOWED_HOST.equalsIgnoreCase(data.getHost())) {
            return;
        }
        if (this.bridge == null) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        final String targetUrl = data.toString();
        final long now = SystemClock.elapsedRealtime();
        if (targetUrl.equals(lastHandledDeepLinkUrl) && (now - lastHandledDeepLinkAtMs) < DEEP_LINK_DEDUPE_MS) {
            return;
        }
        lastHandledDeepLinkUrl = targetUrl;
        lastHandledDeepLinkAtMs = now;
        webView.post(() -> webView.loadUrl(targetUrl));
    }
}
