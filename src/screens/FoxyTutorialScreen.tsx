import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  BookOpen,
  Captions,
  CaptionsOff,
  Check,
  CheckCircle2,
  Gamepad2,
  Home,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { PlayerAvatar } from '../components/BotAvatar';
import { FoxyGuidedPractice } from '../components/FoxyGuidedPractice';
import { FoxyMascot } from '../components/FoxyMascot';
import { PlayingCard } from '../components/PlayingCard';
import { SkeuoPanel, TactileProgressBar } from '../components/SkeuoUI';
import { makeCard, type Suit } from '../engine';
import {
  playCardSound,
  playGameOverSound,
  playTrickFailedSound,
  playTrickSuccessSound,
} from '../lib/audio';
import { getBotAvatarById } from '../lib/botAvatars';
import {
  ALL_ASCENDING_RANKS,
  clearFoxyTutorialProgress,
  evaluateStage1Exercise,
  evaluateStage2Action,
  loadFoxyTutorialPrefs,
  loadFoxyTutorialProgress,
  recordTutorialPromptChoice,
  saveFoxyTutorialPrefs,
  saveFoxyTutorialProgress,
  STAGE_1_LESSONS,
  STAGE_2_LESSONS,
  SUIT_LABELS,
  tText,
  TUTORIAL_UI,
  type FoxyExpression,
  type FoxyGesture,
  type FoxyTutorialLanguage,
  type FoxyTutorialPrefs,
  type FoxyTutorialProgress,
  type FoxyTutorialStageId,
  type Stage2LessonOutcome,
} from '../lib/foxyTutorial';
import {
  createFoxyVoiceController,
  isFoxyClipBundled,
  type FoxyPlaybackState,
  type FoxyVoiceController,
} from '../lib/foxyVoice';

interface FoxyTutorialScreenProps {
  /** Player's chosen avatar ID (displayed on "You" seat; falls back to Solar Knight) */
  playerAvatarId?: string;
  /** Respects global animation preference */
  animationsEnabled?: boolean;
  /** Called when the player exits back to the Home screen */
  onExit: () => void;
}

const BANNER_TONE_CLASSES: Record<Stage2LessonOutcome['bannerTone'], string> = {
  success: 'bg-[#14532D]/95 border-[#6EE7B7]/60 text-[#ECFDF5]',
  failed: 'bg-[#991B1B]/95 border-[#FCA5A5]/60 text-[#FEF2F2]',
  warning: 'bg-[#92400E]/95 border-[#FCD34D]/60 text-[#FFFBEB]',
  donkey: 'bg-[#451A03]/95 border-[#F5C954]/80 text-[#FEF3C7]',
};

const WELCOME_FAN_CARDS = [
  makeCard('spades', 14),
  makeCard('hearts', 13),
  makeCard('clubs', 12),
  makeCard('diamonds', 11),
];

const SUIT_ORDER: readonly Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];

const COURT_CARDS = [
  { card: makeCard('spades', 11), letter: 'J', en: 'Jack', te: 'జాక్' },
  { card: makeCard('hearts', 12), letter: 'Q', en: 'Queen', te: 'క్వీన్' },
  { card: makeCard('diamonds', 13), letter: 'K', en: 'King', te: 'కింగ్' },
  { card: makeCard('clubs', 14), letter: 'A', en: 'Ace', te: 'ఏస్' },
] as const;

/**
 * Redesigned 3-stage interactive Foxy tutorial:
 * - Selection Screen (I'm Completely New / I Know Playing Cards / Practice with Foxy)
 * - Stage 1: Know Your Cards (7 single-concept lessons for absolute beginners)
 * - Stage 2: Learn Last Donkey (13 single-concept rule lessons)
 * - Stage 3: Guided Practice (live practice game against 2 AI bots, no timer, stats-isolated)
 */
export const FoxyTutorialScreen: React.FC<FoxyTutorialScreenProps> = ({
  playerAvatarId,
  animationsEnabled = true,
  onExit,
}) => {
  const [prefs, setPrefs] = useState<FoxyTutorialPrefs>(() => loadFoxyTutorialPrefs());
  const [savedProgress, setSavedProgress] = useState<FoxyTutorialProgress | null>(() =>
    loadFoxyTutorialProgress()
  );
  const [stage, setStage] = useState<FoxyTutorialStageId>('select');
  const [stepIndex, setStepIndex] = useState(0);
  const [completedStages, setCompletedStages] = useState<readonly ('stage1' | 'stage2' | 'stage3')[]>(
    () => loadFoxyTutorialProgress()?.completedStages ?? []
  );

  // Stage 1 interactive state
  const [selectedSuitDemo, setSelectedSuitDemo] = useState<Suit>('hearts');
  const [s1RoundIndex, setS1RoundIndex] = useState(0);
  const [s1RoundSolved, setS1RoundSolved] = useState(false);
  const [s1LessonCompleted, setS1LessonCompleted] = useState(false);
  const [s1Feedback, setS1Feedback] = useState<{
    text: string;
    tone: 'correct' | 'wrong';
  } | null>(null);

  // Stage 2 interactive / visual demo state
  const [s2Outcome, setS2Outcome] = useState<Stage2LessonOutcome | null>(null);
  const [s2WrongFeedback, setS2WrongFeedback] = useState<string | null>(null);
  const [s2WrongQuizId, setS2WrongQuizId] = useState<string | null>(null);
  const [dealReplayKey, setDealReplayKey] = useState(0);
  const [clockwiseTurnIdx, setClockwiseTurnIdx] = useState(0);

  // Shared animation & voice state
  const [shakenCardId, setShakenCardId] = useState<string | null>(null);
  const [reactionKey, setReactionKey] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [playbackState, setPlaybackState] = useState<FoxyPlaybackState>('idle');

  const voiceRef = useRef<FoxyVoiceController | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const activeClipRef = useRef<string>('selection_intro');
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const lang = prefs.language;

  const resolvedPlayerAvatarId = useMemo(() => {
    const profile = getBotAvatarById(playerAvatarId);
    return profile?.id ?? 'solar-knight';
  }, [playerAvatarId]);

  const playVoiceClip = useCallback(
    (
      clipId: string,
      overrides?: {
        muted?: boolean;
        language?: FoxyTutorialLanguage;
        forceRetry?: boolean;
        onEnded?: () => void;
      }
    ): Promise<boolean> => {
      activeClipRef.current = clipId;
      const muted = overrides?.muted ?? prefsRef.current.muted;
      const language = overrides?.language ?? prefsRef.current.language;
      if (!voiceRef.current) {
        return Promise.resolve(false);
      }
      return voiceRef.current.play(clipId, {
        muted,
        language,
        forceRetry: overrides?.forceRetry,
        onEnded: overrides?.onEnded,
      });
    },
    []
  );

  const stopVoiceClip = useCallback(() => {
    voiceRef.current?.stop();
  }, []);

  useEffect(() => {
    const controller = createFoxyVoiceController({
      onSpeakingChange: setIsSpeaking,
      onPlaybackStateChange: setPlaybackState,
    });
    voiceRef.current = controller;

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        controller.pause();
      }
    };
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
      controller.dispose();
      voiceRef.current = null;
    };
  }, []);

  // Persist tutorial progress whenever entering or stepping inside Stages 1–3
  const persistProgress = useCallback(
    (
      nextStage: Exclude<FoxyTutorialStageId, 'select'>,
      nextStepIndex: number,
      nextCompleted: readonly ('stage1' | 'stage2' | 'stage3')[]
    ) => {
      const payload: FoxyTutorialProgress = {
        stage: nextStage,
        stepIndex: nextStepIndex,
        completedStages: Array.from(new Set(nextCompleted)),
        updatedAt: Date.now(),
      };
      setSavedProgress(payload);
      saveFoxyTutorialProgress(payload);
    },
    []
  );

  const markStageCompleted = useCallback(
    (finishedStage: 'stage1' | 'stage2' | 'stage3') => {
      setCompletedStages((prev) => {
        const next = prev.includes(finishedStage) ? prev : [...prev, finishedStage];
        const targetStep =
          finishedStage === 'stage1'
            ? STAGE_1_LESSONS.length - 1
            : finishedStage === 'stage2'
              ? STAGE_2_LESSONS.length - 1
              : 0;
        persistProgress(finishedStage, targetStep, next);
        return next;
      });
    },
    [persistProgress]
  );

  // Reset per-step interactive state when stage or stepIndex changes
  useEffect(() => {
    setS1RoundIndex(0);
    setS1RoundSolved(false);
    setS1LessonCompleted(false);
    setS1Feedback(null);
    setS2Outcome(null);
    setS2WrongFeedback(null);
    setS2WrongQuizId(null);
    setShakenCardId(null);
    setReactionKey((k) => k + 1);

    if (stage === 'select') {
      playVoiceClip('selection_intro');
      return;
    }
    if (stage === 'stage1') {
      const lesson = STAGE_1_LESSONS[stepIndex];
      if (lesson) {
        persistProgress('stage1', stepIndex, completedStages);
        playVoiceClip(lesson.introClipId);
      }
      return;
    }
    if (stage === 'stage2') {
      const lesson = STAGE_2_LESSONS[stepIndex];
      if (lesson) {
        persistProgress('stage2', stepIndex, completedStages);
        playVoiceClip(lesson.introClipId);
      }
      return;
    }
    if (stage === 'stage3') {
      voiceRef.current?.stop();
      activeClipRef.current = '';
      persistProgress('stage3', 0, completedStages);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, stepIndex]);

  // Animated clockwise turn cycle on Stage 2 Lesson 4 (Playing Order)
  useEffect(() => {
    const lesson = stage === 'stage2' ? STAGE_2_LESSONS[stepIndex] : null;
    if (!lesson || lesson.kind !== 'demo_clockwise') return;
    setClockwiseTurnIdx(0);
    const id = window.setInterval(() => {
      setClockwiseTurnIdx((prev) => (prev + 1) % 3);
    }, 1250);
    return () => window.clearInterval(id);
  }, [stage, stepIndex]);

  const updatePrefs = (next: FoxyTutorialPrefs) => {
    setPrefs(next);
    saveFoxyTutorialPrefs(next);
  };

  const handleLanguageChange = (nextLang: FoxyTutorialLanguage) => {
    if (nextLang === prefs.language) return;
    const nextPrefs: FoxyTutorialPrefs = { ...prefs, language: nextLang };
    updatePrefs(nextPrefs);
    setS1Feedback(null);
    setS2WrongFeedback(null);
    setReactionKey((k) => k + 1);
    if (stage === 'stage3') {
      // Stage 3 owns its own contextual narration so language switching never fires duplicate/overlapping clips
      voiceRef.current?.stop();
      return;
    }
    if (activeClipRef.current) {
      void playVoiceClip(activeClipRef.current, {
        language: nextLang,
        muted: nextPrefs.muted,
        forceRetry: true,
      });
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !prefs.muted;
    updatePrefs({ ...prefs, muted: nextMuted });
    if (nextMuted) {
      voiceRef.current?.stop();
    } else if (stage !== 'stage3' && activeClipRef.current) {
      void playVoiceClip(activeClipRef.current, { muted: false, forceRetry: true });
    }
  };

  const handleToggleSubtitles = () => {
    updatePrefs({ ...prefs, subtitlesEnabled: !prefs.subtitlesEnabled });
  };

  const handleTogglePlayPause = () => {
    if (prefs.muted || stage === 'stage3') return;
    if (playbackState === 'playing' || playbackState === 'loading') {
      voiceRef.current?.pause();
    } else if (playbackState === 'paused') {
      void voiceRef.current?.resume();
    } else if (activeClipRef.current) {
      void playVoiceClip(activeClipRef.current, { forceRetry: true });
    }
  };

  const handleExitToHome = useCallback(() => {
    voiceRef.current?.stop();
    recordTutorialPromptChoice('completed');
    onExit();
  }, [onExit]);

  const handleCompletePractice = useCallback(() => {
    markStageCompleted('stage3');
  }, [markStageCompleted]);

  const handleBackToSelection = useCallback(() => {
    voiceRef.current?.stop();
    setStage('select');
  }, []);

  const handleSelectStage = (nextStage: Exclude<FoxyTutorialStageId, 'select'>, startIdx = 0) => {
    setStage(nextStage);
    setStepIndex(startIdx);
  };

  const handleRestartSavedProgress = () => {
    clearFoxyTutorialProgress();
    setSavedProgress(null);
    setCompletedStages([]);
    setStage('stage1');
    setStepIndex(0);
  };

  const handleReplayCurrentLesson = () => {
    setS1RoundIndex(0);
    setS1RoundSolved(false);
    setS1LessonCompleted(false);
    setS1Feedback(null);
    setS2Outcome(null);
    setS2WrongFeedback(null);
    setS2WrongQuizId(null);
    setShakenCardId(null);
    setDealReplayKey((k) => k + 1);
    setClockwiseTurnIdx(0);
    setReactionKey((k) => k + 1);
    if (stage === 'stage1') {
      playVoiceClip(STAGE_1_LESSONS[stepIndex].introClipId, { forceRetry: true });
    } else if (stage === 'stage2') {
      playVoiceClip(STAGE_2_LESSONS[stepIndex].introClipId, { forceRetry: true });
    } else {
      playVoiceClip(activeClipRef.current, { forceRetry: true });
    }
  };

  const triggerCardShake = (cardId: string) => {
    setShakenCardId(cardId);
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = window.setTimeout(() => setShakenCardId(null), 460);
  };

  // Stage 1 exercise interaction (unlimited retries)
  const handleStage1ExerciseTap = (cardId: string) => {
    const lesson = STAGE_1_LESSONS[stepIndex];
    if (!lesson || !lesson.exerciseRounds || s1RoundSolved || s1LessonCompleted) return;
    const evaluation = evaluateStage1Exercise(lesson, s1RoundIndex, cardId);
    setReactionKey((k) => k + 1);

    if (!evaluation.accepted) {
      setS1Feedback({ text: tText(evaluation.feedback, lang), tone: 'wrong' });
      triggerCardShake(cardId);
      if (evaluation.voiceClipId) playVoiceClip(evaluation.voiceClipId);
      return;
    }

    if (!prefs.muted) playTrickSuccessSound(true);
    setS1Feedback({ text: tText(evaluation.feedback, lang), tone: 'correct' });
    setS1RoundSolved(true);
    if (evaluation.voiceClipId) playVoiceClip(evaluation.voiceClipId);

    const isLastRound = s1RoundIndex >= lesson.exerciseRounds.length - 1;
    if (isLastRound) {
      setS1LessonCompleted(true);
      if (stepIndex === STAGE_1_LESSONS.length - 1) {
        markStageCompleted('stage1');
      }
    }
  };

  const handleStage1NextExerciseRound = () => {
    setS1RoundIndex((idx) => idx + 1);
    setS1RoundSolved(false);
    setS1Feedback(null);
    setReactionKey((k) => k + 1);
  };

  // Stage 2 interactive card / quiz / collector-lead handler (unlimited retries)
  const handleStage2Action = (actionId: string) => {
    const lesson = STAGE_2_LESSONS[stepIndex];
    if (!lesson || s2Outcome) return;
    const result = evaluateStage2Action(lesson, actionId);
    setReactionKey((k) => k + 1);

    if (!result.accepted) {
      setS2WrongFeedback(
        result.feedbackSpeech
          ? tText(result.feedbackSpeech, lang)
          : tText(lesson.introSpeech, lang)
      );
      if (lesson.kind === 'play_card') {
        triggerCardShake(actionId);
      } else if (lesson.kind === 'quiz') {
        setS2WrongQuizId(actionId);
      }
      if (result.feedbackVoiceClipId) playVoiceClip(result.feedbackVoiceClipId);
      return;
    }

    if (result.outcome) {
      setS2WrongFeedback(null);
      setS2WrongQuizId(null);
      setS2Outcome(result.outcome);
      if (!prefs.muted) {
        if (result.outcome.sfx === 'success') playTrickSuccessSound(true);
        else if (result.outcome.sfx === 'failed') playTrickFailedSound(true);
        else if (result.outcome.sfx === 'gameover') playGameOverSound(true);
        else playCardSound(true);
      }
      playVoiceClip(result.outcome.voiceClipId);
      if (stepIndex === STAGE_2_LESSONS.length - 1) {
        markStageCompleted('stage2');
      }
    }
  };

  // Stage navigation (Back / Next / Skip)
  const handleBack = () => {
    if (stage === 'stage1') {
      if (stepIndex > 0) setStepIndex((i) => i - 1);
      else setStage('select');
      return;
    }
    if (stage === 'stage2') {
      if (stepIndex > 0) setStepIndex((i) => i - 1);
      else setStage('select');
      return;
    }
    if (stage === 'stage3') {
      setStage('select');
    }
  };

  const handleNext = () => {
    if (stage === 'stage1') {
      if (stepIndex < STAGE_1_LESSONS.length - 1) {
        setStepIndex((i) => i + 1);
      } else {
        markStageCompleted('stage1');
        setStage('stage2');
        setStepIndex(0);
      }
      return;
    }
    if (stage === 'stage2') {
      if (stepIndex < STAGE_2_LESSONS.length - 1) {
        setStepIndex((i) => i + 1);
      } else {
        markStageCompleted('stage2');
        setStage('stage3');
        setStepIndex(0);
      }
    }
  };

  const handleSkipStep = () => {
    if (stage === 'stage1') {
      if (stepIndex < STAGE_1_LESSONS.length - 1) {
        setStepIndex((i) => i + 1);
      } else {
        setStage('stage2');
        setStepIndex(0);
      }
      return;
    }
    if (stage === 'stage2') {
      if (stepIndex < STAGE_2_LESSONS.length - 1) {
        setStepIndex((i) => i + 1);
      } else {
        setStage('stage3');
        setStepIndex(0);
      }
      return;
    }
    handleExitToHome();
  };

  // Separate progress metadata for header
  const stageHeaderProgress = (() => {
    if (stage === 'stage1') {
      return {
        label: tText(TUTORIAL_UI.stage1Short, lang),
        current: stepIndex + 1,
        total: STAGE_1_LESSONS.length,
      };
    }
    if (stage === 'stage2') {
      return {
        label: tText(TUTORIAL_UI.stage2Short, lang),
        current: stepIndex + 1,
        total: STAGE_2_LESSONS.length,
      };
    }
    if (stage === 'stage3') {
      return {
        label: tText(TUTORIAL_UI.stage3Short, lang),
        current: 1,
        total: 1,
      };
    }
    return {
      label: tText(TUTORIAL_UI.selectionTitle, lang),
      current: 0,
      total: 0,
    };
  })();

  // =========================================================================
  // RENDER: SELECTION SCREEN
  // =========================================================================
  const renderSelectionScreen = () => {
    const resumeStageLabel = savedProgress
      ? savedProgress.stage === 'stage1'
        ? `${tText(TUTORIAL_UI.stage1Short, lang)} (${savedProgress.stepIndex + 1}/${STAGE_1_LESSONS.length})`
        : savedProgress.stage === 'stage2'
          ? `${tText(TUTORIAL_UI.stage2Short, lang)} (${savedProgress.stepIndex + 1}/${STAGE_2_LESSONS.length})`
          : tText(TUTORIAL_UI.stage3Short, lang)
      : null;

    return (
      <div
        className="flex-1 flex flex-col justify-center gap-5 max-w-2xl mx-auto w-full py-2"
        data-testid="tutorial-selection-screen"
      >
        <section className="relative z-10">
          <FoxyMascot
            expression="happy"
            gesture="wave"
            speech={tText(TUTORIAL_UI.selectionSpeech, lang)}
            ruleBadge={tText(TUTORIAL_UI.selectionTitle, lang)}
            title={lang === 'te' ? 'ఎక్కడి నుండి మొదలుపెడదాం?' : 'Choose Your Starting Point'}
            nameLabel={tText(TUTORIAL_UI.foxyName, lang)}
            isSpeaking={isSpeaking}
            animated={animationsEnabled}
            reactionKey={reactionKey}
          />
        </section>

        {/* Resume / Restart saved tutorial progress */}
        {savedProgress && resumeStageLabel && (
          <SkeuoPanel
            data-testid="tutorial-resume-card"
            className="relative z-20 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ring-1 ring-[#C59B43]/50"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#8E5810] dark:text-[#FCD34D]">
                {tText(TUTORIAL_UI.resumeLabel, lang)}
              </div>
              <div className="text-sm font-bold text-[#282119] dark:text-[#F4F6FA] truncate">{resumeStageLabel}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="tutorial-resume-button"
                onClick={() => handleSelectStage(savedProgress.stage, savedProgress.stepIndex)}
                className="min-h-[42px] px-4 rounded-xl skeuo-btn-emerald text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{lang === 'te' ? 'కొనసాగించు' : 'Resume'}</span>
              </button>
              <button
                type="button"
                data-testid="tutorial-restart-progress"
                onClick={handleRestartSavedProgress}
                className="min-h-[42px] px-3.5 rounded-xl skeuo-btn-ivory text-[#282119] dark:text-[#F1F5F9] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#5E5244] dark:text-[#CBD5E1]" aria-hidden="true" />
                <span>{tText(TUTORIAL_UI.restartLabel, lang)}</span>
              </button>
            </div>
          </SkeuoPanel>
        )}

        {/* Three Main Path Choices */}
        <SkeuoPanel screws className="relative z-20 p-4 sm:p-5 space-y-3">
          <button
            type="button"
            data-testid="select-stage-new"
            onClick={() => handleSelectStage('stage1', 0)}
            className="w-full min-h-[78px] rounded-2xl skeuo-btn-ivory text-[#282119] dark:text-[#F4F6FA] px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer touch-manipulation"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-full skeuo-btn-brass text-[#3A2706] flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display text-base sm:text-lg font-bold text-[#282119] dark:text-[#F4F6FA]">
                    {tText(TUTORIAL_UI.optNewTitle, lang)}
                  </span>
                  {completedStages.includes('stage1') && (
                    <span className="text-xs font-bold text-[#1A633A] dark:text-[#6EE7B7]">
                      · {tText(TUTORIAL_UI.completedBadge, lang)}
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-[#5C4E41] dark:text-[#A3AEBF] leading-snug mt-0.5">
                  {tText(TUTORIAL_UI.optNewDesc, lang)}
                </p>
                <div className="text-[11px] font-bold text-[#1B4930] dark:text-[#6EE7B7] mt-1 tabular-nums">
                  {tText(TUTORIAL_UI.stage1Short, lang)} (7) → {tText(TUTORIAL_UI.stage2Short, lang)} (13)
                </div>
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-[#9C6C16] dark:text-[#F59E0B] shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="select-stage-rules"
            onClick={() => handleSelectStage('stage2', 0)}
            className="w-full min-h-[78px] rounded-2xl skeuo-btn-ivory text-[#282119] dark:text-[#F4F6FA] px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer touch-manipulation"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-full skeuo-btn-silver text-[#1B4930] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display text-base sm:text-lg font-bold text-[#282119] dark:text-[#F4F6FA]">
                    {tText(TUTORIAL_UI.optKnowCardsTitle, lang)}
                  </span>
                  {completedStages.includes('stage2') && (
                    <span className="text-xs font-bold text-[#1A633A] dark:text-[#6EE7B7]">
                      · {tText(TUTORIAL_UI.completedBadge, lang)}
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-[#5C4E41] dark:text-[#A3AEBF] leading-snug mt-0.5">
                  {tText(TUTORIAL_UI.optKnowCardsDesc, lang)}
                </p>
                <div className="text-[11px] font-bold text-[#1B4930] dark:text-[#6EE7B7] mt-1 tabular-nums">
                  {tText(TUTORIAL_UI.stage2Short, lang)} (13)
                </div>
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-[#1B4930] dark:text-[#6EE7B7] shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="select-stage-practice"
            onClick={() => handleSelectStage('stage3', 0)}
            className="w-full min-h-[78px] rounded-2xl skeuo-btn-emerald px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer touch-manipulation"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-full skeuo-btn-brass text-[#3A2706] flex items-center justify-center shrink-0">
                <Gamepad2 className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display text-base sm:text-lg font-bold text-[#FAF6EE]">
                    {tText(TUTORIAL_UI.optPracticeTitle, lang)}
                  </span>
                  {completedStages.includes('stage3') && (
                    <span className="text-xs font-bold text-[#9EF0BE]">
                      · {tText(TUTORIAL_UI.completedBadge, lang)}
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-[#D6E8DC] leading-snug mt-0.5">
                  {tText(TUTORIAL_UI.optPracticeDesc, lang)}
                </p>
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-[#F4D27A] shrink-0" aria-hidden="true" />
          </button>
        </SkeuoPanel>

        {/* Exit to Home */}
        <div className="relative z-20 flex justify-center pt-1">
          <button
            type="button"
            data-testid="select-exit-home"
            onClick={handleExitToHome}
            className="min-h-[44px] px-5 rounded-full skeuo-btn-ivory text-sm font-bold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-2 cursor-pointer touch-manipulation"
          >
            <Home className="w-4 h-4 text-[#5E5244] dark:text-[#CBD5E1]" aria-hidden="true" />
            <span>{tText(TUTORIAL_UI.exitHome, lang)}</span>
          </button>
        </div>
      </div>
    );
  };

  // =========================================================================
  // RENDER: STAGE 1 — KNOW YOUR CARDS (7 SINGLE-CONCEPT LESSONS)
  // =========================================================================
  const renderStage1 = () => {
    const lesson = STAGE_1_LESSONS[stepIndex];
    const isExercise = Boolean(lesson.exerciseRounds && lesson.exerciseRounds.length > 0);
    const activeRound = lesson.exerciseRounds?.[s1RoundIndex];
    const activeSpeech = s1Feedback
      ? s1Feedback.text
      : activeRound
        ? `${tText(lesson.instruction, lang)} ${tText(activeRound.prompt, lang)}`
        : tText(lesson.instruction, lang);
    const activeTone: 'neutral' | 'correct' | 'wrong' = s1Feedback
      ? s1Feedback.tone
      : 'neutral';
    const activeExpression: FoxyExpression =
      s1Feedback?.tone === 'correct'
        ? 'laughing'
        : s1Feedback?.tone === 'wrong'
          ? 'encouraging'
          : lesson.expression;
    const activeGesture: FoxyGesture =
      s1Feedback?.tone === 'correct'
        ? 'cheer'
        : s1Feedback?.tone === 'wrong'
          ? 'tilt'
          : lesson.gesture;

    const canAdvanceNext = !isExercise || s1LessonCompleted;
    const isLastStage1Lesson = stepIndex === STAGE_1_LESSONS.length - 1;

    return (
      <div
        className="flex-1 flex flex-col justify-between gap-4"
        data-testid={`stage1-lesson-${lesson.id}`}
      >
        {/* Visual Demonstration / Exercise Canvas */}
        <section
          aria-label={tText(lesson.title, lang)}
          className="relative z-20 rounded-[26px] skeuo-table-well px-4 py-5 sm:px-6 sm:py-6 flex flex-col items-center justify-center min-h-[250px] gap-4 text-[#FAF6EE]"
        >
          {/* Lesson 1: Welcome Fan */}
          {lesson.visualType === 'welcome_fan' && (
            <div className="flex items-end justify-center -space-x-2 sm:space-x-3 py-3">
              {WELCOME_FAN_CARDS.map((card, i) => {
                const rotates = [-10, -3, 3, 10];
                return (
                  <motion.div
                    key={card.id}
                    initial={animationsEnabled ? { opacity: 0, y: 20, rotate: 0 } : false}
                    animate={{ opacity: 1, y: 0, rotate: rotates[i] }}
                    transition={{ duration: 0.45, delay: i * 0.08 }}
                  >
                    <PlayingCard card={card} size="lg" highlighted={card.id === 'spades-14'} />
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Lesson 2: 52-Card Deck, No Jokers */}
          {lesson.visualType === 'deck_52' && (
            <div className="w-full max-w-lg space-y-4">
              <div className="grid grid-cols-4 gap-2 sm:gap-3">
                {SUIT_ORDER.map((suit, idx) => {
                  const info = SUIT_LABELS[suit];
                  return (
                    <motion.div
                      key={suit}
                      initial={animationsEnabled ? { opacity: 0, y: 12 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, delay: idx * 0.08 }}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <PlayingCard card={makeCard(suit, 14)} size="sm" />
                      <span className="text-xs font-bold text-[#FAF5ED] tabular-nums">
                        13 {tText(TUTORIAL_UI.cardsUnit, lang)}
                      </span>
                      <span className="text-[11px] text-[#CBE2D0]">
                        {lang === 'te' ? info.te : info.en}
                      </span>
                    </motion.div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-4 pt-2 border-t border-white/10 text-xs sm:text-sm font-bold">
                <span className="text-[#F5C954] tabular-nums">
                  13 × 4 = 52 {tText(TUTORIAL_UI.cardsUnit, lang)}
                </span>
                <span aria-hidden="true" className="text-white/30">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#FCA5A5]">
                  <Ban className="w-4 h-4" aria-hidden="true" />
                  {tText(TUTORIAL_UI.noJokers, lang)}
                </span>
              </div>
            </div>
          )}

          {/* Lesson 3: Four Suits */}
          {lesson.visualType === 'four_suits' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 w-full max-w-2xl">
              {SUIT_ORDER.map((suit) => {
                const info = SUIT_LABELS[suit];
                const active = selectedSuitDemo === suit;
                return (
                  <button
                    key={suit}
                    type="button"
                    onClick={() => setSelectedSuitDemo(suit)}
                    className={`rounded-2xl p-3 border flex flex-col items-center gap-2 transition-colors cursor-pointer touch-manipulation ${
                      active
                        ? 'bg-[#174C2E] border-[#F5C954]'
                        : 'bg-[#092314]/80 border-white/12 hover:border-white/30'
                    }`}
                  >
                    <PlayingCard card={makeCard(suit, 14)} size="sm" highlighted={active} />
                    <div className="text-center">
                      <div className="text-sm font-bold text-[#FAF5ED]">
                        <span className={info.isRed ? 'text-[#FCA5A5]' : 'text-white'}>
                          {info.symbol}
                        </span>{' '}
                        {lang === 'te' ? info.te : info.en}
                      </div>
                      <div className="text-[11px] text-[#CBE2D0] tabular-nums">
                        13 {tText(TUTORIAL_UI.cardsUnit, lang)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Lesson 4: Card Names (J, Q, K, A) */}
          {lesson.visualType === 'court_names' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 w-full max-w-2xl">
              {COURT_CARDS.map((item, idx) => (
                <motion.div
                  key={item.letter}
                  initial={animationsEnabled ? { opacity: 0, y: 12 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: idx * 0.08 }}
                  className="flex flex-col items-center gap-2"
                >
                  <PlayingCard card={item.card} size="md" highlighted={item.letter === 'A'} />
                  <div className="text-center">
                    <span className="font-mono text-sm font-black text-[#F5C954]">
                      {item.letter}
                    </span>
                    <span className="mx-1 text-white/40">=</span>
                    <span className="text-sm font-bold text-[#FAF5ED]">
                      {lang === 'te' ? item.te : item.en}
                    </span>
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          {/* Lesson 5: Complete Ascending Sequence 2..A with Real PlayingCard Graphics */}
          {lesson.visualType === 'ascending_sequence' && (
            <div className="w-full space-y-3" data-testid="ascending-sequence-visual">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                <span className="text-[#CBE2D0]">
                  ← {tText(TUTORIAL_UI.smallest, lang)} (2)
                </span>
                <div className="flex items-center gap-1 bg-[#082112] p-1 rounded-xl border border-white/15">
                  {SUIT_ORDER.map((suit) => {
                    const info = SUIT_LABELS[suit];
                    const active = selectedSuitDemo === suit;
                    return (
                      <button
                        key={suit}
                        type="button"
                        data-testid={`strength-suit-${suit}`}
                        onClick={() => setSelectedSuitDemo(suit)}
                        className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer touch-manipulation ${
                          active
                            ? 'bg-[#F5C954] text-[#1D1508]'
                            : 'text-[#FAF5ED] hover:bg-white/10'
                        }`}
                      >
                        {info.symbol} {lang === 'te' ? info.te : info.en}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[#F5C954]">
                  {tText(TUTORIAL_UI.biggest, lang)} (A) →
                </span>
              </div>

              {/* All 13 real playing cards in ascending order: 2, 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A */}
              <div className="flex flex-wrap items-end justify-center gap-1.5 sm:gap-2 py-2">
                {ALL_ASCENDING_RANKS.map((rank) => {
                  const card = makeCard(selectedSuitDemo, rank);
                  const isEdge = rank === 2 || rank === 14;
                  return (
                    <div
                      key={card.id}
                      data-testid={`sequence-card-${rank}`}
                      className="flex flex-col items-center gap-1"
                    >
                      <PlayingCard card={card} size="xs" highlighted={rank === 14} />
                      {isEdge && (
                        <span className="text-[10px] font-bold text-[#F5C954]">
                          {rank === 2
                            ? tText(TUTORIAL_UI.smallest, lang)
                            : tText(TUTORIAL_UI.biggest, lang)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="text-xs text-[#D1E6D6] text-center max-w-xl mx-auto leading-relaxed">
                {tText(TUTORIAL_UI.noStrongerSuitNote, lang)}
              </p>
            </div>
          )}

          {/* Lessons 6 & 7: Interactive Suit & Card Strength Exercises */}
          {isExercise && activeRound && (
            <div className="w-full max-w-xl flex flex-col items-center gap-4">
              <div className="text-center space-y-1">
                <div className="text-xs font-semibold text-[#F5C954] tabular-nums">
                  {tText(TUTORIAL_UI.roundIndicator, lang)} {s1RoundIndex + 1} /{' '}
                  {lesson.exerciseRounds?.length}
                </div>
                <div className="text-base sm:text-lg font-display font-bold text-[#FAF5ED]">
                  {tText(activeRound.prompt, lang)}
                </div>
              </div>

              <div className="flex items-end justify-center gap-3 sm:gap-5 flex-wrap pt-2">
                {activeRound.cards.map((card) => {
                  const isShaken = shakenCardId === card.id;
                  const isWinner = s1RoundSolved && card.id === activeRound.correctCardId;
                  return (
                    <motion.div
                      key={card.id}
                      data-testid={`s1-exercise-card-${card.id}`}
                      animate={
                        isShaken && animationsEnabled
                          ? { x: [0, -7, 7, -5, 5, 0] }
                          : { x: 0 }
                      }
                      transition={{ duration: 0.36 }}
                    >
                      <PlayingCard
                        card={card}
                        size="lg"
                        playable={!s1RoundSolved}
                        highlighted={isWinner}
                        dimmed={s1RoundSolved && !isWinner}
                        onClick={
                          !s1RoundSolved ? () => handleStage1ExerciseTap(card.id) : undefined
                        }
                        className="touch-manipulation"
                      />
                    </motion.div>
                  );
                })}
              </div>

              {s1RoundSolved && !s1LessonCompleted && (
                <button
                  type="button"
                  data-testid="s1-next-exercise-round"
                  onClick={handleStage1NextExerciseRound}
                  className="min-h-[44px] px-5 rounded-full skeuo-btn-brass text-[#3A2706] text-sm font-bold inline-flex items-center gap-2 cursor-pointer touch-manipulation"
                >
                  <span>{lang === 'te' ? 'తర్వాతి ప్రశ్న' : 'Next Question'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </section>

        {/* Foxy Mascot + Speech Bubble + Subtitles */}
        <section className="relative z-10 space-y-2.5">
          <FoxyMascot
            expression={activeExpression}
            gesture={activeGesture}
            speech={activeSpeech}
            ruleBadge={`${tText(TUTORIAL_UI.stage1Short, lang)} · ${lesson.lessonNumber}/${STAGE_1_LESSONS.length}`}
            title={tText(lesson.title, lang)}
            nameLabel={tText(TUTORIAL_UI.foxyName, lang)}
            tone={activeTone}
            isSpeaking={isSpeaking}
            animated={animationsEnabled}
            reactionKey={reactionKey}
          />

          {prefs.subtitlesEnabled && (
            <div
              role="status"
              aria-live="polite"
              data-testid="tutorial-subtitle-bar"
              className="pointer-events-none rounded-xl skeuo-recessed px-3.5 py-2 text-xs sm:text-sm text-[#282119] dark:text-[#E2E8F0] leading-snug text-center"
            >
              <span className="font-bold text-[#1B4930] dark:text-[#6EE7B7] mr-1.5">
                {tText(TUTORIAL_UI.foxyName, lang)}:
              </span>
              <span>{activeSpeech}</span>
            </div>
          )}
        </section>

        {/* Bottom Navigation Bar (Back / Next) */}
        <nav
          aria-label="Lesson navigation"
          className="relative z-20 flex items-center justify-between gap-3 pt-1"
        >
          <button
            type="button"
            data-testid="tutorial-back-button"
            onClick={handleBack}
            className="min-h-[46px] px-4 rounded-full skeuo-btn-ivory text-sm font-bold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{tText(TUTORIAL_UI.back, lang)}</span>
          </button>

          <button
            type="button"
            data-testid="tutorial-next-button"
            disabled={!canAdvanceNext}
            onClick={handleNext}
            className={`min-h-[46px] px-5 rounded-full text-sm sm:text-base font-bold inline-flex items-center gap-2 transition-all touch-manipulation ${
              canAdvanceNext
                ? 'skeuo-btn-emerald cursor-pointer'
                : 'skeuo-recessed text-[#8A7D6E] dark:text-[#64748B] cursor-not-allowed'
            }`}
          >
            <span>
              {isLastStage1Lesson
                ? tText(TUTORIAL_UI.startStage2Cta, lang)
                : tText(TUTORIAL_UI.next, lang)}
            </span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </nav>
      </div>
    );
  };

  // =========================================================================
  // RENDER: STAGE 2 — LEARN LAST DONKEY (13 SINGLE-CONCEPT LESSONS)
  // =========================================================================
  const renderStage2 = () => {
    const lesson = STAGE_2_LESSONS[stepIndex];
    const activeSeats = (s2Outcome ? s2Outcome.seatsAfter : lesson.seats).map((seat) =>
      seat.id === 'you' ? { ...seat, avatarId: resolvedPlayerAvatarId } : seat
    );
    const opponents = activeSeats.filter((s) => s.id !== 'you');
    const youSeat = activeSeats.find((s) => s.id === 'you');
    const activeCenterPlays = s2Outcome ? s2Outcome.centerPlaysAfter : lesson.centerPlays;
    const activeHand = s2Outcome ? s2Outcome.playerHandAfter : lesson.playerHand;

    const needsInteraction =
      lesson.kind === 'play_card' ||
      lesson.kind === 'quiz' ||
      lesson.kind === 'demo_collector_leads';
    const canAdvanceNext = !needsInteraction || Boolean(s2Outcome);
    const isLastStage2Lesson = stepIndex === STAGE_2_LESSONS.length - 1;

    const activeSpeech = s2Outcome
      ? tText(s2Outcome.speech, lang)
      : s2WrongFeedback ?? tText(lesson.introSpeech, lang);
    const activeTone: 'neutral' | 'correct' | 'wrong' = s2Outcome
      ? 'correct'
      : s2WrongFeedback
        ? 'wrong'
        : 'neutral';
    const activeExpression: FoxyExpression = s2Outcome
      ? s2Outcome.expression
      : s2WrongFeedback
        ? 'encouraging'
        : lesson.introExpression;
    const activeGesture: FoxyGesture = s2Outcome
      ? s2Outcome.gesture
      : s2WrongFeedback
        ? 'tilt'
        : lesson.introGesture;

    const clockwiseSeats = [
      { id: 'you', name: lang === 'te' ? 'మీరు' : 'You', avatarId: resolvedPlayerAvatarId },
      { id: 'chotu', name: lang === 'te' ? 'చోటు' : 'Chotu', avatarId: 'chotu-chaiwala' },
      { id: 'surili', name: lang === 'te' ? 'సురిలీ' : 'Surili', avatarId: 'surili' },
    ];

    return (
      <div
        className="flex-1 flex flex-col justify-between gap-3 sm:gap-4"
        data-testid={`stage2-lesson-${lesson.id}`}
      >
        {/* Opponents Row */}
        <section
          aria-label="Tutorial table opponents"
          className="grid grid-cols-2 gap-2.5 sm:gap-4 max-w-xl mx-auto w-full"
        >
          {opponents.map((opp) => (
            <div
              key={opp.id}
              className={`rounded-2xl px-3 py-2.5 flex items-center gap-2.5 transition-all ${
                opp.isDonkey
                  ? 'bg-[#FCEBE8] border-2 border-[#D46B5C]'
                  : opp.isSafe
                    ? 'bg-[#EAF5EE] border-2 border-[#7EC197]'
                    : opp.isActiveTurn
                      ? 'skeuo-panel ring-2 ring-[#C59B43]'
                      : 'skeuo-card-inset'
              }`}
            >
              <PlayerAvatar
                name={tText(opp.name, lang)}
                type="bot"
                avatarColor="#1F5C3B"
                avatarId={opp.avatarId}
                size="sm"
                expression={opp.isDonkey ? 'donkey' : opp.isSafe ? 'happy' : 'normal'}
                activeTurn={Boolean(opp.isActiveTurn)}
                penaltyDelta={opp.penaltyDelta ?? null}
                animated={animationsEnabled}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-bold text-[#282119] truncate">
                  {tText(opp.name, lang)}
                </div>
                <div className="text-[11px] text-[#635648] tabular-nums flex flex-wrap items-center gap-1">
                  <span className="font-mono font-bold text-[#282119]">
                    {opp.cardCount}{' '}
                    {opp.cardCount === 1
                      ? tText(TUTORIAL_UI.cardUnit, lang)
                      : tText(TUTORIAL_UI.cardsUnit, lang)}
                  </span>
                  {opp.statusLabel && (
                    <span className="font-bold text-[#9C6C16]">
                      · {tText(opp.statusLabel, lang)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Center Visual / Demonstration Felt Zone */}
        <section
          aria-label="Rule demonstration area"
          className="relative rounded-[26px] skeuo-table-well px-4 py-4 sm:py-5 min-h-[164px] flex flex-col items-center justify-center gap-3 text-[#FAF6EE]"
        >
          {/* Lesson 1: Objective visual */}
          {lesson.kind === 'demo_objective' && (
            <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">
              {activeSeats.map((seat) => (
                <motion.div
                  key={seat.id}
                  initial={animationsEnabled ? { opacity: 0, y: 8 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  className={`rounded-2xl px-4 py-3 border flex flex-col items-center gap-1.5 min-w-[104px] ${
                    seat.isDonkey
                      ? 'bg-[#451A03]/85 border-[#F5C954]'
                      : 'bg-[#0F3D24]/85 border-[#6EE7B7]/60'
                  }`}
                >
                  <PlayerAvatar
                    name={tText(seat.name, lang)}
                    type={seat.id === 'you' ? 'human' : 'bot'}
                    avatarColor="#D98E1F"
                    avatarId={seat.avatarId}
                    size="sm"
                    expression={seat.isDonkey ? 'donkey' : 'happy'}
                    animated={animationsEnabled}
                  />
                  <div className="text-xs font-bold text-[#FAF5ED]">{tText(seat.name, lang)}</div>
                  <div className="text-[11px] font-bold tabular-nums text-[#F5C954]">
                    {seat.cardCount} {tText(TUTORIAL_UI.cardsUnit, lang)} ·{' '}
                    {seat.statusLabel ? tText(seat.statusLabel, lang) : ''}
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          {/* Lesson 2: 52-card Distribution Demo */}
          {lesson.kind === 'demo_distribution' && (
            <div className="w-full max-w-lg flex flex-col items-center gap-3">
              <div className="flex items-center justify-center gap-4 sm:gap-6 flex-wrap">
                {activeSeats.map((seat, idx) => (
                  <motion.div
                    key={`${seat.id}-${dealReplayKey}`}
                    initial={animationsEnabled ? { opacity: 0, scale: 0.85, y: -12 } : false}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ duration: 0.45, delay: idx * 0.16 }}
                    className="rounded-2xl bg-[#103923] border border-[#F5C954]/40 px-4 py-3 text-center min-w-[104px]"
                  >
                    <div className="text-xs font-bold text-[#D7E9DC]">
                      {tText(seat.name, lang)}
                    </div>
                    <div className="font-mono text-2xl font-black text-[#F5C954] tabular-nums mt-0.5">
                      {seat.cardCount}
                    </div>
                    <div className="text-[11px] text-[#B8D5C0]">
                      {tText(TUTORIAL_UI.cardsUnit, lang)}
                    </div>
                  </motion.div>
                ))}
              </div>
              <div className="flex items-center gap-3 text-xs text-[#D7E9DC]">
                <span className="font-mono font-bold text-[#6EE7B7] tabular-nums">
                  18 + 17 + 17 = 52
                </span>
                <button
                  type="button"
                  onClick={() => setDealReplayKey((k) => k + 1)}
                  className="relative z-20 underline font-semibold text-[#F5C954] cursor-pointer touch-manipulation"
                >
                  {tText(TUTORIAL_UI.replayDeal, lang)}
                </button>
              </div>
            </div>
          )}

          {/* Lesson 4: Animated Clockwise Playing Order with Directional Arrows */}
          {lesson.kind === 'demo_clockwise' && (
            <div className="w-full max-w-md flex flex-col items-center gap-3 py-1">
              <div className="flex items-center justify-center gap-2 sm:gap-4 w-full">
                {clockwiseSeats.map((seat, idx) => {
                  const isActive = clockwiseTurnIdx === idx;
                  return (
                    <React.Fragment key={seat.id}>
                      <motion.div
                        animate={
                          animationsEnabled && isActive ? { scale: 1.07 } : { scale: 1 }
                        }
                        transition={{ duration: 0.3 }}
                        className={`rounded-2xl px-3 py-2.5 border flex flex-col items-center gap-1 min-w-[82px] ${
                          isActive
                            ? 'bg-[#174C2E] border-[#F5C954] shadow-[0_0_18px_rgba(245,201,84,0.3)]'
                            : 'bg-[#092415] border-white/12 opacity-75'
                        }`}
                      >
                        <PlayerAvatar
                          name={seat.name}
                          type={seat.id === 'you' ? 'human' : 'bot'}
                          avatarColor="#D98E1F"
                          avatarId={seat.avatarId}
                          size="xs"
                          activeTurn={isActive}
                          animated={animationsEnabled}
                        />
                        <span className="text-xs font-bold text-[#FAF5ED]">{seat.name}</span>
                        <span className="text-[10px] font-bold text-[#F5C954]">
                          {isActive
                            ? lang === 'te'
                              ? 'వంతు'
                              : 'Turn'
                            : `#${idx + 1}`}
                        </span>
                      </motion.div>
                      {idx < clockwiseSeats.length - 1 && (
                        <motion.span
                          animate={
                            animationsEnabled && clockwiseTurnIdx === idx
                              ? { x: [0, 5, 0], opacity: 1 }
                              : { x: 0, opacity: 0.45 }
                          }
                          transition={{ duration: 0.6 }}
                          className="text-[#6EE7B7] font-black text-lg shrink-0"
                          aria-hidden="true"
                        >
                          →
                        </motion.span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
              <div className="text-xs font-semibold text-[#6EE7B7]">
                ↻ {lang === 'te' ? 'గడియారం దిశలో (Clockwise)' : 'Clockwise order around the table'}
              </div>
            </div>
          )}

          {/* Lesson 10: Collector Starts Next Demo */}
          {lesson.kind === 'demo_collector_leads' && !s2Outcome && (
            <div className="relative z-20 flex flex-col items-center gap-3 py-2">
              <p className="text-xs sm:text-sm text-[#D7E9DC] text-center">
                {lang === 'te'
                  ? 'చోటు 3 కార్డ్స్ తీసుకున్నాడు కాబట్టి, తర్వాతి రౌండ్ చోటుతో మొదలవుతుంది.'
                  : 'Chotu collected the 3 cards, so Chotu plays the first card of the new round.'}
              </p>
              <button
                type="button"
                data-testid="s2-watch-collector-lead"
                onClick={() => handleStage2Action('chotu-leads')}
                className="min-h-[46px] px-5 rounded-2xl bg-[#F5C954] hover:bg-[#F7D473] text-[#1D1508] text-sm font-bold shadow-md inline-flex items-center gap-2 cursor-pointer touch-manipulation"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>{tText(TUTORIAL_UI.watchChotuLead, lang)}</span>
              </button>
            </div>
          )}

          {/* Standard Card Table Trick Display (Lessons 3, 5, 6, 7, 8, 9, 10-after, 11, 12, 13) */}
          {lesson.kind !== 'demo_objective' &&
            lesson.kind !== 'demo_distribution' &&
            lesson.kind !== 'demo_clockwise' &&
            (lesson.kind !== 'demo_collector_leads' || Boolean(s2Outcome)) && (
              <>
                {lesson.ledSuit && (
                  <div className="text-xs font-bold text-[#F5EBD8] flex items-center gap-1.5">
                    <span className="text-[#CBE2D0]">
                      {tText(TUTORIAL_UI.ledSuitLabel, lang)}
                    </span>
                    <span
                      className={SUIT_LABELS[lesson.ledSuit].isRed ? 'text-[#FCA5A5]' : 'text-white'}
                    >
                      {SUIT_LABELS[lesson.ledSuit].symbol}{' '}
                      {lang === 'te'
                        ? SUIT_LABELS[lesson.ledSuit].te
                        : SUIT_LABELS[lesson.ledSuit].en}
                    </span>
                  </div>
                )}

                {activeCenterPlays.length > 0 ? (
                  <div className="flex items-end justify-center gap-3 sm:gap-5 flex-wrap">
                    {activeCenterPlays.map((play) => (
                      <motion.div
                        key={`${lesson.id}-${play.seatId}-${play.card.id}`}
                        initial={animationsEnabled ? { opacity: 0, y: 16, scale: 0.9 } : false}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
                        className="flex flex-col items-center gap-1"
                      >
                        <div className="relative">
                          <PlayingCard
                            card={play.card}
                            size="md"
                            highlighted={Boolean(play.isHighestLed)}
                          />
                          {play.isCut && (
                            <span className="pointer-events-none absolute -top-2 -right-2 px-1.5 py-0.5 rounded-md bg-[#DC2626] border border-[#FECACA] text-[10px] font-black text-white shadow-sm">
                              {lang === 'te' ? 'కట్!' : 'CUT!'}
                            </span>
                          )}
                          {play.isHighestLed && !play.isCut && (
                            <span className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-[#F5C954] text-[10px] font-black text-[#1D1508] shadow-sm whitespace-nowrap">
                              {lang === 'te' ? 'పెద్దది' : 'Highest'}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-[#D6E8DA]">
                          {tText(play.playerName, lang)}
                        </span>
                      </motion.div>
                    ))}
                  </div>
                ) : s2Outcome?.cardsVanished ? (
                  <motion.div
                    initial={animationsEnabled ? { opacity: 0, scale: 0.9 } : false}
                    animate={{ opacity: 1, scale: 1 }}
                    className="py-3 text-center text-sm font-bold text-[#6EE7B7]"
                  >
                    ✨{' '}
                    {lang === 'te'
                      ? 'కార్డ్స్ అన్నీ ఆట నుండి శాశ్వతంగా వెళ్ళిపోయాయి!'
                      : 'All played cards vanished permanently!'}
                  </motion.div>
                ) : (
                  <p className="text-xs sm:text-sm text-[#B8D5C0] font-medium text-center">
                    {lang === 'te'
                      ? 'టేబుల్ ఖాళీగా ఉంది — మొదటి కార్డ్ వేయండి!'
                      : 'Table is clear — waiting for the starting card!'}
                  </p>
                )}
              </>
            )}

          {/* Outcome Banner */}
          <AnimatePresence>
            {s2Outcome && (
              <motion.div
                initial={animationsEnabled ? { opacity: 0, y: 6, scale: 0.95 } : false}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                data-testid="tutorial-outcome-banner"
                className={`mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-bold shadow-md ${BANNER_TONE_CLASSES[s2Outcome.bannerTone]}`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tText(s2Outcome.bannerTitle, lang)}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Foxy Mascot + Subtitles + Quiz Choices */}
        <section className="relative z-10 space-y-2.5">
          <FoxyMascot
            expression={activeExpression}
            gesture={activeGesture}
            speech={activeSpeech}
            ruleBadge={`${tText(TUTORIAL_UI.stage2Short, lang)} · ${lesson.lessonNumber}/${STAGE_2_LESSONS.length}`}
            title={tText(lesson.title, lang)}
            nameLabel={tText(TUTORIAL_UI.foxyName, lang)}
            tone={activeTone}
            isSpeaking={isSpeaking}
            animated={animationsEnabled}
            reactionKey={reactionKey}
          />

          {prefs.subtitlesEnabled && (
            <div
              role="status"
              aria-live="polite"
              data-testid="tutorial-subtitle-bar"
              className="pointer-events-none rounded-xl skeuo-recessed px-3.5 py-2 text-xs sm:text-sm text-[#282119] leading-snug text-center"
            >
              <span className="font-bold text-[#1B4930] mr-1.5">
                {tText(TUTORIAL_UI.foxyName, lang)}:
              </span>
              <span>{activeSpeech}</span>
            </div>
          )}

          {/* Quiz Choices (Lesson 9: Collecting Cards) */}
          {lesson.kind === 'quiz' && lesson.quizOptions && !s2Outcome && (
            <div
              className="relative z-20 grid grid-cols-1 sm:grid-cols-3 gap-2"
              role="group"
              aria-label="Choose who collects the cards"
            >
              {lesson.quizOptions.map((opt) => {
                const wasWrong = s2WrongQuizId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`tutorial-quiz-${opt.id}`}
                    onClick={() => handleStage2Action(opt.id)}
                    className={`min-h-[54px] px-3.5 py-2.5 rounded-2xl text-left transition-all cursor-pointer touch-manipulation ${
                      wasWrong
                        ? 'skeuo-btn-danger text-white'
                        : 'skeuo-btn-ivory text-[#282119]'
                    }`}
                  >
                    <div className="text-xs sm:text-sm font-bold leading-snug">
                      {tText(opt.label, lang)}
                    </div>
                    <div
                      className={`text-[11px] leading-snug mt-0.5 ${
                        wasWrong ? 'text-[#FECACA]' : 'text-[#635648]'
                      }`}
                    >
                      {tText(opt.sublabel, lang)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Bottom Player Hand Tray (shown when the lesson involves your hand) */}
        {(lesson.playerHand.length > 0 || (s2Outcome && lesson.kind === 'play_card')) && (
          <section
            aria-label="Your tutorial hand"
            className={`relative z-20 rounded-[24px] px-3.5 py-3 sm:px-5 sm:py-4 ${
              lesson.kind === 'play_card' && !s2Outcome
                ? 'skeuo-panel turn-area-active'
                : 'skeuo-panel'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                {youSeat && (
                  <PlayerAvatar
                    name={tText(youSeat.name, lang)}
                    type="human"
                    avatarColor="#1F5C3B"
                    avatarId={youSeat.avatarId}
                    size="xs"
                    expression={youSeat.isSafe ? 'happy' : 'normal'}
                    penaltyDelta={youSeat.penaltyDelta ?? null}
                    activeTurn={Boolean(youSeat.isActiveTurn && !s2Outcome)}
                    animated={animationsEnabled}
                  />
                )}
                <span className="text-xs sm:text-sm font-bold text-[#282119] tabular-nums">
                  {tText(TUTORIAL_UI.yourHandLabel, lang)} ({activeHand.length})
                </span>
              </div>

              {lesson.kind === 'play_card' && !s2Outcome && (
                <span className="text-[11px] font-bold text-[#1B4930] shrink-0">
                  {tText(TUTORIAL_UI.tapGlowingCard, lang)}
                </span>
              )}
            </div>

            {activeHand.length > 0 ? (
              <div className="flex items-end justify-center gap-2 sm:gap-3 flex-wrap pt-4 pb-1">
                {activeHand.map((card) => {
                  const isInteractive = lesson.kind === 'play_card' && !s2Outcome;
                  const isHighlighted =
                    isInteractive &&
                    (Boolean(lesson.acceptAnyCard) ||
                      Boolean(lesson.highlightedCardIds?.includes(card.id)) ||
                      Boolean(lesson.acceptedCardIds?.includes(card.id)));
                  const isStarSuggested =
                    isInteractive && Boolean(lesson.highlightedCardIds?.includes(card.id));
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
                          className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-[#1F613E] text-white text-[9px] font-black shadow-xs whitespace-nowrap"
                        >
                          {tText(TUTORIAL_UI.tapHint, lang)}
                        </span>
                      )}
                      <PlayingCard
                        card={card}
                        size="md"
                        playable={isInteractive}
                        highlighted={isHighlighted}
                        dimmed={isInteractive && !isHighlighted}
                        onClick={isInteractive ? () => handleStage2Action(card.id) : undefined}
                        className="touch-manipulation"
                      />
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              <div className="py-3 text-center text-xs sm:text-sm font-bold text-[#1B4930]">
                {tText(TUTORIAL_UI.emptyHandSafe, lang)}
              </div>
            )}
          </section>
        )}

        {/* Bottom Navigation Bar (Back / Next) */}
        <nav
          aria-label="Lesson navigation"
          className="relative z-20 flex items-center justify-between gap-3 pt-1"
        >
          <button
            type="button"
            data-testid="tutorial-back-button"
            onClick={handleBack}
            className="min-h-[46px] px-4 rounded-full skeuo-btn-ivory text-sm font-bold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{tText(TUTORIAL_UI.back, lang)}</span>
          </button>

          <button
            type="button"
            data-testid="tutorial-next-button"
            disabled={!canAdvanceNext}
            onClick={handleNext}
            className={`min-h-[46px] px-5 rounded-full text-sm sm:text-base font-bold inline-flex items-center gap-2 transition-all touch-manipulation ${
              canAdvanceNext
                ? 'skeuo-btn-emerald cursor-pointer'
                : 'skeuo-recessed text-[#8A7D6E] dark:text-[#64748B] cursor-not-allowed'
            }`}
          >
            <span>
              {isLastStage2Lesson
                ? tText(TUTORIAL_UI.startStage3Cta, lang)
                : tText(TUTORIAL_UI.next, lang)}
            </span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </nav>
      </div>
    );
  };

  return (
    <div
      className="min-h-dvh skeuo-canvas text-[#282119] dark:text-[#F4F6FA] flex flex-col overflow-x-hidden safe-px-screen"
      data-testid="foxy-tutorial-screen"
      data-tutorial-stage={stage}
      data-tutorial-lang={lang}
    >
      {/* Top Tutorial Header: Brushed Metallic Bar + Stage Progress + Language & Controls */}
      <header className="relative z-20 w-full max-w-4xl mx-auto px-3 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-2 space-y-2">
        <div className="skeuo-topbar rounded-[22px] px-3 sm:px-4 py-2 flex items-center justify-between gap-2 flex-wrap">
          {/* Stage Progress Indicator */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              data-testid="tutorial-stage-progress"
              className="font-display text-sm sm:text-base font-bold text-[#1B4930] dark:text-[#6EE7B7] tabular-nums truncate"
            >
              {stageHeaderProgress.label}
              {stageHeaderProgress.total > 1
                ? ` · ${stageHeaderProgress.current}/${stageHeaderProgress.total}`
                : ''}
            </span>
          </div>

          {/* Language Toggle (EN / తెలుగు) + Replay, Mute, Subtitles, Skip, Exit */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <div
              role="group"
              aria-label="Tutorial language"
              className="skeuo-segment-track inline-flex items-center rounded-xl p-0.5 gap-0.5"
            >
              <button
                type="button"
                data-testid="tutorial-lang-en"
                aria-pressed={lang === 'en'}
                onClick={() => handleLanguageChange('en')}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer touch-manipulation ${
                  lang === 'en'
                    ? 'skeuo-option-selected'
                    : 'text-[#4E4136] hover:text-[#282119] dark:text-[#9AA5B8] dark:hover:text-[#F4F6FA]'
                }`}
              >
                {lang === 'en' && <Check className="w-3 h-3 shrink-0" strokeWidth={3} aria-hidden="true" />}
                <span>EN</span>
              </button>
              <button
                type="button"
                data-testid="tutorial-lang-te"
                aria-pressed={lang === 'te'}
                onClick={() => handleLanguageChange('te')}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer touch-manipulation ${
                  lang === 'te'
                    ? 'skeuo-option-selected'
                    : 'text-[#4E4136] hover:text-[#282119] dark:text-[#9AA5B8] dark:hover:text-[#F4F6FA]'
                }`}
              >
                {lang === 'te' && <Check className="w-3 h-3 shrink-0" strokeWidth={3} aria-hidden="true" />}
                <span>తెలుగు</span>
              </button>
            </div>

            {stage !== 'stage3' && !prefs.muted && (
              <button
                type="button"
                onClick={handleTogglePlayPause}
                data-testid="tutorial-play-pause-toggle"
                aria-label={
                  playbackState === 'playing' || playbackState === 'loading'
                    ? 'Pause narration'
                    : playbackState === 'paused'
                      ? 'Resume narration'
                      : 'Play narration'
                }
                title={
                  playbackState === 'playing' || playbackState === 'loading'
                    ? lang === 'te' ? 'పాజ్' : 'Pause'
                    : playbackState === 'paused'
                      ? lang === 'te' ? 'కొనసాగించు' : 'Resume'
                      : lang === 'te' ? 'ప్లే' : 'Play'
                }
                className="min-h-[38px] px-2.5 rounded-xl skeuo-btn-silver text-xs font-bold text-[#282119] dark:text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer touch-manipulation"
              >
                {playbackState === 'playing' || playbackState === 'loading' ? (
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {playbackState === 'playing' || playbackState === 'loading'
                    ? lang === 'te' ? 'పాజ్' : 'Pause'
                    : playbackState === 'paused'
                      ? lang === 'te' ? 'కొనసాగించు' : 'Resume'
                      : lang === 'te' ? 'ప్లే' : 'Play'}
                </span>
              </button>
            )}

            {stage !== 'select' && stage !== 'stage3' && (
              <button
                type="button"
                onClick={handleReplayCurrentLesson}
                data-testid="tutorial-replay-step"
                title={tText(TUTORIAL_UI.replay, lang)}
                className="min-h-[38px] px-2.5 rounded-xl skeuo-btn-silver text-xs font-bold text-[#282119] dark:text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer touch-manipulation"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{tText(TUTORIAL_UI.replay, lang)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleMute}
              aria-pressed={prefs.muted}
              data-testid="tutorial-mute-toggle"
              title={prefs.muted ? 'Unmute tutorial audio' : 'Mute tutorial audio'}
              className={`min-h-[38px] px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer touch-manipulation ${
                prefs.muted
                  ? 'skeuo-btn-danger text-white'
                  : 'skeuo-btn-silver text-[#282119] dark:text-[#E2E8F0]'
              }`}
            >
              {prefs.muted ? (
                <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {prefs.muted ? tText(TUTORIAL_UI.audioMuted, lang) : tText(TUTORIAL_UI.audioOn, lang)}
              </span>
            </button>

            <button
              type="button"
              onClick={handleToggleSubtitles}
              aria-pressed={prefs.subtitlesEnabled}
              data-testid="tutorial-subtitles-toggle"
              title={prefs.subtitlesEnabled ? 'Hide subtitles' : 'Show subtitles'}
              className={`min-h-[38px] px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer touch-manipulation ${
                prefs.subtitlesEnabled
                  ? 'skeuo-btn-emerald'
                  : 'skeuo-btn-silver text-[#4E4136] dark:text-[#CBD5E1]'
              }`}
            >
              {prefs.subtitlesEnabled ? (
                <Captions className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <CaptionsOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{tText(TUTORIAL_UI.subtitles, lang)}</span>
            </button>

            {stage !== 'select' && (
              <button
                type="button"
                onClick={handleSkipStep}
                data-testid="tutorial-skip-button"
                className="min-h-[38px] px-2.5 rounded-xl skeuo-btn-silver text-xs font-bold text-[#282119] dark:text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer touch-manipulation"
              >
                <span>{tText(TUTORIAL_UI.skip, lang)}</span>
                <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={handleExitToHome}
              data-testid="tutorial-exit-button"
              className="min-h-[38px] px-2.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#282119] dark:text-[#F1F5F9] inline-flex items-center gap-1 cursor-pointer touch-manipulation"
            >
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xs:inline">{tText(TUTORIAL_UI.exit, lang)}</span>
            </button>
          </div>
        </div>

        {/* Tactile Stage Progress Indicator for Multi-Lesson Stages */}
        {stageHeaderProgress.total > 1 && (
          <div className="px-1">
            <TactileProgressBar
              value={stageHeaderProgress.current}
              max={stageHeaderProgress.total}
              tone="emerald"
              ariaLabel="Tutorial lesson progress"
            />
          </div>
        )}

        {/* Honest Narration Availability / Autoplay Status */}
        {!prefs.muted &&
          (() => {
            const currentIntroClipId =
              stage === 'select'
                ? 'selection_intro'
                : stage === 'stage1'
                  ? STAGE_1_LESSONS[stepIndex]?.introClipId ?? ''
                  : stage === 'stage2'
                    ? STAGE_2_LESSONS[stepIndex]?.introClipId ?? ''
                    : activeClipRef.current;
            const isTeluguVoicePending =
              lang === 'te' &&
              (stage === 'stage3' ||
                (currentIntroClipId !== '' && !isFoxyClipBundled(currentIntroClipId, 'te')));

            if (isTeluguVoicePending) {
              return (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="tutorial-voice-status"
                  className="px-3 py-1 rounded-xl bg-[#FFF6DF] dark:bg-[#2A2013] border border-[#DDB862]/80 dark:border-[#926B22] text-[11px] font-semibold text-[#593B07] dark:text-[#FDE68A] text-center"
                >
                  తెలుగు వాయిస్ రికార్డింగ్ ఇంకా అందుబాటులో లేదు · సబ్‌టైటిల్స్ ఆన్‌లో ఉన్నాయి
                </div>
              );
            }
            if (playbackState === 'blocked') {
              return (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="tutorial-voice-status"
                  className="px-3 py-1 rounded-xl bg-[#EDF8F1] dark:bg-[#132C21] border border-[#8EC8A3] dark:border-[#2C885B] text-[11px] font-semibold text-[#154A2C] dark:text-[#86EFAC] text-center"
                >
                  {lang === 'te'
                    ? 'వాయిస్ ప్రారంభించడానికి ఎక్కడైనా ట్యాప్ చేయండి'
                    : 'Tap anywhere or Play to start voice narration'}
                </div>
              );
            }
            return null;
          })()}
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-3 sm:px-6 pb-6 pt-2 flex flex-col">
        {stage === 'select' && renderSelectionScreen()}
        {stage === 'stage1' && renderStage1()}
        {stage === 'stage2' && renderStage2()}
        {stage === 'stage3' && (
          <FoxyGuidedPractice
            playerAvatarId={resolvedPlayerAvatarId}
            language={lang}
            muted={prefs.muted}
            subtitlesEnabled={prefs.subtitlesEnabled}
            animationsEnabled={animationsEnabled}
            isSpeaking={isSpeaking}
            onPlayVoice={playVoiceClip}
            onStopVoice={stopVoiceClip}
            onCompletePractice={handleCompletePractice}
            onBackToSelection={handleBackToSelection}
            onExitHome={handleExitToHome}
          />
        )}
      </main>
    </div>
  );
};
