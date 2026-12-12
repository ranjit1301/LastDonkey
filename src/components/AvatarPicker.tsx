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
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6051] dark:text-[#9AA8BE]">
        <span className="font-bold text-[#2D251C] dark:text-[#E6EEF9] leading-snug">
          {activeProfile
            ? `${activeProfile.name} · ${activeProfile.personality}`
            : 'Auto-assign an unused character on join'}
        </span>
        {allowAuto && selectedAvatarId && (
          <button
            type="button"
            onClick={() => onSelect('')}
            className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg skeuo-btn-silver text-[11px] font-bold text-[#2D251C] dark:text-[#E6ECF7] cursor-pointer shrink-0"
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
        className="grid grid-cols-3 gap-1.5 rounded-xl skeuo-segment-track p-1"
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
                    ? 'bg-gradient-to-b from-[#2A5E91] to-[#1B4269] text-white shadow-xs'
                    : cat.id === 'supervillains'
                      ? 'bg-gradient-to-b from-[#612765] to-[#411744] text-white shadow-xs'
                      : 'skeuo-segment-active-emerald'
                  : 'text-[#5A4D3F] dark:text-[#A4B2C7] hover:text-[#231D17] dark:hover:text-[#F4F7FC]'
              }`}
            >
              {CATEGORY_ICON[cat.id]}
              <span className="truncate">{cat.label}</span>
              {hasSelectedInCategory && !isActive && (
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[#1E6B42] dark:bg-[#4ADE80] shrink-0"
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
              data-avatar-id={profile.id}
              data-taken={isTaken ? 'true' : 'false'}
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
              className={`relative min-w-0 flex flex-col items-center justify-start gap-1 rounded-2xl p-1.5 sm:p-2 transition-all text-center ${
                isSelected
                  ? 'skeuo-btn-ivory ring-2 ring-[#1E6B42] dark:ring-[#34D399] border-[#1E6B42] dark:border-[#34D399] cursor-pointer'
                  : isTaken
                    ? 'skeuo-recessed opacity-45 cursor-not-allowed'
                    : 'skeuo-card-inset hover:bg-[#FAF5EB] dark:hover:bg-[#1E2534] cursor-pointer'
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
              <span className="text-[10px] font-bold text-[#2D251C] dark:text-[#E6EEF9] leading-[1.15] line-clamp-2 w-full">
                {profile.name}
              </span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#1E6B42] text-white flex items-center justify-center shadow-xs"
                >
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              )}
              {isTaken && (
                <span className="absolute inset-x-1 bottom-1 rounded bg-[#231D17]/80 text-[8px] font-bold text-[#FAF5EB] py-0.5 leading-none">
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
