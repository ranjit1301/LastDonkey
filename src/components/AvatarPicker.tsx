import React, { useEffect, useState } from 'react';
import { Check, Shield, Shuffle, Skull, Sparkles } from 'lucide-react';
import {
  AVATAR_PACK_CATEGORIES,
  getAvatarsByCategory,
  getBotAvatarById,
  type AvatarCategory,
} from '../lib/botAvatars';
import { PlayerAvatar } from './BotAvatar';

interface AvatarPickerProps {
  /** Selected character avatar ID, or empty string when using automatic unused assignment */
  selectedAvatarId: string;
  onSelect: (avatarId: string) => void;
  /** Optional "Auto" option allowing the server/lobby to automatically assign an unused character */
  allowAuto?: boolean;
  /** Character IDs currently taken by other players in the same room (disabled in picker) */
  takenAvatarIds?: ReadonlySet<string>;
  /** Compact layout for inline panels */
  compact?: boolean;
  ariaLabel?: string;
}

const CATEGORY_ICON: Record<AvatarCategory, React.ReactNode> = {
  classic: <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  superheroes: <Shield className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  supervillains: <Skull className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
};

/**
 * Reusable 36-character avatar picker organized into Classic (12), Superheroes (12),
 * and Supervillains (12) packs. Preserves all existing player selections and Auto assignment.
 */
export const AvatarPicker: React.FC<AvatarPickerProps> = ({
  selectedAvatarId,
  onSelect,
  allowAuto = false,
  takenAvatarIds,
  compact = false,
  ariaLabel = 'Choose your character avatar',
}) => {
  const activeProfile = getBotAvatarById(selectedAvatarId);
  const [activeCategory, setActiveCategory] = useState<AvatarCategory>(
    () => activeProfile?.category ?? 'classic'
  );

  // Sync visible category tab if selectedAvatarId changes externally to another pack
  useEffect(() => {
    if (activeProfile?.category) {
      setActiveCategory(activeProfile.category);
    }
  }, [activeProfile?.id, activeProfile?.category]);

  const visibleProfiles = getAvatarsByCategory(activeCategory);

  return (
    <div className="space-y-2.5" role="group" aria-label={ariaLabel} data-testid="avatar-picker">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6052]">
        <span className="font-semibold text-[#3A2E25] leading-snug">
          {activeProfile
            ? `${activeProfile.name} · ${activeProfile.personality}`
            : 'Auto-assign an unused character on join'}
        </span>
        {allowAuto && selectedAvatarId && (
          <button
            type="button"
            onClick={() => onSelect('')}
            className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg bg-[#FAF5ED] border border-[#D8CBB8] text-[11px] font-semibold text-[#5C4E41] hover:border-[#D95732] hover:text-[#D95732] transition-colors cursor-pointer shrink-0"
          >
            <Shuffle className="w-3 h-3" aria-hidden="true" />
            Auto
          </button>
        )}
      </div>

      {/* Category Tabs: Classic | Superheroes | Supervillains */}
      <div
        role="tablist"
        aria-label="Avatar categories"
        className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#E4D8C6]/75 p-1 border border-[#D8CBB8]"
      >
        {AVATAR_PACK_CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.id;
          const hasSelectedInCategory = activeProfile?.category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`avatar-tab-${cat.id}`}
              onClick={() => setActiveCategory(cat.id)}
              className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all inline-flex items-center justify-center gap-1 cursor-pointer ${
                isActive
                  ? cat.id === 'superheroes'
                    ? 'bg-[#1F4A75] text-white shadow-xs'
                    : cat.id === 'supervillains'
                      ? 'bg-[#4C1D4F] text-white shadow-xs'
                      : 'bg-[#365B40] text-white shadow-xs'
                  : 'text-[#4A3D31] hover:bg-[#FAF5ED]/70'
              }`}
            >
              {CATEGORY_ICON[cat.id]}
              <span className="truncate">{cat.label}</span>
              {hasSelectedInCategory && !isActive && (
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[#D95732] shrink-0"
                />
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        aria-label={`${activeCategory} avatars`}
        className={`grid ${
          compact ? 'grid-cols-3 sm:grid-cols-4 gap-1.5' : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2'
        }`}
      >
        {visibleProfiles.map((profile) => {
          const isSelected = selectedAvatarId === profile.id;
          const isTaken = Boolean(takenAvatarIds?.has(profile.id) && !isSelected);

          return (
            <button
              key={profile.id}
              type="button"
              disabled={isTaken}
              aria-pressed={isSelected}
              aria-label={
                isTaken
                  ? `${profile.name} (already taken)`
                  : `Select ${profile.name} (${profile.personality})`
              }
              title={
                isTaken
                  ? `${profile.name} — already taken in room`
                  : `${profile.name} — ${profile.personality}`
              }
              onClick={() => onSelect(profile.id)}
              className={`relative min-w-0 flex flex-col items-center justify-start gap-1 rounded-2xl p-1.5 sm:p-2 border transition-all text-center ${
                isSelected
                  ? 'bg-[#FAF5ED] border-[#D95732] ring-2 ring-[#D95732]/30 shadow-xs cursor-pointer'
                  : isTaken
                    ? 'bg-[#EAE0D0]/60 border-[#DFD3C1] opacity-45 cursor-not-allowed'
                    : 'bg-[#FAF5ED]/80 border-[#DFD3C1] hover:border-[#D95732] hover:bg-[#FAF5ED] cursor-pointer'
              }`}
            >
              <PlayerAvatar
                name={profile.name}
                type="human"
                avatarColor={profile.accentColor}
                avatarId={profile.id}
                size="sm"
                animated={false}
              />
              <span className="text-[10px] font-semibold text-[#3A2E25] leading-[1.15] line-clamp-2 w-full">
                {profile.name}
              </span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D95732] text-white flex items-center justify-center shadow-xs"
                >
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              )}
              {isTaken && (
                <span className="absolute inset-x-1 bottom-1 rounded bg-[#261E18]/80 text-[8px] font-bold text-[#FAF5ED] py-0.5 leading-none">
                  Taken
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
