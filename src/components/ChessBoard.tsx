import React, { useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';
import { BoardTheme, MoveClass, PieceStyle } from '../types/chess';
import { MOVE_CLASS_META } from '../utils/classifications';
import { ChessPieceSvg } from './ChessPieces';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  opacity?: number;
  width?: number;
}

interface ChessBoardProps {
  fen: string;
  orientation?: 'w' | 'b';
  boardTheme: BoardTheme;
  pieceStyle: PieceStyle;
  lastMove?: { from: string; to: string } | null;
  moveClassification?: MoveClass | null;
  arrows?: BoardArrow[];
  interactive?: boolean;
  onMove: (from: string, to: string, promotion?: string) => boolean;
}

const BOARD_PALETTES: Record<
  BoardTheme,
  { light: string; dark: string; lightCoord: string; darkCoord: string; highlight: string }
> = {
  emerald: {
    light: '#EEEED2',
    dark: '#769656',
    lightCoord: '#769656',
    darkCoord: '#EEEED2',
    highlight: 'rgba(246, 246, 105, 0.56)',
  },
  walnut: {
    light: '#F0D9B5',
    dark: '#B58863',
    lightCoord: '#B58863',
    darkCoord: '#F0D9B5',
    highlight: 'rgba(245, 208, 70, 0.48)',
  },
  'tournament-blue': {
    light: '#DEE3E6',
    dark: '#7A97AD',
    lightCoord: '#7A97AD',
    darkCoord: '#DEE3E6',
    highlight: 'rgba(56, 189, 248, 0.42)',
  },
  graphite: {
    light: '#D4D4D8',
    dark: '#52525B',
    lightCoord: '#52525B',
    darkCoord: '#D4D4D8',
    highlight: 'rgba(250, 204, 21, 0.42)',
  },
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function squareToCoords(square: string, orientation: 'w' | 'b'): { x: number; y: number } {
  const fileIdx = FILES.indexOf(square[0]);
  const rankIdx = RANKS.indexOf(square[1]);
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? rankIdx : 7 - rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'w',
  boardTheme,
  pieceStyle,
  lastMove,
  moveClassification,
  arrows = [],
  interactive = true,
  onMove,
}) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null);
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([]);
  const [rightDragStart, setRightDragStart] = useState<string | null>(null);
  const [markedSquares, setMarkedSquares] = useState<Record<string, boolean>>({});
  const [dragFrom, setDragFrom] = useState<string | null>(null);

  const palette = BOARD_PALETTES[boardTheme];

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const boardMatrix = chess.board();
  const inCheck = chess.inCheck();
  const turn = chess.turn();

  const kingInCheckSquare = useMemo(() => {
    if (!inCheck) return null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = boardMatrix[r][c];
        if (p && p.type === 'k' && p.color === turn) {
          return `${FILES[c]}${8 - r}`;
        }
      }
    }
    return null;
  }, [boardMatrix, inCheck, turn]);

  const legalTargets = useMemo(() => {
    if (!selectedSquare) return new Map<string, boolean>();
    const map = new Map<string, boolean>();
    const moves = chess.moves({ square: selectedSquare as Square, verbose: true });
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, selectedSquare]);

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  const attemptMove = (from: string, to: string) => {
    const legal = chess.moves({ square: from as Square, verbose: true });
    const matching = legal.filter((m) => m.from === from && m.to === to);
    if (matching.length === 0) return false;

    const needsPromotion = matching.some((m) => Boolean(m.promotion));
    if (needsPromotion) {
      setPendingPromotion({ from, to, color: chess.turn() });
      return true;
    }

    const ok = onMove(from, to);
    if (ok) {
      setSelectedSquare(null);
      setUserArrows([]);
      setMarkedSquares({});
    }
    return ok;
  };

  const handleSquareClick = (sq: string) => {
    if (!interactive) return;

    if (selectedSquare && selectedSquare !== sq) {
      if (legalTargets.has(sq)) {
        attemptMove(selectedSquare, sq);
        return;
      }
    }

    const piece = chess.get(sq as Square);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(selectedSquare === sq ? null : sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleRightMouseDown = (e: React.MouseEvent, sq: string) => {
    if (e.button !== 2) return;
    e.preventDefault();
    setRightDragStart(sq);
  };

  const handleRightMouseUp = (e: React.MouseEvent, sq: string) => {
    if (e.button !== 2) return;
    e.preventDefault();
    if (!rightDragStart) return;

    if (rightDragStart === sq) {
      setMarkedSquares((prev) => ({ ...prev, [sq]: !prev[sq] }));
    } else {
      setUserArrows((prev) => {
        const exists = prev.some((a) => a.from === rightDragStart && a.to === sq);
        if (exists) {
          return prev.filter((a) => !(a.from === rightDragStart && a.to === sq));
        }
        return [...prev, { from: rightDragStart, to: sq, color: '#F59E0B', opacity: 0.82, width: 18 }];
      });
    }
    setRightDragStart(null);
  };

  const allArrows = [...arrows, ...userArrows];
  const badgeMeta = moveClassification ? MOVE_CLASS_META[moveClassification] : null;

  return (
    <div
      ref={boardRef}
      className="relative w-full aspect-square select-none overflow-hidden rounded-lg border border-[var(--border-strong)] shadow-sm"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, cIdx) => {
            const sq = `${file}${rank}`;
            const fileNum = FILES.indexOf(file);
            const rankNum = parseInt(rank, 10);
            const isLight = (fileNum + rankNum) % 2 === 0;

            const piece = chess.get(sq as Square);
            const isSelected = selectedSquare === sq;
            const isLastFrom = lastMove?.from === sq;
            const isLastTo = lastMove?.to === sq;
            const isLegalTarget = legalTargets.has(sq);
            const isCaptureTarget = legalTargets.get(sq);
            const isKingCheck = kingInCheckSquare === sq;
            const isMarked = Boolean(markedSquares[sq]);

            const showRankLabel = cIdx === 0;
            const showFileLabel = rIdx === 7;

            return (
              <div
                key={sq}
                data-square={sq}
                onClick={() => handleSquareClick(sq)}
                onMouseDown={(e) => handleRightMouseDown(e, sq)}
                onMouseUp={(e) => handleRightMouseUp(e, sq)}
                onDragOver={(e) => {
                  if (interactive) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!interactive || !dragFrom || dragFrom === sq) return;
                  attemptMove(dragFrom, sq);
                  setDragFrom(null);
                }}
                style={{ backgroundColor: isLight ? palette.light : palette.dark }}
                className="relative flex items-center justify-center cursor-pointer"
              >
                {/* Last move or selection highlight */}
                {(isLastFrom || isLastTo || isSelected) && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: palette.highlight }}
                  />
                )}

                {/* Right-click square mark */}
                {isMarked && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.48)' }}
                  />
                )}

                {/* Check highlight */}
                {isKingCheck && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(239,68,68,0.35) 55%, transparent 80%)',
                    }}
                  />
                )}

                {/* Coordinates */}
                {showRankLabel && (
                  <span
                    className="absolute top-0.5 left-1 text-[10px] font-semibold leading-none font-mono-num pointer-events-none"
                    style={{ color: isLight ? palette.lightCoord : palette.darkCoord }}
                  >
                    {rank}
                  </span>
                )}
                {showFileLabel && (
                  <span
                    className="absolute bottom-0.5 right-1 text-[10px] font-semibold leading-none font-mono-num pointer-events-none"
                    style={{ color: isLight ? palette.lightCoord : palette.darkCoord }}
                  >
                    {file}
                  </span>
                )}

                {/* Legal move indicators */}
                {isLegalTarget && !isCaptureTarget && (
                  <div className="w-[28%] h-[28%] rounded-full bg-black/22 pointer-events-none z-10" />
                )}
                {isLegalTarget && isCaptureTarget && (
                  <div className="absolute inset-[6%] rounded-full border-[5px] border-black/25 pointer-events-none z-10" />
                )}

                {/* Piece */}
                {piece && (
                  <div
                    draggable={interactive && piece.color === chess.turn()}
                    onDragStart={(e) => {
                      if (!interactive || piece.color !== chess.turn()) {
                        e.preventDefault();
                        return;
                      }
                      setDragFrom(sq);
                      setSelectedSquare(sq);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => setDragFrom(null)}
                    className="w-[84%] h-[84%] z-20 transition-transform duration-150 hover:scale-[1.03]"
                  >
                    <ChessPieceSvg
                      type={piece.type}
                      color={piece.color}
                      styleVariant={pieceStyle}
                    />
                  </div>
                )}

                {/* Classification badge on destination square */}
                {isLastTo && badgeMeta && (
                  <div
                    title={`${badgeMeta.label}: ${badgeMeta.shortDesc}`}
                    style={{ backgroundColor: badgeMeta.color }}
                    className="absolute -top-0.5 -right-0.5 min-w-[20px] h-[20px] px-1 rounded-full flex items-center justify-center text-[10px] font-extrabold text-neutral-950 shadow-md z-30 border border-black/30 pointer-events-none font-mono-num"
                  >
                    {badgeMeta.symbol}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* SVG Arrow Layer */}
      {allArrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="absolute inset-0 w-full h-full pointer-events-none z-25"
        >
          <defs>
            {allArrows.map((arrow, idx) => (
              <marker
                key={`marker-${idx}`}
                id={`arrowhead-${idx}`}
                markerWidth="4"
                markerHeight="4"
                refX="2.3"
                refY="2"
                orient="auto"
              >
                <path d="M0,0.4 L3.5,2 L0,3.6 Z" fill={arrow.color} />
              </marker>
            ))}
          </defs>
          {allArrows.map((arrow, idx) => {
            const start = squareToCoords(arrow.from, orientation);
            const end = squareToCoords(arrow.to, orientation);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const len = Math.hypot(dx, dy) || 1;
            const shorten = 22;
            const ex = end.x - (dx / len) * shorten;
            const ey = end.y - (dy / len) * shorten;
            const sx = start.x + (dx / len) * 14;
            const sy = start.y + (dy / len) * 14;

            return (
              <line
                key={`arrow-${idx}`}
                x1={sx}
                y1={sy}
                x2={ex}
                y2={ey}
                stroke={arrow.color}
                strokeWidth={arrow.width ?? 18}
                strokeLinecap="round"
                opacity={arrow.opacity ?? 0.8}
                markerEnd={`url(#arrowhead-${idx})`}
              />
            );
          })}
        </svg>
      )}

      {/* Promotion Picker Modal */}
      {pendingPromotion && (
        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-40">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg p-3 flex items-center gap-2 shadow-xl">
            <span className="text-xs font-medium text-[var(--text-secondary)] mr-2">Превращение:</span>
            {(['q', 'r', 'b', 'n'] as const).map((promo) => (
              <button
                key={promo}
                onClick={() => {
                  onMove(pendingPromotion.from, pendingPromotion.to, promo);
                  setPendingPromotion(null);
                  setSelectedSquare(null);
                }}
                className="w-12 h-12 rounded-md bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] p-1.5 transition-colors"
                title={
                  promo === 'q'
                    ? 'Ферзь'
                    : promo === 'r'
                    ? 'Ладья'
                    : promo === 'b'
                    ? 'Слон'
                    : 'Конь'
                }
              >
                <ChessPieceSvg type={promo} color={pendingPromotion.color} styleVariant={pieceStyle} />
              </button>
            ))}
            <button
              onClick={() => setPendingPromotion(null)}
              className="ml-1 px-2 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Отмена
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
