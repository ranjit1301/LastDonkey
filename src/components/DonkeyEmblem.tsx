import React from 'react';

interface DonkeyEmblemProps {
  className?: string;
  size?: number;
}

/**
 * Official Last Donkey (Rang Vapas) logo badge.
 */
export const DonkeyEmblem: React.FC<DonkeyEmblemProps> = ({ className = '', size = 96 }) => {
  return (
    <img
      src="/logo.png"
      alt="Last Donkey — Rang Vapas logo"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`object-contain select-none drop-shadow-[0_6px_12px_rgba(20,16,12,0.28)] ${className}`}
      draggable={false}
    />
  );
};
