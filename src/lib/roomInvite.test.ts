import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  ANDROID_APP_PACKAGE_NAME,
  DEFAULT_ANDROID_DEBUG_SHA256,
  buildAndroidAssetLinks,
  normalizeSha256Fingerprint,
  resolveAndroidAppLinkFingerprints,
} from '../server/assetLinks.ts';
import {
  buildInviteMessage,
  buildInviteUrl,
  buildSmsShareUrl,
  buildWhatsAppShareUrl,
  isIosUserAgent,
  isMobileUserAgent,
} from './roomInvite.ts';

describe('Room Invitation Share Helpers (WhatsApp, SMS/Messages, Link & Code)', () => {
  it('builds normalized invite URLs with optional invite token and strips trailing slashes', () => {
    assert.equal(
      buildInviteUrl('https://lastdonkey.app/', 'ab12cd', 'tok_secret_99'),
      'https://lastdonkey.app/?room=AB12CD&invite=tok_secret_99'
    );
    assert.equal(
      buildInviteUrl('https://lastdonkey.app', 'xy98zw'),
      'https://lastdonkey.app/?room=XY98ZW'
    );
  });

  it('builds private and public invite messages containing room code and full invite URL', () => {
    const privateRes = buildInviteMessage({
      origin: 'https://lastdonkey.app',
      roomCode: 'k7m2pq',
      inviteToken: 'inv_12345',
      tableName: 'Sunday Chai Table',
      visibility: 'private',
    });
    assert.equal(privateRes.inviteUrl, 'https://lastdonkey.app/?room=K7M2PQ&invite=inv_12345');
    assert.match(privateRes.message, /"Sunday Chai Table"/);
    assert.match(privateRes.message, /private room code K7M2PQ/);
    assert.ok(privateRes.message.includes(privateRes.inviteUrl));

    const publicRes = buildInviteMessage({
      origin: 'https://lastdonkey.app',
      roomCode: 'PUB123',
      visibility: 'public',
    });
    assert.match(publicRes.message, /my Last Donkey table/);
    assert.match(publicRes.message, /room code PUB123/);
  });

  it('builds properly URL-encoded WhatsApp share links', () => {
    const msg = 'Join "Friends" in Last Donkey! Code ABC123: https://lastdonkey.app/?room=ABC123&invite=t1';
    const waUrl = buildWhatsAppShareUrl(msg);
    assert.ok(waUrl.startsWith('https://wa.me/?text='));
    assert.equal(decodeURIComponent(waUrl.slice('https://wa.me/?text='.length)), msg);
  });

  it('builds iOS vs Android compatible SMS URIs and detects mobile user agents', () => {
    const msg = 'Join Last Donkey! https://lastdonkey.app/?room=ABC123&invite=t1';
    const iosUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15';
    const androidUa = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile';
    const desktopUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';

    assert.equal(isIosUserAgent(iosUa), true);
    assert.equal(isIosUserAgent(androidUa), false);
    assert.equal(isMobileUserAgent(iosUa), true);
    assert.equal(isMobileUserAgent(androidUa), true);
    assert.equal(isMobileUserAgent(desktopUa), false);

    const iosSms = buildSmsShareUrl(msg, iosUa);
    assert.ok(iosSms.startsWith('sms:&body='));
    assert.equal(decodeURIComponent(iosSms.slice('sms:&body='.length)), msg);

    const androidSms = buildSmsShareUrl(msg, androidUa);
    assert.ok(androidSms.startsWith('sms:?body='));
    assert.equal(decodeURIComponent(androidSms.slice('sms:?body='.length)), msg);
  });
});

describe('Android App Links, Digital Asset Links & Launcher Manifest Configuration', () => {
  it('normalizes SHA-256 fingerprints and merges env overrides cleanly without duplicates', () => {
    const releaseFp =
      'aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99:aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99';
    assert.equal(normalizeSha256Fingerprint(` ${releaseFp} `), releaseFp.toUpperCase());
    assert.equal(normalizeSha256Fingerprint('not-a-sha256'), null);

    const merged = resolveAndroidAppLinkFingerprints(
      `${releaseFp}, invalid-entry, ${DEFAULT_ANDROID_DEBUG_SHA256.toLowerCase()}`
    );
    assert.deepEqual(merged, [DEFAULT_ANDROID_DEBUG_SHA256, releaseFp.toUpperCase()]);
  });

  it('builds valid Digital Asset Links matching public/.well-known/assetlinks.json', () => {
    const generated = buildAndroidAssetLinks('');
    assert.equal(generated.length, 1);
    assert.deepEqual(generated[0].relation, ['delegate_permission/common.handle_all_urls']);
    assert.equal(generated[0].target.namespace, 'android_app');
    assert.equal(generated[0].target.package_name, ANDROID_APP_PACKAGE_NAME);
    assert.equal(ANDROID_APP_PACKAGE_NAME, 'com.lastdonkey.game');
    assert.deepEqual(generated[0].target.sha256_cert_fingerprints, [DEFAULT_ANDROID_DEBUG_SHA256]);

    const staticAssetLinksPath = resolve(process.cwd(), 'public/.well-known/assetlinks.json');
    const staticParsed = JSON.parse(readFileSync(staticAssetLinksPath, 'utf8'));
    assert.deepEqual(staticParsed, generated);
  });

  it('declares verified HTTPS App Links and explicit launcher icons in AndroidManifest.xml matching production invite URLs', () => {
    const manifestPath = resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml');
    const manifest = readFileSync(manifestPath, 'utf8');

    assert.match(manifest, /android:name="\.MainActivity"[\s\S]*?android:icon="@mipmap\/ic_launcher"/);
    assert.match(manifest, /android:name="\.MainActivity"[\s\S]*?android:roundIcon="@mipmap\/ic_launcher_round"/);
    assert.match(
      manifest,
      /<intent-filter\s+android:autoVerify="true">[\s\S]*?android:scheme="https"[\s\S]*?android:host="lastdonkey\.onrender\.com"[\s\S]*?android:pathPrefix="\/"/
    );

    const prodInviteUrl = buildInviteUrl('https://lastdonkey.onrender.com', 'ROOM99', 'inv_tok_77');
    const parsed = new URL(prodInviteUrl);
    assert.equal(parsed.protocol, 'https:');
    assert.equal(parsed.host, 'lastdonkey.onrender.com');
    assert.equal(parsed.pathname, '/');
    assert.equal(parsed.searchParams.get('room'), 'ROOM99');
    assert.equal(parsed.searchParams.get('invite'), 'inv_tok_77');
  });
});

