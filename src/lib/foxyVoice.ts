/**
 * Bundled voice-clip manifest and audio playback controller for Foxy's Interactive Tutorial.
 *
 * Design rules:
 * - Uses bundled static audio files under `/audio/foxy/<clipId>.mp3` so there are zero
 *   recurring TTS API costs.
 * - NEVER falls back to robotic browser `speechSynthesis` and NEVER substitutes fake
 *   beeps/placeholder tones as voice.
 * - Tracks speaking state cleanly so Foxy's visual speech bubble, subtitles, and gestures
 *   always work smoothly whether or not optional `.mp3` voice files are present.
 */

export interface FoxyVoiceClipSpec {
  readonly id: string;
  readonly path: string;
  readonly transcript: string;
}

export const FOXY_VOICE_MANIFEST: readonly FoxyVoiceClipSpec[] = [
  {
    id: 'step_welcome_intro',
    path: '/audio/foxy/step_welcome_intro.mp3',
    transcript:
      "Hi there! I'm Foxy, your Last Donkey guide! The goal is simple: empty your hand before everyone else. Whoever is left holding cards at the end becomes the Donkey!",
  },
  {
    id: 'step_opening_ace_intro',
    path: '/audio/foxy/step_opening_ace_intro.mp3',
    transcript:
      'Rule one: whoever holds the Ace of Spades starts the game and MUST play it first! Tap the glowing Ace of Spades in your hand.',
  },
  {
    id: 'step_opening_ace_correct',
    path: '/audio/foxy/step_opening_ace_correct.mp3',
    transcript:
      'Boom! Ace of Spades hits the felt like a pro! Spades is now the led suit, and everyone else follows along.',
  },
  {
    id: 'step_opening_ace_wrong',
    path: '/audio/foxy/step_opening_ace_wrong.mp3',
    transcript:
      'Haha, nice try! Every new game must open with the Ace of Spades. Look for the glowing black spade card!',
  },
  {
    id: 'step_follow_suit_intro',
    path: '/audio/foxy/step_follow_suit_intro.mp3',
    transcript:
      'Rule two: Following Suit! Surili led the Queen of Hearts. Because you have Hearts in your hand, you MUST play a Heart.',
  },
  {
    id: 'step_follow_suit_correct',
    path: '/audio/foxy/step_follow_suit_correct.mp3',
    transcript:
      'Purr-fect—wait, I mean fox-tastic! Following suit keeps the trick moving smoothly.',
  },
  {
    id: 'step_follow_suit_wrong',
    path: '/audio/foxy/step_follow_suit_wrong.mp3',
    transcript:
      'Oops! You still have Hearts hiding in your hand! You must match the led suit whenever you hold one.',
  },
  {
    id: 'step_successful_trick_intro',
    path: '/audio/foxy/step_successful_trick_intro.mp3',
    transcript:
      'Rule three: Successful Tricks and Next Leader! Everyone is following Diamonds, so all played cards vanish permanently. Play your King of Diamonds to beat the Ten and win the next lead!',
  },
  {
    id: 'step_successful_trick_correct',
    path: '/audio/foxy/step_successful_trick_correct.mp3',
    transcript:
      'Poof! All three Diamonds are gone forever! And because your King was highest, YOU lead the next trick!',
  },
  {
    id: 'step_successful_trick_wrong',
    path: '/audio/foxy/step_successful_trick_wrong.mp3',
    transcript:
      'Almost! To practice winning the lead, tap your glowing King of Diamonds—it beats the Ten and puts you in charge!',
  },
  {
    id: 'step_lead_next_intro',
    path: '/audio/foxy/step_lead_next_intro.mp3',
    transcript:
      'You earned the lead! When you lead a fresh trick, you can play ANY card from your hand to set the new led suit. Pick any glowing card!',
  },
  {
    id: 'step_lead_next_correct',
    path: '/audio/foxy/step_lead_next_correct.mp3',
    transcript:
      'Look at you calling the shots! Whoever plays next now has to match the suit you just led.',
  },
  {
    id: 'step_cutting_intro',
    path: '/audio/foxy/step_cutting_intro.mp3',
    transcript:
      'Rule four: Cutting a Trick—Rang Vapas! Chotu led the King of Clubs, and you have ZERO Clubs. Play any card of another suit to cut the trick immediately!',
  },
  {
    id: 'step_cutting_correct',
    path: '/audio/foxy/step_cutting_correct.mp3',
    transcript:
      'CHOP! Rang Vapas! You cut the trick mid-round and dumped a risky card—the trick stops on the spot!',
  },
  {
    id: 'step_collecting_intro',
    path: '/audio/foxy/step_collecting_intro.mp3',
    transcript:
      'Rule five: Collecting Cards! When a trick is cut, who has to pick up ALL the cards on the table and lead next? Tap the right answer!',
  },
  {
    id: 'step_collecting_correct',
    path: '/audio/foxy/step_collecting_correct.mp3',
    transcript:
      'Spot on! Chotu played the highest Club, so he scoops up every card on the table—including your cut card—and has to lead next!',
  },
  {
    id: 'step_collecting_wrong',
    path: '/audio/foxy/step_collecting_wrong.mp3',
    transcript:
      'Close, but not quite! Look for whoever played the HIGHEST card of the original led suit (Clubs). Give it another tap!',
  },
  {
    id: 'step_finishing_safe_intro',
    path: '/audio/foxy/step_finishing_safe_intro.mp3',
    transcript:
      'Rule six: Finishing Safe! Spades were led, everyone followed suit, and the Five of Spades is your very last card. Play it to clear your hand and finish Safe!',
  },
  {
    id: 'step_finishing_safe_correct',
    path: '/audio/foxy/step_finishing_safe_correct.mp3',
    transcript:
      'WOOHOO! Empty hand after a clean trick—you are officially SAFE and out of Donkey danger!',
  },
  {
    id: 'step_reentry_intro',
    path: '/audio/foxy/step_reentry_intro.mp3',
    transcript:
      'Rule seven: Re-Entry! Remember, finishing only counts AFTER the trick resolves. Play your last card—the Ace of Hearts—and watch what happens if someone cuts!',
  },
  {
    id: 'step_reentry_correct',
    path: '/audio/foxy/step_reentry_correct.mp3',
    transcript:
      'WHOA—plot twist! Surili cut with a Club, and because your Ace was the highest Heart, you collect all three cards and re-enter the game! No last-card protection!',
  },
  {
    id: 'step_donkey_intro',
    path: '/audio/foxy/step_donkey_intro.mp3',
    transcript:
      'Final rule: Determining the Donkey! Surili already finished safe. Chotu led the Nine of Diamonds, and you hold just the Four of Diamonds. Play it to finish safe and leave Chotu holding the last card!',
  },
  {
    id: 'step_donkey_correct',
    path: '/audio/foxy/step_donkey_correct.mp3',
    transcript:
      'Hooray! You escaped safe, and Chotu is the last player holding cards—so Chotu becomes the Last Donkey! You are officially ready to play!',
  },
] as const;

const CLIP_BY_ID = new Map<string, FoxyVoiceClipSpec>(
  FOXY_VOICE_MANIFEST.map((clip) => [clip.id, clip])
);

export function getFoxyVoiceClip(clipId: string): FoxyVoiceClipSpec | null {
  return CLIP_BY_ID.get(clipId) ?? null;
}

export type FoxyVoiceAvailability = 'unknown' | 'available' | 'missing';

export interface FoxyVoiceController {
  play(clipId: string, options?: { muted?: boolean }): Promise<boolean>;
  stop(): void;
  getAvailability(): FoxyVoiceAvailability;
  dispose(): void;
}

/**
 * Lightweight HTMLAudioElement playback controller for bundled Foxy voice clips.
 * Gracefully reports `missing` availability when optional `.mp3` assets are not bundled,
 * without emitting robotic speech or placeholder tones.
 */
export function createFoxyVoiceController(callbacks?: {
  onSpeakingChange?: (speaking: boolean) => void;
  onAvailabilityChange?: (status: FoxyVoiceAvailability) => void;
}): FoxyVoiceController {
  let audio: HTMLAudioElement | null = null;
  let availability: FoxyVoiceAvailability = 'unknown';
  let disposed = false;

  const setAvailability = (next: FoxyVoiceAvailability) => {
    if (availability !== next) {
      availability = next;
      callbacks?.onAvailabilityChange?.(next);
    }
  };

  const stop = () => {
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore media reset errors in restricted WebViews
      }
    }
    callbacks?.onSpeakingChange?.(false);
  };

  const play = async (clipId: string, options?: { muted?: boolean }): Promise<boolean> => {
    stop();
    if (disposed || options?.muted) {
      return false;
    }

    const spec = getFoxyVoiceClip(clipId);
    if (!spec || typeof window === 'undefined' || typeof Audio === 'undefined') {
      setAvailability('missing');
      return false;
    }

    if (availability === 'missing') {
      return false;
    }

    try {
      if (!audio) {
        audio = new Audio();
        audio.preload = 'none';
      }
      audio.src = spec.path;
      audio.muted = false;

      const played = await new Promise<boolean>((resolve) => {
        if (!audio) {
          resolve(false);
          return;
        }
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          resolve(ok);
        };

        audio.onended = () => {
          callbacks?.onSpeakingChange?.(false);
        };
        audio.onerror = () => {
          callbacks?.onSpeakingChange?.(false);
          setAvailability('missing');
          finish(false);
        };

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              if (disposed) {
                stop();
                finish(false);
                return;
              }
              setAvailability('available');
              callbacks?.onSpeakingChange?.(true);
              finish(true);
            })
            .catch((err: unknown) => {
              const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
              // Autoplay block is not a missing asset; keep status unknown so next tap retries
              if (name !== 'NotAllowedError') {
                setAvailability('missing');
              }
              callbacks?.onSpeakingChange?.(false);
              finish(false);
            });
        } else {
          setAvailability('available');
          callbacks?.onSpeakingChange?.(true);
          finish(true);
        }
      });

      return played;
    } catch {
      callbacks?.onSpeakingChange?.(false);
      setAvailability('missing');
      return false;
    }
  };

  const dispose = () => {
    disposed = true;
    stop();
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.src = '';
      audio = null;
    }
  };

  return {
    play,
    stop,
    getAvailability: () => availability,
    dispose,
  };
}
