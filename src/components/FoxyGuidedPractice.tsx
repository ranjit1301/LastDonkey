import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Home, RotateCcw, Shuffle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { getLegalCards, type Card, type GameState } from '../engine';
import {
  playCardSound,
  playGameOverSound,
  playTrickFailedSound,
  playTrickSuccessSound,
} from '../lib/audio';
import {
  advanceGuidedPracticeRound,
  createGuidedPracticeState,
  getGuidedPracticeCoaching,
  getIllegalCardExplanation,
  playGuidedPracticeHumanCard,
  PRACTICE_BOT_CHOTU_ID,
  PRACTICE_BOT_SURILI_ID,
  PRACTICE_HUMAN_ID,
  stepGuidedPracticeBotTurn,
  type GuidedPracticeDealMode,
} from '../lib/foxyPractice';
import {
  SUIT_LABELS,
  TUTORIAL_UI,
  tText,
  type FoxyTutorialLanguage,
} from '../lib/foxyTutorial';
import { PlayerAvatar } from './BotAvatar';
import { FoxyMascot } from './FoxyMascot';
import { PlayingCard } from './PlayingCard';

interface FoxyGuidedPracticeProps {
  playerAvatarId: string;
  language: FoxyTutorialLanguage;
  muted: boolean;
  subtitlesEnabled: boolean;
  animationsEnabled: boolean;
  isSpeaking: boolean;
  onPlayVoice: (clipId: string) => void;
  onCompletePractice: () => void;
  onBackToSelection: () => void;
  onExitHome: () => void;
}

/**
 * Stage 3: Guided Practice Table against 2 AI bots.
 *
 * - Runs directly on the unmodified Last Donkey game engine.
 * - Zero turn timers — relaxed beginner pacing.
 * - Never submits results to actual player profile statistics or match history.
 */
export const FoxyGuidedPractice: React.FC<FoxyGuidedPracticeProps> = ({
  playerAvatarId,
  language,
  muted,
  subtitlesEnabled,
  animationsEnabled,
  isSpeaking,
  onPlayVoice,
  onCompletePractice,
  onBackToSelection,
  onExitHome,
}) => {
  const [dealMode, setDealMode] = useState<GuidedPracticeDealMode>('deterministic');
  const [gameState, setGameState] = useState<GameState>(() =>
    createGuidedPracticeState(playerAvatarId, 'deterministic')
  );
  const [illegalFeedback, setIllegalFeedback] = useState<string | null>(null);
  const [shakenCardId, setShakenCardId] = useState<string | null>(null);
  const [reactionKey, setReactionKey] = useState(0);

  const shakeTimerRef = useRef<number | null>(null);
  const lastSpokenKeyRef = useRef<string>('');
  const completedNotifiedRef = useRef(false);

  const coaching = useMemo(
    () => getGuidedPracticeCoaching(gameState, language),
    [gameState, language]
  );

  const legalCards = useMemo(
    () => getLegalCards(gameState, PRACTICE_HUMAN_ID),
    [gameState]
  );
  const legalCardIdSet = useMemo(() => new Set(legalCards.map((c) => c.id)), [legalCards]);

  // Speak contextual coaching when phase/turn/language changes
  useEffect(() => {
    const key = `${gameState.phase}:${gameState.currentTurnPlayerId}:${gameState.currentTrick.trickNumber}:${gameState.currentTrick.plays.length}:${language}:${coaching.clipId}`;
    if (lastSpokenKeyRef.current !== key) {
      lastSpokenKeyRef.current = key;
      setReactionKey((k) => k + 1);
      onPlayVoice(coaching.clipId);
    }
  }, [
    gameState.phase,
    gameState.currentTurnPlayerId,
    gameState.currentTrick.trickNumber,
    gameState.currentTrick.plays.length,
    language,
    coaching.clipId,
    onPlayVoice,
  ]);

  // Mark Stage 3 completed once the practice match reaches finished phase (never touches real player stats)
  useEffect(() => {
    if (gameState.phase === 'finished' && !completedNotifiedRef.current) {
      completedNotifiedRef.current = true;
      onCompletePractice();
    }
  }, [gameState.phase, onCompletePractice]);

  // Clean up shake timer on unmount
  useEffect(() => {
    return () => {
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
    };
  }, []);

  // Gentle beginner-friendly AI bot pacing (1050ms so players can clearly see each bot's move)
  useEffect(() => {
    if (gameState.phase !== 'playing' || !gameState.currentTurnPlayerId) return;
    const active = gameState.players.find((p) => p.id === gameState.currentTurnPlayerId);
    if (!active || active.type !== 'bot') return;

    const timer = window.setTimeout(() => {
      setIllegalFeedback(null);
      setGameState((prev) => {
        const next = stepGuidedPracticeBotTurn(prev);
        if (next === prev) return prev;
        if (!muted) {
          if (next.phase === 'finished') playGameOverSound(true);
          else if (next.phase === 'trick_result' && next.lastOutcome) {
            if (next.lastOutcome.type === 'success') playTrickSuccessSound(true);
            else playTrickFailedSound(true);
          } else {
            playCardSound(true);
          }
        }
        return next;
      });
    }, 1050);

    return () => window.clearTimeout(timer);
  }, [gameState, muted]);

  const handleRestart = (nextMode: GuidedPracticeDealMode) => {
    completedNotifiedRef.current = false;
    lastSpokenKeyRef.current = '';
    setDealMode(nextMode);
    setIllegalFeedback(null);
    setShakenCardId(null);
    setGameState(createGuidedPracticeState(playerAvatarId, nextMode));
    setReactionKey((k) => k + 1);
  };

  const handleCardTap = (card: Card) => {
    if (gameState.phase !== 'playing') return;

    // Not human turn or illegal card: explain why clearly without playing the card
    if (gameState.currentTurnPlayerId !== PRACTICE_HUMAN_ID || !legalCardIdSet.has(card.id)) {
      const explanation = getIllegalCardExplanation(gameState, card, language);
      setIllegalFeedback(explanation.speech);
      setShakenCardId(card.id);
      setReactionKey((k) => k + 1);
      onPlayVoice(explanation.clipId);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = window.setTimeout(() => setShakenCardId(null), 460);
      return;
    }

    const res = playGuidedPracticeHumanCard(gameState, card.id);
    if (!res.ok) return;

    setIllegalFeedback(null);
    setShakenCardId(null);
    setGameState(res.state);

    if (!muted) {
      if (res.state.phase === 'finished') playGameOverSound(true);
      else if (res.state.phase === 'trick_result' && res.state.lastOutcome) {
        if (res.state.lastOutcome.type === 'success') playTrickSuccessSound(true);
        else playTrickFailedSound(true);
      } else {
        playCardSound(true);
      }
    }
  };

  const handleNextRound = () => {
    setIllegalFeedback(null);
    setGameState((prev) => advanceGuidedPracticeRound(prev));
  };

  const humanSeat = gameState.players.find((p) => p.id === PRACTICE_HUMAN_ID);
  const botSeats = gameState.players.filter((p) => p.id !== PRACTICE_HUMAN_ID);
  const isHumanTurn =
    gameState.phase === 'playing' && gameState.currentTurnPlayerId === PRACTICE_HUMAN_ID;

  const activeSpeech = illegalFeedback ?? coaching.speech;
  const activeTone: 'neutral' | 'correct' | 'wrong' = illegalFeedback ? 'wrong' : coaching.tone;
  const activeExpression = illegalFeedback ? 'encouraging' : coaching.expression;
  const activeGesture = illegalFeedback ? 'tilt' : coaching.gesture;

  const displayPlays =
    gameState.phase === 'trick_result' && gameState.lastOutcome
      ? gameState.lastOutcome.plays
      : gameState.currentTrick.plays;

  const activeLedSuit =
    gameState.phase === 'trick_result' && gameState.lastOutcome
      ? gameState.lastOutcome.ledSuit
      : gameState.currentTrick.ledSuit;

  const seatDisplayName = (playerId: string) => {
    if (playerId === PRACTICE_HUMAN_ID) return language === 'te' ? 'మీరు' : 'You';
    if (playerId === PRACTICE_BOT_CHOTU_ID) return language === 'te' ? 'చోటు' : 'Chotu';
    if (playerId === PRACTICE_BOT_SURILI_ID) return language === 'te' ? 'సురిలీ' : 'Surili';
    return gameState.players.find((p) => p.id === playerId)?.name ?? 'Player';
  };

  const highestLedCardId = (() => {
    if (!activeLedSuit || displayPlays.length === 0) return null;
    const ledPlays = displayPlays.filter((tp) => tp.card.suit === activeLedSuit);
    if (ledPlays.length === 0) return null;
    return [...ledPlays].sort((a, b) => b.card.rank - a.card.rank)[0].card.id;
  })();

  const cutCardId =
    gameState.phase === 'trick_result' && gameState.lastOutcome?.type === 'failed'
      ? gameState.lastOutcome.offSuitPlay.card.id
      : null;

  return (
    <div className="flex-1 flex flex-col justify-between gap-3 sm:gap-4" data-testid="foxy-guided-practice">
      {/* Top Status Strip: Unboxed typographic metadata + Practice isolation note */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#D3E7D8]">
        <div className="flex items-center gap-2 tabular-nums">
          <span className="font-semibold text-[#F5C954]">
            {language === 'te'
              ? `రౌండ్ ${gameState.currentTrick.trickNumber}`
              : `Round ${gameState.currentTrick.trickNumber}`}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {language === 'te'
              ? 'టైమర్ లేదు · స్టాట్స్‌లో నమోదు కాదు'
              : 'No turn timer · Does not affect stats'}
          </span>
        </div>

        <div className="relative z-20 flex items-center gap-2">
          <button
            type="button"
            data-testid="practice-restart-guided"
            onClick={() => handleRestart('deterministic')}
            className="min-h-[36px] px-3 rounded-xl bg-[#0D331E]/85 hover:bg-[#14472B] border border-white/15 text-xs font-semibold text-[#FAF5ED] inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{language === 'te' ? 'మళ్ళీ ప్రాక్టీస్' : 'Restart Guided'}</span>
          </button>
          <button
            type="button"
            data-testid="practice-random-deal"
            onClick={() => handleRestart('random')}
            className="min-h-[36px] px-3 rounded-xl bg-[#0D331E]/85 hover:bg-[#14472B] border border-white/15 text-xs font-semibold text-[#FAF5ED] inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
          >
            <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {dealMode === 'random'
                ? language === 'te'
                  ? 'కొత్త 52-కార్డ్ ఆట'
                  : 'New 52-Card Deal'
                : language === 'te'
                  ? '52-కార్డ్ ప్రాక్టీస్'
                  : '52-Card Deal'}
            </span>
          </button>
        </div>
      </div>

      {/* Bot Seats Row with Clear Active-Turn Highlight */}
      <section
        aria-label="Practice opponents"
        className="grid grid-cols-2 gap-2.5 sm:gap-4 max-w-xl mx-auto w-full"
      >
        {botSeats.map((bot) => {
          const isTurn = gameState.phase === 'playing' && gameState.currentTurnPlayerId === bot.id;
          const isDonkey = gameState.donkeyPlayerId === bot.id;
          const penalty =
            gameState.phase === 'trick_result' &&
            gameState.lastOutcome?.type === 'failed' &&
            gameState.lastOutcome.collectorId === bot.id
              ? gameState.lastOutcome.collectedCards.length
              : null;

          return (
            <div
              key={bot.id}
              data-testid={`practice-seat-${bot.id}`}
              data-active-turn={isTurn ? 'true' : 'false'}
              className={`rounded-2xl px-3 py-2.5 border transition-colors flex items-center gap-2.5 ${
                isDonkey
                  ? 'bg-[#451A03]/80 border-[#F5C954]'
                  : bot.finished
                    ? 'bg-[#0F3D24]/85 border-[#6EE7B7]/60'
                    : isTurn
                      ? 'bg-[#174C2E]/90 border-[#F5C954] shadow-[0_0_20px_rgba(245,201,84,0.22)]'
                      : 'bg-[#0A2918]/75 border-white/12'
              }`}
            >
              <PlayerAvatar
                name={seatDisplayName(bot.id)}
                type="bot"
                avatarColor={bot.avatarColor}
                avatarId={bot.avatarId}
                size="sm"
                expression={isDonkey ? 'donkey' : bot.finished ? 'happy' : 'normal'}
                activeTurn={isTurn}
                penaltyDelta={penalty}
                animated={animationsEnabled}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-bold text-[#FAF5ED] truncate">
                  {seatDisplayName(bot.id)}
                </div>
                <div className="text-[11px] text-[#CBE2D0] tabular-nums flex flex-wrap items-center gap-1">
                  <span>
                    {bot.hand.length}{' '}
                    {bot.hand.length === 1
                      ? tText(TUTORIAL_UI.cardUnit, language)
                      : tText(TUTORIAL_UI.cardsUnit, language)}
                  </span>
                  {isTurn && (
                    <span className="font-bold text-[#F5C954]">
                      · {language === 'te' ? 'వంతు' : 'Turn'}
                    </span>
                  )}
                  {bot.finished && (
                    <span className="font-bold text-[#6EE7B7]">
                      · {language === 'te' ? 'సేఫ్' : 'Safe'}
                    </span>
                  )}
                  {isDonkey && (
                    <span className="font-bold text-[#F5C954]">
                      · {language === 'te' ? 'డాంకీ' : 'Donkey'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Center Felt Table Arena */}
      <section
        aria-label="Guided practice table"
        className="relative rounded-3xl bg-[#0B2D1B]/60 border border-white/12 px-4 py-4 sm:py-5 min-h-[158px] flex flex-col items-center justify-center gap-3 shadow-inner"
      >
        {activeLedSuit && (
          <div className="text-xs font-bold tracking-wide text-[#F5EBD8] flex items-center gap-1.5">
            <span className="text-[#CBE2D0]">{tText(TUTORIAL_UI.ledSuitLabel, language)}</span>
            <span className={SUIT_LABELS[activeLedSuit].isRed ? 'text-[#FCA5A5]' : 'text-white'}>
              {SUIT_LABELS[activeLedSuit].symbol}{' '}
              {language === 'te' ? SUIT_LABELS[activeLedSuit].te : SUIT_LABELS[activeLedSuit].en}
            </span>
          </div>
        )}

        {displayPlays.length > 0 ? (
          <div className="flex items-end justify-center gap-3 sm:gap-5 flex-wrap">
            {displayPlays.map((tp) => {
              const isCut = cutCardId === tp.card.id;
              const isHighest = highestLedCardId === tp.card.id;
              return (
                <motion.div
                  key={`${gameState.currentTrick.trickNumber}-${tp.playerId}-${tp.card.id}`}
                  initial={animationsEnabled ? { opacity: 0, y: 18, scale: 0.9 } : false}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                  className="flex flex-col items-center gap-1"
                >
                  <div className="relative">
                    <PlayingCard card={tp.card} size="md" highlighted={isHighest} />
                    {isCut && (
                      <span className="pointer-events-none absolute -top-2 -right-2 px-1.5 py-0.5 rounded-md bg-[#DC2626] border border-[#FECACA] text-[10px] font-black text-white shadow-sm">
                        {language === 'te' ? 'కట్!' : 'CUT!'}
                      </span>
                    )}
                    {isHighest && !isCut && (
                      <span className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-[#F5C954] text-[10px] font-black text-[#1D1508] shadow-sm whitespace-nowrap">
                        {language === 'te' ? 'పెద్దది' : 'Highest'}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-[#D6E8DA]">
                    {seatDisplayName(tp.playerId)}
                  </span>
                </motion.div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs sm:text-sm text-[#B8D5C0] font-medium text-center">
            {language === 'te'
              ? 'టేబుల్ ఖాళీగా ఉంది — మొదటి కార్డ్ కోసం వేచి ఉంది!'
              : 'Table is clear — ready for the starting card!'}
          </p>
        )}

        {/* Round Result or Match Finish Action Row */}
        <AnimatePresence>
          {gameState.phase === 'trick_result' && (
            <motion.div
              initial={animationsEnabled ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="relative z-20 pt-1"
            >
              <button
                type="button"
                data-testid="practice-next-round"
                onClick={handleNextRound}
                className="min-h-[44px] px-5 py-2 rounded-2xl bg-[#D95732] hover:bg-[#E3613B] text-white text-sm font-bold shadow-lg inline-flex items-center gap-2 cursor-pointer touch-manipulation"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{language === 'te' ? 'తర్వాతి రౌండ్' : 'Continue to Next Round'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {gameState.phase === 'finished' && (
          <div className="relative z-20 flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              data-testid="practice-play-again"
              onClick={() => handleRestart('deterministic')}
              className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#0D331E]/90 hover:bg-[#14472B] border border-white/25 text-sm font-bold text-[#FAF5ED] inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>{language === 'te' ? 'మళ్ళీ ఆడండి' : 'Play Practice Again'}</span>
            </button>
            <button
              type="button"
              data-testid="practice-finish-home"
              onClick={onExitHome}
              className="min-h-[44px] px-5 py-2 rounded-2xl bg-[#D95732] hover:bg-[#E3613B] text-white text-sm font-bold shadow-lg inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span>{tText(TUTORIAL_UI.exitHome, language)}</span>
            </button>
          </div>
        )}
      </section>

      {/* Foxy Contextual Coach (pointer-events-none, z-10) */}
      <section className="relative z-10 space-y-2.5">
        <FoxyMascot
          expression={activeExpression}
          gesture={activeGesture}
          speech={activeSpeech}
          ruleBadge={tText(TUTORIAL_UI.stage3Short, language)}
          title={coaching.title}
          nameLabel={tText(TUTORIAL_UI.foxyName, language)}
          tone={activeTone}
          isSpeaking={isSpeaking}
          animated={animationsEnabled}
          reactionKey={reactionKey}
        />

        {subtitlesEnabled && (
          <div
            role="status"
            aria-live="polite"
            data-testid="tutorial-subtitle-bar"
            className="pointer-events-none rounded-xl bg-black/55 border border-white/15 px-3.5 py-2 text-xs sm:text-sm text-[#FAF5ED] leading-snug text-center"
          >
            <span className="font-bold text-[#F5C954] mr-1.5">
              {tText(TUTORIAL_UI.foxyName, language)}:
            </span>
            <span>{activeSpeech}</span>
          </div>
        )}
      </section>

      {/* Bottom Human Hand Tray (z-20, always unobstructed) */}
      <section
        aria-label="Your practice hand"
        className={`relative z-20 rounded-3xl border px-3.5 py-3 sm:px-5 sm:py-4 transition-colors ${
          isHumanTurn
            ? 'bg-[#0C311C]/90 border-[#F5C954]/60'
            : 'bg-[#092415]/80 border-white/12'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            {humanSeat && (
              <PlayerAvatar
                name={seatDisplayName(PRACTICE_HUMAN_ID)}
                type="human"
                avatarColor="#D98E1F"
                avatarId={humanSeat.avatarId}
                size="xs"
                expression={
                  gameState.donkeyPlayerId === PRACTICE_HUMAN_ID
                    ? 'donkey'
                    : humanSeat.finished
                      ? 'happy'
                      : 'normal'
                }
                activeTurn={isHumanTurn}
                animated={animationsEnabled}
              />
            )}
            <span className="text-xs sm:text-sm font-bold text-[#FAF5ED] tabular-nums">
              {tText(TUTORIAL_UI.yourHandLabel, language)} ({humanSeat?.hand.length ?? 0})
            </span>
            {isHumanTurn && (
              <span className="text-xs font-bold text-[#F5C954]">
                · {language === 'te' ? 'మీ వంతు' : 'Your Turn'}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onBackToSelection}
            data-testid="practice-change-stage"
            className="text-xs font-semibold text-[#CBE2D0] hover:text-white underline cursor-pointer touch-manipulation"
          >
            {tText(TUTORIAL_UI.allStagesLink, language)}
          </button>
        </div>

        {humanSeat && humanSeat.hand.length > 0 ? (
          <div className="flex items-end justify-center gap-2 sm:gap-2.5 flex-wrap pt-4 pb-1">
            {humanSeat.hand.map((card) => {
              const isLegal = isHumanTurn && legalCardIdSet.has(card.id);
              const isDimmed = isHumanTurn && !isLegal;
              const isShaken = shakenCardId === card.id;
              return (
                <motion.div
                  key={card.id}
                  data-testid={`practice-card-${card.id}`}
                  data-legal={isLegal ? 'true' : 'false'}
                  animate={
                    isShaken && animationsEnabled
                      ? { x: [0, -7, 7, -5, 5, 0] }
                      : { x: 0 }
                  }
                  transition={{ duration: 0.36 }}
                  className={`relative transition-transform ${isLegal ? '-translate-y-2' : ''}`}
                >
                  {isLegal && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-[#F5C954] text-[#1D1508] text-[9px] font-black shadow-xs whitespace-nowrap"
                    >
                      {tText(TUTORIAL_UI.tapHint, language)}
                    </span>
                  )}
                  <PlayingCard
                    card={card}
                    size="md"
                    playable={gameState.phase === 'playing'}
                    highlighted={isLegal}
                    dimmed={isDimmed}
                    waitingMuted={!isHumanTurn && gameState.phase === 'playing'}
                    onClick={gameState.phase === 'playing' ? () => handleCardTap(card) : undefined}
                    className="touch-manipulation"
                  />
                </motion.div>
              );
            })}
          </div>
        ) : (
          <div className="py-4 text-center text-xs sm:text-sm font-semibold text-[#6EE7B7]">
            {tText(TUTORIAL_UI.emptyHandSafe, language)}
          </div>
        )}
      </section>
    </div>
  );
};
