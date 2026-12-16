import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildTopCenterClockwiseRoundedRectPath,
  computeClockwiseDepletionDash,
  computeCountdownSnapshot,
  getCountdownPhase,
  shouldPlayRedCountdownTick,
} from './turnCountdown';

describe('Active player countdown border & red-phase tick logic', () => {
  it('transitions phases accurately across 50% green, 30% yellow, and 20% red thresholds', () => {
    // 100%..>50% remaining => green
    assert.equal(getCountdownPhase(1.0), 'green');
    assert.equal(getCountdownPhase(0.75), 'green');
    assert.equal(getCountdownPhase(0.501), 'green');
    // 50%..>20% remaining => yellow
    assert.equal(getCountdownPhase(0.5), 'yellow');
    assert.equal(getCountdownPhase(0.35), 'yellow');
    assert.equal(getCountdownPhase(0.201), 'yellow');
    // <=20% remaining => red
    assert.equal(getCountdownPhase(0.2), 'red');
    assert.equal(getCountdownPhase(0.05), 'red');
    assert.equal(getCountdownPhase(0), 'red');
  });

  it('scales cleanly across 10s, 15s, 20s, and 30s turn timers', () => {
    const durations = [10, 15, 20, 30];
    const start = 1_000_000;

    for (const totalSeconds of durations) {
      const deadlineAt = start + totalSeconds * 1000;

      // 25% elapsed => 75% remaining => green
      const greenSnap = computeCountdownSnapshot({
        totalSeconds,
        deadlineAt,
        nowMs: start + totalSeconds * 250,
      });
      assert.equal(greenSnap.isTimed, true);
      assert.equal(greenSnap.phase, 'green');
      assert.ok(Math.abs(greenSnap.ratio - 0.75) < 0.001);

      // 60% elapsed => 40% remaining => yellow
      const yellowSnap = computeCountdownSnapshot({
        totalSeconds,
        deadlineAt,
        nowMs: start + totalSeconds * 600,
      });
      assert.equal(yellowSnap.phase, 'yellow');
      assert.ok(Math.abs(yellowSnap.ratio - 0.4) < 0.001);

      // 85% elapsed => 15% remaining => red
      const redSnap = computeCountdownSnapshot({
        totalSeconds,
        deadlineAt,
        nowMs: start + totalSeconds * 850,
      });
      assert.equal(redSnap.phase, 'red');
      assert.ok(Math.abs(redSnap.ratio - 0.15) < 0.001);

      // Expired => 0 ratio, red
      const expiredSnap = computeCountdownSnapshot({
        totalSeconds,
        deadlineAt,
        nowMs: deadlineAt + 500,
      });
      assert.equal(expiredSnap.ratio, 0);
      assert.equal(expiredSnap.remainingSeconds, 0);
      assert.equal(expiredSnap.phase, 'red');
    }
  });

  it('shows constant full green border when timer is disabled (0) or untimed', () => {
    const disabled = computeCountdownSnapshot({
      totalSeconds: 0,
      deadlineAt: null,
      nowMs: 5000,
    });
    assert.equal(disabled.isTimed, false);
    assert.equal(disabled.ratio, 1);
    assert.equal(disabled.phase, 'green');

    const untimedBot = computeCountdownSnapshot({
      totalSeconds: 20,
      deadlineAt: null,
      nowMs: 5000,
    });
    assert.equal(untimedBot.isTimed, false);
    assert.equal(untimedBot.ratio, 1);
    assert.equal(untimedBot.phase, 'green');
  });

  it('computes top-center clockwise rounded-rect path and clockwise depletion dash offset (pathLength=100)', () => {
    const path = buildTopCenterClockwiseRoundedRectPath(200, 80, 14, 2);
    // Starts at top-center (x = 100.00, y = 2.00) and proceeds clockwise toward right corner
    assert.ok(path.startsWith('M 100.00 2.00 L '));
    assert.ok(path.endsWith('Z'));

    // Full timer => 100 visible, 0 dashoffset
    assert.deepEqual(computeClockwiseDepletionDash(1), {
      strokeDasharray: '100 100',
      strokeDashoffset: 0,
    });
    // Half elapsed => 50 visible, -50 offset so head retreats clockwise from top-center
    assert.deepEqual(computeClockwiseDepletionDash(0.5), {
      strokeDasharray: '50 100',
      strokeDashoffset: -50,
    });
    // 20% left => 20 visible, -80 offset
    assert.deepEqual(computeClockwiseDepletionDash(0.2), {
      strokeDasharray: '20 100',
      strokeDashoffset: -80,
    });
    // Empty => 0 visible, -100 offset
    assert.deepEqual(computeClockwiseDepletionDash(0), {
      strokeDasharray: '0 100',
      strokeDashoffset: -100,
    });
  });

  it('plays the red-phase tick sound ONLY during local player actionable turn in red phase, once per second', () => {
    const base = {
      isLocalActionableTurn: true,
      soundEnabled: true,
      isTimed: true,
      isPaused: false,
      phase: 'red' as const,
      remainingSeconds: 4,
      lastTickedSecond: null as number | null,
    };

    assert.equal(shouldPlayRedCountdownTick(base), true);
    // Duplicate check within same integer second must NOT re-trigger
    assert.equal(shouldPlayRedCountdownTick({ ...base, lastTickedSecond: 4 }), false);
    // Next integer second triggers cleanly
    assert.equal(
      shouldPlayRedCountdownTick({ ...base, remainingSeconds: 3, lastTickedSecond: 4 }),
      true
    );

    // Must NEVER play during opponent turns, paused phases, green/yellow phases, muted sound, untimed turns, or at 0s
    assert.equal(shouldPlayRedCountdownTick({ ...base, isLocalActionableTurn: false }), false);
    assert.equal(shouldPlayRedCountdownTick({ ...base, isPaused: true }), false);
    assert.equal(shouldPlayRedCountdownTick({ ...base, soundEnabled: false }), false);
    assert.equal(shouldPlayRedCountdownTick({ ...base, isTimed: false }), false);
    assert.equal(shouldPlayRedCountdownTick({ ...base, phase: 'green' }), false);
    assert.equal(shouldPlayRedCountdownTick({ ...base, phase: 'yellow' }), false);
    assert.equal(shouldPlayRedCountdownTick({ ...base, remainingSeconds: 0 }), false);
  });

  it('mounts ActivePlayerCountdownBorder on both opponent and local player info boxes in CardTableScreen', () => {
    const tableSource = readFileSync(
      resolve(process.cwd(), 'src/screens/CardTableScreen.tsx'),
      'utf8'
    );
    assert.ok(tableSource.includes('ActivePlayerCountdownBorder'));
    assert.ok(tableSource.includes('opponent-countdown-border-'));
    assert.ok(tableSource.includes('local-player-countdown-border'));
    assert.ok(tableSource.includes('playCountdownRedTickSound'));
    assert.ok(tableSource.includes('shouldPlayRedCountdownTick'));
  });
});
