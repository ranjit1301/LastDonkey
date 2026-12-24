import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';

const root = process.cwd();

describe('Android APK project readiness', () => {
  it('includes all required Android Gradle, wrapper, and Capacitor build files', () => {
    const requiredFiles = [
      'capacitor.config.ts',
      'android/build.gradle',
      'android/settings.gradle',
      'android/variables.gradle',
      'android/gradle.properties',
      'android/gradlew',
      'android/gradlew.bat',
      'android/gradle/wrapper/gradle-wrapper.jar',
      'android/gradle/wrapper/gradle-wrapper.properties',
      'android/capacitor.settings.gradle',
      'android/app/build.gradle',
      'android/app/capacitor.build.gradle',
      'android/app/proguard-rules.pro',
      'android/app/src/main/AndroidManifest.xml',
      'android/app/src/main/res/values/strings.xml',
      'android/app/src/main/res/xml/network_security_config.xml',
      'android/app/src/main/res/xml/file_paths.xml',
      'android/app/src/main/java/com/lastdonkey/game/MainActivity.java',
      'android/app/src/main/assets/capacitor.config.json',
      'android/app/src/main/assets/public/index.html',
      'android/app/src/main/assets/public/offline.html',
    ];

    for (const relPath of requiredFiles) {
      assert.equal(
        existsSync(resolve(root, relPath)),
        true,
        `Missing required Android build file: ${relPath}`,
      );
    }
  });

  it('preserves package identity, upgrade versionCode, and data compatibility in Gradle and Capacitor config', () => {
    const appGradle = readFileSync(resolve(root, 'android/app/build.gradle'), 'utf8');
    assert.match(appGradle, /namespace\s*=\s*"com\.lastdonkey\.game"/);
    assert.match(appGradle, /applicationId\s+"com\.lastdonkey\.game"/);

    const versionCodeMatch = appGradle.match(/versionCode\s+(\d+)/);
    assert.ok(versionCodeMatch, 'versionCode must be defined in android/app/build.gradle');
    assert.equal(
      Number(versionCodeMatch[1]),
      11,
      `Expected versionCode 11 for Play closed testing release v1.10, got ${versionCodeMatch[1]}`,
    );

    const versionNameMatch = appGradle.match(/versionName\s+"([^"]+)"/);
    assert.ok(versionNameMatch, 'versionName must be defined in android/app/build.gradle');
    assert.equal(
      versionNameMatch[1],
      '1.10',
      `Expected versionName "1.10" for Play closed testing release, got ${versionNameMatch[1]}`,
    );

    const capJson = JSON.parse(
      readFileSync(resolve(root, 'android/app/src/main/assets/capacitor.config.json'), 'utf8'),
    ) as {
      appId: string;
      appName: string;
      server?: { url?: string; cleartext?: boolean };
      plugins?: { SystemBars?: { insetsHandling?: string; style?: string } };
    };
    assert.equal(capJson.appId, 'com.lastdonkey.game');
    assert.equal(capJson.appName, 'Last Donkey');
    assert.equal(capJson.server?.url, 'https://lastdonkey.onrender.com');
    assert.equal(capJson.server?.cleartext, false);
    assert.equal(capJson.plugins?.SystemBars?.insetsHandling, 'disable');
    assert.equal(capJson.plugins?.SystemBars?.style, 'DARK');
  });

  it('declares voice chat microphone permissions, adjustResize keyboard mode, orientation support, and secure manifest attributes', () => {
    const manifest = readFileSync(resolve(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert.match(manifest, /android:allowBackup="false"/);
    assert.match(manifest, /android:usesCleartextTraffic="false"/);
    assert.match(manifest, /android:windowSoftInputMode="adjustResize"/);
    assert.match(
      manifest,
      /android:configChanges="orientation\|keyboardHidden\|keyboard\|screenSize\|locale\|smallestScreenSize\|screenLayout\|uiMode\|navigation\|density"/,
    );
    assert.doesNotMatch(manifest, /android:screenOrientation/);
    assert.match(manifest, /<uses-permission android:name="android\.permission\.INTERNET"\s*\/>/);
    assert.match(manifest, /<uses-permission android:name="android\.permission\.RECORD_AUDIO"\s*\/>/);
    assert.match(manifest, /<uses-permission android:name="android\.permission\.MODIFY_AUDIO_SETTINGS"\s*\/>/);
    assert.match(
      manifest,
      /<uses-feature android:name="android\.hardware\.microphone" android:required="false"\s*\/>/,
    );
  });

  it('implements origin-checked WebView microphone permission handling in MainActivity.java', () => {
    const mainActivity = readFileSync(
      resolve(root, 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8',
    );
    assert.match(mainActivity, /setMediaPlaybackRequiresUserGesture\(false\)/);
    assert.match(mainActivity, /extends BridgeActivity/);
    assert.match(mainActivity, /new BridgeWebChromeClient\(this\.bridge\)/);
    assert.match(mainActivity, /onPermissionRequest\(final PermissionRequest request\)/);
    assert.match(mainActivity, /onPermissionRequestCanceled\(final PermissionRequest request\)/);
    assert.match(mainActivity, /isTrustedVoiceOrigin\(origin\)/);
    assert.match(mainActivity, /PermissionRequest\.RESOURCE_AUDIO_CAPTURE/);
    assert.match(mainActivity, /Manifest\.permission\.RECORD_AUDIO/);
    assert.match(mainActivity, /ActivityResultContracts\.RequestPermission/);
    assert.match(mainActivity, /public void onDestroy\(\)/);
  });

  it('handles Android 15/16 edge-to-edge system bar, display cutout, and IME insets in MainActivity.java without duplicate padding or CONSUMED bug', () => {
    const mainActivity = readFileSync(
      resolve(root, 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8',
    );
    assert.match(mainActivity, /configureEdgeToEdgeSystemBars\(\)/);
    assert.match(mainActivity, /WindowCompat\.setDecorFitsSystemWindows\(window,\s*false\)/);
    assert.match(mainActivity, /WindowInsetsControllerCompat/);
    assert.match(mainActivity, /setAppearanceLightStatusBars\(false\)/);
    assert.match(mainActivity, /setAppearanceLightNavigationBars\(false\)/);
    assert.match(mainActivity, /ViewCompat\.setOnApplyWindowInsetsListener/);
    assert.match(mainActivity, /WindowInsetsCompat\.Type\.systemBars\(\)/);
    assert.match(mainActivity, /WindowInsetsCompat\.Type\.displayCutout\(\)/);
    assert.match(mainActivity, /WindowInsetsCompat\.Type\.ime\(\)/);
    assert.match(mainActivity, /windowInsets\.isVisible\(WindowInsetsCompat\.Type\.ime\(\)\)/);
    assert.match(mainActivity, /new WindowInsetsCompat\.Builder\(windowInsets\)/);
    assert.match(mainActivity, /Insets\.NONE/);
    assert.match(mainActivity, /\.setVisible\(WindowInsetsCompat\.Type\.ime\(\),\s*false\)/);
    assert.doesNotMatch(mainActivity, /return WindowInsetsCompat\.CONSUMED;/);
  });

  it('configures WebView textZoom=100, wide viewport, auto-rotate orientation, config-change layout sync, and upgrade HTTP cache clearing', () => {
    const mainActivity = readFileSync(
      resolve(root, 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8',
    );
    assert.match(mainActivity, /setRequestedOrientation\(ActivityInfo\.SCREEN_ORIENTATION_FULL_USER\)/);
    assert.match(mainActivity, /webSettings\.setTextZoom\(100\)/);
    assert.match(mainActivity, /webSettings\.setUseWideViewPort\(true\)/);
    assert.match(mainActivity, /webSettings\.setLoadWithOverviewMode\(true\)/);
    assert.match(mainActivity, /clearHttpCacheOnAppUpgrade\(webView\)/);
    assert.match(mainActivity, /webView\.clearCache\(true\)/);
    assert.match(mainActivity, /public void onConfigurationChanged\(Configuration newConfig\)/);
    assert.match(mainActivity, /webView\.requestLayout\(\)/);
    assert.match(mainActivity, /new BridgeWebViewClient\(this\.bridge\)/);
    assert.match(mainActivity, /shouldInterceptRequest\(/);
    assert.match(mainActivity, /serveLocalShellAssetIfAllowed\(/);
    assert.match(mainActivity, /classifyWebViewErrorCode\(/);
    assert.match(mainActivity, /STARTUP_LOG_TAG\s*=\s*"LastDonkeyStartup"/);
    assert.match(mainActivity, /isRecoverableHttpStatus\(status\)/);
    assert.match(mainActivity, /routeToRecoveryScreen\(/);

    const sourceOffline = readFileSync(resolve(root, 'android-shell/offline.html'), 'utf8');
    const syncedOffline = readFileSync(
      resolve(root, 'android/app/src/main/assets/public/offline.html'),
      'utf8',
    );
    assert.equal(syncedOffline, sourceOffline);
    assert.match(syncedOffline, /data:image\/webp;base64,/);
  });


  it('configures .github/workflows/android.yml for Capacitor Android APK builds from the android directory', () => {
    const workflowPath = resolve(root, '.github/workflows/android.yml');
    assert.equal(existsSync(workflowPath), true, 'Missing .github/workflows/android.yml');
    const workflow = readFileSync(workflowPath, 'utf8');

    assert.match(workflow, /workflow_dispatch:/);
    assert.match(workflow, /permissions:\s*\n\s+contents:\s*read/);
    assert.match(workflow, /node-version:\s*['"]?22['"]?/);
    assert.match(workflow, /java-version:\s*['"]?21['"]?/);
    assert.doesNotMatch(workflow, /android-actions\/setup-android/);
    assert.match(workflow, /ANDROID_HOME=/);
    assert.match(workflow, /cmdline-tools\/latest\/bin\/sdkmanager/);
    assert.match(workflow, /"platform-tools"/);
    assert.match(workflow, /"platforms;android-36"/);
    assert.match(workflow, /"build-tools;36\.0\.0"/);
    assert.match(workflow, /run:\s*npm ci/);
    assert.match(workflow, /run:\s*npm run build/);
    assert.match(workflow, /run:\s*npx cap sync android/);
    assert.match(workflow, /working-directory:\s*android\s*\n\s+run:\s*chmod \+x \.\/gradlew/);
    assert.match(
      workflow,
      /working-directory:\s*android\s*\n\s+run:\s*\.\/gradlew assembleDebug/,
    );
    assert.match(workflow, /uses:\s*actions\/upload-artifact@v4/);
    assert.match(workflow, /name:\s*LastDonkey-APK/);
    assert.match(workflow, /path:\s*android\/app\/build\/outputs\/apk\/debug\/app-debug\.apk/);
  });

  it('configures .github/workflows/play-release.yml to build signed Play AAB using Gradle versions without overriding them', () => {
    const workflowPath = resolve(root, '.github/workflows/play-release.yml');
    assert.equal(existsSync(workflowPath), true, 'Missing .github/workflows/play-release.yml');
    const workflow = readFileSync(workflowPath, 'utf8');

    assert.match(workflow, /workflow_dispatch:/);
    assert.match(workflow, /if:\s*github\.ref == 'refs\/heads\/main'/);
    assert.match(workflow, /environment:\s*play-release/);
    assert.match(workflow, /run:\s*npm test/);
    assert.match(workflow, /run:\s*npm run lint/);
    assert.match(workflow, /run:\s*npm run build/);
    assert.match(workflow, /run:\s*npx cap sync android/);
    assert.match(workflow, /run:\s*\.\/gradlew bundleRelease --no-daemon/);
    assert.doesNotMatch(workflow, /versionCode|versionName/);
    assert.match(workflow, /secrets\.ANDROID_UPLOAD_KEYSTORE_BASE64/);
    assert.match(workflow, /secrets\.ANDROID_UPLOAD_STORE_PASSWORD/);
    assert.match(workflow, /secrets\.ANDROID_UPLOAD_KEY_ALIAS/);
    assert.match(workflow, /secrets\.ANDROID_UPLOAD_KEY_PASSWORD/);
    assert.match(workflow, /jarsigner -verify release-output\/LastDonkey-release\.aab/);
    assert.match(workflow, /name:\s*LastDonkey-Play-Release/);
  });
});
