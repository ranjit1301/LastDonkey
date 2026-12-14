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
      3,
      `Expected versionCode 3 for Play closed testing release, got ${versionCodeMatch[1]}`,
    );

    const versionNameMatch = appGradle.match(/versionName\s+"([^"]+)"/);
    assert.ok(versionNameMatch, 'versionName must be defined in android/app/build.gradle');
    assert.equal(
      versionNameMatch[1],
      '1.2',
      `Expected versionName "1.2" for Play closed testing release, got ${versionNameMatch[1]}`,
    );

    const capJson = JSON.parse(
      readFileSync(resolve(root, 'android/app/src/main/assets/capacitor.config.json'), 'utf8'),
    ) as { appId: string; appName: string; server?: { url?: string; cleartext?: boolean } };
    assert.equal(capJson.appId, 'com.lastdonkey.game');
    assert.equal(capJson.appName, 'Last Donkey');
    assert.equal(capJson.server?.url, 'https://lastdonkey.onrender.com');
    assert.equal(capJson.server?.cleartext, false);
  });

  it('declares voice chat microphone permissions and secure manifest attributes', () => {
    const manifest = readFileSync(resolve(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert.match(manifest, /android:allowBackup="false"/);
    assert.match(manifest, /android:usesCleartextTraffic="false"/);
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
