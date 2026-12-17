import React from 'react';
import { EvaluatedMove } from '../types/chess';
import {
  cpToWhiteWinProb,
  detectGamePhaseBoundaries,
  MOVE_CLASS_META,
} from '../utils/classifications';

interface EvalChartProps {
  moves: EvaluatedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  heightClass?: string;
  showPhaseLabels?: boolean;
}

export const EvalChart: React.FC<EvalChartProps> = ({
  moves,
  currentPly,
  onSelectPly,
  heightClass = 'h-28',
  showPhaseLabels = true,
}) => {
  if (moves.length === 0) {
    return (
      <div
        className={`${heightClass} w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] flex items-center justify-center text-xs text-[var(--text-muted)]`}
      >
        Запустите анализ, чтобы построить график вероятности победы и фаз партии
      </div>
    );
  }

  const width = 560;
  const height = 112;
  const { openingEndPly, endgameStartPly } = detectGamePhaseBoundaries(moves);

  const points = moves.map((m, idx) => {
    const whiteWin = cpToWhiteWinProb(m.evalAfterCp, m.mateAfter);
    const x = moves.length === 1 ? width / 2 : (idx / (moves.length - 1)) * width;
    const y = height - (whiteWin / 100) * height;
    return { x, y, move: m, whiteWin };
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;

  const currentIdx = currentPly - 1;
  const activePoint = currentIdx >= 0 && currentIdx < points.length ? points[currentIdx] : null;

  const opPoint = points.find((pt) => pt.move.ply >= openingEndPly);
  const endPoint = points.find((pt) => pt.move.ply >= endgameStartPly);

  return (
    <div className="w-full">
      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1">
        <span>График перевеса (Win%)</span>
        <span className="font-mono-num">
          {activePoint
            ? `Ход ${activePoint.move.moveNumber}${activePoint.move.color === 'w' ? '.' : '...'} ${activePoint.move.san} · Белые ${activePoint.whiteWin.toFixed(0)}%`
            : 'Начальная позиция · 50%'}
        </span>
      </div>

      <div
        className={`relative ${heightClass} w-full rounded-md overflow-hidden border border-[var(--border-hairline)] bg-[#161618]`}
      >
        {/* Subtle White / Black side labels */}
        <span className="absolute top-1 left-2 text-[9px] font-medium text-neutral-400/75 pointer-events-none z-10">
          Белые
        </span>
        <span className="absolute bottom-1 left-2 text-[9px] font-medium text-neutral-400/75 pointer-events-none z-10">
          Чёрные
        </span>

        {showPhaseLabels && opPoint && opPoint.x > 40 && opPoint.x < width - 50 && (
          <span
            className="absolute top-1 text-[9px] text-neutral-400/70 pointer-events-none z-10 -translate-x-1/2"
            style={{ left: `${(opPoint.x / width) * 100}%` }}
          >
            Миттельшпиль
          </span>
        )}
        {showPhaseLabels && endPoint && endPoint.x > 80 && endPoint.x < width - 45 && (
          <span
            className="absolute top-1 text-[9px] text-neutral-400/70 pointer-events-none z-10 -translate-x-1/2"
            style={{ left: `${(endPoint.x / width) * 100}%` }}
          >
            Эндшпиль
          </span>
        )}

        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="w-full h-full block">
          {/* 50% midline */}
          <line
            x1="0"
            y1={height / 2}
            x2={width}
            y2={height / 2}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1"
          />

          {/* Phase dividers */}
          {opPoint && (
            <line
              x1={opPoint.x}
              y1={0}
              x2={opPoint.x}
              y2={height}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          )}
          {endPoint && (
            <line
              x1={endPoint.x}
              y1={0}
              x2={endPoint.x}
              y2={height}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          )}

          {/* White advantage area & crisp curve */}
          <path d={areaPath} fill="rgba(236, 236, 238, 0.16)" />
          <path d={linePath} fill="none" stroke="#3B82F6" strokeWidth="1.9" />

          {/* Active cursor */}
          {activePoint && (
            <line
              x1={activePoint.x}
              y1={0}
              x2={activePoint.x}
              y2={height}
              stroke="var(--accent-primary)"
              strokeWidth="2"
            />
          )}

          {/* Chessis-style stems + notable markers */}
          {points.map((pt) => {
            const cls = pt.move.classification;
            const isNotable =
              cls === 'true_brilliant' ||
              cls === 'brilliant' ||
              cls === 'etude_brilliant' ||
              cls === 'tactical_shot' ||
              cls === 'quiet_move' ||
              cls === 'great' ||
              cls === 'blunder' ||
              cls === 'missed_win' ||
              cls === 'missed_opportunity' ||
              cls === 'mistake';
            if (!isNotable && pt.move.ply !== currentPly) return null;
            const meta = MOVE_CLASS_META[cls];
            const pinY = pt.move.color === 'w' ? 12 : height - 12;

            return (
              <g key={pt.move.ply} className="cursor-pointer" onClick={() => onSelectPly(pt.move.ply)}>
                {isNotable && (
                  <line
                    x1={pt.x}
                    y1={pt.y}
                    x2={pt.x}
                    y2={pinY}
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="0.9"
                  />
                )}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={pt.move.ply === currentPly ? 4.4 : 2.8}
                  fill={meta.color}
                  stroke="#0f1115"
                  strokeWidth="1"
                />
                {isNotable && (
                  <g>
                    <circle
                      cx={pt.x}
                      cy={pinY}
                      r={6.5}
                      fill={meta.color}
                      stroke="#0f1115"
                      strokeWidth="1"
                    />
                    <text
                      x={pt.x}
                      y={pinY + 2.6}
                      textAnchor="middle"
                      fontSize="7"
                      fontWeight="800"
                      fill="#0b0d10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {meta.symbol}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Invisible hit columns for smooth click-to-jump */}
          {points.map((pt) => {
            const colWidth = width / Math.max(1, points.length);
            return (
              <rect
                key={`hit-${pt.move.ply}`}
                x={Math.max(0, pt.x - colWidth / 2)}
                y={0}
                width={colWidth}
                height={height}
                fill="transparent"
                className="cursor-pointer"
                onClick={() => onSelectPly(pt.move.ply)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
};
