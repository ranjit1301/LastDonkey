import React from 'react';
import { Eye, Flame, Compass } from 'lucide-react';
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

          const activeRing =
            id === 'easy'
              ? 'skeuo-btn-ivory ring-2 ring-[#1E6B42] dark:ring-[#34D399] border-[#1E6B42] dark:border-[#34D399]'
              : id === 'medium'
                ? 'skeuo-btn-ivory ring-2 ring-[#B48632] dark:ring-[#F59E0B] border-[#B48632] dark:border-[#F59E0B]'
                : 'skeuo-btn-ivory ring-2 ring-[#B93827] dark:ring-[#F97316] border-[#B93827] dark:border-[#F97316]';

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
              className={`rounded-2xl text-left transition-all cursor-pointer ${
                compact ? 'p-3' : 'p-3.5'
              } ${active ? activeRing : 'skeuo-card-inset hover:bg-[#FAF5EB] dark:hover:bg-[#1E2534]'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-display font-bold text-sm text-[#231D17] dark:text-[#F4F7FC]">
                  <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                  <span>{meta.label}</span>
                </div>
                <span className="text-[11px] font-bold text-[#6E6051] dark:text-[#9AA8BE]">{meta.subtitle}</span>
              </div>

              <div className="mt-1.5 space-y-0.5 text-[11px] text-[#5A4D3F] dark:text-[#B4C0D4] leading-snug">
                <p>{meta.assistSummary}</p>
                <p className="text-[#786A5B] dark:text-[#8E9BB2]">{meta.botSummary}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
