import React from 'react';
import { PlayingCard } from '../components/PlayingCard';
import { SkeuoPanel, SkeuoTopBar } from '../components/SkeuoUI';
import { makeCard } from '../engine';

interface HowToPlayScreenProps {
  onBack: () => void;
  backLabel?: string;
}

const DEAL_TABLE = [
  { players: '2 Players (1 Deck)', counts: '26, 26' },
  { players: '3 Players (1 Deck)', counts: '18, 17, 17' },
  { players: '4 Players (1 Deck)', counts: '13 each' },
  { players: '5 Players (1 Deck)', counts: '11, 11, 10, 10, 10' },
  { players: '6 Players (1 Deck)', counts: '9, 9, 9, 9, 8, 8' },
  { players: '7 Players (2 Decks)', counts: '15 (x6), 14' },
  { players: '8 Players (2 Decks)', counts: '13 each' },
  { players: '9 Players (2 Decks)', counts: '12 (x5), 11 (x4)' },
  { players: '10 Players (2 Decks)', counts: '11 (x4), 10 (x6)' },
  { players: '11 Players (2 Decks)', counts: '10 (x5), 9 (x6)' },
  { players: '12 Players (2 Decks)', counts: '9 (x8), 8 (x4)' },
];

export const HowToPlayScreen: React.FC<HowToPlayScreenProps> = ({
  onBack,
  backLabel = 'Back',
}) => {
  return (
    <div className="min-h-dvh skeuo-canvas flex flex-col safe-px-screen">
      <SkeuoTopBar
        title="How to Play"
        subtitle="Classic Rang Vapas rules · 2 to 12 players"
        onBack={onBack}
        backLabel={backLabel}
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-6 safe-pb-main pt-2 space-y-4">
        <SkeuoPanel screws className="p-5 sm:p-6">
          <h2 className="font-display text-lg font-bold text-[#1B4930] dark:text-[#4ADE80]">Objective</h2>
          <p className="mt-2 text-sm sm:text-base text-[#3A2E25] dark:text-[#D5DFEE] leading-relaxed">
            <strong className="dark:text-[#F4F7FC]">Last Donkey (Rang Vapas)</strong> is played for{' '}
            <strong className="dark:text-[#F4F7FC]">2 to 12 players</strong>: automatically 1 standard 52-card deck for 2–6 players, or 2 combined 52-card decks (104 cards, no jokers) for 7–12 players. Empty your hand before everyone else—the
            last player remaining with cards after trick resolution becomes the{' '}
            <strong className="dark:text-[#F4F7FC]">Donkey</strong>.
          </p>
        </SkeuoPanel>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SkeuoPanel className="p-5">
            <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F7FC]">01. Dealing Cards</h2>
            <p className="mt-1.5 text-xs sm:text-sm text-[#5C4E41] dark:text-[#A4B2C7]">
              Extra cards always go to the first seats in clockwise order:
            </p>
            <div className="mt-3 divide-y divide-[#E3D8C5] dark:divide-[#2A3346] text-sm tabular-nums">
              {DEAL_TABLE.map((row) => (
                <div key={row.players} className="py-2 flex items-center justify-between">
                  <span className="font-medium text-[#282119] dark:text-[#E6EEF9]">{row.players}</span>
                  <span className="font-mono font-bold text-[#1B4930] dark:text-[#4ADE80]">{row.counts}</span>
                </div>
              ))}
            </div>
          </SkeuoPanel>

          <SkeuoPanel className="p-5 flex flex-col justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F7FC]">
                02. Card Ranking &amp; A♠ Lead
              </h2>
              <div className="mt-2.5 p-2.5 rounded-xl skeuo-recessed font-mono text-xs text-[#1B4930] dark:text-[#5EEAD4] font-bold text-center">
                A &gt; K &gt; Q &gt; J &gt; 10 &gt; 9 &gt; 8 &gt; 7 &gt; 6 &gt; 5 &gt; 4 &gt; 3 &gt; 2
              </div>
              <p className="mt-3 text-xs sm:text-sm text-[#3A2E25] dark:text-[#D5DFEE] leading-relaxed">
                The player holding the designated first deck&apos;s{' '}
                <strong className="dark:text-[#F4F7FC]">A♠</strong> starts the game and must open
                with an <strong className="dark:text-[#F4F7FC]">A♠</strong> (if holding both A♠
                cards in 7–12 player games, either may be played). Turns move clockwise, skipping
                finished players.
              </p>
            </div>
            <div className="mt-3 flex justify-center">
              <PlayingCard card={makeCard('spades', 14)} size="sm" highlighted />
            </div>
          </SkeuoPanel>
        </div>

        <SkeuoPanel className="p-5 sm:p-6 border-l-4 border-l-[#1F613E] dark:border-l-[#34D399]">
          <h2 className="font-display text-lg font-bold text-[#194F30] dark:text-[#4ADE80]">
            03. Following Suit &amp; Successful Tricks
          </h2>
          <ul className="mt-2.5 space-y-2 text-sm text-[#24442E] dark:text-[#D5DFEE] list-disc pl-5 leading-relaxed">
            <li>You must follow the led suit if you hold at least one card of that suit.</li>
            <li>
              When every active player in the trick follows suit, all played cards are permanently
              removed from the game.
            </li>
            <li>
              <strong className="dark:text-[#F4F7FC]">Finishing happens ONLY after the trick resolves</strong>—multiple players can
              finish simultaneously on the same trick.
            </li>
            <li>
              The highest card of the led suit leads next (or the next-highest active led-suit
              player if that player finished). In 7–12 player double-deck games, if identical
              highest cards tie, the <strong className="dark:text-[#F4F7FC]">first played card wins</strong>.
            </li>
          </ul>
        </SkeuoPanel>

        <SkeuoPanel className="p-5 sm:p-6 border-l-4 border-l-[#B83227] dark:border-l-[#F97316]">
          <h2 className="font-display text-lg font-bold text-[#9C2A1A] dark:text-[#FB923C]">
            04. Failed Tricks — Off-Suit Cutting (Rang Vapas)
          </h2>
          <ul className="mt-2.5 space-y-2 text-sm text-[#5A2012] dark:text-[#D5DFEE] list-disc pl-5 leading-relaxed">
            <li>
              If a player has zero cards of the led suit and plays another suit (including on Trick
              1), the trick stops immediately—remaining players do not play.
            </li>
            <li>
              The player who played the <strong className="dark:text-[#F4F7FC]">highest card of the original led suit</strong>{' '}
              collects ALL cards played so far (including the off-suit card) and leads the next
              trick.
            </li>
            <li>
              <strong className="dark:text-[#F4F7FC]">No last-card protection:</strong> playing your final card does not make you
              safe if someone cuts your trick—if your card is the highest of the led suit, you
              collect all the cards and keep playing!
            </li>
            <li>
              The game ends only after a trick fully resolves and exactly one active player remains
              with cards.
            </li>
          </ul>
        </SkeuoPanel>

        <SkeuoPanel screws className="p-5 sm:p-6">
          <h2 className="font-display text-lg font-bold text-[#282119] dark:text-[#F4F7FC]">
            05. Turn Timer, Exits &amp; Multiplayer Rooms
          </h2>
          <ul className="mt-2.5 space-y-2 text-sm text-[#3A2E25] dark:text-[#D5DFEE] list-disc pl-5 leading-relaxed">
            <li>
              If your turn timer expires, a random legal card is played automatically. After{' '}
              <strong className="dark:text-[#F4F7FC]">3 consecutive missed turns</strong>, an absent player is removed and their
              cards are shuffled and distributed clockwise among remaining active players.
            </li>
            <li>
              Voluntary exit is disabled mid-trick and allowed between tricks (remaining cards are
              distributed clockwise).
            </li>
            <li>
              If a room host disconnects or leaves, the <strong className="dark:text-[#F4F7FC]">AI Room Host</strong> keeps the room
              running without pausing gameplay, and restores ownership if a disconnected host
              reconnects in time.
            </li>
          </ul>
        </SkeuoPanel>
      </main>
    </div>
  );
};
