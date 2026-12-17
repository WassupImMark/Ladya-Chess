import React from 'react';
import { cpToWhiteWinProb } from '../utils/classifications';

interface EvalBarProps {
  cp: number;
  mate: number | null;
  orientation?: 'w' | 'b';
}

export const EvalBar: React.FC<EvalBarProps> = ({ cp, mate, orientation = 'w' }) => {
  const whiteWinProb = cpToWhiteWinProb(cp, mate);
  // Visual height of white bar: slightly smoother compression around extreme edges
  const whitePct = Math.max(4, Math.min(96, whiteWinProb));

  let label = '0.0';
  if (mate !== null) {
    label = `M${Math.abs(mate)}`;
  } else {
    const pawns = cp / 100;
    label = `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
  }

  const whiteAdvantage = mate !== null ? mate > 0 : cp >= 0;

  return (
    <div
      className="w-7 sm:w-8 h-full rounded-md overflow-hidden border border-[var(--border-strong)] flex flex-col justify-between relative select-none shrink-0"
      style={{ backgroundColor: 'var(--eval-black)' }}
      title={`Оценка позиции: ${label} (шансы Белых ${whiteWinProb.toFixed(0)}%)`}
    >
      {orientation === 'w' ? (
        <>
          <div className="w-full flex-1" style={{ backgroundColor: 'var(--eval-black)' }} />
          <div
            className="w-full transition-all duration-200 ease-out"
            style={{ height: `${whitePct}%`, backgroundColor: 'var(--eval-white)' }}
          />
        </>
      ) : (
        <>
          <div
            className="w-full transition-all duration-200 ease-out"
            style={{ height: `${whitePct}%`, backgroundColor: 'var(--eval-white)' }}
          />
          <div className="w-full flex-1" style={{ backgroundColor: 'var(--eval-black)' }} />
        </>
      )}

      <span
        className={`absolute left-0 right-0 text-center text-[10px] font-bold font-mono-num px-0.5 pointer-events-none ${
          whiteAdvantage
            ? orientation === 'w'
              ? 'bottom-1.5 text-neutral-900'
              : 'top-1.5 text-neutral-900'
            : orientation === 'w'
            ? 'top-1.5 text-neutral-100'
            : 'bottom-1.5 text-neutral-100'
        }`}
      >
        {label}
      </span>
    </div>
  );
};
