import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Gameplay optimisation, mobile UX, and setup deduplication regressions', () => {
  it('isolates turn countdown ticking inside LiveAnalogCountdownTimer instead of 4Hz CardTableScreen state polling', () => {
    const tableSrc = readSrc('src/screens/CardTableScreen.tsx');
    const skeuoSrc = readSrc('src/components/SkeuoUI.tsx');

    assert.equal(
      tableSrc.includes('setInterval(() => setNowMs(Date.now()), 250)'),
      false,
      'CardTableScreen must not poll setNowMs every 250ms'
    );
    assert.equal(tableSrc.includes('LiveAnalogCountdownTimer'), true);
    assert.equal(tableSrc.includes('window.setTimeout(fireIfExpired'), true);
    assert.equal(skeuoSrc.includes('export const LiveAnalogCountdownTimer'), true);
    assert.equal(skeuoSrc.includes('prev === next ? prev : next'), true);
  });

  it('memoizes PlayingCard, PlayerHandTray, and PlayerAvatar and avoids blanket will-change-transform', () => {
    const cardSrc = readSrc('src/components/PlayingCard.tsx');
    const traySrc = readSrc('src/components/PlayerHandTray.tsx');
    const avatarSrc = readSrc('src/components/BotAvatar.tsx');

    assert.equal(cardSrc.includes('React.memo('), true);
    assert.equal(cardSrc.includes("selected ? 'will-change-transform' : ''"), true);
    assert.equal(cardSrc.includes('onSelectCard?: (card: Card) => void;'), true);

    assert.equal(traySrc.includes('React.memo(forwardRef'), true);
    assert.equal(traySrc.includes('onSelectCard={handleCardClickSafe}'), true);
    assert.equal(traySrc.includes('requestAnimationFrame'), true);
    assert.equal(traySrc.includes('suppressClickUntilRef.current = 0;'), true);
    assert.equal(traySrc.includes('touchStateRef.current.active && touchStateRef.current.moved'), true);

    assert.equal(avatarSrc.includes('React.memo('), true);
    assert.equal(avatarSrc.includes('data-testid="voice-speaking-badge"'), true);
    assert.equal(avatarSrc.includes('<Mic '), true);
  });

  it('guards online Play submissions against duplicate requests while awaiting server ack', () => {
    const tableSrc = readSrc('src/screens/CardTableScreen.tsx');
    assert.equal(tableSrc.includes('const [pendingPlayCardId, setPendingPlayCardId]'), true);
    assert.equal(tableSrc.includes('data-pending-play={pendingPlayCardId !== null'), true);
    assert.equal(tableSrc.includes("pendingPlayCardId !== null\n                            ? 'Sending...'"), true);
    assert.equal(tableSrc.includes('if (pendingPlayCardId !== null) return;'), true);
  });

  it('removes redundant local-player name/avatar controls from Online and Local lobbies while preserving Pass & Play and Bot editing', () => {
    const lobbySrc = readSrc('src/screens/GameLobbyScreen.tsx');
    assert.equal(lobbySrc.includes('canEditSelfAvatar'), false);
    assert.equal(lobbySrc.includes('data-testid="lobby-change-avatar"'), false);
    assert.equal(lobbySrc.includes('canEditBotCharacter'), true);
    assert.equal(lobbySrc.includes('{!isHost && ('), true);
    assert.equal(lobbySrc.includes('aria-label="Your profile name"'), true);
    assert.equal(lobbySrc.includes('aria-label={`Seat ${index + 1} name`}'), true);
  });

  it('prevents squished square cards in 12P compact landscape and keeps MediumAssistBar compact', () => {
    const cssSrc = readSrc('src/index.css');
    const tableSrc = readSrc('src/screens/CardTableScreen.tsx');
    const medSrc = readSrc('src/components/MediumAssistBar.tsx');

    assert.equal(cssSrc.includes('table-played-card-expanded-landscape-single'), true);
    assert.equal(cssSrc.includes('height: 30px;'), false);
    assert.equal(cssSrc.includes('height: 42px;\n  padding: 0.12rem 0.18rem;'), false);
    assert.equal(tableSrc.includes('table-played-card-expanded-landscape-single'), true);
    assert.equal(tableSrc.includes('line-clamp-2 break-words'), true);
    assert.equal(medSrc.includes("compact ? 'flex-nowrap"), true);
  });
});
