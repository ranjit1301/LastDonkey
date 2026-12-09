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
        <span className="text-sm font-bold text-[#2D251C]">{label}</span>
        <span className="text-xs font-bold text-[#1E6B42]">
          {DIFFICULTY_META[value].shortTag}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {MODES.map(({ id, icon: Icon }) => {
          const meta = DIFFICULTY_META[id];
          const active = value === id;

          const activeRing =
            id === 'easy'
              ? 'skeuo-btn-ivory ring-2 ring-[#1E6B42] border-[#1E6B42]'
              : id === 'medium'
                ? 'skeuo-btn-ivory ring-2 ring-[#B48632] border-[#B48632]'
                : 'skeuo-btn-ivory ring-2 ring-[#B93827] border-[#B93827]';

          const iconColor =
            id === 'easy'
              ? 'text-[#1E6B42]'
              : id === 'medium'
                ? 'text-[#A0721F]'
                : 'text-[#B93827]';

          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-pressed={active}
              className={`rounded-2xl text-left transition-all cursor-pointer ${
                compact ? 'p-3' : 'p-3.5'
              } ${active ? activeRing : 'skeuo-card-inset hover:bg-[#FAF5EB]'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-display font-bold text-sm text-[#231D17]">
                  <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                  <span>{meta.label}</span>
                </div>
                <span className="text-[11px] font-bold text-[#6E6051]">{meta.subtitle}</span>
              </div>

              <div className="mt-1.5 space-y-0.5 text-[11px] text-[#5A4D3F] leading-snug">
                <p>{meta.assistSummary}</p>
                <p className="text-[#786A5B]">{meta.botSummary}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
