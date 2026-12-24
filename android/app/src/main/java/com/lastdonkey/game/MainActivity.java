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
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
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
import androidx.credentials.exceptions.GetCredentialInterruptedException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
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
import com.google.firebase.FirebaseApp;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.google.firebase.auth.AuthCredential;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;
import com.google.firebase.crashlytics.FirebaseCrashlytics;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.perf.FirebasePerformance;
import com.google.firebase.perf.metrics.Trace;
import com.google.firebase.remoteconfig.FirebaseRemoteConfig;
import com.google.firebase.remoteconfig.FirebaseRemoteConfigSettings;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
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
    private static final String NATIVE_TELEMETRY_JS_BRIDGE_NAME = "LastDonkeyNativeTelemetry";
    private static final String SAFE_REQUEST_ID_REGEX = "^[A-Za-z0-9_-]{4,64}$";
    private static final String GOOGLE_CLIENT_ID_SUFFIX = ".apps.googleusercontent.com";
    private static final String STARTUP_LOG_TAG = "LastDonkeyStartup";
    private static final String LOCAL_SHELL_HOST = "localhost";
    private static final String LOCAL_RECOVERY_PATH = "/offline.html";

    private static volatile boolean activityInForeground = false;
    private static WeakReference<MainActivity> activeInstanceRef = new WeakReference<>(null);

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
    private final Map<String, Trace> activePerfTraces = new HashMap<>();

    public static boolean isActivityInForeground() {
        return activityInForeground;
    }

    public static void dispatchFcmTokenIfActive(String token) {
        final MainActivity activity = activeInstanceRef.get();
        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
            activity.emitNativeFcmTokenEvent(token);
        }
    }

    public static void dispatchSilentForegroundNotification(String title, String body) {
        final MainActivity activity = activeInstanceRef.get();
        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
            activity.emitSilentNotificationEvent(title, body);
        }
    }

    private final ActivityResultLauncher<String> recordAudioPermissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            this::handleRecordAudioPermissionResult
        );

    private final ActivityResultLauncher<String> notificationPermissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            isGranted -> {
                emitPushPermissionEvent(Boolean.TRUE.equals(isGranted));
                if (Boolean.TRUE.equals(isGranted)) {
                    fetchAndEmitFcmToken();
                }
            }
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
        activeInstanceRef = new WeakReference<>(this);
        appUpdateManager = AppUpdateManagerFactory.create(this);
        credentialManager = CredentialManager.create(this);
        configureEdgeToEdgeSystemBars();
        configureVoiceChatWebView();
        initFirebaseRemoteConfigDefaults();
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
        activityInForeground = false;
        pausedOnce = true;
        super.onPause();
    }

    @Override
    public void onDestroy() {
        activityInForeground = false;
        if (activeInstanceRef.get() == this) {
            activeInstanceRef.clear();
        }
        unregisterInstallStateListener();
        cancelActiveGoogleAuth();
        for (Trace trace : activePerfTraces.values()) {
            try {
                trace.stop();
            } catch (RuntimeException ignored) {
                // Ignore trace stop failure on teardown.
            }
        }
        activePerfTraces.clear();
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
        webView.addJavascriptInterface(
            new NativeFirebaseTelemetryBridge(),
            NATIVE_TELEMETRY_JS_BRIDGE_NAME
        );

        webView.setWebViewClient(
            new BridgeWebViewClient(this.bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(
                    WebView view,
                    WebResourceRequest request
                ) {
                    final WebResourceResponse localShellResponse = serveLocalShellAssetIfAllowed(request);
                    if (localShellResponse != null) {
                        return localShellResponse;
                    }
                    return super.shouldInterceptRequest(view, request);
                }

                @Override
                public void onReceivedHttpError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceResponse errorResponse
                ) {
                    if (request != null && request.isForMainFrame() && errorResponse != null) {
                        final Uri reqUri = request.getUrl();
                        final int status = errorResponse.getStatusCode();
                        if (isLocalShellUri(reqUri)) {
                            Log.w(STARTUP_LOG_TAG, "LOCAL_SHELL_HTTP_ERROR status=" + status + " path=" + safePathLabel(reqUri));
                            return;
                        }
                        if (isRecoverableHttpStatus(status) && isAllowedRemoteUri(reqUri)) {
                            final String retryAfter = extractRetryAfterSeconds(errorResponse.getResponseHeaders());
                            Log.w(STARTUP_LOG_TAG, "HTTP_MAIN_ERROR status=" + status + " retryAfter=" + (retryAfter == null ? "none" : retryAfter));
                            routeToRecoveryScreen(view, reqUri, status, "cold-start", "HTTP_" + status, retryAfter);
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
                    if (request != null && request.isForMainFrame()) {
                        final Uri reqUri = request.getUrl();
                        if (isLocalShellUri(reqUri)) {
                            final int localErrCode = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && error != null)
                                ? error.getErrorCode()
                                : 0;
                            Log.w(STARTUP_LOG_TAG, "LOCAL_SHELL_ERROR errCode=" + localErrCode + " path=" + safePathLabel(reqUri));
                            return;
                        }
                        if (isAllowedRemoteUri(reqUri)) {
                            final int errCode = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && error != null)
                                ? error.getErrorCode()
                                : 0;
                            final String diagCode = classifyWebViewErrorCode(errCode);
                            Log.w(STARTUP_LOG_TAG, "WEBVIEW_MAIN_ERROR code=" + diagCode + " errCode=" + errCode);
                            routeToRecoveryScreen(view, reqUri, 0, "network", diagCode, null);
                            return;
                        }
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

    private boolean isLocalShellUri(Uri uri) {
        if (uri == null) {
            return false;
        }
        final int port = uri.getPort();
        return (
            "https".equalsIgnoreCase(uri.getScheme()) &&
            LOCAL_SHELL_HOST.equalsIgnoreCase(uri.getHost()) &&
            (port == -1 || port == 443)
        );
    }

    private String safePathLabel(Uri uri) {
        if (uri == null) {
            return "";
        }
        final String path = uri.getPath();
        if (path == null) {
            return "";
        }
        if ("/offline.html".equals(path) || "/index.html".equals(path) || "/logo.png".equals(path) || "/favicon.ico".equals(path)) {
            return path;
        }
        return "other";
    }

    /**
     * Capacitor 8's WebViewLocalServer.isErrorUrl() performs an exact string comparison against
     * https://localhost/offline.html when server.url is set, so sub-resources like /logo.png and
     * query-parameterized recovery URLs (/offline.html?reason=...) otherwise fall through to the
     * network and fail with ERR_CONNECTION_REFUSED. Serving strictly allowlisted packaged shell
     * assets from assets/public/ fixes both the broken logo and offline recovery URL handling
     * without weakening origin checks or exposing any other asset paths.
     */
    private WebResourceResponse serveLocalShellAssetIfAllowed(WebResourceRequest request) {
        if (request == null || !"GET".equalsIgnoreCase(request.getMethod())) {
            return null;
        }
        final Uri uri = request.getUrl();
        if (!isLocalShellUri(uri)) {
            return null;
        }
        final String path = uri.getPath();
        if (path == null) {
            return null;
        }
        final String assetName;
        final String mimeType;
        final String encoding;
        if ("/offline.html".equals(path)) {
            assetName = "public/offline.html";
            mimeType = "text/html";
            encoding = "UTF-8";
        } else if ("/index.html".equals(path)) {
            assetName = "public/index.html";
            mimeType = "text/html";
            encoding = "UTF-8";
        } else if ("/logo.png".equals(path)) {
            assetName = "public/logo.png";
            mimeType = "image/png";
            encoding = null;
        } else if ("/favicon.ico".equals(path)) {
            final Map<String, String> emptyHeaders = new HashMap<>();
            emptyHeaders.put("Cache-Control", "no-store");
            return new WebResourceResponse(
                "image/x-icon",
                null,
                204,
                "No Content",
                emptyHeaders,
                new ByteArrayInputStream(new byte[0])
            );
        } else {
            return null;
        }

        try {
            final InputStream stream = getAssets().open(assetName);
            final Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            Log.i(STARTUP_LOG_TAG, "LOCAL_ASSET_SERVED path=" + path);
            return new WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream);
        } catch (IOException ex) {
            Log.w(STARTUP_LOG_TAG, "LOCAL_ASSET_MISSING path=" + path);
            return null;
        }
    }

    private String classifyWebViewErrorCode(int errorCode) {
        switch (errorCode) {
            case WebViewClient.ERROR_TIMEOUT:
                return "WEBVIEW_TIMEOUT";
            case WebViewClient.ERROR_HOST_LOOKUP:
                return "WEBVIEW_DNS";
            case WebViewClient.ERROR_CONNECT:
                return "WEBVIEW_CONNECT";
            case WebViewClient.ERROR_FAILED_SSL_HANDSHAKE:
                return "WEBVIEW_SSL";
            case WebViewClient.ERROR_PROXY_AUTHENTICATION:
                return "WEBVIEW_PROXY";
            case WebViewClient.ERROR_IO:
                return "WEBVIEW_IO";
            default:
                return "WEBVIEW_NETWORK";
        }
    }

    private void routeToRecoveryScreen(
        WebView view,
        Uri failedUri,
        int statusCode,
        String reason,
        String diagnosticCode,
        String retryAfterSeconds
    ) {
        final long now = SystemClock.elapsedRealtime();
        if ((now - lastRecoveryRedirectAtMs) < 1200L) {
            return;
        }
        lastRecoveryRedirectAtMs = now;
        final String safeNext = isAllowedRemoteUri(failedUri) ? failedUri.toString() : BASE_ORIGIN + "/";
        final Uri.Builder builder = Uri.parse("https://localhost" + LOCAL_RECOVERY_PATH).buildUpon();
        builder.appendQueryParameter("reason", reason == null ? "network" : reason);
        if (diagnosticCode != null && diagnosticCode.matches("^[A-Z0-9_]{2,32}$")) {
            builder.appendQueryParameter("code", diagnosticCode);
        }
        if (statusCode > 0) {
            builder.appendQueryParameter("status", String.valueOf(statusCode));
        }
        if (retryAfterSeconds != null && !retryAfterSeconds.isEmpty()) {
            builder.appendQueryParameter("retryAfter", retryAfterSeconds);
        }
        builder.appendQueryParameter("next", safeNext);
        final String recoveryUrl = builder.build().toString();
        Log.i(STARTUP_LOG_TAG, "RECOVERY_REDIRECT reason=" + (reason == null ? "network" : reason) + " code=" + (diagnosticCode == null ? "UNKNOWN" : diagnosticCode));
        runOnUiThread(() -> {
            if (view != null && !isFinishing() && !isDestroyed()) {
                final String currentUrl = view.getUrl();
                if (currentUrl != null && currentUrl.startsWith("https://localhost" + LOCAL_RECOVERY_PATH)) {
                    // Recovery screen is already active; nudge it instead of resetting its backoff timer.
                    view.evaluateJavascript("window.dispatchEvent(new Event('lastdonkey:app-resume'));", null);
                    return;
                }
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
        activityInForeground = true;
        activeInstanceRef = new WeakReference<>(this);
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
                final String currentUrl = webView.getUrl();
                if (currentUrl != null && currentUrl.startsWith("https://localhost" + LOCAL_RECOVERY_PATH)) {
                    Log.i(STARTUP_LOG_TAG, "APP_RESUME_RECOVERY");
                }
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

    private boolean isFirebaseInitialized() {
        try {
            return !FirebaseApp.getApps(this).isEmpty();
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private void emitNativeGoogleAuthEvent(
        String requestId,
        boolean ok,
        String idToken,
        String firebaseIdToken,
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
                if (ok && firebaseIdToken != null && !firebaseIdToken.isEmpty()) {
                    payload.put("firebaseIdToken", firebaseIdToken);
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

    private void emitNativeGoogleAuthEvent(
        String requestId,
        boolean ok,
        String idToken,
        boolean cancelled,
        String code,
        String errorMessage
    ) {
        emitNativeGoogleAuthEvent(requestId, ok, idToken, null, cancelled, code, errorMessage);
    }

    private void emitPushPermissionEvent(boolean granted) {
        dispatchTrustedJsEvent("lastdonkey:native-push-permission", "{\"granted\":" + granted + "}");
    }

    private void emitNativeFcmTokenEvent(String token) {
        if (token == null || token.trim().isEmpty()) {
            return;
        }
        try {
            final JSONObject payload = new JSONObject();
            payload.put("token", token.trim());
            dispatchTrustedJsEvent("lastdonkey:native-fcm-token", payload.toString());
        } catch (JSONException ignored) {
            // Ignore malformed JSON.
        }
    }

    private void emitSilentNotificationEvent(String title, String body) {
        try {
            final JSONObject payload = new JSONObject();
            payload.put("title", title == null ? "" : title);
            payload.put("body", body == null ? "" : body);
            dispatchTrustedJsEvent("lastdonkey:native-foreground-notification", payload.toString());
        } catch (JSONException ignored) {
            // Ignore malformed JSON.
        }
    }

    private void dispatchTrustedJsEvent(String eventName, String detailJson) {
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
            final String script =
                "window.dispatchEvent(new CustomEvent('" +
                eventName +
                "',{detail:" +
                detailJson +
                "}));";
            webView.evaluateJavascript(script, null);
        });
    }

    private void fetchAndEmitFcmToken() {
        if (!isFirebaseInitialized()) {
            return;
        }
        try {
            FirebaseMessaging.getInstance()
                .getToken()
                .addOnSuccessListener(token -> {
                    if (token != null && !token.trim().isEmpty()) {
                        emitNativeFcmTokenEvent(token.trim());
                    }
                });
        } catch (RuntimeException ignored) {
            // Push messaging unavailable in this build.
        }
    }

    private void initFirebaseRemoteConfigDefaults() {
        if (!isFirebaseInitialized()) {
            return;
        }
        try {
            final FirebaseRemoteConfig remoteConfig = FirebaseRemoteConfig.getInstance();
            final FirebaseRemoteConfigSettings configSettings =
                new FirebaseRemoteConfigSettings.Builder()
                    .setMinimumFetchIntervalInSeconds(3600)
                    .build();
            remoteConfig.setConfigSettingsAsync(configSettings);
            final Map<String, Object> defaults = new HashMap<>();
            defaults.put("announcement_banner", "");
            defaults.put("maintenance_mode", false);
            defaults.put("feature_flags_json", "{}");
            remoteConfig.setDefaultsAsync(defaults);
        } catch (RuntimeException ignored) {
            // Safe no-op if Remote Config is unavailable.
        }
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

                final GetSignInWithGoogleOption signInWithGoogleOption =
                    new GetSignInWithGoogleOption.Builder(cleanClientId)
                        .setNonce(cleanNonce)
                        .build();

                final GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(signInWithGoogleOption)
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
                                // Exchange Credential Manager Google ID token with Firebase Auth when configured.
                                // Never log idToken, firebaseIdToken, or nonce. Emit only to trusted origin.
                                if (isFirebaseInitialized()) {
                                    try {
                                        final FirebaseAuth firebaseAuth = FirebaseAuth.getInstance();
                                        final AuthCredential authCredential =
                                            GoogleAuthProvider.getCredential(idToken, null);
                                        firebaseAuth
                                            .signInWithCredential(authCredential)
                                            .addOnSuccessListener(authResult -> {
                                                final FirebaseUser user = authResult.getUser();
                                                if (user == null) {
                                                    emitNativeGoogleAuthEvent(
                                                        safeRequestId,
                                                        true,
                                                        idToken,
                                                        null,
                                                        false,
                                                        null,
                                                        null
                                                    );
                                                    return;
                                                }
                                                user.getIdToken(true)
                                                    .addOnSuccessListener(tokenResult ->
                                                        emitNativeGoogleAuthEvent(
                                                            safeRequestId,
                                                            true,
                                                            idToken,
                                                            tokenResult != null ? tokenResult.getToken() : null,
                                                            false,
                                                            null,
                                                            null
                                                        )
                                                    )
                                                    .addOnFailureListener(ignored ->
                                                        emitNativeGoogleAuthEvent(
                                                            safeRequestId,
                                                            true,
                                                            idToken,
                                                            null,
                                                            false,
                                                            null,
                                                            null
                                                        )
                                                    );
                                            })
                                            .addOnFailureListener(ignored ->
                                                emitNativeGoogleAuthEvent(
                                                    safeRequestId,
                                                    true,
                                                    idToken,
                                                    null,
                                                    false,
                                                    null,
                                                    null
                                                )
                                            );
                                        return;
                                    } catch (RuntimeException ignored) {
                                        // Fall back safely to direct Google ID token verification.
                                    }
                                }
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    true,
                                    idToken,
                                    null,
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
                            if (e instanceof GetCredentialProviderConfigurationException) {
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    false,
                                    null,
                                    false,
                                    "CREDENTIAL_PROVIDER_UNAVAILABLE",
                                    "Google Sign-In service is unavailable on this device. Please update Google Play services and try again."
                                );
                                return;
                            }
                            if (e instanceof GetCredentialUnsupportedException) {
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    false,
                                    null,
                                    false,
                                    "UNAVAILABLE",
                                    "Google Sign-In is not supported on this Android version or device."
                                );
                                return;
                            }
                            if (e instanceof GetCredentialInterruptedException) {
                                emitNativeGoogleAuthEvent(
                                    safeRequestId,
                                    false,
                                    null,
                                    false,
                                    "INTERRUPTED",
                                    "Google sign-in was interrupted. Please try again."
                                );
                                return;
                            }
                            final String rawMsg = e.getMessage() == null
                                ? ""
                                : e.getMessage().toLowerCase(Locale.US);
                            final String rawType = e.getType() == null
                                ? ""
                                : e.getType().toLowerCase(Locale.US);
                            final boolean looksLikeConfig =
                                rawMsg.contains("developer") ||
                                rawMsg.contains("misconfig") ||
                                rawMsg.contains("configuration") ||
                                rawMsg.contains("28444") ||
                                rawMsg.contains("reauth") ||
                                rawMsg.contains("10:");
                            final boolean looksLikeNetwork =
                                rawMsg.contains("network") ||
                                rawMsg.contains("timeout") ||
                                rawMsg.contains("offline") ||
                                rawMsg.contains("unreachable") ||
                                rawType.contains("network");
                            final String errorCode = looksLikeConfig
                                ? "CONFIGURATION_ERROR"
                                : looksLikeNetwork
                                    ? "NETWORK_ERROR"
                                    : "GOOGLE_SIGN_IN_FAILED";
                            final String safeMessage = looksLikeConfig
                                ? "Google Sign-In is not configured properly for this Android build (CONFIGURATION_ERROR). Please verify OAuth client SHA-1 and package settings."
                                : looksLikeNetwork
                                    ? "Network error during Google Sign-In. Please check your internet connection and try again."
                                    : "Google sign-in could not be completed. Please check your connection and try again.";
                            emitNativeGoogleAuthEvent(
                                safeRequestId,
                                false,
                                null,
                                false,
                                errorCode,
                                safeMessage
                            );
                        }
                    }
                );
            });
        }

        @JavascriptInterface
        public void firebaseSignOut() {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || !isFirebaseInitialized()) {
                    return;
                }
                try {
                    FirebaseAuth.getInstance().signOut();
                } catch (RuntimeException ignored) {
                    // Ignore sign-out failure.
                }
            });
        }
    }

    private final class NativeFirebaseTelemetryBridge {
        @JavascriptInterface
        public boolean isSupported() {
            return isFirebaseInitialized();
        }

        @JavascriptInterface
        public String getPushPermissionStatus() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                return "not_required";
            }
            return ContextCompat.checkSelfPermission(
                MainActivity.this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
                ? "granted"
                : "denied";
        }

        @JavascriptInterface
        public void requestPushPermission() {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || isFinishing() || isDestroyed()) {
                    return;
                }
                LastDonkeyFirebaseMessagingService.ensureNotificationChannel(MainActivity.this);
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                    emitPushPermissionEvent(true);
                    fetchAndEmitFcmToken();
                    return;
                }
                if (
                    ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) == PackageManager.PERMISSION_GRANTED
                ) {
                    emitPushPermissionEvent(true);
                    fetchAndEmitFcmToken();
                    return;
                }
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
            });
        }

        @JavascriptInterface
        public void fetchFcmToken() {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin()) {
                    return;
                }
                final SharedPreferences prefs = getSharedPreferences(
                    LastDonkeyFirebaseMessagingService.PREFS_NAME,
                    MODE_PRIVATE
                );
                final String cached = prefs.getString(
                    LastDonkeyFirebaseMessagingService.KEY_PENDING_FCM_TOKEN,
                    null
                );
                if (cached != null && !cached.trim().isEmpty()) {
                    prefs.edit().remove(LastDonkeyFirebaseMessagingService.KEY_PENDING_FCM_TOKEN).apply();
                    emitNativeFcmTokenEvent(cached.trim());
                }
                fetchAndEmitFcmToken();
            });
        }

        @JavascriptInterface
        public void setAnalyticsEnabled(final boolean enabled) {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || !isFirebaseInitialized()) {
                    return;
                }
                try {
                    FirebaseAnalytics.getInstance(MainActivity.this)
                        .setAnalyticsCollectionEnabled(enabled);
                    FirebasePerformance.getInstance().setPerformanceCollectionEnabled(enabled);
                } catch (RuntimeException ignored) {
                    // Safe no-op.
                }
            });
        }

        @JavascriptInterface
        public void logEvent(final String name, final String paramsJson) {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || !isFirebaseInitialized() || name == null) {
                    return;
                }
                final String cleanName = name.trim().replaceAll("[^A-Za-z0-9_]", "_");
                if (cleanName.isEmpty() || cleanName.length() > 40) {
                    return;
                }
                try {
                    final Bundle bundle = new Bundle();
                    if (paramsJson != null && !paramsJson.trim().isEmpty()) {
                        final JSONObject obj = new JSONObject(paramsJson);
                        final Iterator<String> keys = obj.keys();
                        while (keys.hasNext()) {
                            final String key = keys.next();
                            if (key == null || key.length() > 40) continue;
                            final Object val = obj.opt(key);
                            if (val instanceof Number) {
                                bundle.putDouble(key, ((Number) val).doubleValue());
                            } else if (val instanceof Boolean) {
                                bundle.putString(key, String.valueOf(val));
                            } else if (val instanceof String) {
                                final String str = ((String) val).trim();
                                bundle.putString(key, str.length() > 100 ? str.substring(0, 100) : str);
                            }
                        }
                    }
                    FirebaseAnalytics.getInstance(MainActivity.this).logEvent(cleanName, bundle);
                } catch (JSONException | RuntimeException ignored) {
                    // Never disrupt gameplay for telemetry errors.
                }
            });
        }

        @JavascriptInterface
        public void setCrashlyticsEnabled(final boolean enabled) {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || !isFirebaseInitialized()) {
                    return;
                }
                try {
                    FirebaseCrashlytics.getInstance().setCrashlyticsCollectionEnabled(enabled);
                } catch (RuntimeException ignored) {
                    // Safe no-op.
                }
            });
        }

        @JavascriptInterface
        public void recordNonFatalError(final String message, final String context) {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || !isFirebaseInitialized()) {
                    return;
                }
                try {
                    final FirebaseCrashlytics crashlytics = FirebaseCrashlytics.getInstance();
                    if (context != null && !context.trim().isEmpty()) {
                        crashlytics.setCustomKey("context", context.trim().substring(0, Math.min(context.trim().length(), 100)));
                    }
                    final String safeMsg = message == null ? "Non-fatal error" : message.trim();
                    crashlytics.recordException(
                        new RuntimeException(safeMsg.substring(0, Math.min(safeMsg.length(), 200)))
                    );
                } catch (RuntimeException ignored) {
                    // Safe no-op.
                }
            });
        }

        @JavascriptInterface
        public void startTrace(final String traceName) {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || !isFirebaseInitialized() || traceName == null) {
                    return;
                }
                final String key = traceName.trim().replaceAll("[^A-Za-z0-9_]", "_");
                if (key.isEmpty() || key.length() > 64) {
                    return;
                }
                try {
                    final Trace existing = activePerfTraces.remove(key);
                    if (existing != null) {
                        existing.stop();
                    }
                    final Trace trace = FirebasePerformance.getInstance().newTrace(key);
                    trace.start();
                    activePerfTraces.put(key, trace);
                } catch (RuntimeException ignored) {
                    // Safe no-op.
                }
            });
        }

        @JavascriptInterface
        public void stopTrace(final String traceName) {
            runOnUiThread(() -> {
                if (traceName == null) {
                    return;
                }
                final String key = traceName.trim().replaceAll("[^A-Za-z0-9_]", "_");
                final Trace trace = activePerfTraces.remove(key);
                if (trace != null) {
                    try {
                        trace.stop();
                    } catch (RuntimeException ignored) {
                        // Safe no-op.
                    }
                }
            });
        }

        @JavascriptInterface
        public void fetchRemoteConfig() {
            runOnUiThread(() -> {
                if (!isWebViewOnTrustedOrigin() || !isFirebaseInitialized()) {
                    return;
                }
                try {
                    final FirebaseRemoteConfig remoteConfig = FirebaseRemoteConfig.getInstance();
                    remoteConfig
                        .fetchAndActivate()
                        .addOnCompleteListener(task -> {
                            final JSONObject payload = new JSONObject();
                            try {
                                payload.put(
                                    "announcementBanner",
                                    remoteConfig.getString("announcement_banner")
                                );
                                payload.put(
                                    "maintenanceMode",
                                    remoteConfig.getBoolean("maintenance_mode")
                                );
                                payload.put(
                                    "featureFlagsJson",
                                    remoteConfig.getString("feature_flags_json")
                                );
                                dispatchTrustedJsEvent(
                                    "lastdonkey:native-remote-config",
                                    payload.toString()
                                );
                            } catch (JSONException ignored) {
                                // Ignore.
                            }
                        });
                } catch (RuntimeException ignored) {
                    // Safe no-op.
                }
            });
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOpenNotificationsIntent(intent);
        handleInviteDeepLink(intent);
    }

    private void handleOpenNotificationsIntent(Intent intent) {
        if (intent == null || !intent.getBooleanExtra("openNotifications", false)) {
            return;
        }
        intent.removeExtra("openNotifications");
        dispatchTrustedJsEvent("lastdonkey:native-open-notifications", "{}");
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
