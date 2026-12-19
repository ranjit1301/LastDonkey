import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  formatAppVersionLabel,
  resolveAppVersionInfo,
} from './appVersion.ts';

const root = process.cwd();

describe('Settings dynamic Android & Web version resolution', () => {
  it('resolves Android versionName and versionCode dynamically via App.getInfo() without hardcoding', async () => {
    let calledNative = false;
    const info = await resolveAppVersionInfo({
      isAndroidNative: () => true,
      getNativeAppInfo: async () => {
        calledNative = true;
        return { version: '2.3', build: '14' };
      },
      getWebVersion: () => '2026.12.16 (abc1234)',
    });

    assert.equal(calledNative, true);
    assert.equal(info.platform, 'android');
    assert.equal(info.androidVersionName, '2.3');
    assert.equal(info.androidVersionCode, '14');
    assert.equal(formatAppVersionLabel(info), 'Last Donkey v2.3 (Build 14)');
  });

  it('displays separate web build version for browser users without invoking native App.getInfo()', async () => {
    let calledNative = false;
    const info = await resolveAppVersionInfo({
      isAndroidNative: () => false,
      getNativeAppInfo: async () => {
        calledNative = true;
        return { version: '9.9', build: '99' };
      },
      getWebVersion: () => '2026.12.16 (e4f8a1c)',
    });

    assert.equal(calledNative, false);
    assert.equal(info.platform, 'web');
    assert.equal(info.androidVersionName, null);
    assert.equal(info.androidVersionCode, null);
    assert.equal(formatAppVersionLabel(info), 'Last Donkey · Web Build 2026.12.16 (e4f8a1c)');
  });

  it('falls back cleanly without hardcoding Android numbers if an older APK lacks App.getInfo()', async () => {
    const info = await resolveAppVersionInfo({
      isAndroidNative: () => true,
      getNativeAppInfo: async () => {
        throw new Error('UNIMPLEMENTED');
      },
      getWebVersion: () => '2026.12.16 (deadbee)',
    });

    assert.equal(info.platform, 'android');
    assert.equal(info.androidVersionName, null);
    assert.equal(info.androidVersionCode, null);
    assert.equal(
      formatAppVersionLabel(info),
      'Last Donkey · Android App · Web 2026.12.16 (deadbee)'
    );
  });

  it('wires SettingsScreen subtle footer, Vite web build define, and Capacitor App plugin without hardcoding 1.5/6 in web code', () => {
    const appVersionSrc = readFileSync(resolve(root, 'src/lib/appVersion.ts'), 'utf8');
    const settingsSrc = readFileSync(resolve(root, 'src/screens/SettingsScreen.tsx'), 'utf8');
    const viteSrc = readFileSync(resolve(root, 'vite.config.ts'), 'utf8');
    const pluginsJson = JSON.parse(
      readFileSync(resolve(root, 'android/app/src/main/assets/capacitor.plugins.json'), 'utf8')
    ) as Array<{ pkg: string; classpath: string }>;

    assert.ok(appVersionSrc.includes('CapacitorApp.getInfo()'));
    assert.ok(appVersionSrc.includes('__WEB_BUILD_VERSION__'));
    assert.equal(appVersionSrc.includes("'1.5'"), false);
    assert.equal(appVersionSrc.includes('"1.5"'), false);

    assert.ok(settingsSrc.includes('data-testid="settings-app-version"'));
    assert.ok(settingsSrc.includes('resolveAppVersionInfo'));
    assert.ok(settingsSrc.includes('formatAppVersionLabel'));

    assert.ok(viteSrc.includes('__WEB_BUILD_VERSION__'));
    assert.ok(viteSrc.includes('computeWebBuildVersion'));

    assert.ok(
      pluginsJson.some((entry) => entry.pkg === '@capacitor/app'),
      'Expected @capacitor/app to be synced into android/app/src/main/assets/capacitor.plugins.json'
    );
  });
});
