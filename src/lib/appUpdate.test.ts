import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  LAST_DONKEY_ANDROID_PACKAGE,
  LAST_DONKEY_PLAY_STORE_URL,
  resolveAndroidUpdatePolicy,
  type AndroidUpdatePolicy,
} from '../server/appUpdatePolicy.ts';
import {
  PLAY_STORE_LISTING_URL,
  UPDATE_DISMISS_COOLDOWN_MS,
  evaluateAndroidUpdate,
  isSafeToShowUpdatePrompt,
  isUpdateDismissedWithinCooldown,
  markUpdateDismissed,
  parseStrictVersionCode,
  type UpdateSafetyContext,
} from './appUpdate.ts';
import { AppUpdateModal } from '../components/AppUpdateModal.tsx';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

const SAFE_HOME: UpdateSafetyContext = {
  isHomeScreen: true,
  showStartupSplash: false,
  isRestoringSession: false,
  hasActiveOnlineRoom: false,
  hasActiveLocalGame: false,
  hasIncomingInvite: false,
  hasRejoinableRoom: false,
  isVoiceActive: false,
};

function makePolicy(overrides: Partial<AndroidUpdatePolicy> = {}): AndroidUpdatePolicy {
  return {
    enabled: true,
    latestVersionName: '1.10',
    latestVersionCode: 11,
    minSupportedVersionCode: 0,
    releaseNotes: '',
    playStoreUrl: PLAY_STORE_LISTING_URL,
    updateMode: 'flexible',
    ...overrides,
  };
}

describe('Android App Update Policy & Notification System', () => {
  it('defaults server policy to notifications disabled and forced/immediate updates off', () => {
    const policy = resolveAndroidUpdatePolicy({});
    assert.equal(policy.enabled, false);
    assert.equal(policy.latestVersionName, '1.10');
    assert.equal(policy.latestVersionCode, 11);
    assert.equal(policy.minSupportedVersionCode, 0);
    assert.equal(policy.updateMode, 'none');
    assert.equal(policy.playStoreUrl, LAST_DONKEY_PLAY_STORE_URL);
    assert.equal(LAST_DONKEY_ANDROID_PACKAGE, 'com.lastdonkey.game');
  });

  it('parses and clamps server policy env vars safely against invalid values', () => {
    const flex = resolveAndroidUpdatePolicy({
      ANDROID_UPDATE_NOTIFICATIONS_ENABLED: 'true',
      ANDROID_LATEST_VERSION_NAME: ' 1.10 ',
      ANDROID_LATEST_VERSION_CODE: '11',
      ANDROID_MIN_SUPPORTED_VERSION_CODE: '0',
      ANDROID_UPDATE_RELEASE_NOTES: '  Stability fixes\nfor 12P  ',
    });
    assert.equal(flex.enabled, true);
    assert.equal(flex.latestVersionName, '1.10');
    assert.equal(flex.latestVersionCode, 11);
    assert.equal(flex.minSupportedVersionCode, 0);
    assert.equal(flex.updateMode, 'flexible');
    assert.equal(flex.releaseNotes, 'Stability fixes for 12P');

    const imm = resolveAndroidUpdatePolicy({
      ANDROID_UPDATE_NOTIFICATIONS_ENABLED: 'true',
      ANDROID_LATEST_VERSION_NAME: '1.10',
      ANDROID_LATEST_VERSION_CODE: '11',
      ANDROID_MIN_SUPPORTED_VERSION_CODE: '99', // must clamp to latestVersionCode (11)
    });
    assert.equal(imm.minSupportedVersionCode, 11);
    assert.equal(imm.updateMode, 'immediate');

    const bad = resolveAndroidUpdatePolicy({
      ANDROID_UPDATE_NOTIFICATIONS_ENABLED: 'yes',
      ANDROID_LATEST_VERSION_CODE: '-5',
      ANDROID_MIN_SUPPORTED_VERSION_CODE: 'abc',
    });
    assert.equal(bad.enabled, false);
    assert.equal(bad.latestVersionCode, 11);
    assert.equal(bad.minSupportedVersionCode, 0);
  });

  it('shows web-based flexible notification for existing v1.5 (code 6) and v1.6 (code 7) users without native Play bridge', () => {
    const res = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: '6',
      policy: makePolicy(),
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: false,
      nativeStatus: null,
    });
    assert.equal(res.shouldShowModal, true);
    assert.equal(res.mode, 'web-flexible');
    assert.equal(res.reason, 'eligible');
    assert.equal(res.installedVersionLabel, 'v1.5 (Build 6)');
    assert.equal(res.availableVersionLabel, 'v1.10 (Build 11)');
    assert.equal(res.playStoreUrl, PLAY_STORE_LISTING_URL);
    assert.equal(res.shouldAttemptNativePlayFlow, false);

    const v16Res = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.6',
      installedVersionCodeRaw: '7',
      policy: makePolicy(),
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: false,
      nativeStatus: null,
    });
    assert.equal(v16Res.shouldShowModal, true);
    assert.equal(v16Res.installedVersionLabel, 'v1.6 (Build 7)');
    assert.equal(v16Res.availableVersionLabel, 'v1.10 (Build 11)');
  });

  it('does not notify v1.10 (code 11) users or newer installs', () => {
    for (const code of ['11', 11, '12']) {
      const res = evaluateAndroidUpdate({
        isAndroidNative: true,
        installedVersionName: '1.10',
        installedVersionCodeRaw: code,
        policy: makePolicy(),
        safety: SAFE_HOME,
        dismissedRecord: {},
        nativePlaySupported: true,
        nativeStatus: null,
      });
      assert.equal(res.shouldShowModal, false);
      assert.equal(res.shouldAttemptNativePlayFlow, false);
      assert.equal(res.reason, 'up-to-date');
    }
  });

  it('never notifies desktop/mobile web browsers or when native versionCode is unreliable', () => {
    const browserRes = evaluateAndroidUpdate({
      isAndroidNative: false,
      installedVersionName: null,
      installedVersionCodeRaw: '6',
      policy: makePolicy(),
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: false,
      nativeStatus: null,
    });
    assert.equal(browserRes.shouldShowModal, false);
    assert.equal(browserRes.reason, 'not-android-native');

    for (const badCode of [null, undefined, '', '0', '-1', 'dev', '2026.12.20']) {
      assert.equal(parseStrictVersionCode(badCode), null);
      const unknownRes = evaluateAndroidUpdate({
        isAndroidNative: true,
        installedVersionName: '1.5',
        installedVersionCodeRaw: badCode,
        policy: makePolicy(),
        safety: SAFE_HOME,
        dismissedRecord: {},
        nativePlaySupported: false,
        nativeStatus: null,
      });
      assert.equal(unknownRes.shouldShowModal, false);
      assert.equal(unknownRes.reason, 'unknown-installed-version');
    }
  });

  it('suppresses notifications when disabled, offline (policy null), or during active gameplay/matchmaking/rejoin/voice', () => {
    const disabledRes = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: 6,
      policy: makePolicy({ enabled: false, updateMode: 'none' }),
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: false,
      nativeStatus: null,
    });
    assert.equal(disabledRes.shouldShowModal, false);
    assert.equal(disabledRes.reason, 'disabled');

    const offlineRes = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: 6,
      policy: null,
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: false,
      nativeStatus: null,
    });
    assert.equal(offlineRes.shouldShowModal, false);
    assert.equal(offlineRes.reason, 'policy-unavailable');

    const unsafeOverrides: Partial<UpdateSafetyContext>[] = [
      { isHomeScreen: false },
      { showStartupSplash: true },
      { isRestoringSession: true },
      { hasActiveOnlineRoom: true },
      { hasActiveLocalGame: true },
      { hasIncomingInvite: true },
      { hasRejoinableRoom: true },
      { isVoiceActive: true },
    ];
    for (const override of unsafeOverrides) {
      const ctx = { ...SAFE_HOME, ...override };
      assert.equal(isSafeToShowUpdatePrompt(ctx), false);
      const r = evaluateAndroidUpdate({
        isAndroidNative: true,
        installedVersionName: '1.5',
        installedVersionCodeRaw: 6,
        policy: makePolicy({ minSupportedVersionCode: 7, updateMode: 'immediate' }),
        safety: ctx,
        dismissedRecord: {},
        nativePlaySupported: false,
        nativeStatus: null,
      });
      assert.equal(r.shouldShowModal, false);
      assert.equal(r.reason, 'unsafe-context');
    }
  });

  it('applies 24-hour Later dismissal cooldown per available versionCode for flexible updates only', () => {
    const t0 = 1_700_000_000_000;
    const record = markUpdateDismissed(11, t0, {});
    assert.equal(isUpdateDismissedWithinCooldown(11, record, t0 + 1000), true);
    assert.equal(
      isUpdateDismissedWithinCooldown(11, record, t0 + UPDATE_DISMISS_COOLDOWN_MS - 1),
      true
    );
    assert.equal(
      isUpdateDismissedWithinCooldown(11, record, t0 + UPDATE_DISMISS_COOLDOWN_MS),
      false
    );
    // A newer versionCode (12) is NOT muted by dismissing versionCode 11
    assert.equal(isUpdateDismissedWithinCooldown(12, record, t0 + 1000), false);

    const cooledDown = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: 6,
      policy: makePolicy(),
      safety: SAFE_HOME,
      dismissedRecord: record,
      nowMs: t0 + 60_000,
      nativePlaySupported: false,
      nativeStatus: null,
    });
    assert.equal(cooledDown.shouldShowModal, false);
    assert.equal(cooledDown.reason, 'dismissed-cooldown');

    // Immediate critical release bypasses dismissal cooldown when explicitly designated
    const immediateRes = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: 6,
      policy: makePolicy({ minSupportedVersionCode: 7, updateMode: 'immediate' }),
      safety: SAFE_HOME,
      dismissedRecord: record,
      nowMs: t0 + 60_000,
      nativePlaySupported: false,
      nativeStatus: null,
    });
    assert.equal(immediateRes.shouldShowModal, true);
    assert.equal(immediateRes.mode, 'web-immediate');
    assert.equal(immediateRes.isCriticalImmediate, true);
  });

  it('prefers native Google Play In-App Updates flow and avoids duplicate popups', () => {
    const startNative = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: 6,
      policy: makePolicy(),
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: true,
      nativeStatus: null,
    });
    assert.equal(startNative.shouldAttemptNativePlayFlow, true);
    assert.equal(startNative.shouldShowModal, false);

    for (const activeStatus of ['available', 'downloading', 'installing', 'immediate_active'] as const) {
      const active = evaluateAndroidUpdate({
        isAndroidNative: true,
        installedVersionName: '1.5',
        installedVersionCodeRaw: 6,
        policy: makePolicy(),
        safety: SAFE_HOME,
        dismissedRecord: {},
        nativePlaySupported: true,
        nativeStatus: activeStatus,
      });
      assert.equal(active.shouldShowModal, false);
      assert.equal(active.reason, 'native-flow-active');
    }

    // Never prompt if Play Store reports update is not available to this user yet
    const playUnavailable = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: 6,
      policy: makePolicy(),
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: true,
      nativeStatus: 'not_available',
    });
    assert.equal(playUnavailable.shouldShowModal, false);
    assert.equal(playUnavailable.reason, 'up-to-date');

    // Downloaded flexible update shows Restart & Install prompt
    const downloaded = evaluateAndroidUpdate({
      isAndroidNative: true,
      installedVersionName: '1.5',
      installedVersionCodeRaw: 6,
      policy: makePolicy(),
      safety: SAFE_HOME,
      dismissedRecord: {},
      nativePlaySupported: true,
      nativeStatus: 'downloaded',
    });
    assert.equal(downloaded.shouldShowModal, true);
    assert.equal(downloaded.mode, 'native-downloaded');
  });

  it('renders AppUpdateModal cleanly for flexible, immediate, and restart-to-install modes', () => {
    const flexHtml = renderToStaticMarkup(
      React.createElement(AppUpdateModal, {
        mode: 'web-flexible',
        installedVersionLabel: 'v1.5 (Build 6)',
        availableVersionLabel: 'v1.10 (Build 11)',
        releaseNotes: '12-player gameplay and mobile layout improvements.',
        onUpdateNow: () => {},
        onLater: () => {},
      })
    );
    assert.ok(flexHtml.includes('Update Available'));
    assert.ok(flexHtml.includes('v1.5 (Build 6)'));
    assert.ok(flexHtml.includes('v1.10 (Build 11)'));
    assert.ok(flexHtml.includes('Update Now'));
    assert.ok(flexHtml.includes('Later'));
    assert.ok(flexHtml.includes('12-player gameplay and mobile layout improvements.'));

    const immHtml = renderToStaticMarkup(
      React.createElement(AppUpdateModal, {
        mode: 'web-immediate',
        installedVersionLabel: 'v1.5 (Build 6)',
        availableVersionLabel: 'v1.10 (Build 11)',
        onUpdateNow: () => {},
        onLater: () => {},
      })
    );
    assert.ok(immHtml.includes('Update Required'));
    assert.ok(!immHtml.includes('>Later<'));

    const dlHtml = renderToStaticMarkup(
      React.createElement(AppUpdateModal, {
        mode: 'native-downloaded',
        installedVersionLabel: 'v1.5 (Build 6)',
        availableVersionLabel: 'v1.10 (Build 11)',
        onUpdateNow: () => {},
        onLater: () => {},
      })
    );
    assert.ok(dlHtml.includes('Update Ready to Install'));
    assert.ok(dlHtml.includes('Restart &amp; Install'));
    assert.ok(dlHtml.includes('Later'));
  });

  it('wires official Play In-App Updates in Android Gradle & MainActivity without disturbing startup recovery', () => {
    const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('com.google.android.play:app-update:2.1.0'));
    assert.ok(gradle.includes('versionCode 11'));
    assert.ok(gradle.includes('versionName "1.10"'));

    const mainJava = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8'
    );
    assert.ok(mainJava.includes('AppUpdateManagerFactory.create(this)'));
    assert.ok(mainJava.includes('AppUpdateType.FLEXIBLE'));
    assert.ok(mainJava.includes('AppUpdateType.IMMEDIATE'));
    assert.ok(mainJava.includes('DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS'));
    assert.ok(mainJava.includes('appUpdateManager.completeUpdate()'));
    assert.ok(mainJava.includes('unregisterInstallStateListener()'));
    assert.ok(mainJava.includes('isWebViewOnTrustedOrigin()'));
    assert.ok(mainJava.includes('LastDonkeyNativeUpdate'));
    // Startup recovery must remain intact
    assert.ok(mainJava.includes('routeToRecoveryScreen('));
    assert.ok(mainJava.includes('isRecoverableHttpStatus(status)'));

    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    assert.ok(serverSrc.includes("app.get('/api/app-update/policy'"));
    assert.ok(serverSrc.includes('resolveAndroidUpdatePolicy(process.env)'));
  });
});
