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
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String ALLOWED_HOST = "lastdonkey.onrender.com";
    private static final String CUSTOM_SCHEME = "lastdonkey";
    private static final String CUSTOM_JOIN_HOST = "join";
    private static final String BASE_ORIGIN = "https://lastdonkey.onrender.com";
    private static final String PLAY_STORE_HTTPS_URL =
        "https://play.google.com/store/apps/details?id=com.lastdonkey.game";
    private static final String PLAY_STORE_MARKET_URL =
        "market://details?id=com.lastdonkey.game";
    private static final long DEEP_LINK_DEDUPE_MS = 750L;
    private static final int SYSTEM_BAR_BG_COLOR = Color.parseColor("#0C3724");
    private static final String WEBVIEW_PREFS_NAME = "last_donkey_webview_prefs";
    private static final String KEY_LAST_CACHE_CLEARED_VERSION = "last_http_cache_cleared_version";
    private static final String NATIVE_UPDATE_JS_BRIDGE_NAME = "LastDonkeyNativeUpdate";
    private static final String NATIVE_AUTH_JS_BRIDGE_NAME = "LastDonkeyNativeAuth";
    private static final String SAFE_REQUEST_ID_REGEX = "^[A-Za-z0-9_-]{4,64}$";
    private static final String GOOGLE_CLIENT_ID_SUFFIX = ".apps.googleusercontent.com";

    private boolean pausedOnce = false;
    private String lastHandledDeepLinkUrl = null;
    private long lastHandledDeepLinkAtMs = 0L;
    private long lastRecoveryRedirectAtMs = 0L;
    private PermissionRequest pendingAudioPermissionRequest = null;
    private AppUpdateManager appUpdateManager = null;
    private CredentialManager credentialManager = null;
    private CancellationSignal activeGoogleAuthCancellation = null;
    private boolean installListenerRegistered = false;
    private int activeUpdateType = -1;
    private boolean immediateUpdateAllowedByPolicy = false;

    private final ActivityResultLauncher<String> recordAudioPermissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            this::handleRecordAudioPermissionResult
        );

    private final ActivityResultLauncher<IntentSenderRequest> appUpdateResultLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                final int resultCode = result != null ? result.getResultCode() : RESULT_CANCELED;
                if (resultCode == RESULT_OK) {
                    if (activeUpdateType == AppUpdateType.IMMEDIATE) {
                        emitNativeUpdateEvent("installed", null, null, null, null);
                    }
                    activeUpdateType = -1;
                } else if (resultCode == RESULT_CANCELED) {
                    activeUpdateType = -1;
                    emitNativeUpdateEvent("canceled", null, null, null, "Update canceled by user.");
                } else {
                    activeUpdateType = -1;
                    emitNativeUpdateEvent("failed", null, null, null, "Update flow did not complete.");
                }
            }
        );

    private final InstallStateUpdatedListener installStateListener = state -> {
        if (state == null) {
            return;
        }
        final int status = state.installStatus();
        if (status == InstallStatus.DOWNLOADING) {
            emitNativeUpdateEvent(
                "downloading",
                null,
                state.bytesDownloaded(),
                state.totalBytesToDownload(),
                null
            );
        } else if (status == InstallStatus.DOWNLOADED) {
            emitNativeUpdateEvent("downloaded", null, null, null, null);
        } else if (status == InstallStatus.INSTALLING) {
            emitNativeUpdateEvent("installing", null, null, null, null);
        } else if (status == InstallStatus.INSTALLED) {
            unregisterInstallStateListener();
            activeUpdateType = -1;
            emitNativeUpdateEvent("installed", null, null, null, null);
        } else if (status == InstallStatus.CANCELED) {
            activeUpdateType = -1;
            emitNativeUpdateEvent("canceled", null, null, null, null);
        } else if (status == InstallStatus.FAILED) {
            activeUpdateType = -1;
            emitNativeUpdateEvent("failed", null, null, null, "Google Play update failed.");
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Honor device auto-rotate across portrait and landscape while respecting system rotation lock.
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
        appUpdateManager = AppUpdateManagerFactory.create(this);
        credentialManager = CredentialManager.create(this);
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
        unregisterInstallStateListener();
        cancelActiveGoogleAuth();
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
        webView.addJavascriptInterface(new NativePlayUpdateBridge(), NATIVE_UPDATE_JS_BRIDGE_NAME);
        webView.addJavascriptInterface(new NativeGoogleAuthBridge(), NATIVE_AUTH_JS_BRIDGE_NAME);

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
        resumeInterruptedPlayUpdateIfNeeded();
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

    private void registerInstallStateListener() {
        if (appUpdateManager == null || installListenerRegistered) {
            return;
        }
        try {
            appUpdateManager.registerListener(installStateListener);
            installListenerRegistered = true;
        } catch (RuntimeException ignored) {
            // Best-effort listener registration; never disrupt gameplay.
        }
    }

    private void unregisterInstallStateListener() {
        if (appUpdateManager == null || !installListenerRegistered) {
            return;
        }
        try {
            appUpdateManager.unregisterListener(installStateListener);
        } catch (RuntimeException ignored) {
            // Ignore cleanup failure on teardown.
        } finally {
            installListenerRegistered = false;
        }
    }

    private long getInstalledVersionCodeLong() {
        try {
            final PackageManager pm = getPackageManager();
            if (pm == null) {
                return -1L;
            }
            final PackageInfo info = pm.getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
        } catch (PackageManager.NameNotFoundException | RuntimeException ignored) {
            return -1L;
        }
    }

    private boolean isWebViewOnTrustedOrigin() {
        if (this.bridge == null) {
            return false;
        }
        final WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return false;
        }
        final String currentUrl = webView.getUrl();
        if (currentUrl == null || currentUrl.isEmpty()) {
            return false;
        }
        return isAllowedRemoteUri(Uri.parse(currentUrl));
    }

    private void emitNativeUpdateEvent(
        String status,
        Integer availableVersionCode,
        Long bytesDownloaded,
        Long totalBytesToDownload,
        String message
    ) {
        if (this.bridge == null || isFinishing() || isDestroyed()) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        final JSONObject payload = new JSONObject();
        try {
            payload.put("status", status);
            if (availableVersionCode != null && availableVersionCode > 0) {
                payload.put("availableVersionCode", availableVersionCode);
            }
            if (bytesDownloaded != null && bytesDownloaded >= 0L) {
                payload.put("bytesDownloaded", bytesDownloaded);
            }
            if (totalBytesToDownload != null && totalBytesToDownload > 0L) {
                payload.put("totalBytesToDownload", totalBytesToDownload);
            }
            if (message != null && !message.isEmpty()) {
                payload.put("message", message);
            }
        } catch (JSONException ignored) {
            return;
        }
        final String script =
            "window.dispatchEvent(new CustomEvent('lastdonkey:native-update',{detail:" +
            payload.toString() +
            "}));";
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    private void resumeInterruptedPlayUpdateIfNeeded() {
        if (appUpdateManager == null || isFinishing() || isDestroyed()) {
            return;
        }
        appUpdateManager
            .getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                if (info == null || isFinishing() || isDestroyed()) {
                    return;
                }
                if (info.installStatus() == InstallStatus.DOWNLOADED) {
                    emitNativeUpdateEvent("downloaded", info.availableVersionCode(), null, null, null);
                    return;
                }
                if (
                    immediateUpdateAllowedByPolicy &&
                    info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                ) {
                    startPlayUpdateFlow(info, AppUpdateType.IMMEDIATE);
                }
            })
            .addOnFailureListener(ignored -> {
                // Silent when Play Store is unavailable or device is offline.
            });
    }

    private void startPlayUpdateFlow(AppUpdateInfo info, int updateType) {
        if (appUpdateManager == null || info == null || isFinishing() || isDestroyed()) {
            return;
        }
        try {
            if (updateType == AppUpdateType.FLEXIBLE) {
                registerInstallStateListener();
            }
            activeUpdateType = updateType;
            final boolean started = appUpdateManager.startUpdateFlowForResult(
                info,
                appUpdateResultLauncher,
                AppUpdateOptions.newBuilder(updateType).build()
            );
            if (!started) {
                activeUpdateType = -1;
                emitNativeUpdateEvent("failed", info.availableVersionCode(), null, null, "Unable to launch Google Play update.");
            } else if (updateType == AppUpdateType.IMMEDIATE) {
                emitNativeUpdateEvent("immediate_active", info.availableVersionCode(), null, null, null);
            } else {
                emitNativeUpdateEvent("available", info.availableVersionCode(), null, null, null);
            }
        } catch (RuntimeException ex) {
            activeUpdateType = -1;
            emitNativeUpdateEvent("failed", info.availableVersionCode(), null, null, "Google Play update flow failed.");
        }
    }

    private void openPlayStoreIntent() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            try {
                final Intent marketIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(PLAY_STORE_MARKET_URL));
                marketIntent.setPackage("com.android.vending");
                startActivity(marketIntent);
            } catch (RuntimeException ignored) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(PLAY_STORE_HTTPS_URL)));
                } catch (RuntimeException ignoredToo) {
                    // No browser or Play Store installed.
                }
            }
        });
    }

    private final class NativePlayUpdateBridge {
        @JavascriptInterface
        public boolean isSupported() {
            return true;
        }

        @JavascriptInterface
        public void checkAndStartUpdate(
            final boolean allowImmediate,
            final int minSupportedVersionCode,
            final int latestVersionCode
        ) {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || appUpdateManager == null || isFinishing() || isDestroyed()) {
                    emitNativeUpdateEvent("unsupported", null, null, null, null);
                    return;
                }
                immediateUpdateAllowedByPolicy = allowImmediate && minSupportedVersionCode > 0;
                final long installedCode = getInstalledVersionCodeLong();
                if (installedCode <= 0L) {
                    emitNativeUpdateEvent("unsupported", null, null, null, null);
                    return;
                }

                appUpdateManager
                    .getAppUpdateInfo()
                    .addOnSuccessListener(info -> {
                        if (info == null || isFinishing() || isDestroyed()) {
                            emitNativeUpdateEvent("not_available", null, null, null, null);
                            return;
                        }
                        if (info.installStatus() == InstallStatus.DOWNLOADED) {
                            emitNativeUpdateEvent("downloaded", info.availableVersionCode(), null, null, null);
                            return;
                        }
                        final int availability = info.updateAvailability();
                        if (availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS) {
                            startPlayUpdateFlow(info, AppUpdateType.IMMEDIATE);
                            return;
                        }
                        if (availability != UpdateAvailability.UPDATE_AVAILABLE) {
                            emitNativeUpdateEvent("not_available", null, null, null, null);
                            return;
                        }
                        final int availableCode = info.availableVersionCode();
                        if (latestVersionCode > 0 && availableCode < latestVersionCode && !immediateUpdateAllowedByPolicy) {
                            emitNativeUpdateEvent("not_available", availableCode, null, null, null);
                            return;
                        }
                        final boolean shouldUseImmediate =
                            allowImmediate &&
                            minSupportedVersionCode > 0 &&
                            installedCode < minSupportedVersionCode &&
                            availableCode >= minSupportedVersionCode &&
                            info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE);

                        if (shouldUseImmediate) {
                            startPlayUpdateFlow(info, AppUpdateType.IMMEDIATE);
                            return;
                        }
                        if (info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                            startPlayUpdateFlow(info, AppUpdateType.FLEXIBLE);
                            return;
                        }
                        emitNativeUpdateEvent("not_available", availableCode, null, null, null);
                    })
                    .addOnFailureListener(ignored ->
                        emitNativeUpdateEvent("failed", null, null, null, "Unable to check Google Play updates.")
                    );
            });
        }

        @JavascriptInterface
        public void completeFlexibleUpdate() {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || appUpdateManager == null || isFinishing() || isDestroyed()) {
                    return;
                }
                try {
                    appUpdateManager.completeUpdate();
                } catch (RuntimeException ignored) {
                    emitNativeUpdateEvent("failed", null, null, null, "Could not restart to complete update.");
                }
            });
        }

        @JavascriptInterface
        public void openPlayStore() {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin()) {
                    return;
                }
                openPlayStoreIntent();
            });
        }
    }

    private void cancelActiveGoogleAuth() {
        final CancellationSignal signal = activeGoogleAuthCancellation;
        activeGoogleAuthCancellation = null;
        if (signal != null && !signal.isCanceled()) {
            try {
                signal.cancel();
            } catch (RuntimeException ignored) {
                // Ignore cancellation failure during teardown.
            }
        }
    }

    private void emitNativeGoogleAuthEvent(
        String requestId,
        boolean ok,
        String idToken,
        boolean cancelled,
        String code,
        String errorMessage
    ) {
        if (this.bridge == null || isFinishing() || isDestroyed()) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || !isWebViewOnTrustedOrigin()) {
                return;
            }
            final JSONObject payload = new JSONObject();
            try {
                payload.put("requestId", requestId == null ? "" : requestId);
                payload.put("ok", ok);
                if (ok && idToken != null && !idToken.isEmpty()) {
                    payload.put("idToken", idToken);
                }
                if (cancelled) {
                    payload.put("cancelled", true);
                }
                if (code != null && !code.isEmpty()) {
                    payload.put("code", code);
                }
                if (errorMessage != null && !errorMessage.isEmpty()) {
                    payload.put("error", errorMessage);
                }
            } catch (JSONException ignored) {
                return;
            }
            final String script =
                "window.dispatchEvent(new CustomEvent('lastdonkey:native-google-auth',{detail:" +
                payload.toString() +
                "}));";
            webView.evaluateJavascript(script, null);
        });
    }

    private boolean isValidGoogleServerClientId(String clientId) {
        if (clientId == null) {
            return false;
        }
        final String trimmed = clientId.trim();
        return (
            !trimmed.isEmpty() &&
            trimmed.length() <= 200 &&
            trimmed.endsWith(GOOGLE_CLIENT_ID_SUFFIX) &&
            !trimmed.matches(".*\\s+.*")
        );
    }

    private final class NativeGoogleAuthBridge {
        @JavascriptInterface
        public boolean isSupported() {
            return credentialManager != null;
        }

        @JavascriptInterface
        public void cancelGoogleSignIn() {
            runOnUiThread(MainActivity.this::cancelActiveGoogleAuth);
        }

        @JavascriptInterface
        public void startGoogleSignIn(
            final String requestId,
            final String serverClientId,
            final String nonce
        ) {
            runOnUiThread(() -> {
                final String safeRequestId = requestId == null ? "" : requestId.trim();
                if (!safeRequestId.matches(SAFE_REQUEST_ID_REGEX)) {
                    return;
                }
                if (!isWebViewOnTrustedOrigin() || isFinishing() || isDestroyed()) {
                    emitNativeGoogleAuthEvent(
                        safeRequestId,
                        false,
                        null,
                        false,
                        "UNTRUSTED_ORIGIN",
                        "Google sign-in is only allowed from the official Last Donkey origin."
                    );
                    return;
                }
                if (credentialManager == null) {
                    emitNativeGoogleAuthEvent(
                        safeRequestId,
                        false,
                        null,
                        false,
                        "UNAVAILABLE",
                        "Google Sign-In is unavailable on this device."
                    );
                    return;
                }
                final String cleanClientId = serverClientId == null ? "" : serverClientId.trim();
                final String cleanNonce = nonce == null ? "" : nonce.trim();
                if (!isValidGoogleServerClientId(cleanClientId) || cleanNonce.isEmpty() || cleanNonce.length() > 256) {
                    emitNativeGoogleAuthEvent(
                        safeRequestId,
                        false,
                        null,
                        false,
                        "CONFIGURATION_ERROR",
                        "Google Sign-In configuration is invalid. Please try again later."
                    );
                    return;
                }

                cancelActiveGoogleAuth();
                final CancellationSignal cancellationSignal = new CancellationSignal();
                activeGoogleAuthCancellation = cancellationSignal;

                final GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setAutoSelectEnabled(false)
                    .setServerClientId(cleanClientId)
                    .setNonce(cleanNonce)
                    .build();

                final GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build();

                credentialManager.getCredentialAsync(
                    MainActivity.this,
                    request,
                    cancellationSignal,
                    ContextCompat.getMainExecutor(MainActivity.this),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(@NonNull GetCredentialResponse response) {
                            if (activeGoogleAuthCancellation == cancellationSignal) {
                                activeGoogleAuthCancellation = null;
                            }
                            final Credential credential = response.getCredential();
                            if (
                                credential instanceof CustomCredential &&
                                GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())
                            ) {
                                final String idToken;
                                try {
                                    final GoogleIdTokenCredential googleCredential =
                                        GoogleIdTokenCredential.createFrom(credential.getData());
                                    idToken = googleCredential.getIdToken();
                                } catch (Exception ex) {
                                    final boolean isParseError = ex instanceof GoogleIdTokenParsingException;
                                    emitNativeGoogleAuthEvent(
                                        safeRequestId,
                                        false,
                                        null,
                                        false,
                                        isParseError ? "INVALID_CREDENTIAL" : "GOOGLE_SIGN_IN_FAILED",
                                        isParseError
                                            ? "Received an invalid Google sign-in response. Please try again."
                                            : "Google sign-in could not be completed. Please try again."
                                    );
                                    return;
                                }
                                if (idToken == null || idToken.trim().isEmpty()) {
                                    emitNativeGoogleAuthEvent(
                                        safeRequestId,
                                        false,
                                        null,
                                        false,
                                        "INVALID_CREDENTIAL",
                                        "Google did not return a valid sign-in token. Please try again."
                                    );
                                    return;
                                }
                                // Never log idToken or nonce. Emit only to trusted origin.
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    true,
                                    idToken,
                                    false,
                                    null,
                                    null
                                );
                            } else {
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    false,
                                    null,
                                    false,
                                    "UNSUPPORTED_CREDENTIAL",
                                    "Unsupported Google credential type received."
                                );
                            }
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            if (activeGoogleAuthCancellation == cancellationSignal) {
                                activeGoogleAuthCancellation = null;
                            }
                            if (e instanceof GetCredentialCancellationException) {
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    false,
                                    null,
                                    true,
                                    "CANCELLED",
                                    "Google sign-in was cancelled."
                                );
                                return;
                            }
                            if (e instanceof NoCredentialException) {
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    false,
                                    null,
                                    false,
                                    "NO_GOOGLE_ACCOUNT",
                                    "No Google account is available on this device. Please add a Google account in device settings and try again."
                                );
                                return;
                            }
                            final String rawMsg = e.getMessage() == null
                                ? ""
                                : e.getMessage().toLowerCase(Locale.US);
                            final boolean looksLikeConfig =
                                rawMsg.contains("developer") ||
                                rawMsg.contains("misconfig") ||
                                rawMsg.contains("configuration") ||
                                rawMsg.contains("reauth");
                            emitNativeGoogleAuthEvent(
                                safeRequestId,
                                false,
                                null,
                                false,
                                looksLikeConfig ? "CONFIGURATION_ERROR" : "GOOGLE_SIGN_IN_FAILED",
                                looksLikeConfig
                                    ? "Google Sign-In is not configured properly for this Android build yet. Please check OAuth client settings."
                                    : "Google sign-in could not be completed. Please check your connection and try again."
                            );
                        }
                    }
                );
            });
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
