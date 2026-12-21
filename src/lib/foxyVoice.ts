/**
 * V2 Bilingual Audio Manifest & Safe Subtitle-Fallback Controller for Foxy's Redesigned Tutorial.
 *
 * Design rules:
 * - Outdated V1 audio clips (`/audio/foxy/step_*.mp3`) are DISABLED and never played.
 * - All V2 clips live locally under `/audio/foxy/v2/<lang>/<filename>` (zero recurring TTS API costs).
 * - Supports English ('en') and natural conversational Telugu ('te').
 * - NEVER uses robotic browser `speechSynthesis` and NEVER substitutes placeholder tones.
 * - Gracefully falls back to on-screen subtitles when prerecorded `.mp3` files are not yet bundled.
 */

export type FoxyTutorialLanguage = 'en' | 'te';

export type FoxyVoiceCategory = 'intro' | 'correct' | 'incorrect' | 'practice';

export interface FoxyAudioManifestEntry {
  readonly clipId: string;
  readonly lessonId: string;
  readonly language: FoxyTutorialLanguage;
  readonly category: FoxyVoiceCategory;
  readonly dialogue: string;
  /** Relative filename under `public/audio/foxy/v2/` */
  readonly filename: string;
  /** Runtime public URL served from Vite / Capacitor bundle */
  readonly path: string;
}

interface BilingualVoiceSpec {
  readonly clipId: string;
  readonly lessonId: string;
  readonly category: FoxyVoiceCategory;
  readonly baseFile: string;
  readonly en: string;
  readonly te: string;
}

const BILINGUAL_VOICE_SPECS: readonly BilingualVoiceSpec[] = [
  // =========================================================================
  // TUTORIAL SELECTION SCREEN
  // =========================================================================
  {
    clipId: 'selection_intro',
    lessonId: 'selection',
    category: 'intro',
    baseFile: 'selection_intro.mp3',
    en: "Hi! I'm Foxy. Pick where you want to start, and we'll go step by step!",
    te: 'హాయ్! నేను ఫాక్సీ. ఎక్కడి నుండి మొదలుపెట్టాలో ఎంచుకోండి, నెమ్మదిగా నేర్చుకుందాం!',
  },

  // =========================================================================
  // STAGE 1: KNOW YOUR CARDS (7 LESSONS)
  // =========================================================================
  {
    clipId: 's1_01_welcome_intro',
    lessonId: 's1_01_welcome',
    category: 'intro',
    baseFile: 's1_01_welcome_intro.mp3',
    en: "Hi! I'm Foxy. Never played cards before? Don't worry, I'll teach you!",
    te: 'హాయ్! నేను ఫాక్సీ. ఇప్పటివరకు కార్డ్స్ ఆడలేదా? పర్లేదు, నేను నేర్పిస్తాను!',
  },
  {
    clipId: 's1_02_deck_intro',
    lessonId: 's1_02_deck',
    category: 'intro',
    baseFile: 's1_02_deck_intro.mp3',
    en: "A deck contains 52 cards. We don't use Jokers in this game.",
    te: 'ఒక కార్డ్స్ ప్యాక్‌లో 52 కార్డ్స్ ఉంటాయి. ఈ ఆటలో జోకర్స్ వాడము.',
  },
  {
    clipId: 's1_03_suits_intro',
    lessonId: 's1_03_suits',
    category: 'intro',
    baseFile: 's1_03_suits_intro.mp3',
    en: 'There are four suits: Spades, Hearts, Clubs and Diamonds. Each suit has 13 cards.',
    te: 'మొత్తం నాలుగు సూట్స్ ఉంటాయి: స్పేడ్స్, హార్ట్స్, క్లబ్స్, డైమండ్స్. ప్రతి సూట్‌లో 13 కార్డ్స్ ఉంటాయి.',
  },
  {
    clipId: 's1_04_card_names_intro',
    lessonId: 's1_04_card_names',
    category: 'intro',
    baseFile: 's1_04_card_names_intro.mp3',
    en: 'J means Jack, Q means Queen, K means King and A means Ace.',
    te: 'J అంటే జాక్, Q అంటే క్వీన్, K అంటే కింగ్, A అంటే ఏస్.',
  },
  {
    clipId: 's1_05_card_strength_intro',
    lessonId: 's1_05_card_strength',
    category: 'intro',
    baseFile: 's1_05_card_strength_intro.mp3',
    en: 'Two is the smallest card and Ace is the biggest. No suit is stronger than another—we compare cards within the same suit.',
    te: '2 అన్నింటికంటే చిన్న కార్డ్, A అన్నింటికంటే పెద్ద కార్డ్. ఏ సూట్ కూడా ఇంకో సూట్ కంటే పెద్దది కాదు—అదే సూట్‌లోనే పోలుస్తాము.',
  },
  {
    clipId: 's1_06_suit_exercise_intro',
    lessonId: 's1_06_suit_exercise',
    category: 'intro',
    baseFile: 's1_06_suit_exercise_intro.mp3',
    en: 'Quick check! Tap the card that matches the suit I ask for.',
    te: 'చిన్న టెస్ట్! నేను అడిగిన సూట్ కార్డ్ మీద ట్యాప్ చేయండి.',
  },
  {
    clipId: 's1_06_suit_exercise_correct',
    lessonId: 's1_06_suit_exercise',
    category: 'correct',
    baseFile: 's1_06_suit_exercise_correct.mp3',
    en: 'Nice job! You spotted the right suit right away.',
    te: 'సూపర్! సరిగ్గా గుర్తుపట్టారు.',
  },
  {
    clipId: 's1_06_suit_exercise_incorrect',
    lessonId: 's1_06_suit_exercise',
    category: 'incorrect',
    baseFile: 's1_06_suit_exercise_incorrect.mp3',
    en: 'Almost! Look closely at the symbol in the corner and try again.',
    te: 'కొంచెం దగ్గరలో ఉన్నారు! కార్డ్ మూలలో ఉన్న గుర్తు చూసి మళ్ళీ ప్రయత్నించండి.',
  },
  {
    clipId: 's1_07_strength_exercise_intro',
    lessonId: 's1_07_strength_exercise',
    category: 'intro',
    baseFile: 's1_07_strength_exercise_intro.mp3',
    en: 'Now compare two cards of the same suit. Tap the stronger card!',
    te: 'ఇప్పుడు ఒకే సూట్‌లోని రెండు కార్డ్స్ చూడండి. పెద్ద కార్డ్ మీద ట్యాప్ చేయండి!',
  },
  {
    clipId: 's1_07_strength_exercise_correct',
    lessonId: 's1_07_strength_exercise',
    category: 'correct',
    baseFile: 's1_07_strength_exercise_correct.mp3',
    en: 'Spot on! You know your card values like a pro.',
    te: 'కరెక్ట్! కార్డ్స్ విలువ మీకు బాగా అర్థమైంది.',
  },
  {
    clipId: 's1_07_strength_exercise_incorrect',
    lessonId: 's1_07_strength_exercise',
    category: 'incorrect',
    baseFile: 's1_07_strength_exercise_incorrect.mp3',
    en: 'Not quite! Remember, 2 is smallest and A is biggest—give it another tap.',
    te: 'అది చిన్న కార్డ్! 2 చిన్నది, A పెద్దది అని గుర్తుంచుకొని మళ్ళీ ట్యాప్ చేయండి.',
  },

  // =========================================================================
  // STAGE 2: LEARN LAST DONKEY (13 LESSONS)
  // =========================================================================
  {
    clipId: 's2_01_objective_intro',
    lessonId: 's2_01_objective',
    category: 'intro',
    baseFile: 's2_01_objective_intro.mp3',
    en: "Empty your hand before the end to become Safe—you don't need to finish first. Only the last player left holding cards becomes the Donkey!",
    te: 'ముందుగా అయిపోవాల్సిన అవసరం లేదు, చివరికి ముందే మీ కార్డ్స్ అన్నీ అయిపోతే మీరు సేఫ్ అవుతారు. చివరగా కార్డ్స్ మిగిలిన వాళ్ళు మాత్రమే డాంకీ అవుతారు!',
  },
  {
    clipId: 's2_02_distribution_intro',
    lessonId: 's2_02_distribution',
    category: 'intro',
    baseFile: 's2_02_distribution_intro.mp3',
    en: 'All 52 cards are shared among players as evenly as possible. With 3 players, hands start at 18, 17, and 17 cards.',
    te: 'మొత్తం 52 కార్డ్స్ అందరికీ వీలైనంత సమానంగా పంచుతారు. ముగ్గురు ఆడితే 18, 17, 17 కార్డ్స్ వస్తాయి.',
  },
  {
    clipId: 's2_03_starting_intro',
    lessonId: 's2_03_starting',
    category: 'intro',
    baseFile: 's2_03_starting_intro.mp3',
    en: 'Whoever holds the Ace of Spades must play it first. Tap your glowing Ace of Spades to start!',
    te: 'స్పేడ్స్ ఏస్ (A♠) ఎవరి దగ్గర ఉంటే వాళ్లే ముందుగా అది వేయాలి. మెరుస్తున్న A♠ కార్డ్ ట్యాప్ చేయండి!',
  },
  {
    clipId: 's2_03_starting_correct',
    lessonId: 's2_03_starting',
    category: 'correct',
    baseFile: 's2_03_starting_correct.mp3',
    en: 'Great start! You played the Ace of Spades and opened the game.',
    te: 'అదిరిపోయింది! స్పేడ్స్ ఏస్‌తో ఆట మొదలైంది.',
  },
  {
    clipId: 's2_03_starting_incorrect',
    lessonId: 's2_03_starting',
    category: 'incorrect',
    baseFile: 's2_03_starting_incorrect.mp3',
    en: 'Nice try! Only the Ace of Spades can start the game—tap the glowing A♠.',
    te: 'మళ్ళీ చూడండి! ఆట మొదలుపెట్టడానికి A♠ మాత్రమే వేయాలి. మెరుస్తున్న A♠ ట్యాప్ చేయండి.',
  },
  {
    clipId: 's2_04_playing_order_intro',
    lessonId: 's2_04_playing_order',
    category: 'intro',
    baseFile: 's2_04_playing_order_intro.mp3',
    en: 'Players take turns going clockwise around the table. Follow the moving arrows!',
    te: 'టేబుల్ చుట్టూ గడియారం తిరిగే దిశలో ఒక్కొక్కరి వంతు వస్తుంది. బాణాలు ఎలా కదులుతున్నాయో చూడండి!',
  },
  {
    clipId: 's2_05_following_suit_intro',
    lessonId: 's2_05_following_suit',
    category: 'intro',
    baseFile: 's2_05_following_suit_intro.mp3',
    en: 'Surili played a Heart, and you hold Hearts. You must follow the starting suit only if you have cards of that suit—tap a Heart!',
    te: 'సురిలీ హార్ట్ కార్డ్ వేసింది, మీ దగ్గర కూడా హార్ట్స్ ఉన్నాయి. మొదటి సూట్ కార్డ్స్ మీ దగ్గర ఉన్నప్పుడే ఆ సూట్ వేయాలి—ఒక హార్ట్ ట్యాప్ చేయండి!',
  },
  {
    clipId: 's2_05_following_suit_correct',
    lessonId: 's2_05_following_suit',
    category: 'correct',
    baseFile: 's2_05_following_suit_correct.mp3',
    en: 'Well done! You matched the starting suit cleanly.',
    te: 'భలే! అదే సూట్ కార్డ్ కరెక్ట్‌గా వేశారు.',
  },
  {
    clipId: 's2_05_following_suit_incorrect',
    lessonId: 's2_05_following_suit',
    category: 'incorrect',
    baseFile: 's2_05_following_suit_incorrect.mp3',
    en: 'Hold on! You still have Hearts in your hand, so you must play a Heart.',
    te: 'ఆగండి! మీ చేతిలో ఇంకా హార్ట్స్ ఉన్నాయి కాబట్టి, హార్ట్ కార్డే వేయాలి.',
  },
  {
    clipId: 's2_06_completed_round_intro',
    lessonId: 's2_06_completed_round',
    category: 'intro',
    baseFile: 's2_06_completed_round_intro.mp3',
    en: 'Everyone is playing Diamonds in this round. Tap your King of Diamonds to finish the round!',
    te: 'ఈ రౌండ్‌లో అందరూ డైమండ్స్ వేశారు. మీ K♦ వేసి రౌండ్ పూర్తి చేయండి!',
  },
  {
    clipId: 's2_06_completed_round_correct',
    lessonId: 's2_06_completed_round',
    category: 'correct',
    baseFile: 's2_06_completed_round_correct.mp3',
    en: 'Poof! Because everyone matched Diamonds, all played cards disappear forever.',
    te: 'మాయమైపోయాయి! అందరూ అదే సూట్ వేశారు కాబట్టి ఆ కార్డ్స్ అన్నీ శాశ్వతంగా వెళ్ళిపోతాయి.',
  },
  {
    clipId: 's2_06_completed_round_incorrect',
    lessonId: 's2_06_completed_round',
    category: 'incorrect',
    baseFile: 's2_06_completed_round_incorrect.mp3',
    en: 'Tap your glowing King of Diamonds so everyone matches the same suit!',
    te: 'అందరూ ఒకే సూట్ వేయడానికి మెరుస్తున్న K♦ కార్డ్ ట్యాప్ చేయండి!',
  },
  {
    clipId: 's2_07_next_leader_intro',
    lessonId: 's2_07_next_leader',
    category: 'intro',
    baseFile: 's2_07_next_leader_intro.mp3',
    en: 'Your King was the highest Diamond, so you start the next round! Tap any card to lead.',
    te: 'మీ K♦ అన్నింటికంటే పెద్ద డైమండ్ కాబట్టి, తర్వాతి రౌండ్ మీరే మొదలుపెట్టాలి! మీకు నచ్చిన కార్డ్ వేయండి.',
  },
  {
    clipId: 's2_07_next_leader_correct',
    lessonId: 's2_07_next_leader',
    category: 'correct',
    baseFile: 's2_07_next_leader_correct.mp3',
    en: 'Nice lead! Everyone else must follow the suit you picked if they hold cards of that suit.',
    te: 'చాలా బాగుంది! మిగతా వాళ్ళ దగ్గర మీరు వేసిన సూట్ కార్డ్స్ ఉంటే, వాళ్ళు అదే సూట్ వేయాలి.',
  },
  {
    clipId: 's2_08_rang_vapas_intro',
    lessonId: 's2_08_rang_vapas',
    category: 'intro',
    baseFile: 's2_08_rang_vapas_intro.mp3',
    en: "Chotu played a Club, but you have no Clubs. Play any other suit to stop the round—that's Rang Vapas!",
    te: 'చోటు క్లబ్ కార్డ్ వేశాడు, కానీ మీ దగ్గర క్లబ్స్ లేవు. వేరే సూట్ కార్డ్ వేస్తే రౌండ్ అక్కడికక్కడే ఆగిపోతుంది—దీన్నే రంగ్ వాపస్ అంటారు!',
  },
  {
    clipId: 's2_08_rang_vapas_correct',
    lessonId: 's2_08_rang_vapas',
    category: 'correct',
    baseFile: 's2_08_rang_vapas_correct.mp3',
    en: 'Rang Vapas! Playing a different suit cut the round immediately.',
    te: 'రంగ్ వాపస్! వేరే సూట్ వేయగానే రౌండ్ అక్కడికక్కడే కట్ అయింది.',
  },
  {
    clipId: 's2_09_collecting_cards_intro',
    lessonId: 's2_09_collecting_cards',
    category: 'intro',
    baseFile: 's2_09_collecting_cards_intro.mp3',
    en: 'Whoever played the highest card of the starting suit takes all cards on the table. Tap who collects them!',
    te: 'మొదట వేసిన సూట్‌లో పెద్ద కార్డ్ ఎవరు వేశారో, వాళ్ళే టేబుల్ మీద ఉన్న కార్డ్స్ అన్నీ తీసుకోవాలి. ఎవరు తీసుకుంటారో ట్యాప్ చేయండి!',
  },
  {
    clipId: 's2_09_collecting_cards_correct',
    lessonId: 's2_09_collecting_cards',
    category: 'correct',
    baseFile: 's2_09_collecting_cards_correct.mp3',
    en: 'Right! Chotu played the highest Club (K♣), so he collects all 3 cards—including your cutting card.',
    te: 'కరెక్ట్! చోటు పెద్ద క్లబ్ (K♣) వేశాడు కాబట్టి, మీ కట్ కార్డ్‌తో సహా 3 కార్డ్స్ చోటు తీసుకుంటాడు.',
  },
  {
    clipId: 's2_09_collecting_cards_incorrect',
    lessonId: 's2_09_collecting_cards',
    category: 'incorrect',
    baseFile: 's2_09_collecting_cards_incorrect.mp3',
    en: 'Look at the original suit—Clubs! Who played the highest Club card?',
    te: 'మొదటి సూట్ క్లబ్స్ చూడండి! అన్నింటికంటే పెద్ద క్లబ్ కార్డ్ ఎవరు వేశారు?',
  },
  {
    clipId: 's2_10_starting_again_intro',
    lessonId: 's2_10_starting_again',
    category: 'intro',
    baseFile: 's2_10_starting_again_intro.mp3',
    en: 'The player who collected the cards starts the next round. Tap to watch Chotu play first!',
    te: 'కార్డ్స్ తీసుకున్న వాళ్ళే తర్వాతి రౌండ్ మొదలుపెడతారు. చోటు ఎలా మొదలుపెడతాడో చూడటానికి ట్యాప్ చేయండి!',
  },
  {
    clipId: 's2_10_starting_again_correct',
    lessonId: 's2_10_starting_again',
    category: 'correct',
    baseFile: 's2_10_starting_again_correct.mp3',
    en: 'See? Chotu picked up the cards, so he leads the fresh round with any card he wants.',
    te: 'చూశారా? చోటు కార్డ్స్ తీసుకున్నాడు కాబట్టి, కొత్త రౌండ్ తనకు నచ్చిన కార్డ్‌తో మొదలుపెట్టాడు.',
  },
  {
    clipId: 's2_11_finishing_safe_intro',
    lessonId: 's2_11_finishing_safe',
    category: 'intro',
    baseFile: 's2_11_finishing_safe_intro.mp3',
    en: 'Everyone matched Spades, and 5♠ is your last card. Play it to finish with zero cards!',
    te: 'అందరూ స్పేడ్స్ వేశారు, 5♠ మీ చివరి కార్డ్. అది వేసి మీ చేయి ఖాళీ చేయండి!',
  },
  {
    clipId: 's2_11_finishing_safe_correct',
    lessonId: 's2_11_finishing_safe',
    category: 'correct',
    baseFile: 's2_11_finishing_safe_correct.mp3',
    en: "You have no cards left after the round resolved, so you're Safe! You don't need to finish first, and you still finish Safe even if someone cuts the round, as long as you don't collect the cards.",
    te: 'రౌండ్ పూర్తయ్యాక మీ దగ్గర కార్డ్స్ ఏమీ లేవు కాబట్టి మీరు సేఫ్ అయ్యారు! ముందుగా అయిపోవాల్సిన అవసరం లేదు—ఎవరైనా రౌండ్ కట్ చేసినా, మీరు కార్డ్స్ తీసుకోకపోతే సేఫ్ అవుతారు.',
  },
  {
    clipId: 's2_12_reentry_intro',
    lessonId: 's2_12_reentry',
    category: 'intro',
    baseFile: 's2_12_reentry_intro.mp3',
    en: "Even if someone cuts the round, you finish Safe as long as you don't collect the cards. Tap your last card (A♥) to see what happens when you do collect them!",
    te: 'ఎవరైనా రౌండ్ కట్ చేసినా, మీరు కార్డ్స్ తీసుకోకపోతే సేఫ్ అవుతారు. కానీ మీరే కార్డ్స్ తీసుకోవాల్సి వస్తే ఏమవుతుందో మీ చివరి కార్డ్ A♥ వేసి చూడండి!',
  },
  {
    clipId: 's2_12_reentry_correct',
    lessonId: 's2_12_reentry',
    category: 'correct',
    baseFile: 's2_12_reentry_correct.mp3',
    en: 'Surili cut the round! Since your A♥ was the highest Heart, you collect all 3 cards and re-enter the game.',
    te: 'సురిలీ రౌండ్ కట్ చేసింది! మీ A♥ పెద్ద హార్ట్ కాబట్టి ఆ 3 కార్డ్స్ మీరే తీసుకొని మళ్ళీ ఆటలోకి వస్తారు.',
  },
  {
    clipId: 's2_13_last_donkey_intro',
    lessonId: 's2_13_last_donkey',
    category: 'intro',
    baseFile: 's2_13_last_donkey_intro.mp3',
    en: 'Surili is already Safe, and 4♦ is your final card. Play it to escape and leave Chotu with cards!',
    te: 'సురిలీ అప్పుడే సేఫ్ అయిపోయింది, 4♦ మీ చివరి కార్డ్. అది వేసి మీరు సేఫ్ అవ్వండి!',
  },
  {
    clipId: 's2_13_last_donkey_correct',
    lessonId: 's2_13_last_donkey',
    category: 'correct',
    baseFile: 's2_13_last_donkey_correct.mp3',
    en: 'You escaped Safe, so Chotu is the last player holding cards—Chotu is the Donkey! Ready to practice?',
    te: 'మీరు సేఫ్! చివరగా కార్డ్స్ మిగిలింది చోటు దగ్గరే కాబట్టి చోటు డాంకీ అయ్యాడు! ఇక ప్రాక్టీస్ ఆడదామా?',
  },

  // =========================================================================
  // STAGE 3: GUIDED PRACTICE CONTEXTUAL INSTRUCTIONS
  // =========================================================================
  {
    clipId: 's3_practice_start',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_practice_start.mp3',
    en: "Welcome to Guided Practice! Take your time—there's no timer here, and I'll coach every turn.",
    te: 'గైడెడ్ ప్రాక్టీస్‌కు స్వాగతం! ఇక్కడ టైమర్ టెన్షన్ లేదు, ప్రతి టర్న్‌లో నేను గైడ్ చేస్తాను.',
  },
  {
    clipId: 's3_turn_open_ace',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_turn_open_ace.mp3',
    en: 'You hold the Ace of Spades! Tap the glowing A♠ to start the match.',
    te: 'స్పేడ్స్ ఏస్ (A♠) మీ దగ్గర ఉంది! ఆట మొదలుపెట్టడానికి మెరుస్తున్న A♠ ట్యాప్ చేయండి.',
  },
  {
    clipId: 's3_turn_lead_free',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_turn_lead_free.mp3',
    en: "It's your turn to start a fresh round! Play any glowing card to choose the suit.",
    te: 'కొత్త రౌండ్ మీరే మొదలుపెట్టాలి! మెరుస్తున్న ఏ కార్డ్ అయినా వేసి సూట్ ఎంచుకోండి.',
  },
  {
    clipId: 's3_turn_follow_suit',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_turn_follow_suit.mp3',
    en: 'You have cards matching the starting suit. Play one of your glowing cards!',
    te: 'మొదటి సూట్ కార్డ్స్ మీ దగ్గర ఉన్నాయి. మెరుస్తున్న కార్డ్స్‌లో ఒకటి వేయండి!',
  },
  {
    clipId: 's3_turn_can_cut',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_turn_can_cut.mp3',
    en: "You don't have the starting suit! Play any card to cut the round with Rang Vapas.",
    te: 'మీ దగ్గర ఆ సూట్ కార్డ్స్ లేవు! ఏదైనా కార్డ్ వేసి రంగ్ వాపస్‌తో రౌండ్ కట్ చేయండి.',
  },
  {
    clipId: 's3_turn_last_card',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_turn_last_card.mp3',
    en: "Down to your very last card! Even if someone cuts the round, you finish Safe as long as you don't collect the cards.",
    te: 'ఇదే మీ చివరి కార్డ్! ఎవరైనా రౌండ్ కట్ చేసినా, మీరు కార్డ్స్ తీసుకోకపోతే సేఫ్ అయిపోతారు.',
  },
  {
    clipId: 's3_illegal_open_ace',
    lessonId: 's3_guided_practice',
    category: 'incorrect',
    baseFile: 's3_illegal_open_ace.mp3',
    en: "You can't play that card first. The game must always begin with the Ace of Spades!",
    te: 'ముందుగా ఆ కార్డ్ వేయలేరు. ఆట ఎప్పుడూ స్పేడ్స్ ఏస్ (A♠) తోనే మొదలవ్వాలి!',
  },
  {
    clipId: 's3_illegal_follow_suit',
    lessonId: 's3_guided_practice',
    category: 'incorrect',
    baseFile: 's3_illegal_follow_suit.mp3',
    en: "You can't play that suit yet! You still hold the starting suit, so tap a glowing card.",
    te: 'ఇప్పుడు ఆ సూట్ వేయలేరు! మీ దగ్గర మొదటి సూట్ కార్డ్ ఉంది కాబట్టి మెరుస్తున్న కార్డ్ ట్యాప్ చేయండి.',
  },
  {
    clipId: 's3_round_vanished',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_round_vanished.mp3',
    en: 'Everyone matched the suit, so all cards disappeared! The highest card starts the next round.',
    te: 'అందరూ ఒకే సూట్ వేశారు కాబట్టి కార్డ్స్ మాయమయ్యాయి! పెద్ద కార్డ్ వేసిన వాళ్ళు తర్వాతి రౌండ్ మొదలుపెడతారు.',
  },
  {
    clipId: 's3_round_collected',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_round_collected.mp3',
    en: 'Rang Vapas cut the round! The highest starting-suit card collects all table cards and leads next.',
    te: 'రంగ్ వాపస్‌తో రౌండ్ కట్ అయింది! మొదటి సూట్‌లో పెద్ద కార్డ్ వేసిన వాళ్ళు అన్నీ తీసుకొని తర్వాతి రౌండ్ మొదలుపెడతారు.',
  },
  {
    clipId: 's3_game_over_safe',
    lessonId: 's3_guided_practice',
    category: 'correct',
    baseFile: 's3_game_over_safe.mp3',
    en: "Awesome job! You finished Safe and aren't the Donkey—you're ready for real matches!",
    te: 'సూపర్! మీరు సేఫ్ అయిపోయారు, డాంకీ కాలేదు—ఇక అసలు ఆటకు మీరు రెడీ!',
  },
  {
    clipId: 's3_game_over_donkey',
    lessonId: 's3_guided_practice',
    category: 'practice',
    baseFile: 's3_game_over_donkey.mp3',
    en: 'Haha, you got the Donkey ears this time—no worries, practice makes perfect! Try another round!',
    te: 'హాహా, ఈసారి డాంకీ అయ్యారు—పర్లేదు, ప్రాక్టీస్ చేస్తే ఈజీగా గెలుస్తారు! ఇంకో రౌండ్ ఆడండి!',
  },
];

declare const __FOXY_AUDIO_VERSION__: string | undefined;

export const FOXY_AUDIO_BASE_PATH = '/audio/foxy/v2';

/**
 * Automatic build-time content hash of public/audio/foxy/v2/ injected by Vite.
 * Changes automatically whenever any MP3 clip is added or updated, ensuring existing
 * browsers, PWAs, and Android APKs fetch fresh audio without clearing caches.
 */
export const FOXY_AUDIO_CACHE_VERSION: string =
  typeof __FOXY_AUDIO_VERSION__ === 'string' && __FOXY_AUDIO_VERSION__.length > 0
    ? __FOXY_AUDIO_VERSION__
    : 'v2';

/**
 * Appends the automatic audio cache-busting version query parameter to a V2 clip path.
 */
export function getFoxyAudioUrl(clipPath: string): string {
  const separator = clipPath.includes('?') ? '&' : '?';
  return `${clipPath}${separator}v=${encodeURIComponent(FOXY_AUDIO_CACHE_VERSION)}`;
}

export const FOXY_AUDIO_MANIFEST_V2: readonly FoxyAudioManifestEntry[] =
  BILINGUAL_VOICE_SPECS.flatMap((spec) => [
    {
      clipId: `${spec.clipId}__en`,
      lessonId: spec.lessonId,
      language: 'en' as const,
      category: spec.category,
      dialogue: spec.en,
      filename: `en/${spec.baseFile}`,
      path: `${FOXY_AUDIO_BASE_PATH}/en/${spec.baseFile}`,
    },
    {
      clipId: `${spec.clipId}__te`,
      lessonId: spec.lessonId,
      language: 'te' as const,
      category: spec.category,
      dialogue: spec.te,
      filename: `te/${spec.baseFile}`,
      path: `${FOXY_AUDIO_BASE_PATH}/te/${spec.baseFile}`,
    },
  ]);

const CLIP_BY_FULL_ID = new Map<string, FoxyAudioManifestEntry>(
  FOXY_AUDIO_MANIFEST_V2.map((entry) => [entry.clipId, entry])
);

/**
 * Resolves a V2 prerecorded audio clip by logical clipId + language.
 * Outdated V1 clip IDs (without V2 entries) safely return null so outdated audio never plays.
 */
export function getFoxyVoiceClipV2(
  logicalClipId: string,
  language: FoxyTutorialLanguage
): FoxyAudioManifestEntry | null {
  return CLIP_BY_FULL_ID.get(`${logicalClipId}__${language}`) ?? null;
}

export type FoxyVoiceAvailability = 'unknown' | 'available' | 'missing';

export type FoxyPlaybackState =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'missing'
  | 'blocked';

/**
 * Verified bundled MP3 inventory under `public/audio/foxy/v2/<lang>/`.
 * English has all 51 clips bundled; Telugu currently only bundles `s1_01_welcome_intro.mp3`.
 * Never advertise Telugu voice narration as complete until all 51 recordings exist.
 */
const TE_BUNDLED_CLIP_IDS: ReadonlySet<string> = new Set(['s1_01_welcome_intro']);

export const FOXY_BUNDLED_CLIP_STATUS: Record<
  FoxyTutorialLanguage,
  { readonly bundledCount: number; readonly totalCount: number; readonly complete: boolean }
> = {
  en: {
    bundledCount: BILINGUAL_VOICE_SPECS.length,
    totalCount: BILINGUAL_VOICE_SPECS.length,
    complete: true,
  },
  te: {
    bundledCount: TE_BUNDLED_CLIP_IDS.size,
    totalCount: BILINGUAL_VOICE_SPECS.length,
    complete: TE_BUNDLED_CLIP_IDS.size >= BILINGUAL_VOICE_SPECS.length,
  },
};

export function isFoxyClipBundled(
  logicalClipId: string,
  language: FoxyTutorialLanguage
): boolean {
  if (!getFoxyVoiceClipV2(logicalClipId, language)) return false;
  if (language === 'en') return true;
  return TE_BUNDLED_CLIP_IDS.has(logicalClipId);
}

export function isFoxyLanguageAudioComplete(language: FoxyTutorialLanguage): boolean {
  return FOXY_BUNDLED_CLIP_STATUS[language].complete;
}

export interface FoxyVoicePlayOptions {
  language: FoxyTutorialLanguage;
  muted?: boolean;
  /** When true (e.g. explicit Replay/Unmute/Language Switch), clears any cached miss for this clip. */
  forceRetry?: boolean;
  /** Invoked when this specific playback finishes naturally (never fired if superseded or stopped). */
  onEnded?: () => void;
}

export interface FoxyVoiceController {
  play(logicalClipId: string, options: FoxyVoicePlayOptions): Promise<boolean>;
  pause(): void;
  resume(): Promise<boolean>;
  stop(): void;
  getPlaybackState(): FoxyPlaybackState;
  getAvailability(language?: FoxyTutorialLanguage): FoxyVoiceAvailability;
  dispose(): void;
}

/**
 * Lightweight HTMLAudioElement playback controller for V2 bundled Foxy voice clips.
 * Tracks missing files strictly per clip (never poisoning an entire language when one clip
 * is not bundled yet), isolates every playback with a fresh Audio instance + sequence token
 * while releasing previous media decoders cleanly for Android WebView stability, unlocks
 * autoplay-blocked initial narration on the first user gesture, supports Play/Pause/Resume,
 * and degrades honestly to on-screen subtitles.
 */
export function createFoxyVoiceController(callbacks?: {
  onSpeakingChange?: (speaking: boolean) => void;
  onPlaybackStateChange?: (state: FoxyPlaybackState) => void;
  onAvailabilityChange?: (language: FoxyTutorialLanguage, status: FoxyVoiceAvailability) => void;
}): FoxyVoiceController {
  let activeAudio: HTMLAudioElement | null = null;
  let activeClipId: string | null = null;
  let activeOptions: FoxyVoicePlayOptions | null = null;
  let pendingUnlockRequest: { clipId: string; options: FoxyVoicePlayOptions } | null = null;
  let unlockCleanup: (() => void) | null = null;
  let playSeq = 0;
  let playbackState: FoxyPlaybackState = 'idle';
  const availabilityByLang: Record<FoxyTutorialLanguage, FoxyVoiceAvailability> = {
    en: 'unknown',
    te: 'unknown',
  };
  const missingClips = new Set<string>();
  let disposed = false;

  const setPlaybackState = (next: FoxyPlaybackState) => {
    if (playbackState !== next) {
      playbackState = next;
      callbacks?.onPlaybackStateChange?.(next);
    }
  };

  const setAvailability = (lang: FoxyTutorialLanguage, next: FoxyVoiceAvailability) => {
    if (availabilityByLang[lang] !== next) {
      availabilityByLang[lang] = next;
      callbacks?.onAvailabilityChange?.(lang, next);
    }
  };

  const clearUnlockListeners = () => {
    if (unlockCleanup) {
      unlockCleanup();
      unlockCleanup = null;
    }
  };

  const detachAndStopAudio = (instance: HTMLAudioElement | null) => {
    if (!instance) return;
    instance.onended = null;
    instance.onerror = null;
    instance.onplaying = null;
    instance.onwaiting = null;
    instance.onstalled = null;
    try {
      instance.pause();
      instance.currentTime = 0;
      // Release Android WebView hardware audio decoders immediately when stopping a clip
      if (typeof instance.removeAttribute === 'function') {
        instance.removeAttribute('src');
      }
      if (typeof instance.load === 'function') {
        instance.load();
      }
    } catch {
      // Ignore media reset errors in restricted WebViews
    }
  };

  const scheduleAutoplayUnlock = (clipId: string, options: FoxyVoicePlayOptions) => {
    pendingUnlockRequest = { clipId, options };
    clearUnlockListeners();
    if (
      disposed ||
      typeof document === 'undefined' ||
      typeof document.addEventListener !== 'function'
    ) {
      return;
    }

    const onGesture = () => {
      const pending = pendingUnlockRequest;
      pendingUnlockRequest = null;
      clearUnlockListeners();
      if (disposed || !pending || pending.options.muted) return;
      void play(pending.clipId, { ...pending.options, forceRetry: true });
    };

    const opts = { capture: true, passive: true } as const;
    document.addEventListener('pointerdown', onGesture, opts);
    document.addEventListener('touchstart', onGesture, opts);
    document.addEventListener('keydown', onGesture, opts);

    unlockCleanup = () => {
      document.removeEventListener('pointerdown', onGesture, opts);
      document.removeEventListener('touchstart', onGesture, opts);
      document.removeEventListener('keydown', onGesture, opts);
    };
  };

  const stop = () => {
    playSeq += 1;
    pendingUnlockRequest = null;
    clearUnlockListeners();
    detachAndStopAudio(activeAudio);
    activeAudio = null;
    setPlaybackState('idle');
    callbacks?.onSpeakingChange?.(false);
  };

  const pause = () => {
    if (disposed) return;
    pendingUnlockRequest = null;
    clearUnlockListeners();
    if (!activeAudio) {
      if (playbackState === 'loading' || playbackState === 'playing') {
        setPlaybackState('paused');
        callbacks?.onSpeakingChange?.(false);
      }
      return;
    }
    try {
      activeAudio.pause();
    } catch {
      // Ignore pause errors in restricted WebViews
    }
    if (playbackState !== 'ended' && playbackState !== 'missing' && playbackState !== 'idle') {
      setPlaybackState('paused');
    }
    callbacks?.onSpeakingChange?.(false);
  };

  const play = async (
    logicalClipId: string,
    options: FoxyVoicePlayOptions
  ): Promise<boolean> => {
    stop();
    const requestSeq = playSeq;
    const { language, muted, forceRetry = false } = options;
    activeClipId = logicalClipId;
    activeOptions = options;
    if (disposed || muted) {
      setPlaybackState('idle');
      return false;
    }

    const spec = getFoxyVoiceClipV2(logicalClipId, language);
    if (!spec || typeof window === 'undefined' || typeof Audio === 'undefined') {
      if (availabilityByLang[language] === 'unknown') {
        setAvailability(language, 'missing');
      }
      setPlaybackState('missing');
      return false;
    }

    // Never touch outdated V1 paths
    if (!spec.path.startsWith(`${FOXY_AUDIO_BASE_PATH}/`)) {
      if (availabilityByLang[language] === 'unknown') {
        setAvailability(language, 'missing');
      }
      setPlaybackState('missing');
      return false;
    }

    const clipKey = spec.clipId;
    if (forceRetry) {
      missingClips.delete(clipKey);
    } else if (missingClips.has(clipKey)) {
      setPlaybackState('missing');
      return false;
    }

    // Avoid firing pointless 404 requests for known-unbundled Telugu clips unless forced
    if (!forceRetry && !isFoxyClipBundled(logicalClipId, language)) {
      missingClips.add(clipKey);
      if (availabilityByLang[language] === 'unknown') {
        setAvailability(language, 'missing');
      }
      setPlaybackState('missing');
      return false;
    }

    const clipUrl = getFoxyAudioUrl(spec.path);
    setPlaybackState('loading');

    try {
      const instance = new Audio();
      instance.preload = 'auto';
      instance.muted = false;
      instance.src = clipUrl;
      activeAudio = instance;

      const played = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          resolve(ok);
        };

        const isCurrent = () => !disposed && requestSeq === playSeq && activeAudio === instance;

        instance.onplaying = () => {
          if (!isCurrent()) return;
          setPlaybackState('playing');
          callbacks?.onSpeakingChange?.(true);
        };
        instance.onwaiting = () => {
          if (!isCurrent() || playbackState === 'paused') return;
          setPlaybackState('loading');
        };
        instance.onstalled = () => {
          if (!isCurrent() || playbackState === 'paused') return;
          setPlaybackState('loading');
        };
        instance.onended = () => {
          if (!isCurrent()) return;
          setPlaybackState('ended');
          callbacks?.onSpeakingChange?.(false);
          options.onEnded?.();
        };
        instance.onerror = () => {
          if (!isCurrent()) {
            finish(false);
            return;
          }
          missingClips.add(clipKey);
          if (availabilityByLang[language] === 'unknown') {
            setAvailability(language, 'missing');
          }
          setPlaybackState('missing');
          callbacks?.onSpeakingChange?.(false);
          finish(false);
        };

        const playPromise = instance.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              if (!isCurrent()) {
                detachAndStopAudio(instance);
                finish(false);
                return;
              }
              missingClips.delete(clipKey);
              setAvailability(language, 'available');
              setPlaybackState('playing');
              callbacks?.onSpeakingChange?.(true);
              finish(true);
            })
            .catch((err: unknown) => {
              if (!isCurrent()) {
                finish(false);
                return;
              }
              const name =
                err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
              // Autoplay blocks (NotAllowedError) wait for the first user gesture so narration
              // begins automatically without forcing the user to tap Replay/Restart.
              if (name === 'NotAllowedError') {
                setPlaybackState('blocked');
                scheduleAutoplayUnlock(logicalClipId, options);
              } else if (name !== 'AbortError') {
                missingClips.add(clipKey);
                if (availabilityByLang[language] === 'unknown') {
                  setAvailability(language, 'missing');
                }
                setPlaybackState('missing');
              } else {
                setPlaybackState('idle');
              }
              callbacks?.onSpeakingChange?.(false);
              finish(false);
            });
        } else {
          if (!isCurrent()) {
            detachAndStopAudio(instance);
            finish(false);
            return;
          }
          missingClips.delete(clipKey);
          setAvailability(language, 'available');
          setPlaybackState('playing');
          callbacks?.onSpeakingChange?.(true);
          finish(true);
        }
      });

      return played;
    } catch {
      if (!disposed && requestSeq === playSeq) {
        missingClips.add(clipKey);
        if (availabilityByLang[language] === 'unknown') {
          setAvailability(language, 'missing');
        }
        setPlaybackState('missing');
        callbacks?.onSpeakingChange?.(false);
      }
      return false;
    }
  };

  const resume = async (): Promise<boolean> => {
    if (disposed) return false;
    if (activeAudio && playbackState === 'paused') {
      const instance = activeAudio;
      const requestSeq = playSeq;
      const isCurrent = () => !disposed && requestSeq === playSeq && activeAudio === instance;
      try {
        setPlaybackState('loading');
        const playPromise = instance.play();
        if (playPromise && typeof playPromise.then === 'function') {
          await playPromise;
        }
        if (!isCurrent()) return false;
        setPlaybackState('playing');
        callbacks?.onSpeakingChange?.(true);
        return true;
      } catch (err: unknown) {
        if (!isCurrent()) return false;
        const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
        if (name === 'NotAllowedError' && activeClipId && activeOptions) {
          setPlaybackState('blocked');
          scheduleAutoplayUnlock(activeClipId, activeOptions);
        } else {
          setPlaybackState('paused');
        }
        callbacks?.onSpeakingChange?.(false);
        return false;
      }
    }
    if (activeClipId && activeOptions && !activeOptions.muted) {
      return play(activeClipId, { ...activeOptions, forceRetry: true });
    }
    return false;
  };

  const dispose = () => {
    disposed = true;
    stop();
  };

  return {
    play,
    pause,
    resume,
    stop,
    getPlaybackState: () => playbackState,
    getAvailability: (lang = 'en') => availabilityByLang[lang],
    dispose,
  };
}
