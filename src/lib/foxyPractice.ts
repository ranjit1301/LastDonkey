/**
 * Stage 3: Guided Practice helper powered by the unmodified Last Donkey game engine.
 *
 * Safeguards:
 * - Uses `createInitialGameState`, `getLegalCards`, `playCard`, `continueAfterTrick`,
 *   and `chooseBotCard` from `../engine` directly without changing any rule.
 * - Completely isolated from multiplayer rooms, profile statistics, and match history.
 * - Zero turn timers — beginners play at their own comfortable pace.
 */

import {
  chooseBotCard,
  continueAfterTrick,
  createInitialGameState,
  formatCard,
  getLegalCards,
  makeCard,
  playCard,
  sortHand,
  type Card,
  type GameState,
  type PlayerConfig,
} from '../engine/index.ts';
import {
  SUIT_LABELS,
  type FoxyExpression,
  type FoxyGesture,
  type FoxyTutorialLanguage,
} from './foxyTutorial.ts';

export const PRACTICE_HUMAN_ID = 'practice-you';
export const PRACTICE_BOT_CHOTU_ID = 'practice-chotu';
export const PRACTICE_BOT_SURILI_ID = 'practice-surili';

export type GuidedPracticeDealMode = 'deterministic' | 'random';

/**
 * Deterministic 3-player beginner scenario (6 cards each = 18 cards total).
 * Carefully structured so beginners naturally experience:
 * 1. Opening strictly with A♠ (you hold A♠)
 * 2. Matching the led suit & seeing cards disappear permanently
 * 3. Running out of a suit (you have zero Clubs) to experience Rang Vapas & collecting cards
 * 4. Finishing Safe and seeing the Last Donkey determined in ~5–6 quick rounds
 */
export function buildDeterministicPracticeHands(): Card[][] {
  return [
    // You (holds A♠, Spades, Hearts, Diamonds — ZERO Clubs to naturally showcase Rang Vapas!)
    [
      makeCard('spades', 14),
      makeCard('spades', 8),
      makeCard('hearts', 10),
      makeCard('hearts', 4),
      makeCard('diamonds', 13),
      makeCard('diamonds', 6),
    ],
    // Chotu Chaiwala
    [
      makeCard('spades', 10),
      makeCard('spades', 3),
      makeCard('hearts', 12),
      makeCard('clubs', 13),
      makeCard('clubs', 7),
      makeCard('diamonds', 10),
    ],
    // Surili
    [
      makeCard('spades', 7),
      makeCard('spades', 2),
      makeCard('hearts', 11),
      makeCard('clubs', 9),
      makeCard('clubs', 5),
      makeCard('diamonds', 9),
    ],
  ];
}

export function createGuidedPracticeState(
  playerAvatarId?: string,
  mode: GuidedPracticeDealMode = 'deterministic'
): GameState {
  const players: PlayerConfig[] = [
    {
      id: PRACTICE_HUMAN_ID,
      name: 'You',
      type: 'human',
      avatarColor: '#D98E1F',
      avatarId: playerAvatarId || 'solar-knight',
    },
    {
      id: PRACTICE_BOT_CHOTU_ID,
      name: 'Chotu',
      type: 'bot',
      avatarColor: '#2E6340',
      botAvatarId: 'chotu-chaiwala',
    },
    {
      id: PRACTICE_BOT_SURILI_ID,
      name: 'Surili',
      type: 'bot',
      avatarColor: '#D95732',
      botAvatarId: 'surili',
    },
  ];

  const base =
    mode === 'deterministic'
      ? createInitialGameState(players, {
          customHands: buildDeterministicPracticeHands(),
          difficulty: 'easy',
        })
      : createInitialGameState(players, {
          difficulty: 'easy',
        });

  // Sort human hand nicely for beginner readability without altering deck contents
  return {
    ...base,
    players: base.players.map((p) =>
      p.id === PRACTICE_HUMAN_ID ? { ...p, hand: sortHand(p.hand, 'desc') } : p
    ),
  };
}

export interface PracticeFoxyCoaching {
  readonly clipId: string;
  readonly expression: FoxyExpression;
  readonly gesture: FoxyGesture;
  readonly tone: 'neutral' | 'correct' | 'wrong';
  readonly title: string;
  readonly speech: string;
}

function localizedPlayerName(
  playerId: string,
  state: GameState,
  lang: FoxyTutorialLanguage
): string {
  if (playerId === PRACTICE_HUMAN_ID) {
    return lang === 'te' ? 'మీరు' : 'You';
  }
  const found = state.players.find((p) => p.id === playerId);
  if (!found) return lang === 'te' ? 'ప్లేయర్' : 'Player';
  if (found.id === PRACTICE_BOT_CHOTU_ID) return lang === 'te' ? 'చోటు' : 'Chotu';
  if (found.id === PRACTICE_BOT_SURILI_ID) return lang === 'te' ? 'సురిలీ' : 'Surili';
  return found.name;
}

/**
 * Generates contextual Foxy coaching before the human player's turn, while bots play,
 * during round resolution, or at match completion.
 */
export function getGuidedPracticeCoaching(
  state: GameState,
  lang: FoxyTutorialLanguage
): PracticeFoxyCoaching {
  const human = state.players.find((p) => p.id === PRACTICE_HUMAN_ID);

  // Match finished
  if (state.phase === 'finished') {
    const humanIsDonkey = state.donkeyPlayerId === PRACTICE_HUMAN_ID;
    const donkeyName = state.donkeyPlayerId
      ? localizedPlayerName(state.donkeyPlayerId, state, lang)
      : '';
    if (humanIsDonkey) {
      return {
        clipId: 's3_game_over_donkey',
        expression: 'encouraging',
        gesture: 'tilt',
        tone: 'neutral',
        title: lang === 'te' ? 'ప్రాక్టీస్ పూర్తయింది!' : 'Practice Finished!',
        speech:
          lang === 'te'
            ? 'హాహా, ఈసారి డాంకీ అయ్యారు—పర్లేదు, ప్రాక్టీస్ చేస్తే ఈజీగా గెలుస్తారు! ఇంకో రౌండ్ ఆడండి!'
            : "Haha, you got the Donkey ears this time—no worries, practice makes perfect! Try another round!",
      };
    }
    return {
      clipId: 's3_game_over_safe',
      expression: 'laughing',
      gesture: 'cheer',
      tone: 'correct',
      title: lang === 'te' ? 'మీరు సేఫ్ అయ్యారు!' : 'You Finished Safe!',
      speech:
        lang === 'te'
          ? `సూపర్! మీరు సేఫ్ అయిపోయారు, ${donkeyName} లాస్ట్ డాంకీ అయ్యాడు—ఇక అసలు ఆటకు మీరు రెడీ!`
          : `Awesome job! You finished Safe and ${donkeyName} is the Donkey—you're ready for real matches!`,
    };
  }

  // Round resolved (explain clearly why cards disappeared OR who collected them)
  if (state.phase === 'trick_result' && state.lastOutcome) {
    const outcome = state.lastOutcome;
    const suitInfo = SUIT_LABELS[outcome.ledSuit];

    if (outcome.type === 'success') {
      const highName = localizedPlayerName(outcome.highestPlay.playerId, state, lang);
      const nextName = outcome.nextLeaderId
        ? localizedPlayerName(outcome.nextLeaderId, state, lang)
        : highName;
      const highCard = formatCard(outcome.highestPlay.card);
      return {
        clipId: 's3_round_vanished',
        expression: 'happy',
        gesture: 'cheer',
        tone: 'correct',
        title:
          lang === 'te' ? 'కార్డ్స్ మాయమయ్యాయి!' : 'Cards Disappeared Forever!',
        speech:
          lang === 'te'
            ? `అందరూ ${suitInfo.te} వేశారు కాబట్టి కార్డ్స్ వెళ్ళిపోయాయి! ${highName} (${highCard}) పెద్ద కార్డ్ కాబట్టి ${nextName} తర్వాతి రౌండ్ మొదలుపెడతారు.`
            : `Everyone matched ${suitInfo.en}, so all cards vanished! ${highName} played highest (${highCard}), so ${nextName} starts next.`,
      };
    }

    const collectorName = localizedPlayerName(outcome.collectorId, state, lang);
    const cutterName = localizedPlayerName(outcome.offSuitPlay.playerId, state, lang);
    const cutCard = formatCard(outcome.offSuitPlay.card);
    const count = outcome.collectedCards.length;
    return {
      clipId: 's3_round_collected',
      expression: outcome.collectorId === PRACTICE_HUMAN_ID ? 'encouraging' : 'laughing',
      gesture: outcome.collectorId === PRACTICE_HUMAN_ID ? 'tilt' : 'cheer',
      tone: 'wrong',
      title:
        lang === 'te'
          ? `రంగ్ వాపస్! ${collectorName} +${count} కార్డ్స్ తీసుకున్నారు`
          : `Rang Vapas! ${collectorName} Collects +${count}`,
      speech:
        lang === 'te'
          ? `${cutterName} (${cutCard}) తో రౌండ్ కట్ చేశారు! మొదటి సూట్ ${suitInfo.te} లో పెద్ద కార్డ్ ఉన్న ${collectorName} ఈ ${count} కార్డ్స్ తీసుకొని తర్వాతి రౌండ్ మొదలుపెడతారు.`
          : `${cutterName} cut the round with ${cutCard}! ${collectorName} had the highest ${suitInfo.en}, so they collect all ${count} cards and start next.`,
    };
  }

  // Playing phase: check whose turn it is
  const turnId = state.currentTurnPlayerId;
  if (turnId !== PRACTICE_HUMAN_ID) {
    const activeName = turnId ? localizedPlayerName(turnId, state, lang) : '';
    if (human?.finished) {
      return {
        clipId: 's3_game_over_safe',
        expression: 'happy',
        gesture: 'cheer',
        tone: 'correct',
        title: lang === 'te' ? 'మీరు సేఫ్!' : 'You Are Safe!',
        speech:
          lang === 'te'
            ? `మీ కార్డ్స్ అన్నీ అయిపోయాయి! ఇప్పుడు ${activeName} ఆడుతున్నారు.`
            : `Your hand is empty—you're Safe! Watching ${activeName} play the remaining rounds.`,
      };
    }
    return {
      clipId: 's3_practice_start',
      expression: 'teaching',
      gesture: 'point',
      tone: 'neutral',
      title: lang === 'te' ? `${activeName} వంతు` : `${activeName}'s Turn`,
      speech:
        lang === 'te'
          ? `ఇప్పుడు ${activeName} కార్డ్ వేస్తున్నారు. వాళ్ళు ఏ సూట్ వేస్తారో చూడండి!`
          : `${activeName} is playing a card now. Watch which suit hits the table!`,
    };
  }

  // Human player's turn!
  const legal = getLegalCards(state, PRACTICE_HUMAN_ID);

  if (state.isFirstTurnOfGame && legal.some((c) => c.id === 'spades-14')) {
    return {
      clipId: 's3_turn_open_ace',
      expression: 'teaching',
      gesture: 'point',
      tone: 'neutral',
      title: lang === 'te' ? 'మీ వంతు · A♠ తో మొదలుపెట్టండి' : 'Your Turn · Start with A♠',
      speech:
        lang === 'te'
          ? 'స్పేడ్స్ ఏస్ (A♠) మీ దగ్గర ఉంది! ఆట మొదలుపెట్టడానికి మెరుస్తున్న A♠ ట్యాప్ చేయండి.'
          : 'You hold the Ace of Spades! Tap the glowing A♠ to start the match.',
    };
  }

  if (human && human.hand.length === 1) {
    return {
      clipId: 's3_turn_last_card',
      expression: 'happy',
      gesture: 'wave',
      tone: 'neutral',
      title: lang === 'te' ? 'మీ వంతు · చివరి కార్డ్!' : 'Your Turn · Last Card!',
      speech:
        lang === 'te'
          ? 'ఇదే మీ చివరి కార్డ్! ఎవరైనా రౌండ్ కట్ చేసినా, మీరు కార్డ్స్ తీసుకోకపోతే సేఫ్ అయిపోతారు.'
          : "Down to your very last card! Even if someone cuts the round, you finish Safe as long as you don't collect the cards.",
    };
  }

  const ledSuit = state.currentTrick.ledSuit;
  if (!ledSuit) {
    return {
      clipId: 's3_turn_lead_free',
      expression: 'happy',
      gesture: 'point',
      tone: 'neutral',
      title: lang === 'te' ? 'మీ వంతు · కొత్త రౌండ్ మొదలు' : 'Your Turn · Start the Round',
      speech:
        lang === 'te'
          ? 'కొత్త రౌండ్ మీరే మొదలుపెట్టాలి! మెరుస్తున్న ఏ కార్డ్ అయినా వేసి సూట్ ఎంచుకోండి.'
          : "It's your turn to start a fresh round! Play any glowing card to choose the suit.",
    };
  }

  const suitInfo = SUIT_LABELS[ledSuit];
  const hasLedSuit = human?.hand.some((c) => c.suit === ledSuit) ?? false;

  if (hasLedSuit) {
    return {
      clipId: 's3_turn_follow_suit',
      expression: 'teaching',
      gesture: 'point',
      tone: 'neutral',
      title:
        lang === 'te'
          ? `మీ వంతు · ${suitInfo.te} (${suitInfo.symbol}) వేయండి`
          : `Your Turn · Play ${suitInfo.en} (${suitInfo.symbol})`,
      speech:
        lang === 'te'
          ? `మొదటి సూట్ ${suitInfo.te} మీ దగ్గర ఉంది. మెరుస్తున్న ${suitInfo.te} కార్డ్స్‌లో ఒకటి ట్యాప్ చేయండి!`
          : `You have ${suitInfo.en} cards in your hand. Play one of your glowing ${suitInfo.en} cards!`,
    };
  }

  return {
    clipId: 's3_turn_can_cut',
    expression: 'laughing',
    gesture: 'cheer',
    tone: 'neutral',
    title:
      lang === 'te'
        ? `మీ వంతు · రంగ్ వాపస్ అవకాశం!`
        : 'Your Turn · Rang Vapas Opportunity!',
    speech:
      lang === 'te'
        ? `మీ దగ్గర ${suitInfo.te} లేవు! ఏ కార్డ్ అయినా వేసి రంగ్ వాపస్‌తో రౌండ్ కట్ చేయండి.`
        : `You have zero ${suitInfo.en}! Play any card to cut the round with Rang Vapas.`,
  };
}

/**
 * Explains in plain everyday language why a dimmed/illegal card cannot be played right now.
 */
export function getIllegalCardExplanation(
  state: GameState,
  card: Card,
  lang: FoxyTutorialLanguage
): { readonly clipId: string; readonly speech: string } {
  if (state.isFirstTurnOfGame) {
    return {
      clipId: 's3_illegal_open_ace',
      speech:
        lang === 'te'
          ? `${formatCard(card)} ముందుగా వేయలేరు. ఆట ఎప్పుడూ స్పేడ్స్ ఏస్ (A♠) తోనే మొదలవ్వాలి!`
          : `You can't play ${formatCard(card)} first. The game must always start with the Ace of Spades (A♠)!`,
    };
  }

  const ledSuit = state.currentTrick.ledSuit;
  if (ledSuit) {
    const suitInfo = SUIT_LABELS[ledSuit];
    return {
      clipId: 's3_illegal_follow_suit',
      speech:
        lang === 'te'
          ? `ఇప్పుడు ${formatCard(card)} వేయలేరు! మీ దగ్గర ఇంకా ${suitInfo.te} (${suitInfo.symbol}) ఉన్నాయి కాబట్టి మెరుస్తున్న కార్డ్ వేయండి.`
          : `You can't play ${formatCard(card)} yet! You still hold ${suitInfo.en} (${suitInfo.symbol}), so play a glowing card.`,
    };
  }

  return {
    clipId: 's3_practice_start',
    speech:
      lang === 'te'
        ? 'ఒక్క క్షణం ఆగండి—ఇప్పుడు మీ వంతు కాదు!'
        : "Hang on—wait for your turn to play!",
  };
}

/**
 * Plays a single bot turn using the unmodified engine (`chooseBotCard` + `playCard`).
 */
export function stepGuidedPracticeBotTurn(state: GameState): GameState {
  if (state.phase !== 'playing' || !state.currentTurnPlayerId) return state;
  const active = state.players.find((p) => p.id === state.currentTurnPlayerId);
  if (!active || active.type !== 'bot') return state;
  const botCard = chooseBotCard(state, active.id, 'easy');
  if (!botCard) return state;
  const result = playCard(state, active.id, botCard.id, { isAutoPlay: true });
  if (!result.ok) return state;
  return {
    ...result.state,
    players: result.state.players.map((p) =>
      p.id === PRACTICE_HUMAN_ID ? { ...p, hand: sortHand(p.hand, 'desc') } : p
    ),
  };
}

export function playGuidedPracticeHumanCard(
  state: GameState,
  cardId: string
): { ok: true; state: GameState } | { ok: false; error: string } {
  const result = playCard(state, PRACTICE_HUMAN_ID, cardId, { isAutoPlay: false });
  if (!result.ok) return result;
  return {
    ok: true,
    state: {
      ...result.state,
      players: result.state.players.map((p) =>
        p.id === PRACTICE_HUMAN_ID ? { ...p, hand: sortHand(p.hand, 'desc') } : p
      ),
    },
  };
}

export function advanceGuidedPracticeRound(state: GameState): GameState {
  if (state.phase !== 'trick_result') return state;
  const next = continueAfterTrick(state);
  return {
    ...next,
    players: next.players.map((p) =>
      p.id === PRACTICE_HUMAN_ID ? { ...p, hand: sortHand(p.hand, 'desc') } : p
    ),
  };
}
