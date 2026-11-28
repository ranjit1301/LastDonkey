import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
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
