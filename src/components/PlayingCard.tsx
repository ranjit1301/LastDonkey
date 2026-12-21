import React from 'react';
import { formatRank, isRedSuit, SUIT_NAMES, SUIT_SYMBOLS, type Card } from '../engine';

export type CardSize = 'xs' | 'sm' | 'compact' | 'md' | 'lg';

interface PlayingCardProps {
  card: Card;
  size?: CardSize;
  playable?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  waitingMuted?: boolean;
  highlighted?: boolean;
  onClick?: () => void;
  onSelectCard?: (card: Card) => void;
  className?: string;
  compactLandscape?: boolean;
  compactPortrait?: boolean;
}

const SIZE_CLASSES: Record<
  CardSize,
  {
    wrapper: string;
    rank: string;
    cornerSuit: string;
    centerSuit: string;
    padding: string;
  }
> = {
  xs: {
    wrapper: 'w-11 h-16 rounded-md',
    rank: 'text-[11px] leading-none font-bold',
    cornerSuit: 'text-[10px] leading-none',
    centerSuit: 'text-base leading-none',
    padding: 'p-1',
  },
  sm: {
    wrapper: 'w-14 h-20 sm:w-16 sm:h-24 rounded-lg',
    rank: 'text-xs sm:text-sm leading-none font-bold',
    cornerSuit: 'text-[11px] sm:text-xs leading-none',
    centerSuit: 'text-xl sm:text-2xl leading-none',
    padding: 'p-1.5',
  },
  compact: {
    wrapper: 'w-[62px] h-[90px] sm:w-[72px] sm:h-[104px] rounded-[10px]',
    rank: 'text-[13px] sm:text-sm leading-none font-bold',
    cornerSuit: 'text-[11px] sm:text-xs leading-none',
    centerSuit: 'text-2xl sm:text-3xl leading-none',
    padding: 'p-1.5',
  },
  md: {
    wrapper: 'w-[68px] h-[98px] sm:w-[82px] sm:h-[118px] rounded-[10px]',
    rank: 'text-sm sm:text-base leading-none font-bold',
    cornerSuit: 'text-xs sm:text-sm leading-none',
    centerSuit: 'text-3xl sm:text-4xl leading-none',
    padding: 'p-1.5 sm:p-2',
  },
  lg: {
    wrapper: 'w-[70px] h-[100px] sm:w-[82px] sm:h-[116px] rounded-xl',
    rank: 'text-sm sm:text-base leading-none font-bold',
    cornerSuit: 'text-xs sm:text-sm leading-none',
    centerSuit: 'text-3xl sm:text-4xl leading-none',
    padding: 'p-1.5 sm:p-2',
  },
};

export const PlayingCard: React.FC<PlayingCardProps> = React.memo(({
  card,
  size = 'md',
  playable = false,
  selected = false,
  dimmed = false,
  waitingMuted = false,
  highlighted = false,
  onClick,
  onSelectCard,
  className = '',
  compactLandscape = false,
  compactPortrait = false,
}) => {
  const red = isRedSuit(card.suit);
  const rankLabel = formatRank(card.rank);
  const suitSymbol = SUIT_SYMBOLS[card.suit];
  const cfg = SIZE_CLASSES[size];
  const isAceOfSpades = card.suit === 'spades' && card.rank === 14;
  const isCourt = card.rank >= 11 && card.rank <= 13;
  const tightVerticalMotion = compactLandscape || compactPortrait;
  const isInteractive = Boolean(onClick || onSelectCard);

  const interactiveClasses = isInteractive
    ? playable
      ? `cursor-pointer ${
          tightVerticalMotion ? 'hover:-translate-y-1.5' : 'hover:-translate-y-2.5'
        } hover:ring-2 hover:ring-[#D9B154] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9B154]`
      : 'cursor-not-allowed'
    : '';

  const surfaceClass = dimmed
    ? 'card-ivory-dimmed'
    : waitingMuted
      ? 'card-ivory-muted'
      : 'card-ivory';

  const borderClass =
    isInteractive && playable && !selected
      ? 'border-[#D4AE52]'
      : dimmed
        ? 'border-[#CEC3AE]'
        : 'border-[#DBD0BC]';

  const stateClasses = selected
    ? tightVerticalMotion
      ? '-translate-y-2 ring-[2px] ring-[#D9B154] shadow-[0_10px_18px_-4px_rgba(182,138,44,0.52)]'
      : '-translate-y-3.5 sm:-translate-y-4 ring-[2.5px] ring-[#D9B154] shadow-[0_14px_26px_-6px_rgba(182,138,44,0.52)]'
    : highlighted
      ? 'ring-2 ring-[#F0CB6B] shadow-[0_0_24px_rgba(240,203,107,0.35)]'
      : isInteractive && playable
        ? 'shadow-[0_6px_14px_-4px_rgba(182,138,44,0.32),0_2px_4px_-1px_rgba(0,0,0,0.2)]'
        : '';

  const dimClasses = dimmed
    ? tightVerticalMotion
      ? 'translate-y-[2px]'
      : 'translate-y-1'
    : '';
  const colorClass = dimmed
    ? red
      ? 'text-[#B57B74]'
      : 'text-[#7C756A]'
    : waitingMuted
      ? red
        ? 'text-[#BE453E]'
        : 'text-[#393E44]'
      : red
        ? 'text-[#C81E1E]'
        : 'text-[#141A21]';

  const Tag = isInteractive ? 'button' : 'div';
  const handlePress = isInteractive
    ? () => {
        if (onSelectCard) {
          onSelectCard(card);
        } else {
          onClick?.();
        }
      }
    : undefined;

  return (
    <Tag
      type={isInteractive ? 'button' : undefined}
      onClick={handlePress}
      disabled={isInteractive ? !playable : undefined}
      aria-disabled={isInteractive && !playable ? true : undefined}
      aria-label={`${rankLabel} of ${SUIT_NAMES[card.suit]}${selected ? ', selected' : ''}${playable ? ', playable' : isInteractive ? ', not playable' : ''}`}
      aria-pressed={isInteractive ? selected : undefined}
      className={[
        'relative overflow-hidden select-none border flex flex-col justify-between transition-[transform,opacity,filter,box-shadow,border-color] duration-150 ease-out',
        selected ? 'will-change-transform' : '',
        surfaceClass,
        borderClass,
        cfg.wrapper,
        cfg.padding,
        colorClass,
        interactiveClasses,
        stateClasses,
        dimClasses,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Subtle inner engraved frame for authentic parlor playing card look */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[3px] rounded-[7px] border border-[#E5DEC9]/75"
      />

      {/* Top-left rank & suit index */}
      <div className="relative z-10 flex flex-col items-center self-start leading-none">
        <span className={`${cfg.rank} tracking-tight font-sans`}>{rankLabel}</span>
        <span className={`${cfg.cornerSuit} mt-0.5`}>{suitSymbol}</span>
      </div>

      {/* Center face artwork — absolutely centered so corner indices never shift or overflow */}
      <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
        {isAceOfSpades ? (
          <div className="relative flex items-center justify-center">
            <span className={`${cfg.centerSuit} drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]`}>♠</span>
            {size !== 'xs' && (
              <span
                className="absolute text-[7px] sm:text-[8.5px] font-display font-bold text-[#D4A843] translate-y-[1px]"
                aria-hidden="true"
              >
                LD
              </span>
            )}
          </div>
        ) : isCourt && size !== 'xs' ? (
          <div className="flex flex-col items-center justify-center translate-y-[2px]">
            <span
              className={`${
                size === 'sm' || size === 'compact'
                  ? 'text-[7px] sm:text-[8px] tracking-normal'
                  : 'text-[8.5px] sm:text-[9.5px] tracking-wider'
              } font-display font-bold uppercase opacity-70 leading-none`}
              aria-hidden="true"
            >
              {card.rank === 13 ? 'King' : card.rank === 12 ? 'Queen' : 'Jack'}
            </span>
            <span className={`${cfg.centerSuit} mt-0.5`}>{suitSymbol}</span>
          </div>
        ) : (
          <span className={cfg.centerSuit}>{suitSymbol}</span>
        )}
      </div>

      {/* Bottom-right mirrored index */}
      <div className="relative z-10 flex flex-col items-center self-end rotate-180 leading-none">
        <span className={`${cfg.rank} tracking-tight font-sans`}>{rankLabel}</span>
        <span className={`${cfg.cornerSuit} mt-0.5`}>{suitSymbol}</span>
      </div>
    </Tag>
  );
});
PlayingCard.displayName = 'PlayingCard';

interface CardBackProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const BACK_SIZE: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'w-7 h-10 rounded',
  sm: 'w-10 h-14 rounded-md',
  md: 'w-14 h-20 rounded-lg',
};

/**
 * Vintage symmetrical emerald-and-gold filigree playing card back.
 */
export const CardBack: React.FC<CardBackProps> = ({ size = 'sm', className = '' }) => {
  return (
    <div
      aria-hidden="true"
      className={[
        'relative overflow-hidden bg-[#F7F1E3] p-[2px] shadow-[0_3px_8px_rgba(0,0,0,0.38)] border border-[#E0D4B7]',
        BACK_SIZE[size],
        className,
      ].join(' ')}
    >
      <div className="w-full h-full rounded-[3px] bg-[#0B3B28] border border-[#D4A843]/70 flex items-center justify-center overflow-hidden relative">
        <svg viewBox="0 0 40 58" className="w-full h-full opacity-90" fill="none">
          <rect x="2" y="2" width="36" height="54" rx="2" stroke="#D4A843" strokeWidth="0.9" />
          <path d="M20 6L33 29L20 52L7 29L20 6Z" stroke="#D4A843" strokeWidth="0.8" fill="#0F4D34" />
          <path d="M20 13L28 29L20 45L12 29L20 13Z" stroke="#EBC96E" strokeWidth="0.7" />
          <circle cx="20" cy="29" r="3.5" fill="#D4A843" />
        </svg>
      </div>
    </div>
  );
};
