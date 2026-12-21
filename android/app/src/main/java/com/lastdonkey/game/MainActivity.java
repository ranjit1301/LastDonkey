package com.lastdonkey.game;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.Window;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

public class MainActivity extends BridgeActivity {
    private static final String ALLOWED_HOST = "lastdonkey.onrender.com";
    private static final String CUSTOM_SCHEME = "lastdonkey";
    private static final String CUSTOM_JOIN_HOST = "join";
    private static final String BASE_ORIGIN = "https://lastdonkey.onrender.com";
    private static final long DEEP_LINK_DEDUPE_MS = 750L;
    private static final int SYSTEM_BAR_BG_COLOR = Color.parseColor("#0C3724");
    private static final String WEBVIEW_PREFS_NAME = "last_donkey_webview_prefs";
    private static final String KEY_LAST_CACHE_CLEARED_VERSION = "last_http_cache_cleared_version";

    private boolean pausedOnce = false;
    private String lastHandledDeepLinkUrl = null;
    private long lastHandledDeepLinkAtMs = 0L;
    private long lastRecoveryRedirectAtMs = 0L;
    private PermissionRequest pendingAudioPermissionRequest = null;

    private final ActivityResultLauncher<String> recordAudioPermissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            this::handleRecordAudioPermissionResult
        );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Honor device auto-rotate across portrait and landscape while respecting system rotation lock.
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
        configureEdgeToEdgeSystemBars();
        configureVoiceChatWebView();
    }

    /**
     * Handles Android 15+ (API 35/36) edge-to-edge enforcement cleanly by applying
     * status bar, display cutout, navigation bar, and soft keyboard (IME) insets on
     * the root content container. Capacitors's SystemBars inset listener is disabled
     * in capacitor.config.ts so this listener is the single authoritative owner.
     *
     * Returning a WindowInsetsCompat with zeroed systemBars/displayCutout/ime insets
     * (rather than WindowInsetsCompat.CONSUMED) keeps Chromium WebView's inset
     * recalculation intact (Chromium issue 461332423) while ensuring CSS
     * env(safe-area-inset-*) resolves to 0px inside WebView with zero duplicate spacing.
     */
    private void configureEdgeToEdgeSystemBars() {
        final Window window = getWindow();
        if (window == null) {
            return;
        }
        WindowCompat.setDecorFitsSystemWindows(window, false);

        final View decorView = window.getDecorView();
        final WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(window, decorView);
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        final View contentView = findViewById(android.R.id.content);
        if (contentView == null) {
            return;
        }
        contentView.setBackgroundColor(SYSTEM_BAR_BG_COLOR);
        ViewCompat.setOnApplyWindowInsetsListener(
            contentView,
            (view, windowInsets) -> {
                final Insets systemBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() |
                    WindowInsetsCompat.Type.displayCutout()
                );
                final Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                final boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
                final int bottomInset = imeVisible
                    ? Math.max(systemBars.bottom, ime.bottom)
                    : systemBars.bottom;
                view.setPadding(
                    systemBars.left,
                    systemBars.top,
                    systemBars.right,
                    bottomInset
                );
                return new WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(
                        WindowInsetsCompat.Type.systemBars() |
                        WindowInsetsCompat.Type.displayCutout(),
                        Insets.NONE
                    )
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .setVisible(WindowInsetsCompat.Type.ime(), false)
                    .build();
            }
        );
        ViewCompat.requestApplyInsets(contentView);
    }

    @Override
    public void onPause() {
        pausedOnce = true;
        super.onPause();
    }

    @Override
    public void onDestroy() {
        if (pendingAudioPermissionRequest != null) {
            final PermissionRequest staleRequest = pendingAudioPermissionRequest;
            pendingAudioPermissionRequest = null;
            try {
                staleRequest.deny();
            } catch (IllegalStateException ignored) {
                // Request may already have been canceled by WebView.
            }
        }
        super.onDestroy();
    }

    private void configureVoiceChatWebView() {
        if (this.bridge == null) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        final WebSettings webSettings = webView.getSettings();
        if (webSettings != null) {
            // Allow remote WebRTC voice tracks to play without requiring an extra tap per peer.
            webSettings.setMediaPlaybackRequiresUserGesture(false);
            // Keep CSS px/rem scaling consistent with mobile Chrome regardless of Android OS font scale.
            webSettings.setTextZoom(100);
            webSettings.setUseWideViewPort(true);
            webSettings.setLoadWithOverviewMode(true);
        }
        clearHttpCacheOnAppUpgrade(webView);

        webView.setWebViewClient(
            new BridgeWebViewClient(this.bridge) {
                @Override
                public void onReceivedHttpError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceResponse errorResponse
                ) {
                    if (request != null && request.isForMainFrame() && errorResponse != null) {
                        final int status = errorResponse.getStatusCode();
                        if (isRecoverableHttpStatus(status) && isAllowedRemoteUri(request.getUrl())) {
                            final String retryAfter = extractRetryAfterSeconds(errorResponse.getResponseHeaders());
                            routeToRecoveryScreen(view, request.getUrl(), status, "cold-start", retryAfter);
                            return;
                        }
                    }
                    super.onReceivedHttpError(view, request, errorResponse);
                }

                @Override
                public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error
                ) {
                    if (request != null && request.isForMainFrame() && isAllowedRemoteUri(request.getUrl())) {
                        routeToRecoveryScreen(view, request.getUrl(), 0, "network", null);
                        return;
                    }
                    super.onReceivedError(view, request, error);
                }
            }
        );

        webView.setWebChromeClient(
            new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request == null) {
                        return;
                    }
                    final Uri origin = request.getOrigin();
                    if (!isTrustedVoiceOrigin(origin)) {
                        runOnUiThread(() -> safeDenyPermissionRequest(request));
                        return;
                    }

                    final String[] resources = request.getResources();
                    final boolean requestsAudioCapture =
                        resources != null &&
                        Arrays.asList(resources).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);

                    if (!requestsAudioCapture) {
                        runOnUiThread(() -> safeDenyPermissionRequest(request));
                        return;
                    }

                    if (
                        ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.RECORD_AUDIO
                        ) == PackageManager.PERMISSION_GRANTED
                    ) {
                        runOnUiThread(() -> safeGrantAudioPermissionRequest(request));
                        return;
                    }

                    runOnUiThread(() -> {
                        if (pendingAudioPermissionRequest != null) {
                            try {
                                pendingAudioPermissionRequest.deny();
                            } catch (IllegalStateException ignored) {
                                // Ignore if WebView already canceled the previous request.
                            }
                        }
                        pendingAudioPermissionRequest = request;
                        recordAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO);
                    });
                }

                @Override
                public void onPermissionRequestCanceled(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        if (pendingAudioPermissionRequest == request) {
                            pendingAudioPermissionRequest = null;
                        }
                    });
                    super.onPermissionRequestCanceled(request);
                }
            }
        );
    }

    private boolean isAllowedRemoteUri(Uri uri) {
        if (uri == null) {
            return false;
        }
        return "https".equalsIgnoreCase(uri.getScheme()) && ALLOWED_HOST.equalsIgnoreCase(uri.getHost());
    }

    private boolean isRecoverableHttpStatus(int status) {
        return status == 429 || status == 502 || status == 503 || status == 504;
    }

    private String extractRetryAfterSeconds(Map<String, String> headers) {
        if (headers == null || headers.isEmpty()) {
            return null;
        }
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            if (entry.getKey() != null && "retry-after".equalsIgnoreCase(entry.getKey())) {
                final String raw = entry.getValue() == null ? "" : entry.getValue().trim();
                if (raw.matches("\\d+")) {
                    return raw;
                }
            }
        }
        return null;
    }

    private void routeToRecoveryScreen(
        WebView view,
        Uri failedUri,
        int statusCode,
        String reason,
        String retryAfterSeconds
    ) {
        final long now = SystemClock.elapsedRealtime();
        if ((now - lastRecoveryRedirectAtMs) < 1200L) {
            return;
        }
        lastRecoveryRedirectAtMs = now;
        final String safeNext = isAllowedRemoteUri(failedUri) ? failedUri.toString() : BASE_ORIGIN + "/";
        final Uri.Builder builder = Uri.parse("https://localhost/offline.html").buildUpon();
        builder.appendQueryParameter("reason", reason == null ? "network" : reason);
        if (statusCode > 0) {
            builder.appendQueryParameter("status", String.valueOf(statusCode));
        }
        if (retryAfterSeconds != null && !retryAfterSeconds.isEmpty()) {
            builder.appendQueryParameter("retryAfter", retryAfterSeconds);
        }
        builder.appendQueryParameter("next", safeNext);
        final String recoveryUrl = builder.build().toString();
        runOnUiThread(() -> {
            if (view != null && !isFinishing() && !isDestroyed()) {
                view.stopLoading();
                view.loadUrl(recoveryUrl);
            }
        });
    }

    /**
     * Clears only WebView HTTP disk cache once per installed app version upgrade so
     * newly shipped CSS/HTML updates on the remote host take effect immediately
     * without clearing localStorage, cookies, or player session data.
     */
    private void clearHttpCacheOnAppUpgrade(WebView webView) {
        try {
            final PackageManager pm = getPackageManager();
            if (pm == null) {
                return;
            }
            final PackageInfo info = pm.getPackageInfo(getPackageName(), 0);
            final long currentVersionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
            final SharedPreferences prefs = getSharedPreferences(WEBVIEW_PREFS_NAME, MODE_PRIVATE);
            final long lastClearedVersion = prefs.getLong(KEY_LAST_CACHE_CLEARED_VERSION, -1L);
            if (lastClearedVersion != currentVersionCode) {
                webView.clearCache(true);
                prefs.edit().putLong(KEY_LAST_CACHE_CLEARED_VERSION, currentVersionCode).apply();
            }
        } catch (PackageManager.NameNotFoundException | RuntimeException ignored) {
            // Best-effort cache invalidation; never block startup.
        }
    }

    private void ensureWebViewTextZoom() {
        if (this.bridge == null) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        final WebSettings webSettings = webView.getSettings();
        if (webSettings != null && webSettings.getTextZoom() != 100) {
            webSettings.setTextZoom(100);
        }
    }

    private boolean isTrustedVoiceOrigin(Uri origin) {
        if (origin == null) {
            return false;
        }
        final String scheme = origin.getScheme();
        final String host = origin.getHost();
        return "https".equalsIgnoreCase(scheme) && ALLOWED_HOST.equalsIgnoreCase(host);
    }

    private void handleRecordAudioPermissionResult(Boolean isGranted) {
        final PermissionRequest request = pendingAudioPermissionRequest;
        pendingAudioPermissionRequest = null;
        if (request == null || isFinishing() || isDestroyed()) {
            return;
        }
        runOnUiThread(() -> {
            if (Boolean.TRUE.equals(isGranted)) {
                safeGrantAudioPermissionRequest(request);
            } else {
                safeDenyPermissionRequest(request);
            }
        });
    }

    private void safeGrantAudioPermissionRequest(PermissionRequest request) {
        try {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } catch (IllegalStateException ignored) {
            // Request may already have been canceled by WebView.
        }
    }

    private void safeDenyPermissionRequest(PermissionRequest request) {
        try {
            request.deny();
        } catch (IllegalStateException ignored) {
            // Request may already have been canceled by WebView.
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        ensureWebViewTextZoom();
        final View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.requestApplyInsets(contentView);
            contentView.post(() -> ViewCompat.requestApplyInsets(contentView));
        }
        if (this.bridge != null) {
            final WebView webView = this.bridge.getWebView();
            if (webView != null) {
                webView.requestLayout();
                webView.post(() -> webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('resize'));",
                    null
                ));
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        ensureWebViewTextZoom();
        final View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.requestApplyInsets(contentView);
        }
        if (this.bridge != null) {
            final WebView webView = this.bridge.getWebView();
            if (webView != null && pausedOnce) {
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

    /**
     * Normalizes verified HTTPS App Links (/, /join, /invite/:code) and custom scheme
     * links (lastdonkey://join?room=...&invite=...) into the canonical HTTPS app URL
     * while preserving both room code and invite token.
     */
    private String resolveTargetUrl(Uri data) {
        if (data == null) {
            return null;
        }
        final String scheme = data.getScheme();
        final String host = data.getHost();
        if (scheme == null || host == null) {
            return null;
        }

        final boolean isHttpsAppLink =
            "https".equalsIgnoreCase(scheme) && ALLOWED_HOST.equalsIgnoreCase(host);
        final boolean isCustomSchemeLink =
            CUSTOM_SCHEME.equalsIgnoreCase(scheme) && CUSTOM_JOIN_HOST.equalsIgnoreCase(host);

        if (!isHttpsAppLink && !isCustomSchemeLink) {
            return null;
        }

        String room = data.getQueryParameter("room");
        final String invite = data.getQueryParameter("invite");

        // Also support /invite/<ROOMCODE>?invite=<TOKEN> path style
        if ((room == null || room.trim().isEmpty()) && isHttpsAppLink) {
            final List<String> segments = data.getPathSegments();
            if (segments != null && segments.size() >= 2 && "invite".equalsIgnoreCase(segments.get(0))) {
                room = segments.get(1);
            }
        }

        if (room != null && !room.trim().isEmpty()) {
            Uri.Builder builder = Uri.parse(BASE_ORIGIN + "/").buildUpon();
            builder.appendQueryParameter("room", room.trim().toUpperCase());
            if (invite != null && !invite.trim().isEmpty()) {
                builder.appendQueryParameter("invite", invite.trim());
            }
            return builder.build().toString();
        }

        return isHttpsAppLink ? data.toString() : BASE_ORIGIN + "/";
    }

    private void handleInviteDeepLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        final String targetUrl = resolveTargetUrl(intent.getData());
        if (targetUrl == null) {
            return;
        }
        if (this.bridge == null) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        final long now = SystemClock.elapsedRealtime();
        if (targetUrl.equals(lastHandledDeepLinkUrl) && (now - lastHandledDeepLinkAtMs) < DEEP_LINK_DEDUPE_MS) {
            return;
        }
        lastHandledDeepLinkUrl = targetUrl;
        lastHandledDeepLinkAtMs = now;
        webView.post(() -> {
            webView.stopLoading();
            webView.loadUrl(targetUrl);
        });
    }
}
