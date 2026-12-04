/**
 * Foxy – Redesigned 3-Stage Beginner Tutorial Data, Bilingual Copy (EN + Natural Telugu),
 * Launch Prompt Persistence, and Progress Persistence.
 *
 * Completely isolated from multiplayer rooms, rankings, profile stats, and match history.
 *
 * Stages:
 * - Selection Screen: "I'm Completely New", "I Know Playing Cards", "Practice with Foxy"
 * - Stage 1 (Know Your Cards): 7 single-concept lessons for absolute beginners
 * - Stage 2 (Learn Last Donkey): 13 single-concept lessons covering every game rule
 * - Stage 3 (Guided Practice): Live optional practice against 2 AI bots (in foxyPractice.ts)
 */

import { makeCard, type Card, type Rank, type Suit } from '../engine/index.ts';
import type { FoxyTutorialLanguage } from './foxyVoice.ts';

export type { FoxyTutorialLanguage };

export type FoxyExpression = 'happy' | 'teaching' | 'laughing' | 'encouraging';
export type FoxyGesture = 'wave' | 'point' | 'cheer' | 'tilt';

export const FOXY_POSE_URLS: Readonly<Record<FoxyExpression, string>> = {
  happy: '/assets/foxy/happy.jpg',
  teaching: '/assets/foxy/teaching.jpg',
  laughing: '/assets/foxy/laughing.jpg',
  encouraging: '/assets/foxy/encouraging.jpg',
};

export interface LocalizedText {
  readonly en: string;
  readonly te: string;
}

export function tText(text: LocalizedText, lang: FoxyTutorialLanguage): string {
  return lang === 'te' ? text.te : text.en;
}

// ===========================================================================
// LAUNCH BEHAVIOUR, PROMPT DISMISSAL & EXISTING USER DETECTION
// ===========================================================================

const LEGACY_TUTORIAL_SEEN_KEY = 'last_donkey_foxy_tutorial_seen_v1';
export const TUTORIAL_PROMPT_STORAGE_KEY = 'last_donkey_tutorial_prompt_v2';
export const TUTORIAL_PREFS_STORAGE_KEY = 'last_donkey_foxy_tutorial_prefs_v2';
export const TUTORIAL_PROGRESS_STORAGE_KEY = 'last_donkey_foxy_tutorial_progress_v2';

// Read-only checks against existing app storage keys to recognize returning users without modifying them
const EXISTING_SETTINGS_KEY = 'last_donkey_settings_v2';
const EXISTING_PROFILE_KEY = 'last_donkey_profile_v1';
const EXISTING_SESSION_KEY = 'last_donkey_session_v1';

export type TutorialPromptChoice = 'accepted' | 'skipped' | 'completed' | 'existing_user';

export interface StoredTutorialPromptState {
  readonly choice: TutorialPromptChoice;
  readonly updatedAt: number;
}

function safeStorageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors in restricted WebViews
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export function readTutorialPromptState(): StoredTutorialPromptState | null {
  const raw = safeStorageGet(TUTORIAL_PROMPT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredTutorialPromptState>;
    if (
      parsed.choice === 'accepted' ||
      parsed.choice === 'skipped' ||
      parsed.choice === 'completed' ||
      parsed.choice === 'existing_user'
    ) {
      return {
        choice: parsed.choice,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Persists the user's Learn to Play prompt choice across restarts and app updates.
 */
export function recordTutorialPromptChoice(choice: TutorialPromptChoice): void {
  const payload: StoredTutorialPromptState = {
    choice,
    updatedAt: Date.now(),
  };
  safeStorageSet(TUTORIAL_PROMPT_STORAGE_KEY, JSON.stringify(payload));
  safeStorageSet(LEGACY_TUTORIAL_SEEN_KEY, '1');
}

/**
 * Returns true if the browser/device already has local footprints of an existing player
 * (saved settings, guest profile, stored room session, or prior tutorial completion).
 * Must be checked synchronously at initial launch before async guest profile hydration writes keys.
 */
export function hasExistingUserFootprint(): boolean {
  if (safeStorageGet(LEGACY_TUTORIAL_SEEN_KEY) === '1') return true;
  if (safeStorageGet(EXISTING_SETTINGS_KEY)) return true;
  if (safeStorageGet(EXISTING_PROFILE_KEY)) return true;
  if (safeStorageGet(EXISTING_SESSION_KEY)) return true;
  if (readTutorialPromptState() !== null) return true;
  return false;
}

export interface LaunchPromptCheckOptions {
  readonly hasIncomingInvite: boolean;
  readonly hasStoredSession: boolean;
  readonly hasActiveOnlineRoom?: boolean;
}

/**
 * Determines whether the non-blocking, dismissible "Learn to Play" prompt may appear on the Home screen.
 * - Normal launches NEVER auto-redirect to the tutorial screen.
 * - Existing users never see the first-time prompt.
 * - WhatsApp invites, deep links, room joining, and reconnections always bypass tutorial prompts.
 * - Skipped/accepted/completed choices stay persisted across restarts and updates.
 */
export function shouldShowLearnToPlayPrompt(options: LaunchPromptCheckOptions): boolean {
  if (options.hasIncomingInvite) return false;
  if (options.hasStoredSession) return false;
  if (options.hasActiveOnlineRoom) return false;
  if (readTutorialPromptState() !== null) return false;
  if (hasExistingUserFootprint()) return false;
  return true;
}

// ===========================================================================
// PREFERENCES & PROGRESS PERSISTENCE
// ===========================================================================

export interface FoxyTutorialPrefs {
  readonly muted: boolean;
  readonly subtitlesEnabled: boolean;
  readonly language: FoxyTutorialLanguage;
}

export const DEFAULT_FOXY_TUTORIAL_PREFS: FoxyTutorialPrefs = {
  muted: false,
  subtitlesEnabled: true,
  language: 'en',
};

export function loadFoxyTutorialPrefs(): FoxyTutorialPrefs {
  const raw = safeStorageGet(TUTORIAL_PREFS_STORAGE_KEY);
  if (!raw) return DEFAULT_FOXY_TUTORIAL_PREFS;
  try {
    const parsed = JSON.parse(raw) as Partial<FoxyTutorialPrefs>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_FOXY_TUTORIAL_PREFS.muted,
      subtitlesEnabled:
        typeof parsed.subtitlesEnabled === 'boolean'
          ? parsed.subtitlesEnabled
          : DEFAULT_FOXY_TUTORIAL_PREFS.subtitlesEnabled,
      language: parsed.language === 'te' ? 'te' : 'en',
    };
  } catch {
    return DEFAULT_FOXY_TUTORIAL_PREFS;
  }
}

export function saveFoxyTutorialPrefs(prefs: FoxyTutorialPrefs): void {
  safeStorageSet(TUTORIAL_PREFS_STORAGE_KEY, JSON.stringify(prefs));
}

export type FoxyTutorialStageId = 'select' | 'stage1' | 'stage2' | 'stage3';

export interface FoxyTutorialProgress {
  readonly stage: Exclude<FoxyTutorialStageId, 'select'>;
  readonly stepIndex: number;
  readonly completedStages: readonly ('stage1' | 'stage2' | 'stage3')[];
  readonly updatedAt: number;
}

export function loadFoxyTutorialProgress(): FoxyTutorialProgress | null {
  const raw = safeStorageGet(TUTORIAL_PROGRESS_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FoxyTutorialProgress>;
    if (parsed.stage !== 'stage1' && parsed.stage !== 'stage2' && parsed.stage !== 'stage3') {
      return null;
    }
    const maxIndex =
      parsed.stage === 'stage1'
        ? STAGE_1_LESSONS.length - 1
        : parsed.stage === 'stage2'
          ? STAGE_2_LESSONS.length - 1
          : 0;
    const clampedIndex =
      typeof parsed.stepIndex === 'number' && Number.isFinite(parsed.stepIndex)
        ? Math.max(0, Math.min(maxIndex, Math.floor(parsed.stepIndex)))
        : 0;
    const validCompleted = Array.isArray(parsed.completedStages)
      ? parsed.completedStages.filter(
          (s): s is 'stage1' | 'stage2' | 'stage3' =>
            s === 'stage1' || s === 'stage2' || s === 'stage3'
        )
      : [];
    return {
      stage: parsed.stage,
      stepIndex: clampedIndex,
      completedStages: Array.from(new Set(validCompleted)),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveFoxyTutorialProgress(progress: FoxyTutorialProgress): void {
  safeStorageSet(TUTORIAL_PROGRESS_STORAGE_KEY, JSON.stringify(progress));
}

export function clearFoxyTutorialProgress(): void {
  safeStorageRemove(TUTORIAL_PROGRESS_STORAGE_KEY);
}

// ===========================================================================
// SHARED UI STRINGS (ENGLISH + NATURAL CONVERSATIONAL TELUGU)
// ===========================================================================

export const SUIT_LABELS: Readonly<
  Record<Suit, { symbol: string; en: string; te: string; isRed: boolean }>
> = {
  spades: { symbol: '♠', en: 'Spades', te: 'స్పేడ్స్', isRed: false },
  hearts: { symbol: '♥', en: 'Hearts', te: 'హార్ట్స్', isRed: true },
  clubs: { symbol: '♣', en: 'Clubs', te: 'క్లబ్స్', isRed: false },
  diamonds: { symbol: '♦', en: 'Diamonds', te: 'డైమండ్స్', isRed: true },
};

export const TUTORIAL_UI = {
  back: { en: 'Back', te: 'వెనక్కి' },
  next: { en: 'Next', te: 'తర్వాత' },
  replay: { en: 'Replay', te: 'మళ్ళీ' },
  skip: { en: 'Skip', te: 'దాటవేయి' },
  exitHome: { en: 'Exit to Home', te: 'హోమ్‌కు వెళ్ళు' },
  exit: { en: 'Exit', te: 'బయటకు' },
  audioOn: { en: 'Audio', te: 'వాయిస్' },
  audioMuted: { en: 'Muted', te: 'మ్యూట్' },
  subtitles: { en: 'CC', te: 'సబ్‌టైటిల్స్' },
  foxyName: { en: 'Foxy', te: 'ఫాక్సీ' },
  stage1Short: { en: 'Stage 1 · Know Your Cards', te: 'దశ 1 · కార్డ్స్ తెలుసుకోండి' },
  stage2Short: { en: 'Stage 2 · Learn Last Donkey', te: 'దశ 2 · ఆట రూల్స్ నేర్చుకోండి' },
  stage3Short: { en: 'Stage 3 · Guided Practice', te: 'దశ 3 · ఫాక్సీతో ప్రాక్టీస్' },
  selectionTitle: { en: 'Learn with Foxy', te: 'ఫాక్సీతో నేర్చుకోండి' },
  selectionSpeech: {
    en: "Hi! I'm Foxy. Pick where you want to start, and we'll go step by step!",
    te: 'హాయ్! నేను ఫాక్సీ. ఎక్కడి నుండి మొదలుపెట్టాలో ఎంచుకోండి, నెమ్మదిగా నేర్చుకుందాం!',
  },
  optNewTitle: { en: "I'm Completely New", te: 'నేను పూర్తిగా కొత్త' },
  optNewDesc: {
    en: 'Start with card basics, then learn Last Donkey rules step by step.',
    te: 'ముందు కార్డ్స్ గురించి తెలుసుకొని, తర్వాత లాస్ట్ డాంకీ రూల్స్ నేర్చుకోండి.',
  },
  optKnowCardsTitle: { en: 'I Know Playing Cards', te: 'నాకు కార్డ్స్ తెలుసు' },
  optKnowCardsDesc: {
    en: 'Skip card basics and jump straight into Last Donkey rules.',
    te: 'కార్డ్స్ బేసిక్స్ దాటేసి నేరుగా లాస్ట్ డాంకీ రూల్స్ నేర్చుకోండి.',
  },
  optPracticeTitle: { en: 'Practice with Foxy', te: 'ఫాక్సీతో ప్రాక్టీస్ చేయండి' },
  optPracticeDesc: {
    en: 'Play a calm guided match against two AI bots with no timer.',
    te: 'టైమర్ లేకుండా ఇద్దరు AI బాట్స్‌తో ఫాక్సీ గైడెన్స్‌లో ప్రాక్టీస్ ఆడండి.',
  },
  resumeLabel: { en: 'Resume where you left off', te: 'ఆపిన దగ్గర నుండి కొనసాగించండి' },
  restartLabel: { en: 'Restart', te: 'మొదటి నుండి' },
  completedBadge: { en: 'Completed', te: 'పూర్తయింది' },
  tapGlowingCard: { en: 'Tap a glowing card', te: 'మెరుస్తున్న కార్డ్ ట్యాప్ చేయండి' },
  tapHint: { en: 'Tap!', te: 'ట్యాప్!' },
  startStage2Cta: { en: 'Start Stage 2: Game Rules', te: 'దశ 2: ఆట రూల్స్ మొదలుపెట్టండి' },
  startStage3Cta: { en: 'Start Stage 3: Guided Practice', te: 'దశ 3: ప్రాక్టీస్ ఆడండి' },
  allStagesLink: { en: 'Change Stage', te: 'దశ మార్చు' },
  noJokers: { en: 'No Jokers', te: 'జోకర్స్ లేవు' },
  smallest: { en: 'Smallest', te: 'చిన్నది' },
  biggest: { en: 'Biggest', te: 'పెద్దది' },
  noStrongerSuitNote: {
    en: 'All four suits are equal in strength. Tap a suit below to see the exact same 2 → A order.',
    te: 'నాలుగు సూట్స్ సమాన బలం కలిగి ఉంటాయి. కింద ఏ సూట్ ట్యాప్ చేసినా 2 → A క్రమం ఒకేలా ఉంటుంది.',
  },
  ledSuitLabel: { en: 'Starting Suit:', te: 'మొదటి సూట్:' },
  yourHandLabel: { en: 'Your Hand', te: 'మీ కార్డ్స్' },
  emptyHandSafe: { en: 'Your hand is empty — SAFE!', te: 'మీ చేయి ఖాళీ — సేఫ్!' },
  cardsUnit: { en: 'cards', te: 'కార్డ్స్' },
  cardUnit: { en: 'card', te: 'కార్డ్' },
  roundIndicator: { en: 'Question', te: 'ప్రశ్న' },
  replayDeal: { en: 'Replay Deal Animation', te: 'మళ్ళీ పంచడం చూడండి' },
  watchChotuLead: { en: 'Watch Chotu Start Next Round', te: 'చోటు కొత్త రౌండ్ మొదలుపెట్టడం చూడండి' },
} as const;

// ===========================================================================
// STAGE 1: KNOW YOUR CARDS (7 LESSONS IN EXACT ORDER)
// ===========================================================================

export type Stage1VisualType =
  | 'welcome_fan'
  | 'deck_52'
  | 'four_suits'
  | 'court_names'
  | 'ascending_sequence'
  | 'suit_exercise'
  | 'strength_exercise';

export interface Stage1ExerciseRound {
  readonly id: string;
  readonly prompt: LocalizedText;
  readonly cards: readonly Card[];
  readonly correctCardId: string;
  readonly correctFeedback: LocalizedText;
  readonly incorrectFeedback: LocalizedText;
}

export interface Stage1Lesson {
  readonly id: string;
  readonly lessonNumber: number;
  readonly title: LocalizedText;
  readonly visualType: Stage1VisualType;
  readonly instruction: LocalizedText;
  readonly introClipId: string;
  readonly correctClipId?: string;
  readonly incorrectClipId?: string;
  readonly expression: FoxyExpression;
  readonly gesture: FoxyGesture;
  readonly exerciseRounds?: readonly Stage1ExerciseRound[];
}

export const ALL_ASCENDING_RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export const STAGE_1_LESSONS: readonly Stage1Lesson[] = [
  {
    id: 's1_01_welcome',
    lessonNumber: 1,
    title: { en: 'Welcome to Cards', te: 'కార్డ్స్ ప్రపంచానికి స్వాగతం' },
    visualType: 'welcome_fan',
    instruction: {
      en: "Hi! I'm Foxy. Never played cards before? Don't worry, I'll teach you!",
      te: 'హాయ్! నేను ఫాక్సీ. ఇప్పటివరకు కార్డ్స్ ఆడలేదా? పర్లేదు, నేను నేర్పిస్తాను!',
    },
    introClipId: 's1_01_welcome_intro',
    expression: 'happy',
    gesture: 'wave',
  },
  {
    id: 's1_02_deck',
    lessonNumber: 2,
    title: { en: 'The 52-Card Deck', te: '52 కార్డ్స్ ప్యాక్' },
    visualType: 'deck_52',
    instruction: {
      en: "A deck contains 52 cards. We don't use Jokers in this game.",
      te: 'ఒక కార్డ్స్ ప్యాక్‌లో 52 కార్డ్స్ ఉంటాయి. ఈ ఆటలో జోకర్స్ వాడము.',
    },
    introClipId: 's1_02_deck_intro',
    expression: 'teaching',
    gesture: 'point',
  },
  {
    id: 's1_03_suits',
    lessonNumber: 3,
    title: { en: 'The Four Suits', te: 'నాలుగు సూట్స్' },
    visualType: 'four_suits',
    instruction: {
      en: 'There are four suits: Spades, Hearts, Clubs and Diamonds. Each suit has 13 cards.',
      te: 'మొత్తం నాలుగు సూట్స్ ఉంటాయి: స్పేడ్స్, హార్ట్స్, క్లబ్స్, డైమండ్స్. ప్రతి సూట్‌లో 13 కార్డ్స్ ఉంటాయి.',
    },
    introClipId: 's1_03_suits_intro',
    expression: 'teaching',
    gesture: 'point',
  },
  {
    id: 's1_04_card_names',
    lessonNumber: 4,
    title: { en: 'Card Names (J, Q, K, A)', te: 'కార్డ్ పేర్లు (J, Q, K, A)' },
    visualType: 'court_names',
    instruction: {
      en: 'J means Jack, Q means Queen, K means King and A means Ace.',
      te: 'J అంటే జాక్, Q అంటే క్వీన్, K అంటే కింగ్, A అంటే ఏస్.',
    },
    introClipId: 's1_04_card_names_intro',
    expression: 'happy',
    gesture: 'point',
  },
  {
    id: 's1_05_card_strength',
    lessonNumber: 5,
    title: { en: 'Card Strength (2 to A)', te: 'కార్డ్ బలం (2 నుండి A వరకు)' },
    visualType: 'ascending_sequence',
    instruction: {
      en: 'Two is the smallest card and Ace is the biggest. No suit is stronger than another—we compare cards within the same suit.',
      te: '2 అన్నింటికంటే చిన్న కార్డ్, A అన్నింటికంటే పెద్ద కార్డ్. ఏ సూట్ కూడా ఇంకో సూట్ కంటే పెద్దది కాదు—అదే సూట్‌లోనే పోలుస్తాము.',
    },
    introClipId: 's1_05_card_strength_intro',
    expression: 'teaching',
    gesture: 'point',
  },
  {
    id: 's1_06_suit_exercise',
    lessonNumber: 6,
    title: { en: 'Spot the Suit', te: 'సూట్ గుర్తుపట్టండి' },
    visualType: 'suit_exercise',
    instruction: {
      en: 'Quick check! Tap the card that matches the suit I ask for.',
      te: 'చిన్న టెస్ట్! నేను అడిగిన సూట్ కార్డ్ మీద ట్యాప్ చేయండి.',
    },
    introClipId: 's1_06_suit_exercise_intro',
    correctClipId: 's1_06_suit_exercise_correct',
    incorrectClipId: 's1_06_suit_exercise_incorrect',
    expression: 'happy',
    gesture: 'point',
    exerciseRounds: [
      {
        id: 'suit_round_hearts',
        prompt: {
          en: 'Tap the Hearts (♥) card!',
          te: 'హార్ట్స్ (♥) కార్డ్ మీద ట్యాప్ చేయండి!',
        },
        cards: [
          makeCard('spades', 8),
          makeCard('hearts', 12),
          makeCard('clubs', 5),
          makeCard('diamonds', 10),
        ],
        correctCardId: 'hearts-12',
        correctFeedback: {
          en: 'Nice job! Q♥ is a Heart—look at the red heart symbol.',
          te: 'సూపర్! Q♥ అనేది హార్ట్స్ కార్డ్—ఎర్ర గుండె గుర్తు బాగా గుర్తుపట్టారు.',
        },
        incorrectFeedback: {
          en: 'Almost! Look for the red heart symbol (♥) and tap again.',
          te: 'దగ్గరలో ఉన్నారు! ఎర్ర హార్ట్ గుర్తు (♥) ఉన్న కార్డ్ చూసి మళ్ళీ ట్యాప్ చేయండి.',
        },
      },
      {
        id: 'suit_round_spades',
        prompt: {
          en: 'Great! Now tap the Spades (♠) card!',
          te: 'భలే! ఇప్పుడు స్పేడ్స్ (♠) కార్డ్ మీద ట్యాప్ చేయండి!',
        },
        cards: [
          makeCard('diamonds', 6),
          makeCard('clubs', 11),
          makeCard('spades', 14),
          makeCard('hearts', 4),
        ],
        correctCardId: 'spades-14',
        correctFeedback: {
          en: 'Spot on! That is the Ace of Spades (A♠)—you will see it a lot!',
          te: 'అదిరిపోయింది! అదే స్పేడ్స్ ఏస్ (A♠)—ఆట దీనితోనే మొదలవుతుంది!',
        },
        incorrectFeedback: {
          en: 'Try again! Look for the black pointed Spade symbol (♠).',
          te: 'మళ్ళీ ప్రయత్నించండి! నల్లని స్పేడ్ గుర్తు (♠) ఉన్న కార్డ్ ట్యాప్ చేయండి.',
        },
      },
    ],
  },
  {
    id: 's1_07_strength_exercise',
    lessonNumber: 7,
    title: { en: 'Which Card Is Bigger?', te: 'ఏ కార్డ్ పెద్దది?' },
    visualType: 'strength_exercise',
    instruction: {
      en: 'Now compare two cards of the same suit. Tap the stronger card!',
      te: 'ఇప్పుడు ఒకే సూట్‌లోని రెండు కార్డ్స్ చూడండి. పెద్ద కార్డ్ మీద ట్యాప్ చేయండి!',
    },
    introClipId: 's1_07_strength_exercise_intro',
    correctClipId: 's1_07_strength_exercise_correct',
    incorrectClipId: 's1_07_strength_exercise_incorrect',
    expression: 'teaching',
    gesture: 'point',
    exerciseRounds: [
      {
        id: 'strength_round_1',
        prompt: {
          en: 'Between 7♥ and K♥, tap the stronger card!',
          te: '7♥ మరియు K♥ లో ఏది పెద్ద కార్డ్? ట్యాప్ చేయండి!',
        },
        cards: [makeCard('hearts', 7), makeCard('hearts', 13)],
        correctCardId: 'hearts-13',
        correctFeedback: {
          en: 'Yes! King (K) is much stronger than 7.',
          te: 'కరెక్ట్! కింగ్ (K) 7 కంటే చాలా పెద్దది.',
        },
        incorrectFeedback: {
          en: 'Remember, K (King) comes way after 7! Tap the stronger card.',
          te: '7 తర్వాత చాలా ముందుకు K (కింగ్) వస్తుంది! పెద్ద కార్డ్ ట్యాప్ చేయండి.',
        },
      },
      {
        id: 'strength_round_2',
        prompt: {
          en: 'Last check! Between Q♠ and A♠, tap the biggest card!',
          te: 'చివరి ప్రశ్న! Q♠ మరియు A♠ లో అన్నింటికంటే పెద్ద కార్డ్ ఏది?',
        },
        cards: [makeCard('spades', 12), makeCard('spades', 14)],
        correctCardId: 'spades-14',
        correctFeedback: {
          en: 'Spot on! Ace (A) is the biggest card of every suit. Stage 1 complete!',
          te: 'సూపర్! ప్రతి సూట్‌లోనూ ఏస్ (A) అన్నింటికంటే పెద్దది. దశ 1 పూర్తయింది!',
        },
        incorrectFeedback: {
          en: 'Close! Queen is strong, but Ace (A) beats every card. Try again!',
          te: 'క్వీన్ పెద్దదే, కానీ ఏస్ (A) అన్నింటికంటే పెద్దది. మళ్ళీ ట్యాప్ చేయండి!',
        },
      },
    ],
  },
];

export function evaluateStage1Exercise(
  lesson: Stage1Lesson,
  roundIndex: number,
  chosenCardId: string
): {
  readonly accepted: boolean;
  readonly feedback: LocalizedText;
  readonly voiceClipId?: string;
} {
  const round = lesson.exerciseRounds?.[roundIndex];
  if (!round) {
    return {
      accepted: true,
      feedback: lesson.instruction,
      voiceClipId: lesson.correctClipId,
    };
  }
  if (chosenCardId === round.correctCardId) {
    return {
      accepted: true,
      feedback: round.correctFeedback,
      voiceClipId: lesson.correctClipId,
    };
  }
  return {
    accepted: false,
    feedback: round.incorrectFeedback,
    voiceClipId: lesson.incorrectClipId,
  };
}

// ===========================================================================
// STAGE 2: LEARN LAST DONKEY (13 LESSONS IN EXACT ORDER)
// ===========================================================================

export interface TutorialSeatSnapshot {
  readonly id: 'you' | 'chotu' | 'surili';
  readonly name: LocalizedText;
  readonly avatarId: string;
  readonly cardCount: number;
  readonly statusLabel?: LocalizedText;
  readonly isSafe?: boolean;
  readonly isDonkey?: boolean;
  readonly isActiveTurn?: boolean;
  readonly penaltyDelta?: number | null;
}

export interface TutorialTrickPlay {
  readonly seatId: 'you' | 'chotu' | 'surili';
  readonly playerName: LocalizedText;
  readonly card: Card;
  readonly isCut?: boolean;
  readonly isHighestLed?: boolean;
}

export interface TutorialQuizOption {
  readonly id: string;
  readonly label: LocalizedText;
  readonly sublabel: LocalizedText;
  readonly isCorrect: boolean;
}

export interface Stage2LessonOutcome {
  readonly speech: LocalizedText;
  readonly voiceClipId: string;
  readonly expression: FoxyExpression;
  readonly gesture: FoxyGesture;
  readonly bannerTitle: LocalizedText;
  readonly bannerTone: 'success' | 'failed' | 'warning' | 'donkey';
  readonly seatsAfter: readonly TutorialSeatSnapshot[];
  readonly centerPlaysAfter: readonly TutorialTrickPlay[];
  readonly cardsVanished?: boolean;
  readonly playerHandAfter: readonly Card[];
  readonly sfx: 'success' | 'failed' | 'card' | 'gameover';
}

export type Stage2LessonKind =
  | 'demo_objective'
  | 'demo_distribution'
  | 'demo_clockwise'
  | 'demo_collector_leads'
  | 'play_card'
  | 'quiz';

export interface Stage2Lesson {
  readonly id: string;
  readonly lessonNumber: number;
  readonly ruleKey:
    | 'objective'
    | 'distribution'
    | 'starting'
    | 'playing_order'
    | 'following_suit'
    | 'completed_round'
    | 'next_leader'
    | 'rang_vapas'
    | 'collecting_cards'
    | 'starting_again'
    | 'finishing_safe'
    | 're_entry'
    | 'last_donkey';
  readonly title: LocalizedText;
  readonly kind: Stage2LessonKind;
  readonly introSpeech: LocalizedText;
  readonly introClipId: string;
  readonly introExpression: FoxyExpression;
  readonly introGesture: FoxyGesture;
  readonly ledSuit: Suit | null;
  readonly seats: readonly TutorialSeatSnapshot[];
  readonly centerPlays: readonly TutorialTrickPlay[];
  readonly playerHand: readonly Card[];
  readonly acceptedCardIds?: readonly string[];
  readonly acceptAnyCard?: boolean;
  readonly highlightedCardIds?: readonly string[];
  readonly quizOptions?: readonly TutorialQuizOption[];
  readonly wrongMoveSpeech?: LocalizedText;
  readonly wrongMoveClipId?: string;
  readonly buildOutcome?: (chosenId?: string) => Stage2LessonOutcome;
}

const YOU_SEAT = {
  id: 'you' as const,
  name: { en: 'You', te: 'మీరు' },
  avatarId: 'solar-knight',
};

const CHOTU_SEAT = {
  id: 'chotu' as const,
  name: { en: 'Chotu', te: 'చోటు' },
  avatarId: 'chotu-chaiwala',
};

const SURILI_SEAT = {
  id: 'surili' as const,
  name: { en: 'Surili', te: 'సురిలీ' },
  avatarId: 'surili',
};

const L3_HAND: readonly Card[] = [
  makeCard('spades', 14),
  makeCard('hearts', 13),
  makeCard('diamonds', 8),
  makeCard('clubs', 5),
];

const L5_HAND: readonly Card[] = [
  makeCard('hearts', 9),
  makeCard('hearts', 3),
  makeCard('clubs', 13),
  makeCard('diamonds', 6),
];

const L6_HAND: readonly Card[] = [
  makeCard('diamonds', 13),
  makeCard('clubs', 8),
  makeCard('spades', 4),
];

const L7_HAND: readonly Card[] = [
  makeCard('clubs', 8),
  makeCard('hearts', 5),
  makeCard('spades', 11),
];

const L8_HAND: readonly Card[] = [
  makeCard('diamonds', 14),
  makeCard('hearts', 12),
  makeCard('spades', 7),
];

export const STAGE_2_LESSONS: readonly Stage2Lesson[] = [
  // 1. Objective
  {
    id: 's2_01_objective',
    lessonNumber: 1,
    ruleKey: 'objective',
    title: { en: 'The Goal', te: 'ఆట లక్ష్యం' },
    kind: 'demo_objective',
    introSpeech: {
      en: "Empty your hand before the end to become Safe—you don't need to finish first. Only the last player left holding cards becomes the Donkey!",
      te: 'ముందుగా అయిపోవాల్సిన అవసరం లేదు, చివరికి ముందే మీ కార్డ్స్ అన్నీ అయిపోతే మీరు సేఫ్ అవుతారు. చివరగా కార్డ్స్ మిగిలిన వాళ్ళు మాత్రమే డాంకీ అవుతారు!',
    },
    introClipId: 's2_01_objective_intro',
    introExpression: 'happy',
    introGesture: 'wave',
    ledSuit: null,
    seats: [
      { ...YOU_SEAT, cardCount: 0, isSafe: true, statusLabel: { en: 'Safe!', te: 'సేఫ్!' } },
      { ...SURILI_SEAT, cardCount: 0, isSafe: true, statusLabel: { en: 'Safe!', te: 'సేఫ్!' } },
      { ...CHOTU_SEAT, cardCount: 3, isDonkey: true, statusLabel: { en: 'Donkey', te: 'డాంకీ' } },
    ],
    centerPlays: [],
    playerHand: [],
  },

  // 2. Distribution
  {
    id: 's2_02_distribution',
    lessonNumber: 2,
    ruleKey: 'distribution',
    title: { en: 'Sharing the 52 Cards', te: '52 కార్డ్స్ పంచడం' },
    kind: 'demo_distribution',
    introSpeech: {
      en: 'All 52 cards are shared among players as evenly as possible. With 3 players, hands start at 18, 17, and 17 cards.',
      te: 'మొత్తం 52 కార్డ్స్ అందరికీ వీలైనంత సమానంగా పంచుతారు. ముగ్గురు ఆడితే 18, 17, 17 కార్డ్స్ వస్తాయి.',
    },
    introClipId: 's2_02_distribution_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: null,
    seats: [
      { ...YOU_SEAT, cardCount: 18, statusLabel: { en: '18 cards', te: '18 కార్డ్స్' } },
      { ...CHOTU_SEAT, cardCount: 17, statusLabel: { en: '17 cards', te: '17 కార్డ్స్' } },
      { ...SURILI_SEAT, cardCount: 17, statusLabel: { en: '17 cards', te: '17 కార్డ్స్' } },
    ],
    centerPlays: [],
    playerHand: [],
  },

  // 3. Starting (A♠)
  {
    id: 's2_03_starting',
    lessonNumber: 3,
    ruleKey: 'starting',
    title: { en: 'Starting with A♠', te: 'A♠ తో మొదలుపెట్టడం' },
    kind: 'play_card',
    introSpeech: {
      en: 'Whoever holds the Ace of Spades must play it first. Tap your glowing Ace of Spades to start!',
      te: 'స్పేడ్స్ ఏస్ (A♠) ఎవరి దగ్గర ఉంటే వాళ్లే ముందుగా అది వేయాలి. మెరుస్తున్న A♠ కార్డ్ ట్యాప్ చేయండి!',
    },
    introClipId: 's2_03_starting_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: null,
    seats: [
      { ...YOU_SEAT, cardCount: 4, isActiveTurn: true, statusLabel: { en: 'Starts first', te: 'మొదట వేస్తారు' } },
      { ...CHOTU_SEAT, cardCount: 4 },
      { ...SURILI_SEAT, cardCount: 4 },
    ],
    centerPlays: [],
    playerHand: L3_HAND,
    acceptedCardIds: ['spades-14'],
    highlightedCardIds: ['spades-14'],
    wrongMoveSpeech: {
      en: 'Nice try! Only the Ace of Spades can start the game—tap the glowing A♠.',
      te: 'మళ్ళీ చూడండి! ఆట మొదలుపెట్టడానికి A♠ మాత్రమే వేయాలి. మెరుస్తున్న A♠ ట్యాప్ చేయండి.',
    },
    wrongMoveClipId: 's2_03_starting_incorrect',
    buildOutcome: () => ({
      speech: {
        en: 'Great start! You played the Ace of Spades and opened the game.',
        te: 'అదిరిపోయింది! స్పేడ్స్ ఏస్‌తో ఆట మొదలైంది.',
      },
      voiceClipId: 's2_03_starting_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: { en: 'A♠ Started the Game!', te: 'A♠ తో ఆట మొదలైంది!' },
      bannerTone: 'success',
      seatsAfter: [
        { ...YOU_SEAT, cardCount: 3, statusLabel: { en: 'Played A♠', te: 'A♠ వేశారు' } },
        { ...CHOTU_SEAT, cardCount: 4, isActiveTurn: true },
        { ...SURILI_SEAT, cardCount: 4 },
      ],
      centerPlaysAfter: [
        {
          seatId: 'you',
          playerName: YOU_SEAT.name,
          card: makeCard('spades', 14),
          isHighestLed: true,
        },
      ],
      playerHandAfter: L3_HAND.filter((c) => c.id !== 'spades-14'),
      sfx: 'card',
    }),
  },

  // 4. Playing Order (Clockwise Arrows)
  {
    id: 's2_04_playing_order',
    lessonNumber: 4,
    ruleKey: 'playing_order',
    title: { en: 'Clockwise Turns', te: 'గడియారం దిశలో వంతులు' },
    kind: 'demo_clockwise',
    introSpeech: {
      en: 'Players take turns going clockwise around the table. Follow the moving arrows!',
      te: 'టేబుల్ చుట్టూ గడియారం తిరిగే దిశలో ఒక్కొక్కరి వంతు వస్తుంది. బాణాలు ఎలా కదులుతున్నాయో చూడండి!',
    },
    introClipId: 's2_04_playing_order_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: null,
    seats: [
      { ...YOU_SEAT, cardCount: 4 },
      { ...CHOTU_SEAT, cardCount: 4 },
      { ...SURILI_SEAT, cardCount: 4 },
    ],
    centerPlays: [],
    playerHand: [],
  },

  // 5. Following Suit
  {
    id: 's2_05_following_suit',
    lessonNumber: 5,
    ruleKey: 'following_suit',
    title: { en: 'Matching the Starting Suit', te: 'అదే సూట్ వేయాలి' },
    kind: 'play_card',
    introSpeech: {
      en: 'Surili played a Heart, and you hold Hearts. You must follow the starting suit only if you have cards of that suit—tap a Heart!',
      te: 'సురిలీ హార్ట్ కార్డ్ వేసింది, మీ దగ్గర కూడా హార్ట్స్ ఉన్నాయి. మొదటి సూట్ కార్డ్స్ మీ దగ్గర ఉన్నప్పుడే ఆ సూట్ వేయాలి—ఒక హార్ట్ ట్యాప్ చేయండి!',
    },
    introClipId: 's2_05_following_suit_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'hearts',
    seats: [
      { ...YOU_SEAT, cardCount: 4, isActiveTurn: true },
      { ...CHOTU_SEAT, cardCount: 4 },
      { ...SURILI_SEAT, cardCount: 3, statusLabel: { en: 'Played Q♥', te: 'Q♥ వేసింది' } },
    ],
    centerPlays: [
      {
        seatId: 'surili',
        playerName: SURILI_SEAT.name,
        card: makeCard('hearts', 12),
        isHighestLed: true,
      },
    ],
    playerHand: L5_HAND,
    acceptedCardIds: ['hearts-9', 'hearts-3'],
    highlightedCardIds: ['hearts-9', 'hearts-3'],
    wrongMoveSpeech: {
      en: 'Hold on! You still have Hearts in your hand, so you must play a Heart.',
      te: 'ఆగండి! మీ చేతిలో ఇంకా హార్ట్స్ ఉన్నాయి కాబట్టి, హార్ట్ కార్డే వేయాలి.',
    },
    wrongMoveClipId: 's2_05_following_suit_incorrect',
    buildOutcome: (chosenId) => {
      const chosen = L5_HAND.find((c) => c.id === chosenId) ?? L5_HAND[0];
      return {
        speech: {
          en: 'Well done! You matched the starting suit cleanly.',
          te: 'భలే! అదే సూట్ కార్డ్ కరెక్ట్‌గా వేశారు.',
        },
        voiceClipId: 's2_05_following_suit_correct',
        expression: 'happy',
        gesture: 'cheer',
        bannerTitle: { en: 'Matched Hearts Cleanly!', te: 'హార్ట్స్ కరెక్ట్‌గా వేశారు!' },
        bannerTone: 'success',
        seatsAfter: [
          { ...YOU_SEAT, cardCount: 3 },
          { ...CHOTU_SEAT, cardCount: 4, isActiveTurn: true },
          { ...SURILI_SEAT, cardCount: 3 },
        ],
        centerPlaysAfter: [
          {
            seatId: 'surili',
            playerName: SURILI_SEAT.name,
            card: makeCard('hearts', 12),
            isHighestLed: true,
          },
          {
            seatId: 'you',
            playerName: YOU_SEAT.name,
            card: chosen,
          },
        ],
        playerHandAfter: L5_HAND.filter((c) => c.id !== chosen.id),
        sfx: 'card',
      };
    },
  },

  // 6. Completed Round (Cards Disappear Permanently)
  {
    id: 's2_06_completed_round',
    lessonNumber: 6,
    ruleKey: 'completed_round',
    title: { en: 'When Cards Disappear', te: 'కార్డ్స్ ఎప్పుడు మాయమవుతాయి' },
    kind: 'play_card',
    introSpeech: {
      en: 'Everyone is playing Diamonds in this round. Tap your King of Diamonds to finish the round!',
      te: 'ఈ రౌండ్‌లో అందరూ డైమండ్స్ వేశారు. మీ K♦ వేసి రౌండ్ పూర్తి చేయండి!',
    },
    introClipId: 's2_06_completed_round_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'diamonds',
    seats: [
      { ...YOU_SEAT, cardCount: 3, isActiveTurn: true },
      { ...CHOTU_SEAT, cardCount: 3, statusLabel: { en: 'Played 10♦', te: '10♦ వేశాడు' } },
      { ...SURILI_SEAT, cardCount: 3, statusLabel: { en: 'Played 7♦', te: '7♦ వేసింది' } },
    ],
    centerPlays: [
      {
        seatId: 'chotu',
        playerName: CHOTU_SEAT.name,
        card: makeCard('diamonds', 10),
        isHighestLed: true,
      },
      {
        seatId: 'surili',
        playerName: SURILI_SEAT.name,
        card: makeCard('diamonds', 7),
      },
    ],
    playerHand: L6_HAND,
    acceptedCardIds: ['diamonds-13'],
    highlightedCardIds: ['diamonds-13'],
    wrongMoveSpeech: {
      en: 'Tap your glowing King of Diamonds so everyone matches the same suit!',
      te: 'అందరూ ఒకే సూట్ వేయడానికి మెరుస్తున్న K♦ కార్డ్ ట్యాప్ చేయండి!',
    },
    wrongMoveClipId: 's2_06_completed_round_incorrect',
    buildOutcome: () => ({
      speech: {
        en: 'Poof! Because everyone matched Diamonds, all played cards disappear forever.',
        te: 'మాయమైపోయాయి! అందరూ అదే సూట్ వేశారు కాబట్టి ఆ కార్డ్స్ అన్నీ శాశ్వతంగా వెళ్ళిపోతాయి.',
      },
      voiceClipId: 's2_06_completed_round_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: { en: 'All 3 Cards Disappeared Forever!', te: '3 కార్డ్స్ శాశ్వతంగా మాయమయ్యాయి!' },
      bannerTone: 'success',
      seatsAfter: [
        { ...YOU_SEAT, cardCount: 2, statusLabel: { en: 'Played K♦', te: 'K♦ వేశారు' } },
        { ...CHOTU_SEAT, cardCount: 3 },
        { ...SURILI_SEAT, cardCount: 3 },
      ],
      centerPlaysAfter: [],
      cardsVanished: true,
      playerHandAfter: L6_HAND.filter((c) => c.id !== 'diamonds-13'),
      sfx: 'success',
    }),
  },

  // 7. Next Leader (Highest Card Starts Next Round)
  {
    id: 's2_07_next_leader',
    lessonNumber: 7,
    ruleKey: 'next_leader',
    title: { en: 'Who Starts Next', te: 'తర్వాతి రౌండ్ ఎవరు మొదలుపెడతారు' },
    kind: 'play_card',
    introSpeech: {
      en: 'Your King was the highest Diamond, so you start the next round! Tap any card to lead.',
      te: 'మీ K♦ అన్నింటికంటే పెద్ద డైమండ్ కాబట్టి, తర్వాతి రౌండ్ మీరే మొదలుపెట్టాలి! మీకు నచ్చిన కార్డ్ వేయండి.',
    },
    introClipId: 's2_07_next_leader_intro',
    introExpression: 'happy',
    introGesture: 'wave',
    ledSuit: null,
    seats: [
      { ...YOU_SEAT, cardCount: 3, isActiveTurn: true, statusLabel: { en: 'Your Lead', te: 'మీరే మొదలు' } },
      { ...CHOTU_SEAT, cardCount: 3 },
      { ...SURILI_SEAT, cardCount: 3 },
    ],
    centerPlays: [],
    playerHand: L7_HAND,
    acceptAnyCard: true,
    highlightedCardIds: L7_HAND.map((c) => c.id),
    buildOutcome: (chosenId) => {
      const chosen = L7_HAND.find((c) => c.id === chosenId) ?? L7_HAND[0];
      const suit = SUIT_LABELS[chosen.suit];
      return {
        speech: {
          en: 'Nice lead! Everyone else must follow the suit you picked if they hold cards of that suit.',
          te: 'చాలా బాగుంది! మిగతా వాళ్ళ దగ్గర మీరు వేసిన సూట్ కార్డ్స్ ఉంటే, వాళ్ళు అదే సూట్ వేయాలి.',
        },
        voiceClipId: 's2_07_next_leader_correct',
        expression: 'happy',
        gesture: 'cheer',
        bannerTitle: {
          en: `You Started with ${suit.en} (${suit.symbol})!`,
          te: `${suit.te} (${suit.symbol}) తో మొదలుపెట్టారు!`,
        },
        bannerTone: 'success',
        seatsAfter: [
          { ...YOU_SEAT, cardCount: 2 },
          { ...CHOTU_SEAT, cardCount: 3, isActiveTurn: true },
          { ...SURILI_SEAT, cardCount: 3 },
        ],
        centerPlaysAfter: [
          {
            seatId: 'you',
            playerName: YOU_SEAT.name,
            card: chosen,
            isHighestLed: true,
          },
        ],
        playerHandAfter: L7_HAND.filter((c) => c.id !== chosen.id),
        sfx: 'card',
      };
    },
  },

  // 8. Rang Vapas (Cutting a Round)
  {
    id: 's2_08_rang_vapas',
    lessonNumber: 8,
    ruleKey: 'rang_vapas',
    title: { en: 'Cutting a Round (Rang Vapas)', te: 'రౌండ్ కట్ చేయడం (రంగ్ వాపస్)' },
    kind: 'play_card',
    introSpeech: {
      en: "Chotu played a Club, but you have no Clubs. Play any other suit to stop the round—that's Rang Vapas!",
      te: 'చోటు క్లబ్ కార్డ్ వేశాడు, కానీ మీ దగ్గర క్లబ్స్ లేవు. వేరే సూట్ కార్డ్ వేస్తే రౌండ్ అక్కడికక్కడే ఆగిపోతుంది—దీన్నే రంగ్ వాపస్ అంటారు!',
    },
    introClipId: 's2_08_rang_vapas_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'clubs',
    seats: [
      { ...YOU_SEAT, cardCount: 3, isActiveTurn: true, statusLabel: { en: 'No Clubs!', te: 'క్లబ్స్ లేవు!' } },
      { ...CHOTU_SEAT, cardCount: 3, statusLabel: { en: 'Played K♣', te: 'K♣ వేశాడు' } },
      { ...SURILI_SEAT, cardCount: 3, statusLabel: { en: 'Played 6♣', te: '6♣ వేసింది' } },
    ],
    centerPlays: [
      {
        seatId: 'chotu',
        playerName: CHOTU_SEAT.name,
        card: makeCard('clubs', 13),
        isHighestLed: true,
      },
      {
        seatId: 'surili',
        playerName: SURILI_SEAT.name,
        card: makeCard('clubs', 6),
      },
    ],
    playerHand: L8_HAND,
    acceptAnyCard: true,
    highlightedCardIds: ['diamonds-14'],
    buildOutcome: (chosenId) => {
      const chosen = L8_HAND.find((c) => c.id === chosenId) ?? L8_HAND[0];
      return {
        speech: {
          en: 'Rang Vapas! Playing a different suit cut the round immediately.',
          te: 'రంగ్ వాపస్! వేరే సూట్ వేయగానే రౌండ్ అక్కడికక్కడే కట్ అయింది.',
        },
        voiceClipId: 's2_08_rang_vapas_correct',
        expression: 'laughing',
        gesture: 'cheer',
        bannerTitle: { en: 'Rang Vapas · Round Stopped!', te: 'రంగ్ వాపస్ · రౌండ్ కట్ అయింది!' },
        bannerTone: 'failed',
        seatsAfter: [
          { ...YOU_SEAT, cardCount: 2, statusLabel: { en: 'Cut the round!', te: 'కట్ చేశారు!' } },
          { ...CHOTU_SEAT, cardCount: 3 },
          { ...SURILI_SEAT, cardCount: 3 },
        ],
        centerPlaysAfter: [
          {
            seatId: 'chotu',
            playerName: CHOTU_SEAT.name,
            card: makeCard('clubs', 13),
            isHighestLed: true,
          },
          {
            seatId: 'surili',
            playerName: SURILI_SEAT.name,
            card: makeCard('clubs', 6),
          },
          {
            seatId: 'you',
            playerName: YOU_SEAT.name,
            card: chosen,
            isCut: true,
          },
        ],
        playerHandAfter: L8_HAND.filter((c) => c.id !== chosen.id),
        sfx: 'failed',
      };
    },
  },

  // 9. Collecting Cards
  {
    id: 's2_09_collecting_cards',
    lessonNumber: 9,
    ruleKey: 'collecting_cards',
    title: { en: 'Who Collects the Cards', te: 'కార్డ్స్ ఎవరు తీసుకుంటారు' },
    kind: 'quiz',
    introSpeech: {
      en: 'Whoever played the highest card of the starting suit takes all cards on the table. Tap who collects them!',
      te: 'మొదట వేసిన సూట్‌లో పెద్ద కార్డ్ ఎవరు వేశారో, వాళ్ళే టేబుల్ మీద ఉన్న కార్డ్స్ అన్నీ తీసుకోవాలి. ఎవరు తీసుకుంటారో ట్యాప్ చేయండి!',
    },
    introClipId: 's2_09_collecting_cards_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'clubs',
    seats: [
      { ...YOU_SEAT, cardCount: 2, statusLabel: { en: 'Cut with A♦', te: 'A♦ తో కట్' } },
      { ...CHOTU_SEAT, cardCount: 3, statusLabel: { en: 'Played K♣', te: 'K♣ వేశాడు' } },
      { ...SURILI_SEAT, cardCount: 3, statusLabel: { en: 'Played 6♣', te: '6♣ వేసింది' } },
    ],
    centerPlays: [
      {
        seatId: 'chotu',
        playerName: CHOTU_SEAT.name,
        card: makeCard('clubs', 13),
        isHighestLed: true,
      },
      {
        seatId: 'surili',
        playerName: SURILI_SEAT.name,
        card: makeCard('clubs', 6),
      },
      {
        seatId: 'you',
        playerName: YOU_SEAT.name,
        card: makeCard('diamonds', 14),
        isCut: true,
      },
    ],
    playerHand: [makeCard('hearts', 12), makeCard('spades', 7)],
    quizOptions: [
      {
        id: 'chotu',
        label: { en: 'Chotu (K♣)', te: 'చోటు (K♣)' },
        sublabel: { en: 'Highest Club (starting suit)', te: 'మొదటి సూట్‌లో పెద్ద కార్డ్' },
        isCorrect: true,
      },
      {
        id: 'surili',
        label: { en: 'Surili (6♣)', te: 'సురిలీ (6♣)' },
        sublabel: { en: 'Smaller Club', te: 'చిన్న క్లబ్ కార్డ్' },
        isCorrect: false,
      },
      {
        id: 'you',
        label: { en: 'You (A♦)', te: 'మీరు (A♦)' },
        sublabel: { en: 'Played the cutting card', te: 'కట్ చేసిన కార్డ్' },
        isCorrect: false,
      },
    ],
    wrongMoveSpeech: {
      en: 'Look at the original suit—Clubs! Who played the highest Club card?',
      te: 'మొదటి సూట్ క్లబ్స్ చూడండి! అన్నింటికంటే పెద్ద క్లబ్ కార్డ్ ఎవరు వేశారు?',
    },
    wrongMoveClipId: 's2_09_collecting_cards_incorrect',
    buildOutcome: () => ({
      speech: {
        en: 'Right! Chotu played the highest Club (K♣), so he collects all 3 cards—including your cutting card.',
        te: 'కరెక్ట్! చోటు పెద్ద క్లబ్ (K♣) వేశాడు కాబట్టి, మీ కట్ కార్డ్‌తో సహా 3 కార్డ్స్ చోటు తీసుకుంటాడు.',
      },
      voiceClipId: 's2_09_collecting_cards_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: { en: 'Chotu Collects All 3 Cards (+3)!', te: 'చోటు మొత్తం 3 కార్డ్స్ తీసుకున్నాడు (+3)!' },
      bannerTone: 'warning',
      seatsAfter: [
        { ...YOU_SEAT, cardCount: 2 },
        {
          ...CHOTU_SEAT,
          cardCount: 6,
          penaltyDelta: 3,
          statusLabel: { en: 'Collected +3 cards', te: '+3 కార్డ్స్ తీసుకున్నాడు' },
        },
        { ...SURILI_SEAT, cardCount: 3 },
      ],
      centerPlaysAfter: [],
      playerHandAfter: [makeCard('hearts', 12), makeCard('spades', 7)],
      sfx: 'success',
    }),
  },

  // 10. Starting Again (Collector Leads Next Round)
  {
    id: 's2_10_starting_again',
    lessonNumber: 10,
    ruleKey: 'starting_again',
    title: { en: 'Collector Starts Next', te: 'తీసుకున్న వాళ్ళే మళ్ళీ మొదలు' },
    kind: 'demo_collector_leads',
    introSpeech: {
      en: 'The player who collected the cards starts the next round. Tap to watch Chotu play first!',
      te: 'కార్డ్స్ తీసుకున్న వాళ్ళే తర్వాతి రౌండ్ మొదలుపెడతారు. చోటు ఎలా మొదలుపెడతాడో చూడటానికి ట్యాప్ చేయండి!',
    },
    introClipId: 's2_10_starting_again_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: null,
    seats: [
      { ...YOU_SEAT, cardCount: 2 },
      { ...CHOTU_SEAT, cardCount: 6, isActiveTurn: true, statusLabel: { en: 'Starts next round', te: 'తర్వాతి రౌండ్ మొదలు' } },
      { ...SURILI_SEAT, cardCount: 3 },
    ],
    centerPlays: [],
    playerHand: [makeCard('hearts', 12), makeCard('spades', 7)],
    buildOutcome: () => ({
      speech: {
        en: 'See? Chotu picked up the cards, so he leads the fresh round with any card he wants.',
        te: 'చూశారా? చోటు కార్డ్స్ తీసుకున్నాడు కాబట్టి, కొత్త రౌండ్ తనకు నచ్చిన కార్డ్‌తో మొదలుపెట్టాడు.',
      },
      voiceClipId: 's2_10_starting_again_correct',
      expression: 'happy',
      gesture: 'cheer',
      bannerTitle: { en: 'Chotu Led 9♥ to Start Next Round!', te: 'చోటు 9♥ తో కొత్త రౌండ్ మొదలుపెట్టాడు!' },
      bannerTone: 'success',
      seatsAfter: [
        { ...YOU_SEAT, cardCount: 2 },
        { ...CHOTU_SEAT, cardCount: 5, statusLabel: { en: 'Led 9♥', te: '9♥ వేశాడు' } },
        { ...SURILI_SEAT, cardCount: 3, isActiveTurn: true },
      ],
      centerPlaysAfter: [
        {
          seatId: 'chotu',
          playerName: CHOTU_SEAT.name,
          card: makeCard('hearts', 9),
          isHighestLed: true,
        },
      ],
      playerHandAfter: [makeCard('hearts', 12), makeCard('spades', 7)],
      sfx: 'card',
    }),
  },

  // 11. Finishing Safely
  {
    id: 's2_11_finishing_safe',
    lessonNumber: 11,
    ruleKey: 'finishing_safe',
    title: { en: 'Finishing Safely', te: 'సేఫ్ అవ్వడం' },
    kind: 'play_card',
    introSpeech: {
      en: 'Everyone matched Spades, and 5♠ is your last card. Play it to finish with zero cards!',
      te: 'అందరూ స్పేడ్స్ వేశారు, 5♠ మీ చివరి కార్డ్. అది వేసి మీ చేయి ఖాళీ చేయండి!',
    },
    introClipId: 's2_11_finishing_safe_intro',
    introExpression: 'happy',
    introGesture: 'wave',
    ledSuit: 'spades',
    seats: [
      { ...YOU_SEAT, cardCount: 1, isActiveTurn: true, statusLabel: { en: 'Last card!', te: 'చివరి కార్డ్!' } },
      { ...CHOTU_SEAT, cardCount: 2, statusLabel: { en: 'Played J♠', te: 'J♠ వేశాడు' } },
      { ...SURILI_SEAT, cardCount: 2, statusLabel: { en: 'Played 8♠', te: '8♠ వేసింది' } },
    ],
    centerPlays: [
      {
        seatId: 'chotu',
        playerName: CHOTU_SEAT.name,
        card: makeCard('spades', 11),
        isHighestLed: true,
      },
      {
        seatId: 'surili',
        playerName: SURILI_SEAT.name,
        card: makeCard('spades', 8),
      },
    ],
    playerHand: [makeCard('spades', 5)],
    acceptedCardIds: ['spades-5'],
    highlightedCardIds: ['spades-5'],
    buildOutcome: () => ({
      speech: {
        en: "You have no cards left after the round resolved, so you're Safe! You don't need to finish first, and you still finish Safe even if someone cuts the round, as long as you don't collect the cards.",
        te: 'రౌండ్ పూర్తయ్యాక మీ దగ్గర కార్డ్స్ ఏమీ లేవు కాబట్టి మీరు సేఫ్ అయ్యారు! ముందుగా అయిపోవాల్సిన అవసరం లేదు—ఎవరైనా రౌండ్ కట్ చేసినా, మీరు కార్డ్స్ తీసుకోకపోతే సేఫ్ అవుతారు.',
      },
      voiceClipId: 's2_11_finishing_safe_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: { en: 'Zero Cards Left · You Are SAFE!', te: 'కార్డ్స్ అయిపోయాయి · మీరు సేఫ్!' },
      bannerTone: 'success',
      seatsAfter: [
        { ...YOU_SEAT, cardCount: 0, isSafe: true, statusLabel: { en: 'Safe!', te: 'సేఫ్!' } },
        { ...CHOTU_SEAT, cardCount: 2 },
        { ...SURILI_SEAT, cardCount: 2 },
      ],
      centerPlaysAfter: [],
      cardsVanished: true,
      playerHandAfter: [],
      sfx: 'success',
    }),
  },

  // 12. Re-Entry
  {
    id: 's2_12_reentry',
    lessonNumber: 12,
    ruleKey: 're_entry',
    title: { en: 'Watch Out: Re-Entry!', te: 'జాగ్రత్త: మళ్ళీ ఆటలోకి (రీ-ఎంట్రీ)!' },
    kind: 'play_card',
    introSpeech: {
      en: "Even if someone cuts the round, you finish Safe as long as you don't collect the cards. Tap your last card (A♥) to see what happens when you do collect them!",
      te: 'ఎవరైనా రౌండ్ కట్ చేసినా, మీరు కార్డ్స్ తీసుకోకపోతే సేఫ్ అవుతారు. కానీ మీరే కార్డ్స్ తీసుకోవాల్సి వస్తే ఏమవుతుందో మీ చివరి కార్డ్ A♥ వేసి చూడండి!',
    },
    introClipId: 's2_12_reentry_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'hearts',
    seats: [
      { ...YOU_SEAT, cardCount: 1, isActiveTurn: true, statusLabel: { en: 'Last card', te: 'చివరి కార్డ్' } },
      { ...CHOTU_SEAT, cardCount: 2, statusLabel: { en: 'Played 8♥', te: '8♥ వేశాడు' } },
      { ...SURILI_SEAT, cardCount: 2, statusLabel: { en: 'Plays after you', te: 'తర్వాత వేస్తుంది' } },
    ],
    centerPlays: [
      {
        seatId: 'chotu',
        playerName: CHOTU_SEAT.name,
        card: makeCard('hearts', 8),
        isHighestLed: true,
      },
    ],
    playerHand: [makeCard('hearts', 14)],
    acceptedCardIds: ['hearts-14'],
    highlightedCardIds: ['hearts-14'],
    buildOutcome: () => ({
      speech: {
        en: 'Surili cut the round! Since your A♥ was the highest Heart, you collect all 3 cards and re-enter the game.',
        te: 'సురిలీ రౌండ్ కట్ చేసింది! మీ A♥ పెద్ద హార్ట్ కాబట్టి ఆ 3 కార్డ్స్ మీరే తీసుకొని మళ్ళీ ఆటలోకి వస్తారు.',
      },
      voiceClipId: 's2_12_reentry_correct',
      expression: 'encouraging',
      gesture: 'tilt',
      bannerTitle: { en: 'Re-Entry! You Collected +3 Cards', te: 'రీ-ఎంట్రీ! +3 కార్డ్స్ తిరిగి వచ్చాయి' },
      bannerTone: 'warning',
      seatsAfter: [
        {
          ...YOU_SEAT,
          cardCount: 3,
          penaltyDelta: 3,
          statusLabel: { en: 'Back in game (+3)', te: 'మళ్ళీ ఆటలో (+3)' },
        },
        { ...CHOTU_SEAT, cardCount: 2 },
        { ...SURILI_SEAT, cardCount: 1, statusLabel: { en: 'Cut with 4♣!', te: '4♣ తో కట్!' } },
      ],
      centerPlaysAfter: [
        {
          seatId: 'chotu',
          playerName: CHOTU_SEAT.name,
          card: makeCard('hearts', 8),
        },
        {
          seatId: 'you',
          playerName: YOU_SEAT.name,
          card: makeCard('hearts', 14),
          isHighestLed: true,
        },
        {
          seatId: 'surili',
          playerName: SURILI_SEAT.name,
          card: makeCard('clubs', 4),
          isCut: true,
        },
      ],
      playerHandAfter: [
        makeCard('hearts', 14),
        makeCard('hearts', 8),
        makeCard('clubs', 4),
      ],
      sfx: 'failed',
    }),
  },

  // 13. Last Donkey
  {
    id: 's2_13_last_donkey',
    lessonNumber: 13,
    ruleKey: 'last_donkey',
    title: { en: 'The Last Donkey', te: 'లాస్ట్ డాంకీ' },
    kind: 'play_card',
    introSpeech: {
      en: 'Surili is already Safe, and 4♦ is your final card. Play it to escape and leave Chotu with cards!',
      te: 'సురిలీ అప్పుడే సేఫ్ అయిపోయింది, 4♦ మీ చివరి కార్డ్. అది వేసి మీరు సేఫ్ అవ్వండి!',
    },
    introClipId: 's2_13_last_donkey_intro',
    introExpression: 'happy',
    introGesture: 'wave',
    ledSuit: 'diamonds',
    seats: [
      { ...YOU_SEAT, cardCount: 1, isActiveTurn: true, statusLabel: { en: 'Final card!', te: 'చివరి కార్డ్!' } },
      { ...CHOTU_SEAT, cardCount: 1, statusLabel: { en: '1 card left', te: '1 కార్డ్ మిగిలింది' } },
      { ...SURILI_SEAT, cardCount: 0, isSafe: true, statusLabel: { en: 'Safe!', te: 'సేఫ్!' } },
    ],
    centerPlays: [
      {
        seatId: 'chotu',
        playerName: CHOTU_SEAT.name,
        card: makeCard('diamonds', 9),
        isHighestLed: true,
      },
    ],
    playerHand: [makeCard('diamonds', 4)],
    acceptedCardIds: ['diamonds-4'],
    highlightedCardIds: ['diamonds-4'],
    buildOutcome: () => ({
      speech: {
        en: 'You escaped Safe, so Chotu is the last player holding cards—Chotu is the Donkey! Ready to practice?',
        te: 'మీరు సేఫ్! చివరగా కార్డ్స్ మిగిలింది చోటు దగ్గరే కాబట్టి చోటు డాంకీ అయ్యాడు! ఇక ప్రాక్టీస్ ఆడదామా?',
      },
      voiceClipId: 's2_13_last_donkey_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: { en: 'Chotu Is the Last Donkey!', te: 'చోటు లాస్ట్ డాంకీ అయ్యాడు!' },
      bannerTone: 'donkey',
      seatsAfter: [
        { ...YOU_SEAT, cardCount: 0, isSafe: true, statusLabel: { en: 'Safe!', te: 'సేఫ్!' } },
        { ...CHOTU_SEAT, cardCount: 1, isDonkey: true, statusLabel: { en: 'Last Donkey', te: 'లాస్ట్ డాంకీ' } },
        { ...SURILI_SEAT, cardCount: 0, isSafe: true, statusLabel: { en: 'Safe!', te: 'సేఫ్!' } },
      ],
      centerPlaysAfter: [],
      cardsVanished: true,
      playerHandAfter: [],
      sfx: 'gameover',
    }),
  },
];

export interface Stage2ActionEvaluation {
  readonly accepted: boolean;
  readonly outcome?: Stage2LessonOutcome;
  readonly feedbackSpeech?: LocalizedText;
  readonly feedbackVoiceClipId?: string;
}

export function evaluateStage2Action(
  lesson: Stage2Lesson,
  actionId: string
): Stage2ActionEvaluation {
  if (lesson.kind === 'demo_collector_leads') {
    return {
      accepted: true,
      outcome: lesson.buildOutcome?.(actionId),
    };
  }

  if (lesson.kind === 'play_card') {
    const valid = lesson.acceptAnyCard
      ? lesson.playerHand.some((c) => c.id === actionId)
      : Boolean(lesson.acceptedCardIds?.includes(actionId));

    if (!valid) {
      return {
        accepted: false,
        feedbackSpeech: lesson.wrongMoveSpeech ?? lesson.introSpeech,
        feedbackVoiceClipId: lesson.wrongMoveClipId,
      };
    }

    return {
      accepted: true,
      outcome: lesson.buildOutcome?.(actionId),
    };
  }

  if (lesson.kind === 'quiz') {
    const option = lesson.quizOptions?.find((o) => o.id === actionId);
    if (!option || !option.isCorrect) {
      return {
        accepted: false,
        feedbackSpeech: lesson.wrongMoveSpeech ?? lesson.introSpeech,
        feedbackVoiceClipId: lesson.wrongMoveClipId,
      };
    }
    return {
      accepted: true,
      outcome: lesson.buildOutcome?.(actionId),
    };
  }

  return { accepted: true };
}
