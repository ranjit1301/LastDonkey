package com.lastdonkey.game;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Arrays;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final String ALLOWED_HOST = "lastdonkey.onrender.com";
    private static final String CUSTOM_SCHEME = "lastdonkey";
    private static final String CUSTOM_JOIN_HOST = "join";
    private static final String BASE_ORIGIN = "https://lastdonkey.onrender.com";
    private static final long DEEP_LINK_DEDUPE_MS = 750L;

    private boolean pausedOnce = false;
    private String lastHandledDeepLinkUrl = null;
    private long lastHandledDeepLinkAtMs = 0L;
    private PermissionRequest pendingAudioPermissionRequest = null;

    private final ActivityResultLauncher<String> recordAudioPermissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            this::handleRecordAudioPermissionResult
        );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureVoiceChatWebView();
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
        }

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
