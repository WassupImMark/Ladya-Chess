import { Chess } from 'chess.js';
import { EngineLine, EvaluatedMove, MoveClass, MoveClassMeta } from '../types/chess';

export const MOVE_CLASS_META: Record<MoveClass, MoveClassMeta> = {
  true_brilliant: {
    id: 'true_brilliant',
    label: 'Истинный бриллиант',
    shortDesc: 'Многоходовая скрытая жертва или комбинация без альтернатив',
    symbol: '!!+',
    color: '#00E5FF',
    bgSoft: 'rgba(0, 229, 255, 0.16)',
    order: 1,
  },
  brilliant: {
    id: 'brilliant',
    label: 'Бриллиантовый',
    shortDesc: 'Обоснованная жертва материала с тактической компенсацией',
    symbol: '!!',
    color: '#22D3EE',
    bgSoft: 'rgba(34, 211, 238, 0.15)',
    order: 2,
  },
  etude_brilliant: {
    id: 'etude_brilliant',
    label: 'Этюдный бриллиант',
    shortDesc: 'Жертва или форсированное ускорение мата в уже выигранной позиции (Win% ≥ 88%)',
    symbol: '!!✧',
    color: '#2DD4BF',
    bgSoft: 'rgba(45, 212, 191, 0.16)',
    order: 3,
  },
  tactical_shot: {
    id: 'tactical_shot',
    label: 'Тактический удар',
    shortDesc: 'Вилка, двойное нападение, связка или вскрытый удар без жертвы',
    symbol: '⚡',
    color: '#38BDF8',
    bgSoft: 'rgba(56, 189, 248, 0.15)',
    order: 4,
  },
  quiet_move: {
    id: 'quiet_move',
    label: 'Тихий ход',
    shortDesc: 'Сильный неочевидный ход без шаха и взятия, отсекающий альтернативы',
    symbol: '◈',
    color: '#A78BFA',
    bgSoft: 'rgba(167, 139, 250, 0.15)',
    order: 5,
  },
  great: {
    id: 'great',
    label: 'Сильный',
    shortDesc: 'Единственный или критический ход, сохраняющий позицию или перевес',
    symbol: '!',
    color: '#60A5FA',
    bgSoft: 'rgba(96, 165, 250, 0.16)',
    order: 6,
  },
  best: {
    id: 'best',
    label: 'Лучший',
    shortDesc: 'Первая линия движка',
    symbol: '★',
    color: '#34D399',
    bgSoft: 'rgba(52, 211, 153, 0.15)',
    order: 7,
  },
  theory: {
    id: 'theory',
    label: 'Теория',
    shortDesc: 'Дебютный книжный ход из базы теории',
    symbol: '📖',
    color: '#C084FC',
    bgSoft: 'rgba(192, 132, 252, 0.14)',
    order: 8,
  },
  solid: {
    id: 'solid',
    label: 'Крепкий',
    shortDesc: '2–3-я линия движка с надёжным удержанием оценки',
    symbol: '◆',
    color: '#86EFAC',
    bgSoft: 'rgba(134, 239, 172, 0.13)',
    order: 9,
  },
  good: {
    id: 'good',
    label: 'Хороший',
    shortDesc: 'Практичный ход между крепким и неточностью',
    symbol: '✓',
    color: '#A3E635',
    bgSoft: 'rgba(163, 230, 53, 0.13)',
    order: 10,
  },
  inaccuracy: {
    id: 'inaccuracy',
    label: 'Неточность',
    shortDesc: 'Небольшое ухудшение позиции или уступка инициативы',
    symbol: '?!',
    color: '#FBBF24',
    bgSoft: 'rgba(251, 191, 36, 0.16)',
    order: 11,
  },
  mistake: {
    id: 'mistake',
    label: 'Ошибка',
    shortDesc: 'Заметная потеря преимущества или ухудшение позиции',
    symbol: '?',
    color: '#FB923C',
    bgSoft: 'rgba(251, 146, 60, 0.17)',
    order: 12,
  },
  blunder: {
    id: 'blunder',
    label: 'Зевок',
    shortDesc: 'Грубая ошибка, резко меняющая исход партии',
    symbol: '??',
    color: '#F87171',
    bgSoft: 'rgba(248, 113, 113, 0.18)',
    order: 13,
  },
  missed_opportunity: {
    id: 'missed_opportunity',
    label: 'Упущенная возможность',
    shortDesc: 'Упущен сильный тактический удар или заметное усиление позиции',
    symbol: '◐',
    color: '#FACC15',
    bgSoft: 'rgba(250, 204, 21, 0.16)',
    order: 14,
  },
  missed_win: {
    id: 'missed_win',
    label: 'Упущенная победа',
    shortDesc: 'В выигранной позиции упущен решающий путь к победе',
    symbol: '⊘',
    color: '#EF4444',
    bgSoft: 'rgba(239, 68, 68, 0.18)',
    order: 15,
  },
};

export const ORDERED_MOVE_CLASSES: MoveClass[] = (
  Object.keys(MOVE_CLASS_META) as MoveClass[]
).sort((a, b) => MOVE_CLASS_META[a].order - MOVE_CLASS_META[b].order);

/**
 * Chess.com-style logistic Win% conversion from White's centipawn perspective.
 * Returns 0..100 for White.
 */
export function cpToWhiteWinProb(cp: number, mate: number | null): number {
  if (mate !== null) {
    if (mate > 0) return 100;
    if (mate < 0) return 0;
  }
  const clamped = Math.max(-1500, Math.min(1500, cp));
  const raw = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.max(0, Math.min(100, raw));
}

export function getMoverWinProb(cpWhite: number, mateWhite: number | null, color: 'w' | 'b'): number {
  const whiteProb = cpToWhiteWinProb(cpWhite, mateWhite);
  return color === 'w' ? whiteProb : 100 - whiteProb;
}

/**
 * Converts Expected Points Lost (EPL) per move to Chess.com-like move accuracy 0..100.
 */
export function moveAccuracyFromWinLoss(winProbLoss: number): number {
  const loss = Math.max(0, winProbLoss);
  const acc = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

const PIECE_VALUE: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3.1,
  r: 5,
  q: 9,
  k: 0,
};

export function materialBalance(fen: string, perspective: 'w' | 'b'): number {
  const boardPart = fen.split(' ')[0];
  let score = 0;
  for (const ch of boardPart) {
    const lower = ch.toLowerCase();
    if (PIECE_VALUE[lower] !== undefined) {
      const val = PIECE_VALUE[lower];
      const isWhite = ch === ch.toUpperCase();
      score += (isWhite ? 1 : -1) * val;
    }
  }
  return perspective === 'w' ? score : -score;
}

/**
 * Minimax Static Exchange Evaluation (SEE) on `sq` from `chessPos.turn()`'s viewpoint.
 * Returns how much net material (in pawns) the side to move wins by initiating captures on `sq`.
 */
function seeOnSquare(chessPos: Chess, sq: string, depth = 0): number {
  if (depth >= 8) return 0;
  const captures = chessPos
    .moves({ verbose: true })
    .filter((m) => m.to === sq && Boolean(m.captured));
  if (captures.length === 0) return 0;

  const attackerOrder = (piece: string) =>
    piece === 'k' ? 100 : PIECE_VALUE[piece] ?? 1;
  captures.sort((a, b) => attackerOrder(a.piece) - attackerOrder(b.piece));

  const bestCap = captures[0];
  const capturedVal = PIECE_VALUE[bestCap.captured!] ?? 0;
  const promoBonus = bestCap.promotion ? (PIECE_VALUE[bestCap.promotion] ?? 9) - 1 : 0;

  const nextPos = new Chess(chessPos.fen());
  const played = nextPos.move({
    from: bestCap.from,
    to: bestCap.to,
    promotion: bestCap.promotion,
  });
  if (!played) return 0;

  const replyGain = seeOnSquare(nextPos, sq, depth + 1);
  return Math.max(0, capturedVal + promoBonus - replyGain);
}

/**
 * Computes human position complexity (0..100) from engine Multi-PV spread & tactical tension.
 */
export function computePositionComplexity(fenBefore: string, lines: EngineLine[], color: 'w' | 'b'): number {
  const chess = new Chess(fenBefore);
  const legalCount = chess.moves().length;
  const inCheck = chess.inCheck();

  let spreadScore = 22;
  if (lines.length >= 2) {
    const w1 = getMoverWinProb(lines[0].cp, lines[0].mate, color);
    const w2 = getMoverWinProb(lines[1].cp, lines[1].mate, color);
    const w3 = lines[2] ? getMoverWinProb(lines[2].cp, lines[2].mate, color) : w2;
    const gap12 = Math.max(0, w1 - w2);
    const gap13 = Math.max(0, w1 - w3);
    spreadScore = Math.min(58, 12 + gap12 * 1.4 + gap13 * 0.45);
  }

  const verboseMoves = chess.moves({ verbose: true });
  const capturesCount = verboseMoves.filter((m) => Boolean(m.captured)).length;
  const checksCount = verboseMoves.filter((m) => m.san.includes('+')).length;

  const tacticalDensity = Math.min(32, capturesCount * 3.2 + checksCount * 4.5 + (inCheck ? 10 : 0));
  const branchingBonus = Math.min(10, Math.max(0, legalCount - 14) * 0.42);

  return Math.round(Math.max(8, Math.min(100, spreadScore + tacticalDensity + branchingBonus)));
}

/**
 * Detects whether a move is an obvious free capture of an undefended piece.
 */
function isObviousFreeCapture(fenBefore: string, uci: string, color: 'w' | 'b'): boolean {
  try {
    const chess = new Chess(fenBefore);
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    const moved = chess.move({ from, to, promotion });
    if (!moved || !moved.captured) return false;

    const capturedVal = PIECE_VALUE[moved.captured] ?? 1;
    const movedVal = PIECE_VALUE[moved.piece] ?? 1;
    const enemyColor = color === 'w' ? 'b' : 'w';
    const isDefended = chess.isAttacked(to as Parameters<Chess['isAttacked']>[0], enemyColor);

    if (!isDefended && capturedVal >= 3) {
      return true;
    }
    if (!isDefended && capturedVal >= movedVal) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

type TacticalMotif = 'fork' | 'discovered_check' | 'pin_skewer' | null;

/**
 * Scans post-move board geometry from `to` to detect forks, royal double attacks,
 * pins/skewers, and discovered checks.
 */
function detectTacticalGeometry(
  chessAfter: Chess,
  toSq: string,
  color: 'w' | 'b',
  movedPieceType: string
): { motif: TacticalMotif; motifDesc: string } {
  const board = chessAfter.board();
  const enemyColor = color === 'w' ? 'b' : 'w';
  const movedVal = PIECE_VALUE[movedPieceType] ?? 1;

  const fileIdx = FILES.indexOf(toSq[0]);
  const rankNum = parseInt(toSq[1], 10);
  const startR = 8 - rankNum;
  const startC = fileIdx;
  if (startR < 0 || startR > 7 || startC < 0 || startC > 7) {
    return { motif: null, motifDesc: '' };
  }

  const inBounds = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const directEnemyTargets: Array<{ sq: string; type: string; val: number; defended: boolean }> = [];
  let directHitsEnemyKing = false;
  let hasPinOrSkewer = false;

  const recordTarget = (r: number, c: number) => {
    const cell = board[r][c];
    if (!cell || cell.color !== enemyColor) return;
    const sq = `${FILES[c]}${8 - r}`;
    if (cell.type === 'k') {
      directHitsEnemyKing = true;
      return;
    }
    const defended = chessAfter.isAttacked(sq as Parameters<Chess['isAttacked']>[0], enemyColor);
    directEnemyTargets.push({
      sq,
      type: cell.type,
      val: PIECE_VALUE[cell.type] ?? 1,
      defended,
    });
  };

  if (movedPieceType === 'n') {
    const deltas = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of deltas) {
      const nr = startR + dr;
      const nc = startC + dc;
      if (inBounds(nr, nc)) recordTarget(nr, nc);
    }
  } else if (movedPieceType === 'p') {
    const dr = color === 'w' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = startR + dr;
      const nc = startC + dc;
      if (inBounds(nr, nc)) recordTarget(nr, nc);
    }
  } else if (movedPieceType === 'b' || movedPieceType === 'r' || movedPieceType === 'q') {
    const dirs: Array<[number, number]> = [];
    if (movedPieceType === 'b' || movedPieceType === 'q') {
      dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    }
    if (movedPieceType === 'r' || movedPieceType === 'q') {
      dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    }
    for (const [dr, dc] of dirs) {
      let r = startR + dr;
      let c = startC + dc;
      let firstEnemy: { type: string; val: number } | null = null;
      while (inBounds(r, c)) {
        const cell = board[r][c];
        if (cell) {
          if (!firstEnemy) {
            if (cell.color === enemyColor) {
              recordTarget(r, c);
              if (cell.type !== 'k') {
                firstEnemy = { type: cell.type, val: PIECE_VALUE[cell.type] ?? 1 };
                r += dr;
                c += dc;
                continue;
              }
            }
            break;
          } else {
            // Second piece along the same ray: check pin or skewer
            if (cell.color === enemyColor) {
              const secondVal = cell.type === 'k' ? 100 : PIECE_VALUE[cell.type] ?? 1;
              if (
                (cell.type === 'k' && firstEnemy.val >= 3) ||
                (secondVal >= 9 && firstEnemy.val >= 3) ||
                (firstEnemy.val >= 5 && secondVal >= 5)
              ) {
                hasPinOrSkewer = true;
              }
            }
            break;
          }
        }
        r += dr;
        c += dc;
      }
    }
  }

  const inCheckAfter = chessAfter.inCheck();
  if (inCheckAfter && !directHitsEnemyKing) {
    return { motif: 'discovered_check', motifDesc: 'вскрытый шах с тактической угрозой' };
  }

  // Count genuine targets: undefended pieces, pieces more valuable than mover, or royal-fork partner
  const strongTargets = directEnemyTargets.filter(
    (t) =>
      (!t.defended && t.val >= 1) ||
      t.val > movedVal + 0.3 ||
      (directHitsEnemyKing && t.val >= 3 && movedVal <= 5.1)
  );

  if (directHitsEnemyKing && strongTargets.length >= 1) {
    return { motif: 'fork', motifDesc: 'двойной удар с шахом королю' };
  }
  if (strongTargets.length >= 2) {
    return { motif: 'fork', motifDesc: 'вилка / двойное нападение на фигуры соперника' };
  }
  if (hasPinOrSkewer) {
    return { motif: 'pin_skewer', motifDesc: 'связка или линейный удар (рентген)' };
  }

  return { motif: null, motifDesc: '' };
}

/**
 * Rigorous SEE-verified sacrifice and tactical classification analyzer.
 */
function checkSacrificeAndTacticalMotif(
  fenBefore: string,
  fenAfter: string,
  uci: string,
  color: 'w' | 'b',
  bestLine: EngineLine | undefined,
  afterLine: EngineLine | undefined
): {
  netSacrifice: number;
  destNetSacrifice: number;
  isEqualOrBetterTrade: boolean;
  isCapture: boolean;
  givesCheck: boolean;
  isCastles: boolean;
  isUnderpromotion: boolean;
  forcedDepthPlies: number;
  tacticalMotif: TacticalMotif;
  tacticalMotifDesc: string;
} {
  const chessBefore = new Chess(fenBefore);
  const chessAfter = new Chess(fenAfter);

  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci[4] : undefined;
  const moveObj = chessBefore.moves({ verbose: true }).find(
    (m) => m.from === from && m.to === to && (m.promotion ?? undefined) === promotion
  );

  const movedPieceType = moveObj?.piece ?? 'p';
  const movedPieceVal = PIECE_VALUE[movedPieceType] ?? 1;
  const capturedVal = moveObj?.captured ? PIECE_VALUE[moveObj.captured] ?? 0 : 0;
  const isCapture = Boolean(moveObj?.captured);
  const isCastles = Boolean(moveObj && (moveObj.flags.includes('k') || moveObj.flags.includes('q')));
  const givesCheck = chessAfter.inCheck();
  const isUnderpromotion = Boolean(promotion && promotion !== 'q');

  // SEE material risked on destination square after move (takes defenders into account!)
  const seeLossOnTo = seeOnSquare(chessAfter, to);
  const destNetSacrifice = Math.max(0, seeLossOnTo - capturedVal);

  // Also check if opponent's top reply is simply a mutual desperado capture of equal value
  let isMutualCrossTrade = false;
  const replyUci = afterLine?.pvUci[0];
  if (isCapture && replyUci && replyUci.length >= 4) {
    const rFrom = replyUci.slice(0, 2);
    const rTo = replyUci.slice(2, 4);
    const rPromo = replyUci.length > 4 ? replyUci[4] : undefined;
    const replyMove = chessAfter.moves({ verbose: true }).find(
      (m) => m.from === rFrom && m.to === rTo && (m.promotion ?? undefined) === rPromo
    );
    if (replyMove?.captured) {
      const replyCapVal = PIECE_VALUE[replyMove.captured] ?? 0;
      if (capturedVal >= replyCapVal - 0.35 && capturedVal >= 3) {
        isMutualCrossTrade = true;
      }
    }
  }

  // Detect equal/better piece exchange (including QxP-QxQ-PxQ where SEE on `to` is 0!)
  const isEqualOrBetterTrade =
    isMutualCrossTrade ||
    (isCapture && capturedVal >= movedPieceVal - 0.25 && capturedVal >= 3) ||
    (isCapture && movedPieceType === 'q' && seeLossOnTo <= 1.5 && capturedVal >= 1);

  // Check if another valuable friendly piece (>= 3) was left genuinely hanging via SEE
  let ignoredPieceSeeLoss = 0;
  if (!isEqualOrBetterTrade && (!isCapture || capturedVal < 3)) {
    const boardAfter = chessAfter.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = boardAfter[r][c];
        if (cell && cell.color === color && (PIECE_VALUE[cell.type] ?? 0) >= 3) {
          const sq = `${FILES[c]}${8 - r}`;
          if (sq !== to) {
            const seeIgnored = seeOnSquare(chessAfter, sq);
            if (seeIgnored > ignoredPieceSeeLoss) {
              ignoredPieceSeeLoss = seeIgnored;
            }
          }
        }
      }
    }
  }

  const netSacrifice = isEqualOrBetterTrade
    ? 0
    : Math.max(destNetSacrifice, Math.max(0, ignoredPieceSeeLoss - capturedVal));

  let forcedDepthPlies = 1;
  if (bestLine && bestLine.pvUci.length >= 3) {
    forcedDepthPlies = Math.min(8, bestLine.pvUci.length);
  }

  const { motif: tacticalMotif, motifDesc: tacticalMotifDesc } = detectTacticalGeometry(
    chessAfter,
    to,
    color,
    movedPieceType
  );

  return {
    netSacrifice,
    destNetSacrifice,
    isEqualOrBetterTrade,
    isCapture,
    givesCheck,
    isCastles,
    isUnderpromotion,
    forcedDepthPlies,
    tacticalMotif,
    tacticalMotifDesc,
  };
}

export interface ClassifyMoveInput {
  ply: number;
  color: 'w' | 'b';
  uci: string;
  san: string;
  from?: string;
  to?: string;
  fenBefore: string;
  fenAfter: string;
  linesBefore: EngineLine[];
  linesAfter: EngineLine[];
  isBookMove: boolean;
  complexity: number;
  prevMoveToSquare?: string;
  prevMoveCaptured?: boolean;
}

export function classifyEvaluatedMove(input: ClassifyMoveInput): {
  classification: MoveClass;
  winProbBefore: number;
  winProbAfter: number;
  winProbLoss: number;
  bestWinProb: number;
  evalBeforeCp: number;
  mateBefore: number | null;
  evalAfterCp: number;
  mateAfter: number | null;
  bestMoveUci: string;
  bestMoveSan: string;
  reason?: string;
} {
  const {
    ply,
    color,
    uci,
    fenBefore,
    fenAfter,
    linesBefore,
    linesAfter,
    isBookMove,
    complexity,
    prevMoveToSquare,
    prevMoveCaptured,
  } = input;

  const toSq = input.to || uci.slice(2, 4);
  const isRecapture = Boolean(prevMoveCaptured && prevMoveToSquare && prevMoveToSquare === toSq);

  const pv1 = linesBefore[0];
  const pv2 = linesBefore[1];
  const pv3 = linesBefore[2];

  const evalBeforeCp = pv1 ? pv1.cp : 0;
  const mateBefore = pv1 ? pv1.mate : null;
  const bestWinProb = pv1 ? getMoverWinProb(pv1.cp, pv1.mate, color) : 50;

  const afterLine = linesAfter[0];
  const evalAfterCp = afterLine ? afterLine.cp : evalBeforeCp;
  const mateAfter = afterLine ? afterLine.mate : null;
  const winProbAfter = afterLine ? getMoverWinProb(afterLine.cp, afterLine.mate, color) : bestWinProb;

  const winProbLoss = Math.max(0, bestWinProb - winProbAfter);
  const bestMoveUci = pv1?.pvUci[0] || uci;
  const bestMoveSan = pv1?.pvSan[0] || input.san;

  if (isBookMove) {
    return {
      classification: 'theory',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss: 0,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: 'Совпадает с дебютной теорией из базы партий.',
    };
  }

  const pv1Match = bestMoveUci === uci;
  const pv2Match = pv2?.pvUci[0] === uci;
  const pv3Match = pv3?.pvUci[0] === uci;

  const pv2WinProb = pv2 ? getMoverWinProb(pv2.cp, pv2.mate, color) : bestWinProb - 3;
  const gapToSecond = Math.max(0, bestWinProb - pv2WinProb);

  // Missed Win (Chessis style)
  if (bestWinProb >= 84 && winProbAfter <= 62 && winProbLoss >= 20) {
    return {
      classification: 'missed_win',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: `Позиция была выигранной (${bestWinProb.toFixed(0)}% шансов), но после хода перевес исчез (осталось ${winProbAfter.toFixed(0)}%).`,
    };
  }

  // Missed Opportunity (Chess.com style)
  if (
    !pv1Match &&
    gapToSecond >= 14 &&
    winProbLoss >= 11 &&
    winProbLoss < 24 &&
    winProbAfter >= 44
  ) {
    return {
      classification: 'missed_opportunity',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: `Упущен сильный ресурс ${bestMoveSan}, который давал существенный скачок в оценке (+${gapToSecond.toFixed(0)}% Win).`,
    };
  }

  const obviousFreeCapture = isObviousFreeCapture(fenBefore, uci, color);
  const {
    netSacrifice,
    destNetSacrifice,
    isEqualOrBetterTrade,
    isCapture,
    givesCheck,
    isCastles,
    isUnderpromotion,
    forcedDepthPlies,
    tacticalMotif,
    tacticalMotifDesc,
  } = checkSacrificeAndTacticalMotif(fenBefore, fenAfter, uci, color, pv1, afterLine);

  const isTrueSacrifice = netSacrifice >= 1.8;

  const moverMate1 = mateBefore !== null ? (color === 'w' ? mateBefore : -mateBefore) : null;
  const pv2MateRaw = pv2 ? pv2.mate : null;
  const moverMate2 = pv2MateRaw !== null ? (color === 'w' ? pv2MateRaw : -pv2MateRaw) : null;
  const rawCpBeforeMover = color === 'w' ? evalBeforeCp : -evalBeforeCp;
  const pv2MoverCp = pv2 ? (color === 'w' ? pv2.cp : -pv2.cp) : rawCpBeforeMover - 100;
  const matLeadBefore = materialBalance(fenBefore, color);

  const hasSacrificialMateSeparation =
    moverMate1 !== null &&
    moverMate1 >= 2 &&
    isTrueSacrifice &&
    matLeadBefore < 8 &&
    (((moverMate2 === null || moverMate2 <= 0) && pv2MoverCp < 900) ||
      (moverMate2 !== null && moverMate2 >= moverMate1 + 2));

  const mateSepReason = hasSacrificialMateSeparation
    ? moverMate2 !== null && moverMate2 > 0
      ? `2-я линия ведёт лишь к более долгому мату (в ${moverMate2} ход.)`
      : `2-я линия даёт лишь перевес (${(pv2MoverCp / 100).toFixed(1)}) без форсированного мата`
    : `2-я линия хуже на ${gapToSecond.toFixed(0)}% Win`;

  // 1. True Brilliant (!!+): ONLY real multi-ply sacrifices or sound underpromotions with massive gap/mate separation & complexity (Win% < 88%)
  if (
    ply >= 8 &&
    (pv1Match || winProbLoss <= 1.0) &&
    bestWinProb < 88 &&
    winProbAfter >= 48 &&
    !obviousFreeCapture &&
    !isRecapture &&
    !isEqualOrBetterTrade &&
    (netSacrifice >= 1.9 || isUnderpromotion) &&
    forcedDepthPlies >= 4 &&
    ((gapToSecond >= 18 && complexity >= 50) ||
      (hasSacrificialMateSeparation &&
        moverMate1 !== null &&
        (moverMate1 >= 4 || netSacrifice >= 4.0) &&
        complexity >= 34))
  ) {
    const motifText = isUnderpromotion
      ? 'редкое слабое превращение пешки'
      : `чистая жертва ~${netSacrifice.toFixed(1)} пеш.${
          hasSacrificialMateSeparation && moverMate1 ? ` с матом в ${moverMate1}` : ''
        }`;
    return {
      classification: 'true_brilliant',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: `Глубокая комбинация (≥ ${forcedDepthPlies} полуходов, сложность ${complexity}/100): ${motifText}; ${mateSepReason}.`,
    };
  }

  // 2. Classic Brilliant (!!): genuine SEE-verified material sacrifice that keeps/wins advantage or forces mate (Win% < 88%)
  if (
    ply >= 6 &&
    (pv1Match || winProbLoss <= 1.8) &&
    bestWinProb < 88 &&
    winProbAfter >= 47 &&
    !obviousFreeCapture &&
    !isRecapture &&
    !isEqualOrBetterTrade &&
    isTrueSacrifice &&
    (hasSacrificialMateSeparation || gapToSecond >= 5.5 || (complexity >= 35 && gapToSecond >= 2.0))
  ) {
    return {
      classification: 'brilliant',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: hasSacrificialMateSeparation
        ? `Жертва (~${netSacrifice.toFixed(1)} пеш.) с форсированным матом в ${moverMate1}: ${mateSepReason}.`
        : `Обоснованная жертва (~${netSacrifice.toFixed(1)} пеш.) с тактической компенсацией (отрыв ${gapToSecond.toFixed(1)}% Win, сложность ${complexity}/100).`,
    };
  }

  // 3. Etude Brilliant (!!✧): genuine sacrifice or mate acceleration in an already winning position (Win% >= 88%)
  const moverMateAfter =
    mateAfter !== null ? (color === 'w' ? mateAfter : -mateAfter) : null;
  const rawCpAfterMover = color === 'w' ? evalAfterCp : -evalAfterCp;
  let matesNow = false;
  let seeRiskOnTarget = 0;
  try {
    const chessAfterEval = new Chess(fenAfter);
    matesNow = chessAfterEval.isCheckmate();
    seeRiskOnTarget = seeOnSquare(chessAfterEval, toSq);
  } catch {
    matesNow = false;
    seeRiskOnTarget = 0;
  }

  const matePreserved =
    moverMate1 === null ||
    moverMate1 <= 0 ||
    matesNow ||
    (moverMateAfter !== null && moverMateAfter > 0 && moverMateAfter <= moverMate1);
  const cpPreserved =
    matesNow ||
    (moverMateAfter !== null && moverMateAfter > 0) ||
    rawCpAfterMover >= rawCpBeforeMover - 45;

  const isQueenPromo = uci.length > 4 && uci[4] === 'q';
  const effectiveSacSize = Math.max(
    destNetSacrifice,
    givesCheck || (moverMate1 !== null && moverMate1 > 0) ? seeRiskOnTarget : 0
  );

  // Case 1: Real sacrifice leading to forced checkmate (e.g. smothered mate Queen sacrifice Qg1+!)
  const hasForcedMateSacrifice =
    moverMate1 !== null &&
    moverMate1 > 0 &&
    moverMate1 <= 6 &&
    matePreserved &&
    (effectiveSacSize >= 2.0 || (givesCheck && isTrueSacrifice));

  // Case 2: Deep quiet study move that weaves an inescapable mating net where 2nd line doesn't or is far slower
  const isQuietStudyMove = !givesCheck && !isCapture && !isCastles && !isQueenPromo;
  const hasQuietMateNet =
    moverMate1 !== null &&
    moverMate1 > 0 &&
    moverMate1 <= 5 &&
    matePreserved &&
    isQuietStudyMove &&
    (moverMate2 === null || moverMate2 <= 0 || moverMate2 >= moverMate1 + 3) &&
    gapToSecond >= 10;

  // Case 3: Genuine piece sacrifice directly on destination square in a close/sharp material position (not when already +7 ahead!)
  const hasSharpWinningSacrifice =
    (moverMate1 === null || moverMate1 <= 0) &&
    matLeadBefore <= 2.5 &&
    destNetSacrifice >= 2.5 &&
    gapToSecond >= 8.0 &&
    complexity >= 36;

  const isEtudeMove =
    isUnderpromotion || hasForcedMateSacrifice || hasQuietMateNet || hasSharpWinningSacrifice;

  if (
    ply >= 6 &&
    bestWinProb >= 88 &&
    (pv1Match || winProbLoss <= 1.2) &&
    winProbAfter >= 84 &&
    matePreserved &&
    cpPreserved &&
    !obviousFreeCapture &&
    !isRecapture &&
    !isEqualOrBetterTrade &&
    isEtudeMove
  ) {
    const mateCompareDesc =
      moverMate1 !== null && moverMate1 > 0
        ? moverMate2 !== null && moverMate2 > 0
          ? ` (2-я линия — более долгий мат в ${moverMate2} ход.)`
          : ' (2-я линия не даёт форсированного мата)'
        : '';
    const etudeReason = isUnderpromotion
      ? `Этюдное слабое превращение в выигранной позиции${mateCompareDesc}.`
      : hasForcedMateSacrifice
        ? `Этюдная жертва (~${effectiveSacSize.toFixed(1)} пеш.) с форсированным матом в ${moverMate1} ход.${mateCompareDesc}.`
        : hasQuietMateNet
          ? `Этюдное тихое плетение матовой сети (мат в ${moverMate1} ход.)${mateCompareDesc}.`
          : `Этюдная жертва (~${destNetSacrifice.toFixed(1)} пеш.) для форсированной победы (сложность ${complexity}/100).`;

    return {
      classification: 'etude_brilliant',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: etudeReason,
    };
  }

  // 3. Tactical Shot (⚡): forks, royal double attacks, discovered checks, pins/skewers WITHOUT material sacrifice
  if (
    ply >= 6 &&
    (pv1Match || winProbLoss <= 1.5) &&
    bestWinProb < 96 &&
    winProbAfter >= 45 &&
    !obviousFreeCapture &&
    !isRecapture &&
    !isEqualOrBetterTrade &&
    tacticalMotif !== null &&
    (gapToSecond >= 4.0 || (tacticalMotif === 'fork' && complexity >= 28))
  ) {
    return {
      classification: 'tactical_shot',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: `Тактический приём: ${tacticalMotifDesc} (отрыв от альтернатив ${gapToSecond.toFixed(1)}% Win).`,
    };
  }

  // 4. Quiet Move (◈): non-check, non-capture strong positional/prophylactic move outperforming alternatives
  if (
    ply >= 8 &&
    (pv1Match || winProbLoss <= 1.2) &&
    !isCapture &&
    !givesCheck &&
    !isCastles &&
    bestWinProb < 93 &&
    winProbAfter >= 46 &&
    gapToSecond >= 7.5
  ) {
    return {
      classification: 'quiet_move',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: `Сильный тихий ход без шаха и взятия — 2-я линия уступает на ${gapToSecond.toFixed(0)}% Win.`,
    };
  }

  // 5. Great / Strong (!): forcing only-move / sharp capture / check separating sharply from 2nd line
  if (
    ply >= 6 &&
    (pv1Match || winProbLoss <= 1.2) &&
    !isRecapture &&
    !obviousFreeCapture &&
    !isEqualOrBetterTrade &&
    gapToSecond >= 10.5
  ) {
    return {
      classification: 'great',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: `Единственный точный ресурс, сохраняющий оценку (2-я линия хуже на ${gapToSecond.toFixed(0)}% Win).`,
    };
  }

  // 6. Best (★): 1st engine line or <= 1.6% loss (including routine recaptures and sound trades)
  if (pv1Match || winProbLoss <= 1.6) {
    return {
      classification: 'best',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
    };
  }

  // 7. Solid (◆): 2nd or 3rd engine line with reliable retention (<= 4.2% loss)
  if ((pv2Match || pv3Match) && winProbLoss <= 4.2) {
    return {
      classification: 'solid',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
      reason: pv2Match ? '2-я линия движка с надёжным сохранением позиции.' : '3-я линия движка с надёжным сохранением позиции.',
    };
  }

  // 8. Good (✓)
  if (winProbLoss <= 6.5) {
    return {
      classification: 'good',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
    };
  }

  // 9. Inaccuracy (?!)
  if (winProbLoss <= 12.5) {
    return {
      classification: 'inaccuracy',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
    };
  }

  // 10. Mistake (?)
  if (winProbLoss <= 23) {
    return {
      classification: 'mistake',
      winProbBefore: bestWinProb,
      winProbAfter,
      winProbLoss,
      bestWinProb,
      evalBeforeCp,
      mateBefore,
      evalAfterCp,
      mateAfter,
      bestMoveUci,
      bestMoveSan,
    };
  }

  // 11. Blunder (??)
  return {
    classification: 'blunder',
    winProbBefore: bestWinProb,
    winProbAfter,
    winProbLoss,
    bestWinProb,
    evalBeforeCp,
    mateBefore,
    evalAfterCp,
    mateAfter,
    bestMoveUci,
    bestMoveSan,
  };
}

function countNonKingBoardMaterial(fen: string): number {
  const weights: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const board = fen.split(' ')[0];
  let sum = 0;
  for (const ch of board) {
    const w = weights[ch.toLowerCase()];
    if (w) sum += w;
  }
  return sum;
}

/**
 * Computes consistent Opening / Middlegame / Endgame boundary plies shared by EvalChart,
 * Chessis report bars, and StyleEngine.
 */
export function detectGamePhaseBoundaries(moves: EvaluatedMove[]): {
  openingEndPly: number;
  endgameStartPly: number;
} {
  if (moves.length === 0) {
    return { openingEndPly: 0, endgameStartPly: 9999 };
  }

  const openingEndPly = Math.min(20, Math.max(8, Math.round(moves.length * 0.22)));
  let endgameStartPly = moves[moves.length - 1].ply + 1;

  for (const m of moves) {
    if (m.ply > openingEndPly && countNonKingBoardMaterial(m.fenBefore) <= 26) {
      endgameStartPly = m.ply;
      break;
    }
  }

  return { openingEndPly, endgameStartPly };
}

/**
 * Expected average move accuracy (0..100) for a given human Elo rating.
 */
export function expectedAccuracyForElo(elo: number): number {
  const clamped = Math.max(400, Math.min(2850, elo));
  if (clamped <= 700) {
    return 52 + ((clamped - 400) / 300) * 11; // 52..63
  }
  if (clamped <= 1100) {
    return 63 + ((clamped - 700) / 400) * 11; // 63..74
  }
  if (clamped <= 1600) {
    return 74 + ((clamped - 1100) / 500) * 9.5; // 74..83.5
  }
  if (clamped <= 2100) {
    return 83.5 + ((clamped - 1600) / 500) * 6.5; // 83.5..90
  }
  if (clamped <= 2500) {
    return 90 + ((clamped - 2100) / 400) * 4.5; // 90..94.5
  }
  return 94.5 + ((clamped - 2500) / 350) * 3.2; // 94.5..97.7
}

/**
 * Inverse mapping: calibrated accuracy -> baseline human Elo before tactical/blunder adjustments.
 */
export function baselineEloFromAccuracy(calibratedAccuracy: number): number {
  const acc = Math.max(35, Math.min(99, calibratedAccuracy));
  if (acc <= 52) {
    return 400;
  }
  if (acc <= 63) {
    return 400 + ((acc - 52) / 11) * 300;
  }
  if (acc <= 74) {
    return 700 + ((acc - 63) / 11) * 400;
  }
  if (acc <= 83.5) {
    return 1100 + ((acc - 74) / 9.5) * 500;
  }
  if (acc <= 90) {
    return 1600 + ((acc - 83.5) / 6.5) * 500;
  }
  if (acc <= 94.5) {
    return 2100 + ((acc - 90) / 4.5) * 400;
  }
  return 2500 + ((acc - 94.5) / 3.2) * 350;
}

/**
 * Estimates "Базовая сила" Elo (400..2850): answers "what minimum level could have
 * handled these positions just as well", WITHOUT any PGN Elo anchor.
 * Rewards accurate moves in complex positions, softens penalties for misses in extreme
 * complexity, and factors moment-to-moment opponent resistance.
 */
export function estimatePerformanceElo(
  moves: EvaluatedMove[],
  color: 'w' | 'b',
  calibratedAccuracy: number,
  _pgnElo?: number
): number {
  const playerMoves = moves.filter((m) => m.color === color);
  if (playerMoves.length === 0) return 1200;

  const moveByPly = new Map<number, EvaluatedMove>();
  for (const mv of moves) moveByPly.set(mv.ply, mv);

  const baseElo = baselineEloFromAccuracy(calibratedAccuracy);

  let weightedBlunderUnits = 0;
  let weightedMissedWinUnits = 0;
  let weightedMistakeUnits = 0;
  let rawGrossCount = 0;
  let rawMistakes = 0;
  let complexAccurateScore = 0;
  let momentResistanceScore = 0;
  let momentGiftDiscount = 0;

  const brilliants = playerMoves.filter(
    (m) => m.classification === 'brilliant' || m.classification === 'true_brilliant'
  ).length;
  const etudes = playerMoves.filter((m) => m.classification === 'etude_brilliant').length;
  const greats = playerMoves.filter(
    (m) =>
      m.classification === 'great' ||
      m.classification === 'quiet_move' ||
      m.classification === 'tactical_shot'
  ).length;

  let missedShortMates = 0;
  for (const m of playerMoves) {
    // Error asymmetry: misses in tangled/tricky positions take away less minimum Elo
    // than blunders in calm simple positions.
    const complexityShield = Math.max(0.35, Math.min(1.1, 1 - (m.complexity - 36) / 88));

    if (m.classification === 'blunder') {
      rawGrossCount++;
      weightedBlunderUnits += complexityShield;
    } else if (m.classification === 'missed_win') {
      rawGrossCount++;
      weightedMissedWinUnits += complexityShield;
    } else if (m.classification === 'mistake') {
      rawMistakes++;
      weightedMistakeUnits += complexityShield;
    }

    // Difficulty boost: good/accurate moves in hard positions raise minimum required Elo
    if (m.winProbLoss <= 3.5 && m.complexity >= 46) {
      const diffExcess = (m.complexity - 46) / 54; // 0..1
      const classMult =
        m.classification === 'true_brilliant' || m.classification === 'brilliant'
          ? 1.65
          : m.classification === 'etude_brilliant'
            ? 1.5
            : m.classification === 'great' ||
                m.classification === 'quiet_move' ||
                m.classification === 'tactical_shot'
              ? 1.3
              : 1.0;
      complexAccurateScore += diffExcess * classMult;
    }

    // Moment-by-moment opponent pressure/strength around this ply
    const prevOpp = moveByPly.get(m.ply - 1);
    const nextOpp = moveByPly.get(m.ply + 1);
    const prevOppAcc = prevOpp ? moveAccuracyFromWinLoss(prevOpp.winProbLoss) : null;
    const nextOppAcc = nextOpp ? moveAccuracyFromWinLoss(nextOpp.winProbLoss) : null;

    const contested = m.winProbBefore >= 20 && m.winProbBefore <= 80;
    if (contested && m.winProbLoss <= 4) {
      const oppStrongBefore = prevOppAcc !== null && prevOppAcc >= 88 && m.complexity >= 38;
      const oppStrongAfter = nextOppAcc !== null && nextOppAcc >= 88 && m.complexity >= 38;
      if (oppStrongBefore || oppStrongAfter) {
        const sharpness = 0.6 + (m.complexity / 100) * 0.8;
        momentResistanceScore += (oppStrongBefore && oppStrongAfter ? 1.25 : 0.75) * sharpness;
      }
    }

    if (
      prevOpp &&
      prevOpp.winProbLoss >= 18 &&
      prevOpp.complexity < 40 &&
      m.winProbLoss <= 3 &&
      m.complexity < 42
    ) {
      momentGiftDiscount += 0.5;
    }

    if (m.mateBefore !== null) {
      const moverMateBefore = color === 'w' ? m.mateBefore : -m.mateBefore;
      const moverMateAfter =
        m.mateAfter !== null ? (color === 'w' ? m.mateAfter : -m.mateAfter) : null;
      if (
        moverMateBefore > 0 &&
        moverMateBefore <= 3 &&
        (moverMateAfter === null || moverMateAfter <= 0)
      ) {
        missedShortMates += m.complexity >= 65 ? 0.65 : 1;
      }
    }
  }

  const moveCount = Math.max(1, playerMoves.length);
  const errorRate =
    (weightedBlunderUnits + weightedMissedWinUnits + weightedMistakeUnits * 0.42) / moveCount;
  const cleanFactor = Math.max(0.28, 1 - errorRate * 4.2);

  const avgComplexity =
    playerMoves.reduce((sum, m) => sum + m.complexity, 0) / moveCount;

  const complexityBoost =
    ((avgComplexity - 42) * 3.0 + Math.min(180, (complexAccurateScore / moveCount) * 420)) *
    cleanFactor;

  const momentOpponentAdj =
    Math.min(145, (momentResistanceScore / moveCount) * 310) * cleanFactor -
    Math.min(75, (momentGiftDiscount / moveCount) * 140);

  const tacticalAdj =
    (brilliants * 46 + etudes * 36 + greats * 16) * cleanFactor -
    weightedBlunderUnits * 112 -
    weightedMissedWinUnits * 92 -
    weightedMistakeUnits * 26 -
    missedShortMates * 78;

  let rawElo = baseElo + complexityBoost + momentOpponentAdj + tacticalAdj;

  // Soft floor/ceiling when multiple calm-position gross errors occurred
  const effectiveGross = weightedBlunderUnits + weightedMissedWinUnits;
  if (effectiveGross >= 2) {
    const complexRelief = rawGrossCount > effectiveGross ? (rawGrossCount - effectiveGross) * 90 : 0;
    rawElo = Math.min(
      rawElo,
      1420 + complexRelief - Math.min(460, (effectiveGross - 2) * 145)
    );
  } else if (effectiveGross >= 0.85 && rawMistakes >= 2) {
    rawElo = Math.min(rawElo, 1660);
  }

  const clamped = Math.max(400, Math.min(2850, rawElo));
  return Math.round(clamped / 10) * 10;
}

/**
 * Estimates "Общая сила" Elo (400..2850): answers "what rating level could not have played
 * stronger in this game", strictly from move precision, peak complexity navigated,
 * tactical finds, and own errors — WITHOUT PGN Elo anchor.
 */
export function estimateLiteralPerformanceElo(
  moves: EvaluatedMove[],
  color: 'w' | 'b',
  purePrecisionAccuracy: number
): number {
  const playerMoves = moves.filter((m) => m.color === color);
  if (playerMoves.length === 0) return 1200;

  const baseElo = baselineEloFromAccuracy(purePrecisionAccuracy);

  const sortedComplexities = playerMoves.map((m) => m.complexity).sort((a, b) => a - b);
  const avgComplexity =
    sortedComplexities.reduce((sum, c) => sum + c, 0) / sortedComplexities.length;
  const topQuartileComp =
    sortedComplexities[Math.min(sortedComplexities.length - 1, Math.floor(sortedComplexities.length * 0.75))];

  const blunders = playerMoves.filter((m) => m.classification === 'blunder').length;
  const missedWins = playerMoves.filter((m) => m.classification === 'missed_win').length;
  const mistakes = playerMoves.filter((m) => m.classification === 'mistake').length;
  const brilliants = playerMoves.filter(
    (m) => m.classification === 'brilliant' || m.classification === 'true_brilliant'
  ).length;
  const etudes = playerMoves.filter((m) => m.classification === 'etude_brilliant').length;
  const tacticalShots = playerMoves.filter(
    (m) =>
      m.classification === 'tactical_shot' ||
      m.classification === 'quiet_move' ||
      m.classification === 'great'
  ).length;

  let missedShortMates = 0;
  for (const m of playerMoves) {
    if (m.mateBefore !== null) {
      const moverMateBefore = color === 'w' ? m.mateBefore : -m.mateBefore;
      const moverMateAfter = m.mateAfter !== null ? (color === 'w' ? m.mateAfter : -m.mateAfter) : null;
      if (moverMateBefore > 0 && moverMateBefore <= 3 && (moverMateAfter === null || moverMateAfter <= 0)) {
        missedShortMates++;
      }
    }
  }

  const errorRate = (blunders + missedWins + mistakes * 0.45) / Math.max(1, playerMoves.length);
  const cleanFactor = Math.max(0.28, 1 - errorRate * 4.0);

  const complexityBonus =
    ((avgComplexity - 38) * 3.4 + Math.max(0, topQuartileComp - 52) * 1.9) * cleanFactor;
  const tacticalAdj =
    (brilliants * 60 + etudes * 48 + tacticalShots * 20) * cleanFactor -
    blunders * 112 -
    missedWins * 90 -
    mistakes * 26 -
    missedShortMates * 82;

  let literalElo = baseElo + complexityBonus + tacticalAdj;

  // Keep realistic guardrails when player actually commits gross errors
  if (blunders + missedWins >= 2) {
    literalElo = Math.min(literalElo, 1480 - Math.min(440, (blunders + missedWins - 2) * 135));
  } else if (blunders + missedWins === 1 && mistakes >= 2) {
    literalElo = Math.min(literalElo, 1740);
  }

  const clamped = Math.max(400, Math.min(2850, literalElo));
  return Math.round(clamped / 10) * 10;
}

/**
 * Computes raw accuracy, pure precision accuracy (for Общая сила), and complexity/moment-calibrated
 * accuracy (for Базовая сила) WITHOUT using PGN ratings.
 */
export function computeCalibratedAccuracies(
  moves: EvaluatedMove[],
  color: 'w' | 'b',
  _pgnOpponentElo?: number
): {
  rawAccuracy: number;
  calibratedAccuracy: number;
  purePrecisionAccuracy: number;
  opponentAccuracyAvg: number;
} {
  const playerMoves = moves.filter((m) => m.color === color);
  const opponentMoves = moves.filter((m) => m.color !== color);

  if (playerMoves.length === 0) {
    return {
      rawAccuracy: 0,
      calibratedAccuracy: 0,
      purePrecisionAccuracy: 0,
      opponentAccuracyAvg: 0,
    };
  }

  const moveByPly = new Map<number, EvaluatedMove>();
  for (const mv of moves) moveByPly.set(mv.ply, mv);

  const rawList = playerMoves.map((m) => moveAccuracyFromWinLoss(m.winProbLoss));
  const rawAccuracy = rawList.reduce((a, b) => a + b, 0) / rawList.length;

  // Compute opponent accuracy emphasizing contested / non-trivial moments rather than only raw average
  let oppWeightedSum = 0;
  let oppWeightSum = 0;
  for (const om of opponentMoves) {
    const oAcc = moveAccuracyFromWinLoss(om.winProbLoss);
    const decided = om.winProbBefore >= 92 || om.winProbBefore <= 8;
    const w = decided ? 0.35 : 0.7 + (om.complexity / 100) * 0.7;
    oppWeightedSum += oAcc * w;
    oppWeightSum += w;
  }
  const opponentAccuracyAvg =
    oppWeightSum > 0 ? oppWeightedSum / oppWeightSum : 80;

  let weightedSum = 0;
  let weightTotal = 0;
  let pureWeightedSum = 0;
  let pureWeightTotal = 0;

  for (let i = 0; i < playerMoves.length; i++) {
    const m = playerMoves[i];
    const baseAcc = moveAccuracyFromWinLoss(m.winProbLoss);

    const prevAll = moveByPly.get(m.ply - 1);
    const nextAll = moveByPly.get(m.ply + 1);
    const isObviousRecapture = Boolean(
      prevAll && prevAll.to === m.to && prevAll.san.includes('x') && m.san.includes('x')
    );

    const alreadyDecided = m.winProbBefore >= 90 || m.winProbBefore <= 10;
    const isHeavyBlunder = m.classification === 'blunder' || m.classification === 'missed_win';
    const isError =
      isHeavyBlunder || m.classification === 'mistake' || m.classification === 'inaccuracy';
    const isBrilliantClass =
      m.classification === 'true_brilliant' ||
      m.classification === 'brilliant' ||
      m.classification === 'etude_brilliant';

    // Complexity-asymmetric effective move score for Базовая сила:
    // strong moves in difficult positions earn a boost; errors in extreme complexity lose slightly less weight.
    let effectiveAcc = baseAcc;
    if (!isError && m.winProbLoss <= 3.5 && m.complexity >= 46 && !alreadyDecided) {
      effectiveAcc = Math.min(100, effectiveAcc + Math.min(4.5, (m.complexity - 46) * 0.09));
    }
    if (prevAll && !alreadyDecided) {
      const prevOppAcc = moveAccuracyFromWinLoss(prevAll.winProbLoss);
      const nextOppAcc = nextAll ? moveAccuracyFromWinLoss(nextAll.winProbLoss) : 80;
      if (prevOppAcc >= 89 && nextOppAcc >= 85 && m.complexity >= 42 && m.winProbLoss <= 3.5) {
        effectiveAcc = Math.min(100, effectiveAcc + 2.0);
      }
    }

    let weight = 0.65 + (m.complexity / 100) * 0.95;
    let pureWeight = 0.7 + (m.complexity / 100) * 0.8;

    if (alreadyDecided && !isHeavyBlunder) {
      weight *= isBrilliantClass ? 0.65 : 0.22;
      pureWeight *= isBrilliantClass ? 1.15 : 0.45;
    } else if (isObviousRecapture && !isHeavyBlunder) {
      weight *= 0.45;
      pureWeight *= 0.65;
    }
    if (m.classification === 'theory') {
      weight *= 0.5;
      pureWeight *= 0.65;
    }
    if (isBrilliantClass) {
      weight = Math.max(weight, 1.3);
      pureWeight = Math.max(pureWeight, 1.3);
    }
    if (isError) {
      // Errors in calm positions hurt minimum Elo more than errors in chaotic 75+ complexity positions
      const complexityShield = Math.max(0.45, Math.min(1.2, 1.05 - (m.complexity - 36) / 90));
      if (isHeavyBlunder) {
        weight = Math.max(0.75, 1.45 * complexityShield);
        pureWeight = Math.max(pureWeight, 1.35);
      } else {
        weight *= complexityShield;
      }
    }

    weightedSum += effectiveAcc * weight;
    weightTotal += weight;
    pureWeightedSum += baseAcc * pureWeight;
    pureWeightTotal += pureWeight;
  }

  let calibrated = weightTotal > 0 ? weightedSum / weightTotal : rawAccuracy;
  const pureWeighted = pureWeightTotal > 0 ? pureWeightedSum / pureWeightTotal : rawAccuracy;
  const purePrecisionAccuracy = Number(
    Math.max(0, Math.min(100, rawAccuracy * 0.35 + pureWeighted * 0.65)).toFixed(1)
  );

  // Board-observed opponent blunder rate only (no PGN Elo deduction)
  const calmOppBlunders = opponentMoves.filter(
    (m) =>
      (m.classification === 'blunder' || m.classification === 'missed_win') &&
      m.complexity < 52
  ).length;

  if (opponentAccuracyAvg < 76 || calmOppBlunders >= 2) {
    const weaknessGap = Math.max(0, 76 - opponentAccuracyAvg);
    const blunderFactor = Math.min(9.5, calmOppBlunders * 1.45 + weaknessGap * 0.25);
    if (calibrated > 68) {
      calibrated = calibrated - blunderFactor * Math.min(1, (calibrated - 65) / 22);
    }
  }

  return {
    rawAccuracy: Number(rawAccuracy.toFixed(1)),
    calibratedAccuracy: Number(Math.max(0, Math.min(100, calibrated)).toFixed(1)),
    purePrecisionAccuracy,
    opponentAccuracyAvg: Number(opponentAccuracyAvg.toFixed(1)),
  };
}

/**
 * Ensures a single multi-move forced-mate combination does not award multiple
 * consecutive `etude_brilliant` badges for setup + continuation steps of the same tactic.
 * Keeps the strongest climax (preferring real sacrifices, then the decisive final step).
 */
export function deduplicateEtudeSequences(moves: EvaluatedMove[]): EvaluatedMove[] {
  if (moves.length === 0) return moves;
  const result = moves.map((m) => ({ ...m }));

  for (const side of ['w', 'b'] as const) {
    const sideIndices: number[] = [];
    for (let i = 0; i < result.length; i++) {
      if (result[i].color === side) sideIndices.push(i);
    }

    let run: number[] = [];
    const flushRun = () => {
      if (run.length <= 1) {
        run = [];
        return;
      }
      let bestIdx = run[run.length - 1];
      let bestScore = -1;
      for (const idx of run) {
        const m = result[idx];
        const r = m.reason || '';
        const isSac = r.includes('жертв') || r.includes('превращение');
        const score = (isSac ? 1000 : 0) + idx; // prefer sacrifice, tiebreak toward climax
        if (score > bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      }
      for (const idx of run) {
        if (idx !== bestIdx) {
          result[idx] = {
            ...result[idx],
            classification: 'best',
            reason: undefined,
          };
        }
      }
      run = [];
    };

    for (let k = 0; k < sideIndices.length; k++) {
      const idx = sideIndices[k];
      const m = result[idx];
      if (m.classification !== 'etude_brilliant') {
        flushRun();
        continue;
      }
      if (run.length === 0) {
        run.push(idx);
      } else {
        const prevIdx = run[run.length - 1];
        const prevMove = result[prevIdx];
        const prevMoverMate =
          prevMove.mateBefore !== null
            ? side === 'w'
              ? prevMove.mateBefore
              : -prevMove.mateBefore
            : null;
        const currMoverMate =
          m.mateBefore !== null ? (side === 'w' ? m.mateBefore : -m.mateBefore) : null;
        const isAdjacentTurn = m.ply - prevMove.ply <= 2;
        const sameMateCombo =
          prevMoverMate !== null &&
          prevMoverMate > 0 &&
          currMoverMate !== null &&
          currMoverMate > 0 &&
          currMoverMate < prevMoverMate;

        if (isAdjacentTurn && (sameMateCombo || currMoverMate !== null)) {
          run.push(idx);
        } else {
          flushRun();
          run.push(idx);
        }
      }
    }
    flushRun();
  }

  return result;
}
