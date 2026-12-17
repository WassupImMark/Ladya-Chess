import React from 'react';
import { PieceStyle } from '../types/chess';

interface PieceIconProps {
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  color: 'w' | 'b';
  styleVariant?: PieceStyle | string;
  className?: string;
}

export function resolvePieceStyle(style?: string): PieceStyle {
  if (style === 'merida' || style === 'alpha' || style === 'california' || style === 'cburnett') {
    return style;
  }
  if (style === 'neo') return 'alpha';
  return 'cburnett';
}

export const ChessPieceSvg: React.FC<PieceIconProps> = ({
  type,
  color,
  styleVariant = 'cburnett',
  className = 'w-full h-full',
}) => {
  const resolvedSet = resolvePieceStyle(styleVariant);
  const pieceCode = `${color}${type.toUpperCase()}`;

  return (
    <img
      src={`/pieces/${resolvedSet}/${pieceCode}.svg`}
      alt={pieceCode}
      draggable={false}
      className={`${className} select-none pointer-events-none object-contain drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)]`}
    />
  );
};
