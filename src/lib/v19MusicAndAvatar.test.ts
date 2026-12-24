import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import sharp from 'sharp';
import { ALL_CHARACTER_AVATARS, getAvatarsByCategory } from './botAvatars.ts';
import {
  buildCustomAvatarUrl,
  isSafeAvatarImageSrc,
  isSafeAvatarRouteUrl,
  isValidCustomAvatarDataUrl,
  sanitizeAvatarRouteUrl,
  sanitizeCustomAvatarDataUrl,
  validateCustomAvatarDataUrl,
} from './customAvatar.ts';
import { DEFAULT_SETTINGS, loadSettings } from './settings.ts';
import { disposeFaceValidatorPool } from '../server/avatarFaceValidator.ts';
import { processAvatarImageServerSide } from '../server/avatarProcessor.ts';
import { createLastDonkeyDb } from '../server/db.ts';
import { ProfileStore } from '../server/profileStore.ts';
import { resolveAndroidUpdatePolicy } from '../server/appUpdatePolicy.ts';
import { NotificationService } from '../server/notificationService.ts';
import { RoomManager } from '../server/roomManager.ts';

const ROOT = process.cwd();

const SINGLE_FACE_FIXTURE_PATH = path.join(
  ROOT,
  'src/server/__fixtures__/face-validation/single-face.jpg'
);

async function makeRealPngDataUrl(width = 400, height = 260, withExif = false): Promise<string> {
  let pipeline = sharp(SINGLE_FACE_FIXTURE_PATH)
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .png();
  if (withExif) {
    pipeline = pipeline.withMetadata({
      exif: { IFD0: { Artist: 'PrivateCameraOwner', Software: 'SecretPhoneOS' } },
    });
  }
  const buf = await pipeline.toBuffer();
  return `data:image/png;base64,${buf.toString('base64')}`;
}

async function makeRealJpegDataUrlWithExif(): Promise<string> {
  const buf = await sharp(SINGLE_FACE_FIXTURE_PATH)
    .resize(512, 384, { fit: 'cover', position: 'centre' })
    .withMetadata({
      exif: { IFD0: { Artist: 'ShouldBeStripped', Copyright: 'GPS-12345' } },
    })
    .jpeg({ quality: 90 })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

function makeValidMinimalPngDataUrl(): string {
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  ]);
  return `data:image/png;base64,${pngBytes.toString('base64')}`;
}

describe('Last Donkey v1.9 — Google Sign-In, Background Music & Custom Avatars', () => {
  after(() => {
    disposeFaceValidatorPool();
  });

  it('excludes /auth/ and /api/avatars/ from service worker navigation fallback and caching', () => {
    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    assert.ok(viteCfg.includes('/^\\/auth(?:\\/|$)/i'), 'Expected /auth/ in navigateFallbackDenylist');
    assert.ok(viteCfg.includes("handler: 'NetworkOnly'"), 'Expected NetworkOnly caching for OAuth/avatars');
    assert.ok(viteCfg.includes('/\\/api\\/avatars\\//i'), 'Expected /api/avatars/ NetworkOnly rule');
  });

  it('uses GetSignInWithGoogleOption with sanitized diagnostic errors in MainActivity.java', () => {
    const mainActivity = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/lastdonkey/game/MainActivity.java'),
      'utf8'
    );
    assert.ok(mainActivity.includes('GetSignInWithGoogleOption'));
    assert.equal(mainActivity.includes('GetGoogleIdOption'), false);
    assert.ok(mainActivity.includes('GetCredentialProviderConfigurationException'));
    assert.ok(mainActivity.includes('CONFIGURATION_ERROR'));
    assert.ok(mainActivity.includes('NETWORK_ERROR'));
    assert.ok(mainActivity.includes('CANCELLED'));
  });

  it('defaults musicEnabled to true at low volume (0.25) with ducking, background pause, and strict isolation', () => {
    assert.equal(DEFAULT_SETTINGS.musicEnabled, true);
    assert.equal(DEFAULT_SETTINGS.musicVolume, 0.25);
    assert.equal(DEFAULT_SETTINGS.customAvatarUrl, '');

    const musicSrc = fs.readFileSync(path.join(ROOT, 'src/lib/backgroundMusic.ts'), 'utf8');
    const audioSrc = fs.readFileSync(path.join(ROOT, 'src/lib/audio.ts'), 'utf8');
    assert.ok(
      musicSrc.includes('/assets/aistudio/01-Soft-Jazz-Lounge_eb0bc49e.mp3'),
      'Expected Soft Jazz Lounge MP3 path in backgroundMusic.ts'
    );
    const mp3Path = path.join(ROOT, 'public/assets/aistudio/01-Soft-Jazz-Lounge_eb0bc49e.mp3');
    assert.ok(fs.existsSync(mp3Path), 'Expected Soft Jazz Lounge MP3 asset in public/');
    assert.ok(fs.statSync(mp3Path).size > 50_000, 'Expected non-empty Soft Jazz Lounge MP3');
    assert.ok(musicSrc.includes('new AudioContextClass()'));
    assert.ok(musicSrc.includes('decodeAudioData'));
    assert.ok(musicSrc.includes('CROSSFADE_SECONDS'));
    assert.ok(musicSrc.includes('createEqualPowerCurve'));
    assert.ok(musicSrc.includes('setBackgroundMusicVolume'));
    assert.ok(musicSrc.includes('setBackgroundMusicDucked'));
    assert.ok(musicSrc.includes('visibilitychange'));
    assert.ok(musicSrc.includes('pagehide'));
    assert.equal(musicSrc.includes('CHORD_SEQUENCE'), false, 'Legacy synth loop should be replaced');
    assert.equal(musicSrc.includes('./audio'), false);
    assert.equal(musicSrc.includes('soundEnabled'), false);
    assert.equal(musicSrc.includes('voiceChat'), false);
    assert.equal(audioSrc.includes('backgroundMusic'), false);
    assert.equal(audioSrc.includes('musicEnabled'), false);

    // SW excludes the background music MP3 from range-request cache interference
    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    assert.ok(viteCfg.includes('/\\/assets\\/aistudio\\/.*\\.mp3$/i'));

    // Settings screen exposes independent music toggle and volume slider
    const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/screens/SettingsScreen.tsx'), 'utf8');
    assert.ok(settingsSrc.includes('data-testid="settings-music-toggle"'));
    assert.ok(settingsSrc.includes('data-testid="settings-music-volume"'));

    // App wires volume, voice-chat ducking, and table-only playback cleanly (Foxy tutorial stays silent)
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes('setBackgroundMusicVolume(settings.musicVolume)'));
    assert.ok(appSrc.includes('setBackgroundMusicDucked(isVoiceSessionActive)'));
    assert.ok(appSrc.includes("setBackgroundMusicEnabled(settings.musicEnabled && screen === 'table')"));
  });

  it('sanitizes musicEnabled, musicVolume, and customAvatarUrl when loading settings from localStorage', () => {
    const validPng = makeValidMinimalPngDataUrl();
    const avatarRoute = '/api/avatars/ply_abc12345?v=1734950000000';
    const originalStorage = (globalThis as { localStorage?: Storage }).localStorage;
    const store = new Map<string, string>();
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
      key: () => null,
      get length() {
        return store.size;
      },
    };
    try {
      store.set(
        'last_donkey_settings_v2',
        JSON.stringify({
          musicEnabled: 'yes',
          musicVolume: 5,
          customAvatarUrl: 'https://evil.example/a.png',
        })
      );
      const bad = loadSettings();
      assert.equal(bad.musicEnabled, false);
      assert.equal(bad.musicVolume, 1);
      assert.equal(bad.customAvatarUrl, '');

      store.set(
        'last_donkey_settings_v2',
        JSON.stringify({ musicVolume: 0.4, customAvatarUrl: avatarRoute })
      );
      const routeLoaded = loadSettings();
      assert.equal(routeLoaded.musicEnabled, true);
      assert.equal(routeLoaded.musicVolume, 0.4);
      assert.equal(routeLoaded.customAvatarUrl, avatarRoute);

      store.set(
        'last_donkey_settings_v2',
        JSON.stringify({ musicEnabled: false, musicVolume: -2, customAvatarUrl: validPng })
      );
      const good = loadSettings();
      assert.equal(good.musicEnabled, false);
      assert.equal(good.musicVolume, 0);
      assert.equal(good.customAvatarUrl, validPng);
    } finally {
      (globalThis as { localStorage?: Storage }).localStorage = originalStorage;
    }
  });

  it('validates image formats, magic bytes, and safe URL boundaries strictly', () => {
    assert.equal(validateCustomAvatarDataUrl(makeValidMinimalPngDataUrl()).ok, true);
    assert.equal(isValidCustomAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
    assert.equal(isValidCustomAvatarDataUrl('https://example.com/photo.png'), false);
    assert.equal(isValidCustomAvatarDataUrl('javascript:alert(1)'), false);

    // Same-origin avatar route URL validation
    assert.equal(isSafeAvatarRouteUrl('/api/avatars/ply_abc12345?v=12345'), true);
    assert.equal(isSafeAvatarRouteUrl('/api/avatars/ply_abc12345'), true);
    assert.equal(isSafeAvatarRouteUrl('https://evil.example/api/avatars/ply_abc12345'), false);
    assert.equal(isSafeAvatarRouteUrl('/api/avatars/../admin'), false);
    assert.equal(isSafeAvatarRouteUrl(makeValidMinimalPngDataUrl()), false);
    assert.equal(sanitizeAvatarRouteUrl(makeValidMinimalPngDataUrl()), undefined);

    assert.equal(isSafeAvatarImageSrc('/api/avatars/ply_abc12345?v=99'), true);
    assert.equal(isSafeAvatarImageSrc(makeValidMinimalPngDataUrl()), true);
    assert.equal(isSafeAvatarImageSrc('https://evil.example/x.png'), false);

    const fakePng = `data:image/png;base64,${Buffer.from('<html><script>alert(1)</script></html>').toString('base64')}`;
    assert.equal(validateCustomAvatarDataUrl(fakePng).ok, false);
    assert.equal(sanitizeCustomAvatarDataUrl(fakePng), undefined);
  });

  it('decodes, crops to square, compresses to WebP, strips EXIF metadata, and rejects bad files via sharp', async () => {
    const jpegWithExif = await makeRealJpegDataUrlWithExif();
    const processed = await processAvatarImageServerSide(jpegWithExif);
    assert.equal(processed.ok, true);
    if (processed.ok) {
      assert.equal(processed.mimeType, 'image/webp');
      assert.ok(processed.byteLength > 0 && processed.byteLength <= 48 * 1024);
      assert.equal(processed.width, processed.height);
      assert.ok(processed.width <= 256);

      const outMeta = await sharp(processed.buffer).metadata();
      assert.equal(outMeta.format, 'webp');
      assert.equal(outMeta.width, outMeta.height);
      assert.equal(outMeta.exif, undefined, 'EXIF metadata must be stripped');
      assert.equal(outMeta.xmp, undefined, 'XMP metadata must be stripped');
    }

    // Reject SVG, spoofed PNG header, and corrupted bytes
    assert.equal(
      (await processAvatarImageServerSide('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).ok,
      false
    );
    const spoofed = `data:image/png;base64,${Buffer.from('<html>nope</html>').toString('base64')}`;
    assert.equal((await processAvatarImageServerSide(spoofed)).ok, false);
    const corrupted = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]).toString('base64')}`;
    assert.equal((await processAvatarImageServerSide(corrupted)).ok, false);
  });

  it('persists processed WebP in Turso/SQLite, serves lightweight URLs, supports abuse reports and admin moderation', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    const health = await db.verifySchemaHealth();
    assert.equal(health.schemaReady, true);

    const store = new ProfileStore(db);
    const owner = await store.createGuestProfile({ nickname: 'PhotoOwner' });
    const reporter = await store.createGuestProfile({ nickname: 'Reporter' });
    const admin = await store.createGuestProfile({ nickname: 'Moderator' });
    const pngDataUrl = await makeRealPngDataUrl(400, 260, true);

    // Reject SVG on server
    const rejected = await store.updateProfile(owner.profile.playerId, {
      customAvatarUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    });
    assert.equal(rejected.ok, false);

    // Save real PNG -> server converts to WebP and returns lightweight URL (never base64!)
    const saved = await store.updateProfile(owner.profile.playerId, { customAvatarUrl: pngDataUrl });
    assert.equal(saved.ok, true);
    if (saved.ok) {
      const expectedPrefix = buildCustomAvatarUrl(owner.profile.playerId, 0);
      assert.ok(saved.profile.customAvatarUrl?.startsWith(`${expectedPrefix}?v=`));
      assert.equal(saved.profile.customAvatarUrl?.startsWith('data:'), false);
    }

    // Binary image endpoint helper returns stripped WebP buffer
    const binary = await store.getCustomAvatarBinary(owner.profile.playerId);
    assert.ok(binary);
    assert.equal(binary.mimeType, 'image/webp');
    const meta = await sharp(binary.buffer).metadata();
    assert.equal(meta.exif, undefined);

    // Confirm URL-only consistency on getProfileById & authenticateProfile
    const reloaded = await store.getProfileById(owner.profile.playerId);
    assert.ok(reloaded?.customAvatarUrl?.startsWith('/api/avatars/'));
    const authed = await store.authenticateProfile(owner.profile.playerId, owner.profileSecret);
    assert.equal(authed?.customAvatarUrl, reloaded?.customAvatarUrl);

    // Block self-report
    const selfReport = await store.createAvatarReport({
      reportedPlayerId: owner.profile.playerId,
      reporterPlayerId: owner.profile.playerId,
      reason: 'Testing self report',
    });
    assert.equal(selfReport.ok, false);

    // Create valid report from another player
    const report = await store.createAvatarReport({
      reportedPlayerId: owner.profile.playerId,
      reporterPlayerId: reporter.profile.playerId,
      reason: 'Inappropriate photo content',
    });
    assert.equal(report.ok, true);

    const openReports = await store.listAvatarReports({ status: 'open' });
    assert.equal(openReports.length, 1);
    assert.equal(openReports[0]?.reportedPlayerId, owner.profile.playerId);
    assert.ok(openReports[0]?.reportedCustomAvatarUrl?.startsWith('/api/avatars/'));

    // Admin removes offensive photo -> clears image & resolves report
    const removed = await store.adminRemoveCustomAvatar(
      owner.profile.playerId,
      admin.profile.playerId
    );
    assert.equal(removed.ok, true);
    assert.equal(await store.getCustomAvatarBinary(owner.profile.playerId), null);
    assert.equal((await store.listAvatarReports({ status: 'open' })).length, 0);
    assert.equal((await store.listAvatarReports({ status: 'removed' })).length, 1);

    // Verify notification service still works cleanly alongside v1.9 schema
    const notifService = new NotificationService(db);
    await notifService.sendNotification({
      title: 'v1.9 Live',
      body: 'Music controls and square photo crop ready.',
      category: 'announcement',
      recipientPlayerId: owner.profile.playerId,
    });
    const list = await notifService.listForPlayer(owner.profile.playerId);
    assert.equal(list.unreadCount, 1);

    db.close();
  });

  it('never sends base64 image data over WebSocket room views', () => {
    const rm = new RoomManager({
      onRoomUpdated: () => {},
      onRoomClosed: () => {},
      onNotification: () => {},
    });
    const rawDataUrl = makeValidMinimalPngDataUrl();
    const safeUrl = '/api/avatars/ply_host123?v=1734950000';

    const createdBad = rm.createRoom({
      playerName: 'HostBad',
      capacity: 4,
      visibility: 'private',
      customAvatarUrl: rawDataUrl,
    });
    assert.equal(createdBad.ok, true);
    if (createdBad.ok) {
      const view = rm.buildClientView(createdBad.room, createdBad.playerId);
      assert.equal(view.seats[0]?.customAvatarUrl, undefined);
    }

    const createdGood = rm.createRoom({
      playerName: 'HostGood',
      capacity: 4,
      visibility: 'private',
      customAvatarUrl: safeUrl,
    });
    assert.equal(createdGood.ok, true);
    if (createdGood.ok) {
      const view = rm.buildClientView(createdGood.room, createdGood.playerId);
      assert.equal(view.seats[0]?.customAvatarUrl, safeUrl);
    }
  });

  it('places one music-note toggle in gameplay header and Upload Photo + square crop inside AvatarPicker only', () => {
    const tableSrc = fs.readFileSync(path.join(ROOT, 'src/screens/CardTableScreen.tsx'), 'utf8');
    const musicToggleMatches = tableSrc.match(/data-testid="gameplay-music-toggle"/g) ?? [];
    assert.equal(musicToggleMatches.length, 1, 'Expected exactly one gameplay header music-note icon');

    const pickerSrc = fs.readFileSync(path.join(ROOT, 'src/components/AvatarPicker.tsx'), 'utf8');
    assert.ok(pickerSrc.includes('Upload Photo'));
    assert.ok(pickerSrc.includes('data-testid="avatar-crop-panel"'));
    assert.ok(pickerSrc.includes('data-testid="avatar-crop-zoom"'));
    assert.ok(pickerSrc.includes('data-testid="avatar-crop-save"'));

    const profileSrc = fs.readFileSync(path.join(ROOT, 'src/screens/ProfileScreen.tsx'), 'utf8');
    assert.ok(profileSrc.includes('allowUploadPhoto'));
    assert.equal(profileSrc.includes('data-testid="profile-photo-section"'), false);

    assert.equal(ALL_CHARACTER_AVATARS.length, 36);
    assert.equal(getAvatarsByCategory('classic').length, 12);
    assert.equal(getAvatarsByCategory('superheroes').length, 12);
    assert.equal(getAvatarsByCategory('supervillains').length, 12);

    const avatarSrc = fs.readFileSync(path.join(ROOT, 'src/components/BotAvatar.tsx'), 'utf8');
    assert.ok(avatarSrc.includes("type === 'human' && isSafeAvatarImageSrc(customAvatarUrl)"));

    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    assert.ok(serverSrc.includes("app.patch('/api/profile/me', express.json({ limit: '2mb' }));"));
    assert.ok(serverSrc.includes("app.use(express.json({ limit: '64kb' }));"));
    assert.ok(serverSrc.includes("app.get('/api/avatars/:playerId'"));
    assert.ok(serverSrc.includes("app.delete('/api/profile/me/avatar'"));
    assert.ok(serverSrc.includes("app.post('/api/avatars/:playerId/report'"));
    assert.ok(serverSrc.includes("app.get('/api/admin/avatar-reports'"));
    assert.ok(serverSrc.includes("app.post('/api/admin/avatars/:playerId/remove'"));
  });

  it('retains v1.10 / versionCode 11 and package com.lastdonkey.game', () => {
    const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('applicationId "com.lastdonkey.game"'));
    assert.ok(gradle.includes('versionCode 11'));
    assert.ok(gradle.includes('versionName "1.10"'));

    const policy = resolveAndroidUpdatePolicy({});
    assert.equal(policy.latestVersionName, '1.10');
    assert.equal(policy.latestVersionCode, 11);
  });
});
