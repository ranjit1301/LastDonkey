import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Captions,
  CaptionsOff,
  CheckCircle2,
  RotateCcw,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { PlayerAvatar } from '../components/BotAvatar';
import { FoxyMascot } from '../components/FoxyMascot';
import { PlayingCard } from '../components/PlayingCard';
import type { Suit } from '../engine';
import {
  playCardSound,
  playGameOverSound,
  playTrickFailedSound,
  playTrickSuccessSound,
} from '../lib/audio';
import { getBotAvatarById } from '../lib/botAvatars';
import {
  evaluateTutorialAction,
  FOXY_TUTORIAL_STEPS,
  loadFoxyTutorialPrefs,
  markFoxyTutorialSeen,
  saveFoxyTutorialPrefs,
  type FoxyExpression,
  type FoxyGesture,
  type FoxyTutorialPrefs,
  type TutorialStepOutcome,
} from '../lib/foxyTutorial';
import {
  createFoxyVoiceController,
  type FoxyVoiceController,
} from '../lib/foxyVoice';

interface FoxyTutorialScreenProps {
  /** Player's chosen avatar ID (displayed on "You" seat; falls back to Solar Knight) */
  playerAvatarId?: string;
  /** Respects global animation preference */
  animationsEnabled?: boolean;
  /** Called when the player completes or skips the tutorial */
  onExit: () => void;
}

const BANNER_TONE_CLASSES: Record<TutorialStepOutcome['bannerTone'], string> = {
  success: 'bg-[#14532D]/95 border-[#6EE7B7]/60 text-[#ECFDF5]',
  failed: 'bg-[#991B1B]/95 border-[#FCA5A5]/60 text-[#FEF2F2]',
  warning: 'bg-[#92400E]/95 border-[#FCD34D]/60 text-[#FFFBEB]',
  donkey: 'bg-[#451A03]/95 border-[#F5C954]/80 text-[#FEF3C7]',
};

const SUIT_DISPLAY: Readonly<Record<Suit, { symbol: string; label: string }>> = {
  spades: { symbol: '♠', label: 'Spades' },
  hearts: { symbol: '♥', label: 'Hearts' },
  diamonds: { symbol: '♦', label: 'Diamonds' },
  clubs: { symbol: '♣', label: 'Clubs' },
};

/**
 * Interactive guided practice game led by Foxy the Fox.
 * Completely sandboxed from multiplayer rooms, rankings, and player stats.
 */
export const FoxyTutorialScreen: React.FC<FoxyTutorialScreenProps> = ({
  playerAvatarId,
  animationsEnabled = true,
  onExit,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [outcome, setOutcome] = useState<TutorialStepOutcome | null>(null);
  const [wrongFeedback, setWrongFeedback] = useState<string | null>(null);
  const [shakenCardId, setShakenCardId] = useState<string | null>(null);
  const [wrongQuizId, setWrongQuizId] = useState<string | null>(null);
  const [reactionKey, setReactionKey] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [prefs, setPrefs] = useState<FoxyTutorialPrefs>(() => loadFoxyTutorialPrefs());

  const voiceRef = useRef<FoxyVoiceController | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const activeClipRef = useRef<string>(FOXY_TUTORIAL_STEPS[0].introVoiceClipId);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const step = FOXY_TUTORIAL_STEPS[stepIndex];
  const isFinalStep = stepIndex === FOXY_TUTORIAL_STEPS.length - 1;
  const totalSteps = FOXY_TUTORIAL_STEPS.length;

  const resolvedPlayerAvatarId = useMemo(() => {
    const profile = getBotAvatarById(playerAvatarId);
    return profile?.id ?? 'solar-knight';
  }, [playerAvatarId]);

  const playVoiceClip = useCallback((clipId: string, mutedOverride?: boolean) => {
    activeClipRef.current = clipId;
    const muted = mutedOverride ?? prefsRef.current.muted;
    void voiceRef.current?.play(clipId, { muted });
  }, []);

  useEffect(() => {
    const controller = createFoxyVoiceController({
      onSpeakingChange: setIsSpeaking,
    });
    voiceRef.current = controller;
    // Attempt intro clip for step 0 if unmuted
    void controller.play(FOXY_TUTORIAL_STEPS[0].introVoiceClipId, {
      muted: prefsRef.current.muted,
    });

    return () => {
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
      controller.dispose();
      voiceRef.current = null;
    };
  }, []);

  // Play step intro voice when advancing to a new step
  useEffect(() => {
    setOutcome(null);
    setWrongFeedback(null);
    setShakenCardId(null);
    setWrongQuizId(null);
    setReactionKey((k) => k + 1);
    playVoiceClip(step.introVoiceClipId);
  }, [stepIndex, step.introVoiceClipId, playVoiceClip]);

  const updatePrefs = (next: FoxyTutorialPrefs) => {
    setPrefs(next);
    saveFoxyTutorialPrefs(next);
  };

  const handleToggleMute = () => {
    const nextMuted = !prefs.muted;
    updatePrefs({ ...prefs, muted: nextMuted });
    if (nextMuted) {
      voiceRef.current?.stop();
    } else {
      playVoiceClip(activeClipRef.current, false);
    }
  };

  const handleToggleSubtitles = () => {
    updatePrefs({ ...prefs, subtitlesEnabled: !prefs.subtitlesEnabled });
  };

  const handleReplayStep = () => {
    setOutcome(null);
    setWrongFeedback(null);
    setShakenCardId(null);
    setWrongQuizId(null);
    setReactionKey((k) => k + 1);
    playVoiceClip(step.introVoiceClipId);
  };

  const handleRestartTutorial = () => {
    setStepIndex(0);
    setOutcome(null);
    setWrongFeedback(null);
    setShakenCardId(null);
    setWrongQuizId(null);
    setReactionKey((k) => k + 1);
    playVoiceClip(FOXY_TUTORIAL_STEPS[0].introVoiceClipId);
  };

  const handleSkipOrFinish = () => {
    voiceRef.current?.stop();
    markFoxyTutorialSeen();
    onExit();
  };

  const playStepSfx = (sfx: TutorialStepOutcome['sfx']) => {
    if (prefs.muted) return;
    if (sfx === 'success') playTrickSuccessSound(true);
    else if (sfx === 'failed') playTrickFailedSound(true);
    else if (sfx === 'gameover') playGameOverSound(true);
    else playCardSound(true);
  };

  const handleAction = (actionId: string) => {
    if (outcome) return;
    const result = evaluateTutorialAction(step, actionId);

    if (!result.accepted) {
      setWrongFeedback(result.feedbackSpeech ?? step.wrongMoveSpeech);
      setReactionKey((k) => k + 1);
      if (step.kind === 'play_card') {
        setShakenCardId(actionId);
        if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = window.setTimeout(() => setShakenCardId(null), 460);
      } else if (step.kind === 'quiz') {
        setWrongQuizId(actionId);
      }
      if (result.feedbackVoiceClipId) {
        playVoiceClip(result.feedbackVoiceClipId);
      }
      return;
    }

    if (result.outcome) {
      setWrongFeedback(null);
      setWrongQuizId(null);
      setOutcome(result.outcome);
      setReactionKey((k) => k + 1);
      playStepSfx(result.outcome.sfx);
      playVoiceClip(result.outcome.voiceClipId);
    }
  };

  const handleAdvance = () => {
    if (step.kind === 'intro') {
      if (!prefs.muted) playCardSound(true);
      setStepIndex(1);
      return;
    }
    if (isFinalStep) {
      handleSkipOrFinish();
      return;
    }
    setStepIndex((idx) => Math.min(totalSteps - 1, idx + 1));
  };

  // Active display state derived from either initial step or completed outcome
  const activeSeats = (outcome ? outcome.seatsAfter : step.seats).map((seat) =>
    seat.id === 'you' ? { ...seat, avatarId: resolvedPlayerAvatarId } : seat
  );
  const opponents = activeSeats.filter((s) => s.id !== 'you');
  const youSeat = activeSeats.find((s) => s.id === 'you');
  const activeCenterPlays = outcome ? outcome.centerPlaysAfter : step.centerPlays;
  const activeHand = outcome ? outcome.playerHandAfter : step.playerHand;

  const activeExpression: FoxyExpression = outcome
    ? outcome.expression
    : wrongFeedback
      ? 'encouraging'
      : step.introExpression;
  const activeGesture: FoxyGesture = outcome
    ? outcome.gesture
    : wrongFeedback
      ? 'tilt'
      : step.introGesture;
  const activeSpeech = outcome
    ? outcome.speech
    : wrongFeedback ?? step.introSpeech;
  const activeTone: 'neutral' | 'correct' | 'wrong' = outcome
    ? 'correct'
    : wrongFeedback
      ? 'wrong'
      : 'neutral';

  return (
    <div
      className="min-h-screen felt-surface text-[#FAF5ED] flex flex-col overflow-x-hidden"
      data-testid="foxy-tutorial-screen"
    >
      {/* Top Tutorial Control Bar */}
      <header className="w-full max-w-4xl mx-auto px-3 sm:px-6 pt-3 pb-2 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-2.5 py-1 rounded-lg bg-[#0D331E]/85 border border-[#F5C954]/45 text-xs font-mono font-bold text-[#F5C954] tabular-nums shrink-0">
            {step.stepNumber} / {totalSteps}
          </span>
          <div className="hidden xs:flex items-center gap-1" aria-hidden="true">
            {FOXY_TUTORIAL_STEPS.map((s, idx) => (
              <span
                key={s.id}
                className={`h-1.5 rounded-full transition-all ${
                  idx < stepIndex
                    ? 'w-3 bg-[#6EE7B7]'
                    : idx === stepIndex
                      ? 'w-5 bg-[#F5C954]'
                      : 'w-2 bg-white/25'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Replay, Mute, Subtitles, Skip Controls */}
        <div className="relative z-20 flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handleReplayStep}
            data-testid="tutorial-replay-step"
            title="Replay this step"
            className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[#0D331E]/85 hover:bg-[#14472B] border border-white/15 text-xs font-semibold text-[#E8F5EC] inline-flex items-center gap-1.5 transition-colors cursor-pointer touch-manipulation"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Replay</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-pressed={prefs.muted}
            data-testid="tutorial-mute-toggle"
            title={prefs.muted ? 'Unmute tutorial audio' : 'Mute tutorial audio'}
            className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer touch-manipulation ${
              prefs.muted
                ? 'bg-[#7F1D1D]/80 border-[#FCA5A5]/40 text-white'
                : 'bg-[#0D331E]/85 hover:bg-[#14472B] border-white/15 text-[#E8F5EC]'
            }`}
          >
            {prefs.muted ? (
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{prefs.muted ? 'Muted' : 'Audio'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleSubtitles}
            aria-pressed={prefs.subtitlesEnabled}
            data-testid="tutorial-subtitles-toggle"
            title={prefs.subtitlesEnabled ? 'Hide subtitles' : 'Show subtitles'}
            className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer touch-manipulation ${
              prefs.subtitlesEnabled
                ? 'bg-[#1D4E32] border-[#6EE7B7]/45 text-[#ECFDF5]'
                : 'bg-[#0D331E]/85 hover:bg-[#14472B] border-white/15 text-[#C5DEC9]'
            }`}
          >
            {prefs.subtitlesEnabled ? (
              <Captions className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <CaptionsOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">CC</span>
          </button>

          <button
            type="button"
            onClick={handleSkipOrFinish}
            data-testid="tutorial-skip-button"
            className="min-h-[38px] px-3 sm:px-3.5 rounded-xl bg-[#FAF5ED]/12 hover:bg-[#FAF5ED]/22 border border-white/20 text-xs font-bold text-[#FAF5ED] inline-flex items-center gap-1 transition-colors cursor-pointer touch-manipulation"
          >
            <span>Skip</span>
            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Interactive Practice Arena */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-3 sm:px-6 pb-6 pt-1 flex flex-col justify-between gap-3 sm:gap-4">
        {/* Opponents Row */}
        <section
          aria-label="Practice table opponents"
          className="grid grid-cols-2 gap-2.5 sm:gap-4 max-w-xl mx-auto w-full"
        >
          {opponents.map((opp) => (
            <div
              key={opp.id}
              className={`rounded-2xl px-3 py-2.5 border backdrop-blur-xs flex items-center gap-2.5 transition-colors ${
                opp.isDonkey
                  ? 'bg-[#451A03]/75 border-[#F5C954]/80'
                  : opp.isSafe
                    ? 'bg-[#0F3D24]/80 border-[#6EE7B7]/55'
                    : 'bg-[#0A2918]/75 border-white/12'
              }`}
            >
              <PlayerAvatar
                name={opp.name}
                type="bot"
                avatarColor="#D98E1F"
                avatarId={opp.avatarId}
                size="sm"
                expression={opp.isDonkey ? 'donkey' : opp.isSafe ? 'happy' : 'normal'}
                penaltyDelta={opp.penaltyDelta ?? null}
                animated={animationsEnabled}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-bold text-[#FAF5ED] truncate">
                  {opp.name}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#CBE2D0] tabular-nums">
                  <span>
                    {opp.cardCount} {opp.cardCount === 1 ? 'card' : 'cards'}
                  </span>
                  {opp.statusLabel && (
                    <span className="truncate font-semibold text-[#F5C954]">
                      · {opp.statusLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Center Felt Trick Zone */}
        <section
          aria-label="Center practice trick"
          className="relative rounded-3xl bg-[#0B2D1B]/55 border border-white/12 px-4 py-4 sm:py-5 min-h-[146px] flex flex-col items-center justify-center gap-2.5 shadow-inner"
        >
          {step.ledSuit && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/30 border border-white/15 text-[11px] font-bold tracking-wide text-[#F5EBD8]">
              <span>Led Suit:</span>
              <span
                className={
                  step.ledSuit === 'hearts' || step.ledSuit === 'diamonds'
                    ? 'text-[#FCA5A5]'
                    : 'text-white'
                }
              >
                {SUIT_DISPLAY[step.ledSuit].symbol} {SUIT_DISPLAY[step.ledSuit].label}
              </span>
            </div>
          )}

          {activeCenterPlays.length > 0 ? (
            <div className="flex items-end justify-center gap-3 sm:gap-5 flex-wrap">
              {activeCenterPlays.map((play) => (
                <motion.div
                  key={`${step.id}-${play.seatId}-${play.card.id}`}
                  initial={animationsEnabled ? { opacity: 0, y: 12, scale: 0.9 } : false}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.2 }}
                  className="flex flex-col items-center gap-1"
                >
                  <div className="relative">
                    <PlayingCard
                      card={play.card}
                      size="md"
                      highlighted={Boolean(play.isHighestLed)}
                    />
                    {play.isCut && (
                      <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-md bg-[#DC2626] border border-[#FECACA] text-[9px] font-black uppercase text-white shadow-sm">
                        CUT!
                      </span>
                    )}
                    {play.isHighestLed && !play.isCut && (
                      <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-[#F5C954] text-[9px] font-black uppercase text-[#1D1508] shadow-sm whitespace-nowrap">
                        Highest
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-[#D6E8DA]">
                    {play.playerName}
                  </span>
                </motion.div>
              ))}
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-[#B8D5C0] font-medium text-center max-w-sm">
              {step.kind === 'intro'
                ? 'Practice table — completely separate from online matches & stats.'
                : 'Table is clear — waiting for the leading card!'}
            </p>
          )}

          {/* Outcome Banner */}
          <AnimatePresence>
            {outcome && (
              <motion.div
                initial={animationsEnabled ? { opacity: 0, y: 6, scale: 0.95 } : false}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                data-testid="tutorial-outcome-banner"
                className={`mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-bold shadow-md ${BANNER_TONE_CLASSES[outcome.bannerTone]}`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{outcome.bannerTitle}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Foxy Mascot + Speech Bubble + Interactive Controls */}
        <section className="relative z-10 space-y-3">
          <FoxyMascot
            expression={activeExpression}
            gesture={activeGesture}
            speech={activeSpeech}
            ruleBadge={step.ruleBadge}
            title={step.title}
            tone={activeTone}
            isSpeaking={isSpeaking}
            animated={animationsEnabled}
            reactionKey={reactionKey}
          />

          {/* Dedicated High-Contrast Subtitle Strip (Toggleable via CC) */}
          {prefs.subtitlesEnabled && (
            <div
              role="status"
              aria-live="polite"
              data-testid="tutorial-subtitle-bar"
              className="pointer-events-none rounded-xl bg-black/55 border border-white/15 px-3.5 py-2 text-xs sm:text-sm text-[#FAF5ED] leading-snug text-center"
            >
              <span className="font-bold text-[#F5C954] mr-1.5">Foxy:</span>
              <span>{activeSpeech}</span>
            </div>
          )}

          {/* Interactive Quiz Choices (Step 7: Collecting Cards) */}
          {step.kind === 'quiz' && step.quizOptions && !outcome && (
            <div
              className="relative z-20 grid grid-cols-1 sm:grid-cols-3 gap-2"
              role="group"
              aria-label="Choose who collects the cards"
            >
              {step.quizOptions.map((opt) => {
                const wasWrong = wrongQuizId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`tutorial-quiz-${opt.id}`}
                    onClick={() => handleAction(opt.id)}
                    className={`min-h-[54px] px-3.5 py-2.5 rounded-2xl border text-left transition-all cursor-pointer touch-manipulation ${
                      wasWrong
                        ? 'bg-[#7F1D1D]/70 border-[#FCA5A5] text-white'
                        : 'bg-[#FAF5ED] hover:bg-white border-[#DFD3C1] hover:border-[#F5C954] text-[#261E18] shadow-sm'
                    }`}
                  >
                    <div className="text-xs sm:text-sm font-bold leading-snug">{opt.label}</div>
                    <div
                      className={`text-[11px] leading-snug mt-0.5 ${
                        wasWrong ? 'text-[#FECACA]' : 'text-[#6E6052]'
                      }`}
                    >
                      {opt.sublabel}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Primary Progression CTA (on Welcome intro OR after completing an interactive step) */}
          {(step.kind === 'intro' || outcome) && (
            <div className="relative z-20 flex flex-wrap items-center justify-end gap-2.5 pt-0.5">
              {isFinalStep && outcome && (
                <button
                  type="button"
                  onClick={handleRestartTutorial}
                  data-testid="tutorial-replay-all"
                  className="min-h-[46px] px-4 rounded-2xl bg-[#0D331E]/90 hover:bg-[#14472B] border border-white/25 text-sm font-bold text-[#FAF5ED] inline-flex items-center gap-2 transition-colors cursor-pointer touch-manipulation"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  Replay Tutorial
                </button>
              )}

              <button
                type="button"
                onClick={handleAdvance}
                data-testid="tutorial-next-button"
                className="min-h-[46px] px-5 rounded-2xl bg-[#D95732] hover:bg-[#C34926] text-white text-sm sm:text-base font-bold shadow-lg inline-flex items-center gap-2 transition-colors cursor-pointer touch-manipulation"
              >
                {isFinalStep && outcome ? (
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                ) : null}
                <span>{step.nextButtonLabel}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>

        {/* Bottom Player Hand Tray (elevated z-20 so mascot/speech bubbles never block cards) */}
        <section
          aria-label="Your practice hand"
          className="relative z-20 rounded-3xl bg-[#092415]/80 border border-white/12 px-3.5 py-3 sm:px-5 sm:py-4"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {youSeat && (
                <PlayerAvatar
                  name="You"
                  type="human"
                  avatarColor="#D98E1F"
                  avatarId={youSeat.avatarId}
                  size="xs"
                  expression={youSeat.isSafe ? 'happy' : 'normal'}
                  penaltyDelta={youSeat.penaltyDelta ?? null}
                  activeTurn={Boolean(youSeat.isActiveTurn && !outcome)}
                  animated={animationsEnabled}
                />
              )}
              <span className="text-xs sm:text-sm font-bold text-[#FAF5ED]">
                Your Hand ({activeHand.length})
              </span>
              {youSeat?.statusLabel && (
                <span className="text-[11px] font-semibold text-[#F5C954] truncate">
                  · {youSeat.statusLabel}
                </span>
              )}
            </div>

            {step.kind === 'play_card' && !outcome && (
              <span className="text-[11px] font-semibold text-[#A7F3D0] shrink-0">
                Tap a glowing card
              </span>
            )}
          </div>

          {activeHand.length > 0 ? (
            <div className="flex items-end justify-center gap-2 sm:gap-3 flex-wrap pt-4 pb-1">
              {activeHand.map((card) => {
                const isInteractive = step.kind === 'play_card' && !outcome;
                const isHighlighted =
                  isInteractive &&
                  (Boolean(step.acceptAnyCard) ||
                    Boolean(step.highlightedCardIds?.includes(card.id)) ||
                    Boolean(step.acceptedCardIds?.includes(card.id)));
                const isStarSuggested =
                  isInteractive &&
                  Boolean(step.highlightedCardIds?.includes(card.id));
                const isShaken = shakenCardId === card.id;

                return (
                  <motion.div
                    key={card.id}
                    data-testid={`tutorial-card-${card.id}`}
                    animate={
                      isShaken && animationsEnabled
                        ? { x: [0, -7, 7, -5, 5, 0] }
                        : { x: 0 }
                    }
                    transition={{ duration: 0.36 }}
                    className={`relative transition-transform ${
                      isHighlighted ? '-translate-y-2' : ''
                    }`}
                  >
                    {isStarSuggested && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-[#F5C954] text-[#1D1508] text-[9px] font-black uppercase tracking-wide shadow-xs whitespace-nowrap"
                      >
                        Tap!
                      </span>
                    )}
                    <PlayingCard
                      card={card}
                      size="md"
                      playable={isInteractive}
                      highlighted={isHighlighted}
                      dimmed={isInteractive && !isHighlighted}
                      onClick={isInteractive ? () => handleAction(card.id) : undefined}
                      className="touch-manipulation"
                    />
                  </motion.div>
                );
              })}
            </div>
          ) : (
            <div className="py-4 text-center text-xs sm:text-sm font-semibold text-[#6EE7B7]">
              Your hand is empty — SAFE!
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
