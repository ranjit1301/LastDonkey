import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, Info, ShieldAlert, Trophy, Users, X } from 'lucide-react';
import { SkeuoPanel } from './SkeuoUI';
import {
  DOUBLE_DECK_PLAYER_COUNTS,
  PERIOD_WINDOW_EXPLANATIONS,
  RANKING_POLICY,
  SINGLE_DECK_PLAYER_COUNTS,
  TIE_BREAKING_RULES_SUMMARY,
  formatSignedPoints,
  type DeckMode,
} from '../lib/rankingConfig';

interface HowPointsWorkModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Driven directly from centralized `RANKING_POLICY` (`src/lib/rankingConfig.ts`) so
 * the documented scoring matrix and rules always match live server calculations.
 */
export const HowPointsWorkModal: React.FC<HowPointsWorkModalProps> = ({ open, onClose }) => {
  const [matrixDeckMode, setMatrixDeckMode] = useState<DeckMode>('single');
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-points-work-title"
      data-testid="how-points-work-modal"
      className="fixed inset-0 z-50 flex items-center justify-center px-3 sm:px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] bg-[#1E1914]/55 dark:bg-[#05070B]/80 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <SkeuoPanel
        screws
        className="w-full max-w-2xl max-h-[88dvh] overflow-y-auto px-4 sm:px-6 pt-5 pb-6 space-y-4 shadow-[0_18px_42px_rgba(30,22,14,0.34)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-full bg-[#FDF3D7] dark:bg-[#2F2414] border border-[#D4AF54] dark:border-[#9A6F26] flex items-center justify-center text-[#9A6512] dark:text-[#FBBF24] shrink-0">
              <Info className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="how-points-work-title"
                className="font-display text-lg sm:text-xl font-bold text-[#1B4930] dark:text-[#F4F7FC] leading-tight"
              >
                How Ranking Points Work
              </h2>
              <p className="text-xs text-[#645748] dark:text-[#9AA7BD]">
                Competitive scoring rules for verified public matches (for friendly play only — zero monetary value)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close How Points Work"
            className="skeuo-btn-silver w-9 h-9 rounded-full flex items-center justify-center text-[#2C241B] dark:text-[#E6ECF7] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scoring Matrix Table */}
        <section className="rounded-2xl skeuo-card-inset p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#A6781E] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
              <h3 className="font-display text-sm sm:text-base font-bold text-[#231D17] dark:text-[#F4F7FC]">
                Official {matrixDeckMode === 'single' ? '2P–6P (Single Deck)' : '7P–12P (Double Deck)'} Scoring Matrix
              </h3>
            </div>
            <div className="inline-flex gap-1 p-0.5 rounded-xl skeuo-segment-track">
              <button
                type="button"
                onClick={() => setMatrixDeckMode('single')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                  matrixDeckMode === 'single'
                    ? 'skeuo-option-selected'
                    : 'text-[#645748] dark:text-[#9AA7BD]'
                }`}
              >
                Single (2–6P)
              </button>
              <button
                type="button"
                onClick={() => setMatrixDeckMode('double')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                  matrixDeckMode === 'double'
                    ? 'skeuo-option-selected'
                    : 'text-[#645748] dark:text-[#9AA7BD]'
                }`}
              >
                Double (7–12P)
              </button>
            </div>
          </div>

          {(() => {
            const counts =
              matrixDeckMode === 'single' ? SINGLE_DECK_PLAYER_COUNTS : DOUBLE_DECK_PLAYER_COUNTS;
            const rankCols =
              matrixDeckMode === 'single'
                ? [1, 2, 3, 4, 5]
                : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-[#DDD0B8] dark:border-[#2C374C] text-[#645748] dark:text-[#9AA7BD]">
                      <th className="py-2 pr-2 font-bold whitespace-nowrap">Mode</th>
                      {rankCols.map((rank) => (
                        <th key={rank} className="py-2 px-1.5 font-bold whitespace-nowrap">
                          #{rank}
                        </th>
                      ))}
                      <th className="py-2 pl-1.5 font-bold text-right whitespace-nowrap">Donkey</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7DCC8]/75 dark:divide-[#252E40]">
                    {counts.map((count) => {
                      const rule = RANKING_POLICY.scoringMatrix[count];
                      return (
                        <tr key={count} data-testid={`scoring-matrix-row-${count}p`}>
                          <td className="py-2 pr-2 font-display font-bold text-[#231D17] dark:text-[#F4F7FC] whitespace-nowrap">
                            {count}P
                          </td>
                          {rankCols.map((rank) => {
                            const pts = rule.safeRankPoints[rank];
                            return (
                              <td key={rank} className="py-2 px-1.5 font-mono font-bold whitespace-nowrap">
                                {pts !== undefined ? (
                                  <span className="text-[#166534] dark:text-[#4ADE80]">
                                    {formatSignedPoints(pts)}
                                  </span>
                                ) : (
                                  <span className="text-[#9E907E] dark:text-[#55627A]">—</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2 pl-1.5 font-mono font-bold text-right text-[#B91C1C] dark:text-[#F87171] whitespace-nowrap">
                            {formatSignedPoints(rule.donkeyPoints)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
          <p className="text-xs text-[#5E5244] dark:text-[#A4B1C6] leading-relaxed">
            <strong>Shared Safe Ranks:</strong> When multiple players empty their hands on the same
            trick and share a Safe rank (for example, two players tied for Safe #1), every tied
            player receives the full points for that rank.
          </p>
        </section>

        {/* Eligibility & Category Rules */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl skeuo-card-inset p-3.5 space-y-2">
            <h3 className="font-display text-sm font-bold text-[#1B4930] dark:text-[#4ADE80] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              Eligible Ranked Games
            </h3>
            <ul className="space-y-1.5 text-xs text-[#4F4336] dark:text-[#BCC7DA] leading-relaxed">
              <li>
                • <strong>Public Online tables only</strong> with at least{' '}
                <strong>{RANKING_POLICY.minRegisteredPlayersForRanked} verified registered players</strong>{' '}
                and <strong>zero bot-filled seats</strong> at match start.
              </li>
              <li>
                • <strong>Single Deck (2P–6P)</strong> and <strong>Double Deck (7P–12P)</strong>{' '}
                each keep completely separate leaderboards locked to the table&apos;s starting player
                count.
              </li>
              <li>
                • Points are calculated exclusively on the server after a match finishes legitimately.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl skeuo-card-inset p-3.5 space-y-2">
            <h3 className="font-display text-sm font-bold text-[#9A2511] dark:text-[#FCA5A5] flex items-center gap-1.5">
              <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
              Unranked Modes &amp; Guests
            </h3>
            <ul className="space-y-1.5 text-xs text-[#4F4336] dark:text-[#BCC7DA] leading-relaxed">
              <li>
                • <strong>Private Rooms</strong>, <strong>Practice vs Bots</strong>, and{' '}
                <strong>Pass &amp; Play</strong> are always unranked.
              </li>
              <li>
                • <strong>Guest players</strong> may play public matches freely, but do not earn
                ranking points or appear on competitive leaderboards until they sign in with Google
                or verify an email profile.
              </li>
              <li>
                • Cancelled, incomplete, or server-interrupted games award zero points.
              </li>
            </ul>
          </div>
        </section>

        {/* Time Windows, Disconnection Penalties & Tie-Breaking */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl skeuo-card-inset p-3.5 space-y-2">
            <h3 className="font-display text-sm font-bold text-[#231D17] dark:text-[#F4F7FC] flex items-center gap-1.5">
              <Award className="w-4 h-4 text-[#A6781E] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
              Weekly, Monthly &amp; All Time
            </h3>
            <ul className="space-y-1.5 text-xs text-[#4F4336] dark:text-[#BCC7DA] leading-relaxed">
              <li>
                • <strong>Weekly:</strong> {PERIOD_WINDOW_EXPLANATIONS.weekly}
              </li>
              <li>
                • <strong>Monthly:</strong> {PERIOD_WINDOW_EXPLANATIONS.monthly}
              </li>
              <li>
                • <strong>All Time:</strong> {PERIOD_WINDOW_EXPLANATIONS.all_time}
              </li>
            </ul>
          </div>

          <div className="rounded-2xl skeuo-card-inset p-3.5 space-y-2">
            <h3 className="font-display text-sm font-bold text-[#231D17] dark:text-[#F4F7FC] flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-[#B45309] dark:text-[#FB923C] shrink-0" aria-hidden="true" />
              Abandonment &amp; Tie-Breaking
            </h3>
            <ul className="space-y-1.5 text-xs text-[#4F4336] dark:text-[#BCC7DA] leading-relaxed">
              <li>
                • <strong>Temporary disconnect + reconnect:</strong>{' '}
                {RANKING_POLICY.temporaryDisconnectPenalty} penalty — no points lost if you return.
              </li>
              <li>
                • <strong>Removed after 3 missed turns / forfeit:</strong>{' '}
                {formatSignedPoints(RANKING_POLICY.abandonmentPenaltyPoints)} abandonment penalty in ranked matches.
              </li>
              {TIE_BREAKING_RULES_SUMMARY.map((rule) => (
                <li key={rule}>• {rule}</li>
              ))}
            </ul>
          </div>
        </section>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-6 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer"
          >
            Got It
          </button>
        </div>
      </SkeuoPanel>
    </div>
  );
};
