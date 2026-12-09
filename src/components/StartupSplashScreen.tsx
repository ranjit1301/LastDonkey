import React, { useEffect, useRef, useState } from 'react';
import {
  computeRemainingSplashMs,
  STARTUP_SPLASH_EXIT_DURATION_MS,
  STARTUP_SPLASH_MAX_WAIT_MS,
  STARTUP_SPLASH_MIN_DURATION_MS,
  syncBootThemeColor,
} from '../lib/startupSplash';

export interface StartupSplashScreenProps {
  onComplete: () => void;
  minDurationMs?: number;
  exitDurationMs?: number;
}

/**
 * Restored original Last Donkey (#0C3724 emerald + Rang Vapas crest) animated startup splash.
 *
 * Designed to match the native Android Theme.SplashScreen (@drawable/splash) and PWA
 * background_color (#0C3724) at frame 0 so Android APK, installed PWA, and web launches
 * hand off seamlessly without a duplicate splash flash, then cross-dissolve cleanly into
 * the skeuomorphic ivory Home screen after a ~2.1s minimum visible duration.
 */
export const StartupSplashScreen: React.FC<StartupSplashScreenProps> = ({
  onComplete,
  minDurationMs = STARTUP_SPLASH_MIN_DURATION_MS,
  exitDurationMs = STARTUP_SPLASH_EXIT_DURATION_MS,
}) => {
  const [phase, setPhase] = useState<'visible' | 'exiting'>('visible');
  const [logoLoaded, setLogoLoaded] = useState<boolean>(false);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const startedAtRef = useRef<number>(Date.now());
  const exitStartedRef = useRef<boolean>(false);
  const exitTimerRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    syncBootThemeColor('splash');
    if (logoImgRef.current?.complete) {
      setLogoLoaded(true);
    }
    return () => {
      syncBootThemeColor('home');
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (exitStartedRef.current) return;

    let minTimer: number | null = null;
    let maxTimer: number | null = null;

    const beginExit = () => {
      if (exitStartedRef.current) return;
      exitStartedRef.current = true;
      syncBootThemeColor('home');
      setPhase('exiting');
      exitTimerRef.current = window.setTimeout(() => {
        onCompleteRef.current();
      }, exitDurationMs);
    };

    const scheduleExitAfterMin = () => {
      const remaining = computeRemainingSplashMs(
        startedAtRef.current,
        Date.now(),
        minDurationMs
      );
      minTimer = window.setTimeout(beginExit, remaining);
    };

    // Wait for logo decode (or proceed once safety ceiling elapses so slow networks never stall)
    if (logoLoaded) {
      scheduleExitAfterMin();
    } else {
      const maxRemaining = computeRemainingSplashMs(
        startedAtRef.current,
        Date.now(),
        Math.max(minDurationMs, STARTUP_SPLASH_MAX_WAIT_MS)
      );
      maxTimer = window.setTimeout(beginExit, maxRemaining);
    }

    return () => {
      if (minTimer !== null) window.clearTimeout(minTimer);
      if (maxTimer !== null) window.clearTimeout(maxTimer);
    };
  }, [logoLoaded, minDurationMs, exitDurationMs]);

  const isExiting = phase === 'exiting';

  return (
    <div
      data-testid="startup-splash-screen"
      data-splash-phase={phase}
      role="status"
      aria-live="polite"
      aria-label="Loading Last Donkey — Rang Vapas"
      className={`startup-splash-backdrop fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] select-none overflow-hidden transition-[opacity,transform] duration-[460ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isExiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle vintage brass hairline frame bridging emerald baize to skeuomorphic parlor styling */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-3 sm:inset-5 rounded-[26px] border border-[#E8C97B]/16 shadow-[inset_0_0_48px_rgba(0,0,0,0.28)]"
      />

      {/* Corner suit filigree accents (quiet, low-contrast heritage motif) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-6 left-7 sm:top-9 sm:left-10 text-[#E8C97B]/18 text-lg sm:text-xl font-serif"
      >
        ♠
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-6 right-7 sm:top-9 sm:right-10 text-[#E8C97B]/18 text-lg sm:text-xl font-serif"
      >
        ♥
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-6 left-7 sm:bottom-9 sm:left-10 text-[#E8C97B]/18 text-lg sm:text-xl font-serif"
      >
        ♣
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-6 right-7 sm:bottom-9 sm:right-10 text-[#E8C97B]/18 text-lg sm:text-xl font-serif"
      >
        ♦
      </div>

      {/* Main centered emblem stack */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-xs sm:max-w-sm w-full">
        {/* Emblem + Animated Fanned Ivory Cards */}
        <div className="relative flex items-center justify-center w-56 h-44 sm:w-64 sm:h-48">
          {/* Warm golden-amber radial halo behind crest */}
          <div
            aria-hidden="true"
            className="startup-splash-halo pointer-events-none absolute w-44 h-44 sm:w-52 sm:h-52 rounded-full"
          />

          {/* Left fanned ivory playing card (A♠) */}
          <div
            aria-hidden="true"
            className="startup-splash-card-left pointer-events-none absolute w-[62px] h-[88px] sm:w-[70px] sm:h-[100px] rounded-[11px] bg-gradient-to-br from-[#FFFDF9] via-[#FAF4E8] to-[#EFE5D1] border border-[#D8C6A2] shadow-[0_12px_26px_rgba(3,18,10,0.48),inset_0_1px_0_rgba(255,255,255,0.95)] p-1.5 flex flex-col justify-between text-[#171C22]"
          >
            <div className="flex flex-col items-center self-start leading-none">
              <span className="text-xs sm:text-sm font-bold tracking-tight">A</span>
              <span className="text-[11px] sm:text-xs">♠</span>
            </div>
            <span className="text-2xl sm:text-3xl leading-none self-center opacity-90">♠</span>
            <div className="flex flex-col items-center self-end rotate-180 leading-none">
              <span className="text-xs sm:text-sm font-bold tracking-tight">A</span>
              <span className="text-[11px] sm:text-xs">♠</span>
            </div>
          </div>

          {/* Right fanned ivory playing card (K♥) — upright top-right corner stays crisp & legible beside the crest */}
          <div
            aria-hidden="true"
            className="startup-splash-card-right pointer-events-none absolute w-[62px] h-[88px] sm:w-[70px] sm:h-[100px] rounded-[11px] bg-gradient-to-br from-[#FFFDF9] via-[#FAF4E8] to-[#EFE5D1] border border-[#D8C6A2] shadow-[0_12px_26px_rgba(3,18,10,0.48),inset_0_1px_0_rgba(255,255,255,0.95)] p-1.5 flex flex-col justify-between text-[#C81E1E]"
          >
            <div className="flex flex-col items-center self-end leading-none">
              <span className="text-xs sm:text-sm font-bold tracking-tight">K</span>
              <span className="text-[11px] sm:text-xs">♥</span>
            </div>
            <span className="text-2xl sm:text-3xl leading-none self-center opacity-90">♥</span>
            <div className="flex flex-col items-center self-start rotate-180 leading-none">
              <span className="text-xs sm:text-sm font-bold tracking-tight">K</span>
              <span className="text-[11px] sm:text-xs">♥</span>
            </div>
          </div>

          {/* Original Last Donkey · Rang Vapas Crest — visible at frame 0 for seamless Android splash handoff */}
          <div className="startup-splash-emblem relative z-10 p-[3px] rounded-[28px] sm:rounded-[32px] bg-gradient-to-b from-[#F4D98D] via-[#C69B3D] to-[#7D5C1B] shadow-[0_18px_40px_rgba(3,16,9,0.6),0_0_28px_rgba(240,180,41,0.18)]">
            <img
              ref={logoImgRef}
              src="/logo.png"
              alt="Last Donkey — Rang Vapas logo"
              width={144}
              height={144}
              onLoad={() => setLogoLoaded(true)}
              onError={() => setLogoLoaded(true)}
              className="w-32 h-32 sm:w-36 sm:h-36 rounded-[25px] sm:rounded-[29px] object-cover block bg-[#0C3724]"
              draggable={false}
            />
          </div>
        </div>

        {/* Original Brand Title & Tagline */}
        <div className="startup-splash-copy mt-4 flex flex-col items-center">
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#FAF4E6] drop-shadow-[0_2px_10px_rgba(3,16,9,0.55)]">
            Last Donkey
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm font-semibold tracking-[0.06em] text-[#E9C982]">
            Rang Vapas · Classic Card Game
          </p>

          {/* Slim tactile brass progress rail (compositor-only scaleX sweep over 2.1s) */}
          <div
            aria-hidden="true"
            className="mt-6 w-40 sm:w-44 h-1.5 rounded-full bg-[#061D12]/80 border border-[#E8C97B]/22 overflow-hidden shadow-[inset_0_1px_3px_rgba(0,0,0,0.65)]"
          >
            <div className="startup-splash-progress-fill h-full w-full origin-left rounded-full bg-gradient-to-r from-[#C89B3C] via-[#F2D27B] to-[#D97732]" />
          </div>
        </div>
      </div>
    </div>
  );
};
