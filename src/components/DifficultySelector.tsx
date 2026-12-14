import React from 'react';
import { Check, Compass, Eye, Flame } from 'lucide-react';
import { DIFFICULTY_META, type DifficultyMode } from '../engine';

interface DifficultySelectorProps {
  value: DifficultyMode;
  onChange: (next: DifficultyMode) => void;
  compact?: boolean;
  label?: string;
}

const MODES: { id: DifficultyMode; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'easy', icon: Eye },
  { id: 'medium', icon: Compass },
  { id: 'hard', icon: Flame },
];

export const DifficultySelector: React.FC<DifficultySelectorProps> = ({
  value,
  onChange,
  compact = false,
  label = 'Difficulty Mode',
}) => {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <span className="text-sm font-bold text-[#2D251C] dark:text-[#E6EEF9]">{label}</span>
        <span className="text-xs font-bold text-[#1E6B42] dark:text-[#4ADE80]">
          {DIFFICULTY_META[value].shortTag}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {MODES.map(({ id, icon: Icon }) => {
          const meta = DIFFICULTY_META[id];
          const active = value === id;

          const iconColor =
            id === 'easy'
              ? 'text-[#1E6B42] dark:text-[#4ADE80]'
              : id === 'medium'
                ? 'text-[#A0721F] dark:text-[#FBBF24]'
                : 'text-[#B93827] dark:text-[#FB923C]';

          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-pressed={active}
              data-testid={`difficulty-option-${id}`}
              className={`relative rounded-2xl text-left transition-all cursor-pointer ${
                compact ? 'p-3' : 'p-3.5'
              } ${
                active
                  ? 'skeuo-card-selected'
                  : 'skeuo-card-inset hover:bg-[#FAF5EB] dark:hover:bg-[#1E2534]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-display font-bold text-sm text-[#231D17] dark:text-[#F4F7FC]">
                    <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                    <span>{meta.label}</span>
                  </div>
                  <div className="text-[11px] font-bold text-[#5C4E41] dark:text-[#B4C0D4] mt-0.5">
                    {meta.subtitle}
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                    active
                      ? 'skeuo-check-badge'
                      : 'border-2 border-[#BFAEA0] dark:border-[#49566F] bg-transparent'
                  }`}
                >
                  {active && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
              </div>

              <div className="mt-1.5 space-y-0.5 text-[11px] text-[#4A3E32] dark:text-[#C4CFE0] leading-snug">
                <p>{meta.assistSummary}</p>
                <p className="text-[#695B4D] dark:text-[#96A4BC]">{meta.botSummary}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
