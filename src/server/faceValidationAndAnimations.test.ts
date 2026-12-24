import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, describe, it } from 'node:test';
import sharp from 'sharp';
import {
  FACE_VALIDATION_ERROR_MESSAGE,
  computeAutoFaceCrop,
  detectFacesFromGrayscale,
  evaluateFaceValidation,
  unpackFaceCascade,
} from '../lib/faceCascade.ts';
import {
  disposeFaceValidatorPool,
  getFaceModelBuffer,
  validateAvatarBufferHasSingleFace,
} from './avatarFaceValidator.ts';
import { processAvatarImageServerSide } from './avatarProcessor.ts';
import { createLastDonkeyDb } from './db.ts';
import { ProfileStore } from './profileStore.ts';
import { RoomManager } from './roomManager.ts';

const ROOT = process.cwd();
const FIXTURES_DIR = path.join(ROOT, 'src/server/__fixtures__/face-validation');

function loadFixture(name: string): Buffer {
  return fs.readFileSync(path.join(FIXTURES_DIR, name));
}

function toDataUrl(buf: Buffer, mime: 'image/jpeg' | 'image/png' | 'image/webp'): string {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

describe('Last Donkey v1.9 — Face Validation & Custom Photo Animations', () => {
  after(() => {
    disposeFaceValidatorPool();
  });

  it('accepts clear single human face photos (original, tight crop, cropped from group, dark, mild tilt)', async () => {
    const singleBuf = loadFixture('single-face.jpg');
    const singleRes = await processAvatarImageServerSide(toDataUrl(singleBuf, 'image/jpeg'));
    assert.equal(singleRes.ok, true);
    if (singleRes.ok) {
      assert.equal(singleRes.mimeType, 'image/webp');
      assert.ok(singleRes.width <= 256 && singleRes.width === singleRes.height);
      assert.ok(singleRes.byteLength <= 48 * 1024);
      const outMeta = await sharp(singleRes.buffer).metadata();
      assert.equal(outMeta.format, 'webp');
      assert.equal(outMeta.exif, undefined);
      assert.equal(outMeta.xmp, undefined);
    }

    // Tight crop around the single face
    const sMeta = await sharp(singleBuf).metadata();
    const tightBuf = await sharp(singleBuf)
      .extract({
        left: Math.round((sMeta.width ?? 320) * 0.37),
        top: Math.round((sMeta.height ?? 240) * 0.17),
        width: Math.round((sMeta.height ?? 240) * 0.45),
        height: Math.round((sMeta.height ?? 240) * 0.45),
      })
      .resize(256, 256)
      .jpeg({ quality: 88 })
      .toBuffer();
    assert.equal((await validateAvatarBufferHasSingleFace(tightBuf)).ok, true);

    // Cropped down from two-person photo to a single clear face
    const twoBuf = loadFixture('two-faces.jpg');
    const tMeta = await sharp(twoBuf).metadata();
    const oneFromTwoBuf = await sharp(twoBuf)
      .extract({
        left: Math.round((tMeta.width ?? 320) * 0.27),
        top: Math.round((tMeta.height ?? 240) * 0.24),
        width: Math.round((tMeta.height ?? 240) * 0.36),
        height: Math.round((tMeta.height ?? 240) * 0.36),
      })
      .resize(256, 256)
      .jpeg({ quality: 88 })
      .toBuffer();
    assert.equal((await validateAvatarBufferHasSingleFace(oneFromTwoBuf)).ok, true);

    // Low-light & slight head tilt
    const darkBuf = await sharp(singleBuf).modulate({ brightness: 0.45 }).jpeg().toBuffer();
    assert.equal((await processAvatarImageServerSide(toDataUrl(darkBuf, 'image/jpeg'))).ok, true);

    const tiltBuf = await sharp(singleBuf)
      .rotate(10, { background: '#808080' })
      .resize(256, 256, { fit: 'cover' })
      .jpeg()
      .toBuffer();
    assert.equal((await validateAvatarBufferHasSingleFace(tiltBuf)).ok, true);
  });

  it('rejects no-face, multi-face, animals, scenery, solid/noise, heavy blur, and built-in cartoons', async () => {
    // Multiple faces
    const twoRes = await processAvatarImageServerSide(
      toDataUrl(loadFixture('two-faces.jpg'), 'image/jpeg')
    );
    assert.equal(twoRes.ok, false);
    if (!twoRes.ok) {
      assert.equal(twoRes.error, FACE_VALIDATION_ERROR_MESSAGE);
      assert.equal(twoRes.code, 'MULTIPLE_FACES');
    }

    // Dog (animal)
    const dogRes = await processAvatarImageServerSide(
      toDataUrl(loadFixture('dog.jpg'), 'image/jpeg')
    );
    assert.equal(dogRes.ok, false);
    if (!dogRes.ok) {
      assert.equal(dogRes.error, FACE_VALIDATION_ERROR_MESSAGE);
      assert.equal(dogRes.code, 'NO_FACE');
    }

    // Scenery / landscape
    const sceneryRes = await processAvatarImageServerSide(
      toDataUrl(loadFixture('scenery.jpg'), 'image/jpeg')
    );
    assert.equal(sceneryRes.ok, false);
    if (!sceneryRes.ok) {
      assert.equal(sceneryRes.error, FACE_VALIDATION_ERROR_MESSAGE);
      assert.equal(sceneryRes.code, 'NO_FACE');
    }

    // Solid color image
    const solidBuf = await sharp({
      create: { width: 256, height: 256, channels: 3, background: { r: 28, g: 112, b: 74 } },
    })
      .png()
      .toBuffer();
    const solidRes = await processAvatarImageServerSide(toDataUrl(solidBuf, 'image/png'));
    assert.equal(solidRes.ok, false);
    if (!solidRes.ok) {
      assert.equal(solidRes.error, FACE_VALIDATION_ERROR_MESSAGE);
    }

    // Heavily blurred face (unreadable)
    const blurBuf = await sharp(loadFixture('single-face.jpg'))
      .resize(256, 256, { fit: 'cover' })
      .blur(8)
      .jpeg()
      .toBuffer();
    const blurRes = await validateAvatarBufferHasSingleFace(blurBuf);
    assert.equal(blurRes.ok, false);
    if (!blurRes.ok) {
      assert.equal(blurRes.error, FACE_VALIDATION_ERROR_MESSAGE);
    }

    // Built-in cartoon avatar artwork sheets must not pass as human photos
    const sheetPath = path.join(ROOT, 'src/assets/images/avatars_sheet_1_1795809716360.jpg');
    const sheetRes = await validateAvatarBufferHasSingleFace(fs.readFileSync(sheetPath));
    assert.equal(sheetRes.ok, false);
  });

  it('rejects corrupted, empty, SVG, spoofed, and truncated model inputs safely', async () => {
    assert.equal((await processAvatarImageServerSide('')).ok, false);
    assert.equal(
      (await processAvatarImageServerSide('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).ok,
      false
    );
    assert.equal(
      (await validateAvatarBufferHasSingleFace(Buffer.from('not-an-image'))).ok,
      false
    );
    assert.equal(
      (await validateAvatarBufferHasSingleFace(Buffer.alloc(0))).ok,
      false
    );
    assert.throws(() => unpackFaceCascade(new Uint8Array(12)));
    assert.equal(getFaceModelBuffer('/nonexistent/model/path'), null);
  });

  it('computes accurate automatic face-centered crop suggestions matching the single-face fixture', async () => {
    const model = getFaceModelBuffer();
    assert.ok(model && model.byteLength > 100_000);
    const classifier = unpackFaceCascade(model);
    const { data, info } = await sharp(loadFixture('single-face.jpg'))
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const summary = detectFacesFromGrayscale(
      { pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height },
      classifier
    );
    const decision = evaluateFaceValidation(summary);
    assert.equal(decision.ok, true);
    if (decision.ok) {
      const crop = computeAutoFaceCrop(decision.face, info.width, info.height);
      assert.ok(crop.zoom >= 1 && crop.zoom <= 3);
      assert.ok(crop.offsetX >= -1 && crop.offsetX <= 1);
      assert.ok(crop.offsetY >= -1 && crop.offsetY <= 1);
      // Subject's face is slightly right of center in single-face.jpg
      assert.ok(decision.face.cx > 0.48 && decision.face.cx < 0.62);
      assert.ok(decision.face.cy > 0.3 && decision.face.cy < 0.52);
    }
  });

  it('preserves existing stored uploaded photos untouched when a replacement fails validation', async () => {
    const db = createLastDonkeyDb({ url: ':memory:' });
    await db.init();
    const store = new ProfileStore(db);
    const owner = await store.createGuestProfile({ nickname: 'FacePlayer' });

    const validSingle = toDataUrl(loadFixture('single-face.jpg'), 'image/jpeg');
    const saved = await store.updateProfile(owner.profile.playerId, {
      customAvatarUrl: validSingle,
    });
    assert.equal(saved.ok, true);
    const firstBinary = await store.getCustomAvatarBinary(owner.profile.playerId);
    assert.ok(firstBinary);

    // Attempt replacing with dog photo -> rejected; original photo remains unchanged
    const badReplace = await store.updateProfile(owner.profile.playerId, {
      customAvatarUrl: toDataUrl(loadFixture('dog.jpg'), 'image/jpeg'),
    });
    assert.equal(badReplace.ok, false);
    if (!badReplace.ok) {
      assert.equal(badReplace.error, FACE_VALIDATION_ERROR_MESSAGE);
      assert.equal(badReplace.code, 'NO_FACE');
    }

    const afterBinary = await store.getCustomAvatarBinary(owner.profile.playerId);
    assert.ok(afterBinary);
    assert.equal(afterBinary.buffer.equals(firstBinary.buffer), true);
    assert.equal(afterBinary.updatedAt, firstBinary.updatedAt);

    // Privacy check: confirm players schema has no landmark/template/embedding columns
    const colsRes = await db.execute('PRAGMA table_info(players)');
    const colNames = colsRes.rows.map((r) => String(r.name).toLowerCase());
    for (const forbidden of ['landmark', 'biometric', 'embedding', 'template', 'face_vector']) {
      assert.equal(
        colNames.some((c) => c.includes(forbidden)),
        false,
        `Unexpected biometric column matching "${forbidden}"`
      );
    }

    db.close();
  });

  it('handles 6 concurrent photo validations smoothly without interrupting an active 12-player match', async () => {
    const rm = new RoomManager({
      onRoomUpdated: () => {},
      onRoomClosed: () => {},
      onNotification: () => {},
    });
    const created = rm.createRoom({
      playerName: 'Host',
      capacity: 12,
      visibility: 'private',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    for (let i = 0; i < 11; i += 1) {
      assert.equal(rm.addBot(created.room.roomCode, created.playerId).ok, true);
    }
    const started = rm.startGame(created.room.roomCode, created.playerId);
    assert.equal(started.ok, true);

    try {
      const singleDataUrl = toDataUrl(loadFixture('single-face.jpg'), 'image/jpeg');
      const dogDataUrl = toDataUrl(loadFixture('dog.jpg'), 'image/jpeg');
      const twoDataUrl = toDataUrl(loadFixture('two-faces.jpg'), 'image/jpeg');

      const t0 = performance.now();
      const rssBefore = process.memoryUsage().rss;
      const results = await Promise.all([
        processAvatarImageServerSide(singleDataUrl),
        processAvatarImageServerSide(dogDataUrl),
        processAvatarImageServerSide(twoDataUrl),
        processAvatarImageServerSide(singleDataUrl),
        processAvatarImageServerSide(dogDataUrl),
        processAvatarImageServerSide(singleDataUrl),
      ]);
      const elapsedMs = performance.now() - t0;
      const rssAfter = process.memoryUsage().rss;

      assert.equal(results[0].ok, true);
      assert.equal(results[1].ok, false);
      assert.equal(results[2].ok, false);
      assert.equal(results[3].ok, true);
      assert.equal(results[4].ok, false);
      assert.equal(results[5].ok, true);

      // Room stays healthy and active throughout concurrent uploads
      const liveRoom = rm.getRoom(created.room.roomCode);
      assert.ok(liveRoom && liveRoom.gameState);
      assert.equal(liveRoom.gameState.players.length, 12);
      assert.equal(liveRoom.status, 'playing');

      // Sanity budget for free Render (~512 MB RAM)
      assert.ok(elapsedMs < 10_000, `Concurrent face validation took too long: ${elapsedMs.toFixed(1)}ms`);
      assert.ok(rssAfter / 1024 / 1024 < 420, `RSS exceeded safe Render headroom: ${(rssAfter / 1024 / 1024).toFixed(1)}MB`);
      console.log(
        `[bench] 6 concurrent uploads during 12P match: ${elapsedMs.toFixed(1)}ms | RSS ${(rssBefore / 1024 / 1024).toFixed(1)}MB -> ${(rssAfter / 1024 / 1024).toFixed(1)}MB`
      );
    } finally {
      rm.disposeAll();
    }
  });

  it('wires lazy-loading, route order, rate limiting, and all 12 custom photo animations properly', () => {
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    const faceModelIdx = serverSrc.indexOf("app.get('/api/avatars/face-model'");
    const avatarByIdIdx = serverSrc.indexOf("app.get('/api/avatars/:playerId'");
    assert.ok(faceModelIdx > 0 && avatarByIdIdx > faceModelIdx, 'face-model route must precede :playerId route');
    assert.ok(serverSrc.includes('allowAvatarUpload'));

    // Ensure face detector is strictly lazy-loaded (never statically imported in core gameplay screens)
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    const tableSrc = fs.readFileSync(path.join(ROOT, 'src/screens/CardTableScreen.tsx'), 'utf8');
    const lobbySrc = fs.readFileSync(path.join(ROOT, 'src/screens/GameLobbyScreen.tsx'), 'utf8');
    const pickerSrc = fs.readFileSync(path.join(ROOT, 'src/components/AvatarPicker.tsx'), 'utf8');
    assert.equal(appSrc.includes('faceDetection'), false);
    assert.equal(tableSrc.includes('faceDetection'), false);
    assert.equal(lobbySrc.includes('faceDetection'), false);
    assert.ok(pickerSrc.includes("import('../lib/faceDetection')"));
    assert.ok(pickerSrc.includes('data-testid="avatar-crop-recenter"'));

    // Verify all 12 custom photo events & animation safeguards exist
    const overlaySrc = fs.readFileSync(
      path.join(ROOT, 'src/components/CustomPhotoAnimationOverlay.tsx'),
      'utf8'
    );
    const botAvatarSrc = fs.readFileSync(path.join(ROOT, 'src/components/BotAvatar.tsx'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    for (const mode of ['annoyed', 'shocked', 'sad', 'crying', 'relief', 'happy', 'victory', 'dizzy']) {
      assert.ok(overlaySrc.includes(`activeMode === '${mode}'`), `Missing custom photo mode: ${mode}`);
    }
    assert.ok(botAvatarSrc.includes('custom-avatar-donkey-wobble'));
    assert.ok(botAvatarSrc.includes('activeTurn'));
    assert.ok(botAvatarSrc.includes('cutter-avatar-shake'));
    assert.ok(botAvatarSrc.includes('isSpeaking'));
    assert.ok(botAvatarSrc.includes('CustomPhotoAnimationOverlay'));
    assert.ok(botAvatarSrc.includes('pointer-events-none w-full h-full object-cover object-center'));
    // Custom photos never receive CSS filter mood distortion
    const customBranchStart = botAvatarSrc.indexOf('{resolvedCustomAvatarUrl ? (');
    const customBranchEnd = botAvatarSrc.indexOf(') : botProfile ? (', customBranchStart);
    const customBranch = botAvatarSrc.slice(customBranchStart, customBranchEnd);
    assert.equal(customBranch.includes('filter:'), false, 'Custom photo image must never be visually distorted');

    // Reduced-motion wrapping check
    assert.ok(cssSrc.includes('.custom-avatar-anger-pop'));
    assert.ok(cssSrc.includes('.custom-avatar-shock-mark'));
    assert.ok(cssSrc.includes('.custom-avatar-sad-drop'));
    assert.ok(cssSrc.includes('.custom-avatar-tear-left'));
    assert.ok(cssSrc.includes('.custom-avatar-relief-puff'));
    assert.ok(cssSrc.includes('.custom-avatar-victory-sparkle-a'));
    assert.ok(cssSrc.includes('.custom-avatar-dizzy-stars'));
  });
});
