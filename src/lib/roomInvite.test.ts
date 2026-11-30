import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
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
  CANONICAL_PUBLIC_ORIGIN,
  OG_LOGO_PATH,
  buildCanonicalInviteRedirectPath,
  buildOpenGraphMetadata,
  injectOpenGraphHtml,
  isSocialPreviewCrawler,
  parseInviteRouteParams,
  resolvePublicOrigin,
} from '../server/inviteMetadata.ts';
import {
  buildAndroidAppIntentUrl,
  buildInviteMessage,
  buildInviteUrl,
  buildSmsShareUrl,
  buildWhatsAppShareUrl,
  isIosUserAgent,
  isMobileUserAgent,
  parseInviteFromLocation,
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

  it('preserves room code and invite token across root, /join, /invite/:code, redirects, and Android intent fallback URLs', () => {
    assert.deepEqual(parseInviteFromLocation('?room=ab12cd&invite=tok_secret_1', '/'), {
      roomCode: 'AB12CD',
      inviteToken: 'tok_secret_1',
    });
    assert.deepEqual(parseInviteFromLocation('?room=ab12cd&invite=tok_secret_2', '/join'), {
      roomCode: 'AB12CD',
      inviteToken: 'tok_secret_2',
    });
    assert.deepEqual(parseInviteFromLocation('?invite=tok_secret_3', '/invite/ab12cd'), {
      roomCode: 'AB12CD',
      inviteToken: 'tok_secret_3',
    });
    assert.equal(parseInviteFromLocation('', '/'), null);

    // Server redirect helper preserves both room code and invite token
    assert.equal(
      buildCanonicalInviteRedirectPath('k7m2pq', 'inv_token_abc'),
      '/?room=K7M2PQ&invite=inv_token_abc'
    );
    assert.equal(buildCanonicalInviteRedirectPath('k7m2pq'), '/?room=K7M2PQ');

    // Android Intent fallback URI preserves room & invite on both app launch and browser fallback
    const inviteUrl = buildInviteUrl(CANONICAL_PUBLIC_ORIGIN, 'K7M2PQ', 'inv_token_abc');
    const intentUrl = buildAndroidAppIntentUrl(inviteUrl);
    assert.ok(intentUrl);
    assert.ok(
      intentUrl.startsWith(
        'intent://lastdonkey.onrender.com/?room=K7M2PQ&invite=inv_token_abc#Intent;scheme=https;package=com.lastdonkey.game;S.browser_fallback_url='
      )
    );
    const fallbackMatch = /S\.browser_fallback_url=([^;]+);end$/.exec(intentUrl);
    assert.ok(fallbackMatch);
    const fallbackParsed = new URL(decodeURIComponent(fallbackMatch[1]));
    assert.equal(fallbackParsed.origin, CANONICAL_PUBLIC_ORIGIN);
    assert.equal(fallbackParsed.searchParams.get('room'), 'K7M2PQ');
    assert.equal(fallbackParsed.searchParams.get('invite'), 'inv_token_abc');
    assert.equal(fallbackParsed.searchParams.get('web'), '1');
  });
});

describe('WhatsApp Open Graph Link Preview & Server Metadata Injection', () => {
  it('provides a WhatsApp-compliant optimized logo image (< 300 KB) and absolute OG tags in index.html', () => {
    const ogLogoPath = resolve(process.cwd(), 'public', OG_LOGO_PATH.replace(/^\/+/, ''));
    const ogLogoStat = statSync(ogLogoPath);
    assert.ok(ogLogoStat.size > 0, 'public/og-logo.png must exist');
    assert.ok(
      ogLogoStat.size < 300 * 1024,
      `WhatsApp requires og:image < 300 KB, got ${ogLogoStat.size} bytes`
    );

    const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    assert.match(indexHtml, /<meta\s+property="og:title"\s+content="Last Donkey — Rang Vapas Card Game"/);
    assert.match(indexHtml, /<meta\s+property="og:description"\s+content="Play Last Donkey/);
    assert.match(
      indexHtml,
      /<meta\s+property="og:image"\s+content="https:\/\/lastdonkey\.onrender\.com\/og-logo\.png"/
    );
    assert.match(
      indexHtml,
      /<meta\s+property="og:url"\s+content="https:\/\/lastdonkey\.onrender\.com\/"/
    );
    assert.match(indexHtml, /<meta\s+property="og:image:width"\s+content="512"/);
    assert.match(indexHtml, /<meta\s+property="og:image:height"\s+content="512"/);
  });

  it('dynamically injects room-specific Open Graph tags for WhatsApp invite previews without leaking invite tokens', () => {
    const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    const origin = resolvePublicOrigin({
      forwardedProto: 'https',
      host: 'lastdonkey.onrender.com',
    });
    assert.equal(origin, CANONICAL_PUBLIC_ORIGIN);

    const parsed = parseInviteRouteParams({
      pathname: '/invite/ab12cd',
      inviteQuery: 'secret_private_tok',
    });
    assert.deepEqual(parsed, { roomCode: 'AB12CD', inviteToken: 'secret_private_tok' });

    const meta = buildOpenGraphMetadata({ origin, roomCode: parsed.roomCode });
    const rendered = injectOpenGraphHtml(indexHtml, meta);

    assert.match(rendered, /<meta\s+property="og:title"\s+content="Join Room AB12CD — Last Donkey"/);
    assert.match(rendered, /<meta\s+property="og:description"\s+content="You&#39;re invited to play Last Donkey/);
    assert.match(
      rendered,
      /<meta\s+property="og:image"\s+content="https:\/\/lastdonkey\.onrender\.com\/og-logo\.png"/
    );
    assert.match(
      rendered,
      /<meta\s+property="og:url"\s+content="https:\/\/lastdonkey\.onrender\.com\/\?room=AB12CD"/
    );
    assert.equal(
      rendered.includes('secret_private_tok'),
      false,
      'Canonical OG metadata must not expose private invite tokens'
    );

    assert.equal(isSocialPreviewCrawler('WhatsApp/2.24.10.74 A'), true);
    assert.equal(isSocialPreviewCrawler('Mozilla/5.0 (Linux; Android 14) Chrome/125.0'), false);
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

  it('declares verified HTTPS App Links, custom fallback scheme, and explicit launcher icons in AndroidManifest.xml and MainActivity.java', () => {
    const manifestPath = resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml');
    const manifest = readFileSync(manifestPath, 'utf8');

    assert.match(manifest, /android:name="\.MainActivity"[\s\S]*?android:icon="@mipmap\/ic_launcher"/);
    assert.match(manifest, /android:name="\.MainActivity"[\s\S]*?android:roundIcon="@mipmap\/ic_launcher_round"/);
    assert.match(
      manifest,
      /<intent-filter\s+android:autoVerify="true">[\s\S]*?android:scheme="https"[\s\S]*?android:host="lastdonkey\.onrender\.com"/
    );
    assert.match(
      manifest,
      /<intent-filter>[\s\S]*?android:scheme="lastdonkey"[\s\S]*?android:host="join"/
    );

    const mainActivity = readFileSync(
      resolve(process.cwd(), 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8'
    );
    assert.match(mainActivity, /ALLOWED_HOST\s*=\s*"lastdonkey\.onrender\.com"/);
    assert.match(mainActivity, /getQueryParameter\("room"\)/);
    assert.match(mainActivity, /getQueryParameter\("invite"\)/);
    assert.match(mainActivity, /webView\.stopLoading\(\)/);

    const prodInviteUrl = buildInviteUrl('https://lastdonkey.onrender.com', 'ROOM99', 'inv_tok_77');
    const parsed = new URL(prodInviteUrl);
    assert.equal(parsed.protocol, 'https:');
    assert.equal(parsed.host, 'lastdonkey.onrender.com');
    assert.equal(parsed.pathname, '/');
    assert.equal(parsed.searchParams.get('room'), 'ROOM99');
    assert.equal(parsed.searchParams.get('invite'), 'inv_tok_77');
  });
});


