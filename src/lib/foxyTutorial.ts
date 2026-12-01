/**
 * Foxy – Interactive Tutorial state machine & scripted practice scenarios.
 *
 * Completely isolated from multiplayer rooms, rankings, profile stats, and match history.
 * Covers every core Last Donkey (Rang Vapas) rule in a 3–5 minute guided interactive flow:
 * 1. Welcome & objective
 * 2. Starting with Ace of Spades (A♠)
 * 3. Following the led suit
 * 4. Successful tricks & next-player lead selection
 * 5. Leading the next trick with any suit
 * 6. Cutting a trick (Rang Vapas / off-suit play)
 * 7. Collecting cards on a failed/cut trick
 * 8. Finishing safe with 0 cards
 * 9. Re-entry rule (no last-card protection when your highest card is cut)
 * 10. Determining the Last Donkey & graduation
 */

import { makeCard, type Card, type Suit } from '../engine/index.ts';

export type FoxyExpression = 'happy' | 'teaching' | 'laughing' | 'encouraging';
export type FoxyGesture = 'wave' | 'point' | 'cheer' | 'tilt';

export const FOXY_POSE_URLS: Readonly<Record<FoxyExpression, string>> = {
  happy: '/assets/foxy/happy.jpg',
  teaching: '/assets/foxy/teaching.jpg',
  laughing: '/assets/foxy/laughing.jpg',
  encouraging: '/assets/foxy/encouraging.jpg',
};

export interface TutorialSeatSnapshot {
  readonly id: 'you' | 'chotu' | 'surili';
  readonly name: string;
  readonly avatarId: string;
  readonly cardCount: number;
  readonly statusLabel?: string;
  readonly isSafe?: boolean;
  readonly isDonkey?: boolean;
  readonly isActiveTurn?: boolean;
  readonly penaltyDelta?: number | null;
}

export interface TutorialTrickPlay {
  readonly seatId: 'you' | 'chotu' | 'surili';
  readonly playerName: string;
  readonly card: Card;
  readonly isCut?: boolean;
  readonly isHighestLed?: boolean;
}

export interface TutorialQuizOption {
  readonly id: string;
  readonly label: string;
  readonly sublabel: string;
  readonly isCorrect: boolean;
}

export type TutorialRuleKey =
  | 'objective'
  | 'opening_ace'
  | 'following_suit'
  | 'successful_trick'
  | 'next_player_lead'
  | 'cutting_trick'
  | 'collecting_cards'
  | 'finishing_safe'
  | 're_entry'
  | 'determining_donkey';

export interface TutorialStepOutcome {
  readonly speech: string;
  readonly voiceClipId: string;
  readonly expression: FoxyExpression;
  readonly gesture: FoxyGesture;
  readonly bannerTitle: string;
  readonly bannerTone: 'success' | 'failed' | 'warning' | 'donkey';
  readonly seatsAfter: readonly TutorialSeatSnapshot[];
  readonly centerPlaysAfter: readonly TutorialTrickPlay[];
  readonly playerHandAfter: readonly Card[];
  readonly sfx: 'success' | 'failed' | 'card' | 'gameover';
}

export interface TutorialStep {
  readonly id: string;
  readonly stepNumber: number;
  readonly ruleKey: TutorialRuleKey;
  readonly ruleBadge: string;
  readonly title: string;
  readonly kind: 'intro' | 'play_card' | 'quiz';
  readonly introSpeech: string;
  readonly introVoiceClipId: string;
  readonly introExpression: FoxyExpression;
  readonly introGesture: FoxyGesture;
  readonly ledSuit: Suit | null;
  readonly seats: readonly TutorialSeatSnapshot[];
  readonly centerPlays: readonly TutorialTrickPlay[];
  readonly playerHand: readonly Card[];
  /** Card IDs that satisfy this step; when `acceptAnyCard` is true, every card in hand is accepted */
  readonly acceptedCardIds?: readonly string[];
  readonly acceptAnyCard?: boolean;
  /** Optional card IDs to spotlight with an extra golden pulse */
  readonly highlightedCardIds?: readonly string[];
  readonly quizOptions?: readonly TutorialQuizOption[];
  readonly wrongMoveSpeech: string;
  readonly wrongMoveVoiceClipId: string;
  readonly buildOutcome: (chosenId?: string) => TutorialStepOutcome;
  readonly nextButtonLabel: string;
}

const YOU_BASE = {
  id: 'you' as const,
  name: 'You',
  avatarId: 'solar-knight',
};

const CHOTU_BASE = {
  id: 'chotu' as const,
  name: 'Chotu Chaiwala',
  avatarId: 'chotu-chaiwala',
};

const SURILI_BASE = {
  id: 'surili' as const,
  name: 'Surili',
  avatarId: 'surili',
};

const STEP_2_HAND: readonly Card[] = [
  makeCard('spades', 14),
  makeCard('hearts', 13),
  makeCard('diamonds', 8),
  makeCard('clubs', 5),
];

const STEP_3_HAND: readonly Card[] = [
  makeCard('hearts', 9),
  makeCard('hearts', 3),
  makeCard('clubs', 13),
  makeCard('diamonds', 6),
];

const STEP_4_HAND: readonly Card[] = [
  makeCard('diamonds', 13),
  makeCard('diamonds', 4),
  makeCard('clubs', 11),
  makeCard('spades', 7),
];

const STEP_5_HAND: readonly Card[] = [
  makeCard('clubs', 8),
  makeCard('hearts', 5),
  makeCard('spades', 11),
];

const STEP_6_HAND: readonly Card[] = [
  makeCard('diamonds', 14),
  makeCard('hearts', 12),
  makeCard('spades', 7),
];

const STEP_8_HAND: readonly Card[] = [makeCard('spades', 5)];
const STEP_9_HAND: readonly Card[] = [makeCard('hearts', 14)];
const STEP_10_HAND: readonly Card[] = [makeCard('diamonds', 4)];

export const FOXY_TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'welcome',
    stepNumber: 1,
    ruleKey: 'objective',
    ruleBadge: 'Welcome',
    title: 'Meet Foxy & The Goal',
    kind: 'intro',
    introSpeech:
      "Hi there! I'm Foxy, your Last Donkey guide! Empty your hand before everyone else—the very last player left holding cards becomes the Donkey. Ready for a quick practice round?",
    introVoiceClipId: 'step_welcome_intro',
    introExpression: 'happy',
    introGesture: 'wave',
    ledSuit: null,
    seats: [
      { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Ready' },
      { ...SURILI_BASE, cardCount: 4, statusLabel: 'Ready' },
      { ...YOU_BASE, cardCount: 4, statusLabel: 'Your Seat' },
    ],
    centerPlays: [],
    playerHand: STEP_2_HAND,
    wrongMoveSpeech: '',
    wrongMoveVoiceClipId: 'step_welcome_intro',
    buildOutcome: () => ({
      speech: "Awesome! Let's deal the cards and learn every rule step by step!",
      voiceClipId: 'step_welcome_intro',
      expression: 'happy',
      gesture: 'cheer',
      bannerTitle: 'Practice Table Ready',
      bannerTone: 'success',
      seatsAfter: [
        { ...CHOTU_BASE, cardCount: 4 },
        { ...SURILI_BASE, cardCount: 4 },
        { ...YOU_BASE, cardCount: 4, isActiveTurn: true },
      ],
      centerPlaysAfter: [],
      playerHandAfter: STEP_2_HAND,
      sfx: 'card',
    }),
    nextButtonLabel: "Let's Play!",
  },
  {
    id: 'opening_ace',
    stepNumber: 2,
    ruleKey: 'opening_ace',
    ruleBadge: 'Rule 1 · Opening',
    title: 'Always Start with A♠',
    kind: 'play_card',
    introSpeech:
      'Whoever holds the Ace of Spades (A♠) always starts Trick 1 and MUST play A♠ first! Tap the glowing A♠ in your hand to open the match.',
    introVoiceClipId: 'step_opening_ace_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: null,
    seats: [
      { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Waiting' },
      { ...SURILI_BASE, cardCount: 4, statusLabel: 'Waiting' },
      { ...YOU_BASE, cardCount: 4, statusLabel: 'Your Turn · Play A♠', isActiveTurn: true },
    ],
    centerPlays: [],
    playerHand: STEP_2_HAND,
    acceptedCardIds: ['spades-14'],
    highlightedCardIds: ['spades-14'],
    wrongMoveSpeech:
      'Haha, sneaky try! Every game must begin with the Ace of Spades (A♠). Tap the glowing A♠ card!',
    wrongMoveVoiceClipId: 'step_opening_ace_wrong',
    buildOutcome: () => ({
      speech:
        'Boom! A♠ hits the felt like a boss! Spades is now the led suit, and Chotu and Surili follow with Spades.',
      voiceClipId: 'step_opening_ace_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: 'A♠ Opened the Match!',
      bannerTone: 'success',
      seatsAfter: [
        { ...CHOTU_BASE, cardCount: 3, statusLabel: 'Followed 9♠' },
        { ...SURILI_BASE, cardCount: 3, statusLabel: 'Followed 4♠' },
        { ...YOU_BASE, cardCount: 3, statusLabel: 'Led A♠' },
      ],
      centerPlaysAfter: [
        { seatId: 'you', playerName: 'You', card: makeCard('spades', 14), isHighestLed: true },
        { seatId: 'chotu', playerName: 'Chotu', card: makeCard('spades', 9) },
        { seatId: 'surili', playerName: 'Surili', card: makeCard('spades', 4) },
      ],
      playerHandAfter: STEP_2_HAND.filter((c) => c.id !== 'spades-14'),
      sfx: 'success',
    }),
    nextButtonLabel: 'Next Rule: Follow Suit',
  },
  {
    id: 'follow_suit',
    stepNumber: 3,
    ruleKey: 'following_suit',
    ruleBadge: 'Rule 2 · Follow Suit',
    title: 'Match the Led Suit',
    kind: 'play_card',
    introSpeech:
      'Surili led Q♥ and Chotu followed with 7♥. Whenever you hold at least one card of the led suit (Hearts), you MUST follow suit! Tap either glowing Heart.',
    introVoiceClipId: 'step_follow_suit_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'hearts',
    seats: [
      { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Played 7♥' },
      { ...SURILI_BASE, cardCount: 4, statusLabel: 'Led Q♥' },
      { ...YOU_BASE, cardCount: 4, statusLabel: 'Follow ♥', isActiveTurn: true },
    ],
    centerPlays: [
      { seatId: 'surili', playerName: 'Surili', card: makeCard('hearts', 12), isHighestLed: true },
      { seatId: 'chotu', playerName: 'Chotu', card: makeCard('hearts', 7) },
    ],
    playerHand: STEP_3_HAND,
    acceptedCardIds: ['hearts-9', 'hearts-3'],
    highlightedCardIds: ['hearts-9', 'hearts-3'],
    wrongMoveSpeech:
      'Oops! You still have Hearts hiding in your hand! In Last Donkey, you cannot play off-suit while you hold the led suit.',
    wrongMoveVoiceClipId: 'step_follow_suit_wrong',
    buildOutcome: (chosenId = 'hearts-9') => {
      const played = STEP_3_HAND.find((c) => c.id === chosenId) ?? STEP_3_HAND[0];
      return {
        speech:
          'Fox-tastic! Following suit keeps the trick clean—every card on the table now clears away permanently!',
        voiceClipId: 'step_follow_suit_correct',
        expression: 'laughing',
        gesture: 'cheer',
        bannerTitle: 'Followed Suit Cleanly!',
        bannerTone: 'success',
        seatsAfter: [
          { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Relieved' },
          { ...SURILI_BASE, cardCount: 4, statusLabel: 'Highest ♥' },
          { ...YOU_BASE, cardCount: 3, statusLabel: 'Followed ♥' },
        ],
        centerPlaysAfter: [
          { seatId: 'surili', playerName: 'Surili', card: makeCard('hearts', 12), isHighestLed: true },
          { seatId: 'chotu', playerName: 'Chotu', card: makeCard('hearts', 7) },
          { seatId: 'you', playerName: 'You', card: played },
        ],
        playerHandAfter: STEP_3_HAND.filter((c) => c.id !== played.id),
        sfx: 'success',
      };
    },
    nextButtonLabel: 'Next: Winning the Lead',
  },
  {
    id: 'successful_trick',
    stepNumber: 4,
    ruleKey: 'successful_trick',
    ruleBadge: 'Rule 3 · Successful Trick',
    title: 'Clear Cards & Win Next Lead',
    kind: 'play_card',
    introSpeech:
      'When everyone follows suit, all played cards are removed from the game forever—and whoever played the HIGHEST card of that suit leads next! Play K♦ to beat 10♦ and win the lead.',
    introVoiceClipId: 'step_successful_trick_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'diamonds',
    seats: [
      { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Led 10♦' },
      { ...SURILI_BASE, cardCount: 4, statusLabel: 'Played 6♦' },
      { ...YOU_BASE, cardCount: 4, statusLabel: 'Play K♦', isActiveTurn: true },
    ],
    centerPlays: [
      { seatId: 'chotu', playerName: 'Chotu', card: makeCard('diamonds', 10), isHighestLed: true },
      { seatId: 'surili', playerName: 'Surili', card: makeCard('diamonds', 6) },
    ],
    playerHand: STEP_4_HAND,
    acceptedCardIds: ['diamonds-13'],
    highlightedCardIds: ['diamonds-13'],
    wrongMoveSpeech:
      'Good eye—4♦ also follows suit, though Chotu would keep the lead with 10♦. For this drill, tap the glowing K♦ so you win the next lead!',
    wrongMoveVoiceClipId: 'step_successful_trick_wrong',
    buildOutcome: () => ({
      speech:
        'Poof! All three Diamonds vanish from the deck! Because your K♦ was highest (A > K > Q > J > 10...), YOU lead the next trick!',
      voiceClipId: 'step_successful_trick_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: 'Trick Cleared · You Lead Next!',
      bannerTone: 'success',
      seatsAfter: [
        { ...CHOTU_BASE, cardCount: 4 },
        { ...SURILI_BASE, cardCount: 4 },
        { ...YOU_BASE, cardCount: 3, statusLabel: 'Next Leader ★' },
      ],
      centerPlaysAfter: [
        { seatId: 'chotu', playerName: 'Chotu', card: makeCard('diamonds', 10) },
        { seatId: 'surili', playerName: 'Surili', card: makeCard('diamonds', 6) },
        { seatId: 'you', playerName: 'You', card: makeCard('diamonds', 13), isHighestLed: true },
      ],
      playerHandAfter: STEP_4_HAND.filter((c) => c.id !== 'diamonds-13'),
      sfx: 'success',
    }),
    nextButtonLabel: 'Lead the Next Trick',
  },
  {
    id: 'lead_next_trick',
    stepNumber: 5,
    ruleKey: 'next_player_lead',
    ruleBadge: 'Rule 4 · Leading',
    title: 'Your Turn to Lead Any Suit',
    kind: 'play_card',
    introSpeech:
      'Because you won the last trick (or if the winner already finished, the next-highest active player leads), you have total freedom! Play ANY card from your hand to set the new led suit.',
    introVoiceClipId: 'step_lead_next_intro',
    introExpression: 'happy',
    introGesture: 'wave',
    ledSuit: null,
    seats: [
      { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Waiting' },
      { ...SURILI_BASE, cardCount: 4, statusLabel: 'Waiting' },
      { ...YOU_BASE, cardCount: 3, statusLabel: 'You Lead!', isActiveTurn: true },
    ],
    centerPlays: [],
    playerHand: STEP_5_HAND,
    acceptAnyCard: true,
    highlightedCardIds: STEP_5_HAND.map((c) => c.id),
    wrongMoveSpeech: 'Tap any glowing card in your hand to start the trick!',
    wrongMoveVoiceClipId: 'step_lead_next_intro',
    buildOutcome: (chosenId = 'clubs-8') => {
      const played = STEP_5_HAND.find((c) => c.id === chosenId) ?? STEP_5_HAND[0];
      const suitName =
        played.suit === 'spades'
          ? 'Spades'
          : played.suit === 'hearts'
            ? 'Hearts'
            : played.suit === 'diamonds'
              ? 'Diamonds'
              : 'Clubs';
      return {
        speech: `Look at you running the table! You led ${suitName}, so everyone else has to match ${suitName} if they can.`,
        voiceClipId: 'step_lead_next_correct',
        expression: 'laughing',
        gesture: 'cheer',
        bannerTitle: `You Led ${suitName}!`,
        bannerTone: 'success',
        seatsAfter: [
          { ...CHOTU_BASE, cardCount: 4, statusLabel: `Must follow ${suitName}` },
          { ...SURILI_BASE, cardCount: 4, statusLabel: `Must follow ${suitName}` },
          { ...YOU_BASE, cardCount: 2, statusLabel: 'Led Trick' },
        ],
        centerPlaysAfter: [
          { seatId: 'you', playerName: 'You', card: played, isHighestLed: true },
        ],
        playerHandAfter: STEP_5_HAND.filter((c) => c.id !== played.id),
        sfx: 'card',
      };
    },
    nextButtonLabel: 'Next: Cutting a Trick!',
  },
  {
    id: 'cutting_trick',
    stepNumber: 6,
    ruleKey: 'cutting_trick',
    ruleBadge: 'Rule 5 · Rang Vapas',
    title: 'Cut with an Off-Suit Card',
    kind: 'play_card',
    introSpeech:
      'Now for the twist! Chotu led K♣ and Surili played 9♣—and you have ZERO Clubs! You can CUT (Rang Vapas) with any card. Tip: cutting is a great way to dump a high card like A♦!',
    introVoiceClipId: 'step_cutting_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'clubs',
    seats: [
      { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Led K♣' },
      { ...SURILI_BASE, cardCount: 4, statusLabel: 'Played 9♣' },
      { ...YOU_BASE, cardCount: 3, statusLabel: 'No ♣ · Cut!', isActiveTurn: true },
    ],
    centerPlays: [
      { seatId: 'chotu', playerName: 'Chotu', card: makeCard('clubs', 13), isHighestLed: true },
      { seatId: 'surili', playerName: 'Surili', card: makeCard('clubs', 9) },
    ],
    playerHand: STEP_6_HAND,
    acceptAnyCard: true,
    highlightedCardIds: ['diamonds-14'],
    wrongMoveSpeech: 'You have zero Clubs—tap any card in your hand to cut the trick!',
    wrongMoveVoiceClipId: 'step_cutting_intro',
    buildOutcome: (chosenId = 'diamonds-14') => {
      const played = STEP_6_HAND.find((c) => c.id === chosenId) ?? STEP_6_HAND[0];
      return {
        speech:
          'CHOP! Rang Vapas! The moment an off-suit card hits the felt, the trick stops immediately—nobody else plays!',
        voiceClipId: 'step_cutting_correct',
        expression: 'laughing',
        gesture: 'cheer',
        bannerTitle: 'Trick Cut! (Rang Vapas)',
        bannerTone: 'failed',
        seatsAfter: [
          { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Highest ♣ (K♣)' },
          { ...SURILI_BASE, cardCount: 4, statusLabel: 'Played 9♣' },
          { ...YOU_BASE, cardCount: 2, statusLabel: 'Cut the Trick!' },
        ],
        centerPlaysAfter: [
          { seatId: 'chotu', playerName: 'Chotu', card: makeCard('clubs', 13), isHighestLed: true },
          { seatId: 'surili', playerName: 'Surili', card: makeCard('clubs', 9) },
          { seatId: 'you', playerName: 'You', card: played, isCut: true },
        ],
        playerHandAfter: STEP_6_HAND.filter((c) => c.id !== played.id),
        sfx: 'failed',
      };
    },
    nextButtonLabel: 'Who Collects the Cards?',
  },
  {
    id: 'collecting_cards',
    stepNumber: 7,
    ruleKey: 'collecting_cards',
    ruleBadge: 'Rule 6 · Collecting',
    title: 'Who Picks Up the Cut Trick?',
    kind: 'quiz',
    introSpeech:
      'Quick check! You just cut the Clubs trick with A♦. The trick stops immediately—who MUST collect ALL 3 cards on the table and lead the next trick?',
    introVoiceClipId: 'step_collecting_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: 'clubs',
    seats: [
      { ...CHOTU_BASE, cardCount: 4, statusLabel: 'Played K♣' },
      { ...SURILI_BASE, cardCount: 4, statusLabel: 'Played 9♣' },
      { ...YOU_BASE, cardCount: 2, statusLabel: 'Cut with A♦' },
    ],
    centerPlays: [
      { seatId: 'chotu', playerName: 'Chotu', card: makeCard('clubs', 13), isHighestLed: true },
      { seatId: 'surili', playerName: 'Surili', card: makeCard('clubs', 9) },
      { seatId: 'you', playerName: 'You', card: makeCard('diamonds', 14), isCut: true },
    ],
    playerHand: STEP_6_HAND.filter((c) => c.id !== 'diamonds-14'),
    quizOptions: [
      {
        id: 'chotu',
        label: 'Chotu Chaiwala (K♣)',
        sublabel: 'Played the highest Club (led suit)',
        isCorrect: true,
      },
      {
        id: 'surili',
        label: 'Surili (9♣)',
        sublabel: 'Played a lower Club',
        isCorrect: false,
      },
      {
        id: 'you',
        label: 'You (A♦)',
        sublabel: 'Cut the trick off-suit',
        isCorrect: false,
      },
    ],
    wrongMoveSpeech:
      'Close, but not quite! Look for whoever played the HIGHEST card of the original led suit (Clubs). Give it another tap!',
    wrongMoveVoiceClipId: 'step_collecting_wrong',
    buildOutcome: () => ({
      speech:
        'Nailed it! Poor Chotu had the highest Club (K♣), so he collects all 3 cards (+3!) into his hand AND has to lead the next trick!',
      voiceClipId: 'step_collecting_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: 'Chotu Collects +3 Cards!',
      bannerTone: 'failed',
      seatsAfter: [
        { ...CHOTU_BASE, cardCount: 7, statusLabel: 'Collected +3 · Leads Next', penaltyDelta: 3 },
        { ...SURILI_BASE, cardCount: 4, statusLabel: 'Safe this trick' },
        { ...YOU_BASE, cardCount: 2, statusLabel: 'Dumped A♦!' },
      ],
      centerPlaysAfter: [],
      playerHandAfter: STEP_6_HAND.filter((c) => c.id !== 'diamonds-14'),
      sfx: 'failed',
    }),
    nextButtonLabel: 'Next: Finishing Safe',
  },
  {
    id: 'finishing_safe',
    stepNumber: 8,
    ruleKey: 'finishing_safe',
    ruleBadge: 'Rule 7 · Finishing',
    title: 'Play Your Last Card to Finish Safe',
    kind: 'play_card',
    introSpeech:
      'Fast-forward to the endgame! Surili led J♠, Chotu followed with 9♠, and 5♠ is your very last card. Play 5♠ to finish the trick cleanly and escape SAFE!',
    introVoiceClipId: 'step_finishing_safe_intro',
    introExpression: 'happy',
    introGesture: 'point',
    ledSuit: 'spades',
    seats: [
      { ...CHOTU_BASE, cardCount: 3, statusLabel: 'Played 9♠' },
      { ...SURILI_BASE, cardCount: 2, statusLabel: 'Led J♠' },
      { ...YOU_BASE, cardCount: 1, statusLabel: 'Last Card!', isActiveTurn: true },
    ],
    centerPlays: [
      { seatId: 'surili', playerName: 'Surili', card: makeCard('spades', 11), isHighestLed: true },
      { seatId: 'chotu', playerName: 'Chotu', card: makeCard('spades', 9) },
    ],
    playerHand: STEP_8_HAND,
    acceptedCardIds: ['spades-5'],
    highlightedCardIds: ['spades-5'],
    wrongMoveSpeech: 'Tap your glowing 5♠ to empty your hand!',
    wrongMoveVoiceClipId: 'step_finishing_safe_intro',
    buildOutcome: () => ({
      speech:
        'WOOHOO! Everyone followed Spades, the trick resolved cleanly, and your hand is empty—you finished SAFE #1!',
      voiceClipId: 'step_finishing_safe_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: 'You Finished Safe #1!',
      bannerTone: 'success',
      seatsAfter: [
        { ...CHOTU_BASE, cardCount: 3, statusLabel: 'Still playing' },
        { ...SURILI_BASE, cardCount: 2, statusLabel: 'Still playing' },
        { ...YOU_BASE, cardCount: 0, statusLabel: 'SAFE #1 ★', isSafe: true },
      ],
      centerPlaysAfter: [
        { seatId: 'surili', playerName: 'Surili', card: makeCard('spades', 11), isHighestLed: true },
        { seatId: 'chotu', playerName: 'Chotu', card: makeCard('spades', 9) },
        { seatId: 'you', playerName: 'You', card: makeCard('spades', 5) },
      ],
      playerHandAfter: [],
      sfx: 'success',
    }),
    nextButtonLabel: 'Watch Out: Re-Entry Rule!',
  },
  {
    id: 're_entry',
    stepNumber: 9,
    ruleKey: 're_entry',
    ruleBadge: 'Rule 8 · Re-Entry',
    title: 'No Last-Card Protection!',
    kind: 'play_card',
    introSpeech:
      'Wait—here is the sneakiest rule in Last Donkey! Finishing ONLY counts AFTER the trick resolves. Play your last card (A♥) to lead Hearts and watch what happens if Surili cuts!',
    introVoiceClipId: 'step_reentry_intro',
    introExpression: 'teaching',
    introGesture: 'point',
    ledSuit: null,
    seats: [
      { ...CHOTU_BASE, cardCount: 3, statusLabel: 'Has Hearts' },
      { ...SURILI_BASE, cardCount: 2, statusLabel: 'Out of Hearts!' },
      { ...YOU_BASE, cardCount: 1, statusLabel: 'Last Card A♥', isActiveTurn: true },
    ],
    centerPlays: [],
    playerHand: STEP_9_HAND,
    acceptedCardIds: ['hearts-14'],
    highlightedCardIds: ['hearts-14'],
    wrongMoveSpeech: 'Tap your glowing A♥ to see the Re-Entry rule in action!',
    wrongMoveVoiceClipId: 'step_reentry_intro',
    buildOutcome: () => ({
      speech:
        'WHOA—plot twist! Chotu followed with 8♥, then Surili CUT with Q♣! Because your last card (A♥) was the highest Heart, you collect all 3 cards and RE-ENTER the game!',
      voiceClipId: 'step_reentry_correct',
      expression: 'encouraging',
      gesture: 'tilt',
      bannerTitle: 'Re-Entry! Collected +3 Cards',
      bannerTone: 'warning',
      seatsAfter: [
        { ...CHOTU_BASE, cardCount: 2, statusLabel: 'Followed 8♥' },
        { ...SURILI_BASE, cardCount: 1, statusLabel: 'Cut with Q♣!' },
        { ...YOU_BASE, cardCount: 3, statusLabel: 'Re-Entered (+3)', penaltyDelta: 3 },
      ],
      centerPlaysAfter: [
        { seatId: 'you', playerName: 'You', card: makeCard('hearts', 14), isHighestLed: true },
        { seatId: 'chotu', playerName: 'Chotu', card: makeCard('hearts', 8) },
        { seatId: 'surili', playerName: 'Surili', card: makeCard('clubs', 12), isCut: true },
      ],
      playerHandAfter: [
        makeCard('hearts', 14),
        makeCard('hearts', 8),
        makeCard('clubs', 12),
      ],
      sfx: 'failed',
    }),
    nextButtonLabel: 'Final Rule: The Donkey!',
  },
  {
    id: 'determining_donkey',
    stepNumber: 10,
    ruleKey: 'determining_donkey',
    ruleBadge: 'Rule 9 · Finale',
    title: 'Determining the Last Donkey',
    kind: 'play_card',
    introSpeech:
      'Final showdown! Surili is already Safe #1. Chotu has 2 cards and led 9♦—and 4♦ is your very last card. Play 4♦ to finish Safe #2 and crown the Last Donkey!',
    introVoiceClipId: 'step_donkey_intro',
    introExpression: 'happy',
    introGesture: 'wave',
    ledSuit: 'diamonds',
    seats: [
      { ...CHOTU_BASE, cardCount: 1, statusLabel: 'Led 9♦ · 1 left' },
      { ...SURILI_BASE, cardCount: 0, statusLabel: 'SAFE #1 ★', isSafe: true },
      { ...YOU_BASE, cardCount: 1, statusLabel: 'Play 4♦ to Win!', isActiveTurn: true },
    ],
    centerPlays: [
      { seatId: 'chotu', playerName: 'Chotu', card: makeCard('diamonds', 9), isHighestLed: true },
    ],
    playerHand: STEP_10_HAND,
    acceptedCardIds: ['diamonds-4'],
    highlightedCardIds: ['diamonds-4'],
    wrongMoveSpeech: 'Tap your glowing 4♦ to finish Safe #2!',
    wrongMoveVoiceClipId: 'step_donkey_intro',
    buildOutcome: () => ({
      speech:
        'Hooray! You finished Safe #2, leaving Chotu as the ONLY player still holding cards—so Chotu becomes the Last Donkey! You are officially ready for real matches!',
      voiceClipId: 'step_donkey_correct',
      expression: 'laughing',
      gesture: 'cheer',
      bannerTitle: 'Chotu is the Last Donkey!',
      bannerTone: 'donkey',
      seatsAfter: [
        { ...CHOTU_BASE, cardCount: 1, statusLabel: 'LAST DONKEY', isDonkey: true },
        { ...SURILI_BASE, cardCount: 0, statusLabel: 'SAFE #1 ★', isSafe: true },
        { ...YOU_BASE, cardCount: 0, statusLabel: 'SAFE #2 ★', isSafe: true },
      ],
      centerPlaysAfter: [
        { seatId: 'chotu', playerName: 'Chotu', card: makeCard('diamonds', 9), isHighestLed: true },
        { seatId: 'you', playerName: 'You', card: makeCard('diamonds', 4) },
      ],
      playerHandAfter: [],
      sfx: 'gameover',
    }),
    nextButtonLabel: 'Start Playing!',
  },
];

export interface TutorialMoveValidation {
  readonly accepted: boolean;
  readonly outcome?: TutorialStepOutcome;
  readonly feedbackSpeech?: string;
  readonly feedbackVoiceClipId?: string;
}

/**
 * Pure validation helper for a player's card tap or quiz choice on any tutorial step.
 */
export function evaluateTutorialAction(
  step: TutorialStep,
  actionId: string
): TutorialMoveValidation {
  if (step.kind === 'intro') {
    return { accepted: true, outcome: step.buildOutcome() };
  }

  if (step.kind === 'quiz') {
    const chosen = step.quizOptions?.find((opt) => opt.id === actionId);
    if (!chosen || !chosen.isCorrect) {
      return {
        accepted: false,
        feedbackSpeech: step.wrongMoveSpeech,
        feedbackVoiceClipId: step.wrongMoveVoiceClipId,
      };
    }
    return { accepted: true, outcome: step.buildOutcome(actionId) };
  }

  // kind === 'play_card'
  const cardInHand = step.playerHand.some((c) => c.id === actionId);
  if (!cardInHand) {
    return {
      accepted: false,
      feedbackSpeech: step.wrongMoveSpeech,
      feedbackVoiceClipId: step.wrongMoveVoiceClipId,
    };
  }

  const isLegalForStep =
    Boolean(step.acceptAnyCard) || Boolean(step.acceptedCardIds?.includes(actionId));

  if (!isLegalForStep) {
    return {
      accepted: false,
      feedbackSpeech: step.wrongMoveSpeech,
      feedbackVoiceClipId: step.wrongMoveVoiceClipId,
    };
  }

  return { accepted: true, outcome: step.buildOutcome(actionId) };
}

// =============================================================================
// Isolated Tutorial Preferences & First-Time Launch Persistence
// (Strictly separate from profile stats, rankings, and multiplayer state)
// =============================================================================

const TUTORIAL_SEEN_KEY = 'last_donkey_foxy_tutorial_seen_v1';
const TUTORIAL_PREFS_KEY = 'last_donkey_foxy_tutorial_prefs_v1';

export interface FoxyTutorialPrefs {
  muted: boolean;
  subtitlesEnabled: boolean;
}

export const DEFAULT_FOXY_TUTORIAL_PREFS: FoxyTutorialPrefs = {
  muted: false,
  subtitlesEnabled: true,
};

export function hasSeenFoxyTutorial(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markFoxyTutorialSeen(): void {
  try {
    localStorage.setItem(TUTORIAL_SEEN_KEY, '1');
  } catch {
    // Ignore restricted WebView storage errors
  }
}

export function loadFoxyTutorialPrefs(): FoxyTutorialPrefs {
  try {
    const raw = localStorage.getItem(TUTORIAL_PREFS_KEY);
    if (!raw) return DEFAULT_FOXY_TUTORIAL_PREFS;
    const parsed = JSON.parse(raw) as Partial<FoxyTutorialPrefs>;
    return {
      muted: Boolean(parsed.muted),
      subtitlesEnabled: parsed.subtitlesEnabled !== false,
    };
  } catch {
    return DEFAULT_FOXY_TUTORIAL_PREFS;
  }
}

export function saveFoxyTutorialPrefs(prefs: FoxyTutorialPrefs): void {
  try {
    localStorage.setItem(TUTORIAL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore restricted WebView storage errors
  }
}
