import { Chess } from 'chess.js';
import { AnalysisMode, EngineLine, EvaluatedMove } from '../types/chess';
import {
  classifyEvaluatedMove,
  computePositionComplexity,
  deduplicateEtudeSequences,
} from './classifications';

/**
 * Compact built-in opening book of common master ECO FEN prefixes (board + turn + castling)
 * for instant Pass-1 "Теория" recognition without waiting for network calls.
 */
const COMMON_BOOK_POSITIONS = new Set<string>([
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq',
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq',
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq',
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq',
  'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq',
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq',
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq',
  'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq',
  'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq',
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq',
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq',
  'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq',
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq',
  'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq',
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq',
  'rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq',
  'rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq',
  'rnbqkb1r/pppp1ppp/4pn2/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq',
  'rnbqkb1r/pppp1ppp/4pn2/8/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq',
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq',
  'rnbqkbnr/pp2pppp/3p4/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq',
  'rnbqkbnr/pp2pppp/3p4/2p5/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq',
  'rnbqkbnr/pp2pppp/3p4/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq',
  'rnbqkbnr/pp2pppp/3p4/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq',
]);

function fenBookKey(fen: string): string {
  const parts = fen.split(' ');
  return `${parts[0]} ${parts[1]} ${parts[2]}`;
}

function countAllPieces(fen: string): number {
  const board = fen.split(' ')[0] || '';
  return board.replace(/[^pnbrqkPNBRQK]/g, '').length;
}

/**
 * Heuristic detector for sharp/tactical positions where MultiPV=3 should be forced
 * even if the played move matched PV1, so 2700+ brilliants/quiet moves/complexity are preserved.
 */
function isTacticallySharpCandidate(
  ply: ParsedPlyCore,
  bestLine: EngineLine | undefined,
  prevPly?: ParsedPlyCore
): boolean {
  if (ply.ply <= 8) return false;
  if (ply.san.includes('+') || ply.san.includes('#')) return true;
  if (ply.uci.length > 4) return true; // promotion

  // Immediate non-recapture piece capture or sacrifice candidate
  const isRecapture = Boolean(prevPly && prevPly.captured && prevPly.to === ply.to);
  if (ply.captured && !isRecapture) return true;

  // Check if moved piece lands on a square attacked by enemy (potential sacrifice/quiet tactic)
  try {
    const chessBefore = new Chess(ply.fenBefore);
    if (chessBefore.inCheck()) return true;
    const verbose = chessBefore.moves({ verbose: true });
    const captures = verbose.filter((m) => Boolean(m.captured)).length;
    const checks = verbose.filter((m) => m.san.includes('+')).length;
    if (captures >= 4 || checks >= 2) return true;

    const chessAfter = new Chess(ply.fenAfter);
    const enemy = ply.color === 'w' ? 'b' : 'w';
    if (chessAfter.isAttacked(ply.to as Parameters<Chess['isAttacked']>[0], enemy) && !ply.captured) {
      return true;
    }
  } catch {
    // ignore malformed fen
  }

  // Deep mate announcements or dramatic eval swing
  if (bestLine?.mate !== null && bestLine?.mate !== undefined && Math.abs(bestLine.mate) <= 8) {
    return true;
  }

  return false;
}

export interface ParsedPlyCore {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  captured?: boolean;
  fenBefore: string;
  fenAfter: string;
}

export interface AnalysisProgressCore {
  phase: 'pass1' | 'pass2' | 'done';
  completed: number;
  total: number;
  currentDepth: number;
}

export type EvaluatePositionFn = (
  fen: string,
  depth: number,
  multiPv: number,
  options?: { maxNodes?: number; sessionId?: string }
) => Promise<EngineLine[]>;

export interface CoreGameAnalysisOptions {
  plies: ParsedPlyCore[];
  targetDepth: number;
  analysisMode?: AnalysisMode;
  quickScanDepth?: number;
  quickScanOnly?: boolean;
  multiPv: number;
  adaptiveMultiPv?: boolean;
  adaptiveMultiPvThresholdCp?: number;
  smartStageSkipping?: boolean;
  openingReducedDepth?: number;
  mopupReducedDepth?: number;
  maxNodesPerMove?: number;
  sessionId?: string;
  signal: { cancelled: boolean };
  evaluatePosition: EvaluatePositionFn;
  onProgress: (progress: AnalysisProgressCore) => void;
  onMovesUpdated: (moves: EvaluatedMove[]) => void;
}

export function extractPliesFromPgnCore(pgnOrMoves: string): {
  plies: ParsedPlyCore[];
  headers: Record<string, string>;
} {
  const chess = new Chess();
  chess.loadPgn(pgnOrMoves);
  const headers = chess.getHeaders();
  const history = chess.history({ verbose: true });

  const replay = new Chess();
  const startFenHeader = headers['FEN'];
  if (startFenHeader) {
    replay.load(startFenHeader);
  }

  const plies: ParsedPlyCore[] = [];
  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    const fenBefore = replay.fen();
    const moveNumber = Math.floor(i / 2) + 1;
    const moved = replay.move(h.san);
    const fenAfter = replay.fen();
    const uci = `${moved.from}${moved.to}${moved.promotion ?? ''}`;
    plies.push({
      ply: i + 1,
      moveNumber,
      color: moved.color,
      san: moved.san,
      uci,
      from: moved.from,
      to: moved.to,
      captured: Boolean(moved.captured),
      fenBefore,
      fenAfter,
    });
  }

  return { plies, headers };
}

export async function analyzeGameCore(
  options: CoreGameAnalysisOptions
): Promise<EvaluatedMove[]> {
  const {
    plies,
    targetDepth,
    analysisMode = 'adaptive_single',
    quickScanDepth = 10,
    quickScanOnly = false,
    multiPv,
    adaptiveMultiPv = true,
    adaptiveMultiPvThresholdCp = 15,
    smartStageSkipping = true,
    openingReducedDepth = 9,
    mopupReducedDepth = 10,
    maxNodesPerMove = 200000,
    sessionId,
    signal,
    evaluatePosition,
    onProgress,
    onMovesUpdated,
  } = options;

  if (plies.length === 0) return [];

  const safeTargetDepth = Math.max(6, Math.min(28, Math.round(targetDepth)));
  const safeQuickDepth = Math.max(6, Math.min(18, Math.round(quickScanDepth)));
  const isAdaptiveSingle = analysisMode === 'adaptive_single';

  const pass1BaseDepth = isAdaptiveSingle
    ? safeTargetDepth
    : quickScanOnly
      ? safeQuickDepth
      : Math.min(safeQuickDepth, safeTargetDepth);
  const pass2Depth = isAdaptiveSingle ? pass1BaseDepth : Math.max(pass1BaseDepth, safeTargetDepth);

  const safeMultiPvTarget = Math.max(1, Math.min(6, Math.round(multiPv || 3)));
  const multiPvUpgradeCount = Math.max(3, safeMultiPvTarget);
  const thresholdCp = Math.max(5, Math.min(100, adaptiveMultiPvThresholdCp));

  // Cache stores highest-multiPv result per (fen, depth)
  const evalCache = new Map<string, { requestedMultiPv: number; lines: EngineLine[] }>();

  const getEval = async (
    fen: string,
    depth: number,
    neededMultiPv: number
  ): Promise<EngineLine[]> => {
    const key = `${fen}|${depth}`;
    const cached = evalCache.get(key);
    if (cached && (cached.requestedMultiPv >= neededMultiPv || cached.lines.length >= neededMultiPv)) {
      return cached.lines;
    }
    const lines = await evaluatePosition(fen, depth, neededMultiPv, {
      maxNodes: maxNodesPerMove,
      sessionId,
    });
    evalCache.set(key, {
      requestedMultiPv: Math.max(cached?.requestedMultiPv ?? 0, neededMultiPv),
      lines,
    });
    return lines;
  };

  let evaluated: EvaluatedMove[] = [];
  let prevEvalCp = 20;
  let prevMate: number | null = null;

  for (let i = 0; i < plies.length; i++) {
    if (signal.cancelled) break;
    const p = plies[i];
    const prev = i > 0 ? plies[i - 1] : undefined;

    // Optimization 3: Smart stage skipping (opening + mopup)
    let moveDepth = pass1BaseDepth;
    if (smartStageSkipping) {
      const pieces = countAllPieces(p.fenBefore);
      const isQuietOpening =
        p.ply <= 12 &&
        prevMate === null &&
        Math.abs(prevEvalCp) <= 150 &&
        !p.san.includes('+');
      const isMopup =
        (prevMate !== null || Math.abs(prevEvalCp) > 600 || pieces <= 5) &&
        pieces > 2;

      if (isQuietOpening) {
        moveDepth = Math.min(pass1BaseDepth, Math.max(6, Math.round(openingReducedDepth)));
      } else if (isMopup) {
        moveDepth = Math.min(pass1BaseDepth, Math.max(6, Math.round(mopupReducedDepth)));
      }
    }

    onProgress({
      phase: 'pass1',
      completed: i,
      total: plies.length,
      currentDepth: moveDepth,
    });

    // Optimization 1: Adaptive MultiPV
    // Start with MultiPV=1 if adaptiveMultiPv is enabled; upgrade to MultiPV=3 ONLY if
    // played move deviates > thresholdCp from PV1 OR position is tactically sharp.
    const initialMultiPv = adaptiveMultiPv ? 1 : safeMultiPvTarget;
    let linesBefore = await getEval(p.fenBefore, moveDepth, initialMultiPv);
    if (signal.cancelled) break;

    const linesAfter = await getEval(p.fenAfter, moveDepth, 1);
    if (signal.cancelled) break;

    const pv1 = linesBefore[0];
    const afterTop = linesAfter[0];

    // If opening was reduced, verify eval didn't actually spike beyond +/- 150 cp
    if (
      smartStageSkipping &&
      moveDepth < pass1BaseDepth &&
      p.ply <= 12 &&
      pv1 &&
      (pv1.mate !== null || Math.abs(pv1.cp) > 150)
    ) {
      moveDepth = pass1BaseDepth;
      linesBefore = await getEval(p.fenBefore, moveDepth, initialMultiPv);
      if (signal.cancelled) break;
    }

    if (adaptiveMultiPv && multiPvUpgradeCount > 1 && pv1) {
      const pv1Move = pv1.pvUci[0];
      const bestMoverCp = p.color === 'w' ? pv1.cp : -pv1.cp;
      const afterMoverCp = afterTop
        ? p.color === 'w'
          ? afterTop.cp
          : -afterTop.cp
        : bestMoverCp;
      const cpLoss = Math.max(0, bestMoverCp - afterMoverCp);

      const deviated = pv1Move !== p.uci && (cpLoss > thresholdCp || pv1.mate !== null);
      const sharp = isTacticallySharpCandidate(p, pv1, prev);

      if (deviated || sharp) {
        linesBefore = await getEval(p.fenBefore, moveDepth, multiPvUpgradeCount);
        if (signal.cancelled) break;
      }
    }

    const isBook = p.ply <= 14 && COMMON_BOOK_POSITIONS.has(fenBookKey(p.fenAfter));
    const complexity = computePositionComplexity(p.fenBefore, linesBefore, p.color);
    const classified = classifyEvaluatedMove({
      ply: p.ply,
      color: p.color,
      uci: p.uci,
      san: p.san,
      from: p.from,
      to: p.to,
      fenBefore: p.fenBefore,
      fenAfter: p.fenAfter,
      linesBefore,
      linesAfter,
      isBookMove: isBook,
      complexity,
      prevMoveToSquare: prev?.to,
      prevMoveCaptured: prev?.captured ?? Boolean(prev?.san.includes('x')),
    });

    prevEvalCp = classified.evalAfterCp;
    prevMate = classified.mateAfter;

    const evalMove: EvaluatedMove = {
      ply: p.ply,
      moveNumber: p.moveNumber,
      color: p.color,
      san: p.san,
      uci: p.uci,
      from: p.from,
      to: p.to,
      fenBefore: p.fenBefore,
      fenAfter: p.fenAfter,
      evalBeforeCp: classified.evalBeforeCp,
      mateBefore: classified.mateBefore,
      evalAfterCp: classified.evalAfterCp,
      mateAfter: classified.mateAfter,
      winProbBefore: classified.winProbBefore,
      winProbAfter: classified.winProbAfter,
      winProbLoss: classified.winProbLoss,
      bestMoveUci: classified.bestMoveUci,
      bestMoveSan: classified.bestMoveSan,
      bestWinProb: classified.bestWinProb,
      linesBefore,
      complexity,
      depth: moveDepth,
      isSecondPassRefined: false,
      classification: classified.classification,
      reason: classified.reason,
    };

    evaluated.push(evalMove);
    onMovesUpdated([...evaluated]);
  }

  evaluated = deduplicateEtudeSequences(evaluated);
  onMovesUpdated([...evaluated]);

  // PASS 2: Only in 'two_pass' mode when targetDepth > pass1BaseDepth
  if (!signal.cancelled && !isAdaptiveSingle && !quickScanOnly && pass2Depth > pass1BaseDepth) {
    const criticalIndices: number[] = [];
    for (let i = 0; i < evaluated.length; i++) {
      const m = evaluated[i];
      const isInterestingClass =
        m.classification === 'true_brilliant' ||
        m.classification === 'brilliant' ||
        m.classification === 'etude_brilliant' ||
        m.classification === 'tactical_shot' ||
        m.classification === 'quiet_move' ||
        m.classification === 'great' ||
        m.classification === 'missed_opportunity' ||
        m.classification === 'missed_win' ||
        m.classification === 'mistake' ||
        m.classification === 'blunder';

      if (isInterestingClass || m.complexity >= 38 || m.winProbLoss >= 4.0) {
        criticalIndices.push(i);
      }
    }

    for (let k = 0; k < criticalIndices.length; k++) {
      if (signal.cancelled) break;
      const idx = criticalIndices[k];
      const m = evaluated[idx];
      const prev = idx > 0 ? plies[idx - 1] : undefined;
      onProgress({
        phase: 'pass2',
        completed: k,
        total: criticalIndices.length,
        currentDepth: pass2Depth,
      });

      const linesBefore = await getEval(m.fenBefore, pass2Depth, multiPvUpgradeCount);
      if (signal.cancelled) break;
      const linesAfter = await getEval(m.fenAfter, pass2Depth, 1);

      const isBook = m.classification === 'theory';
      const complexity = computePositionComplexity(m.fenBefore, linesBefore, m.color);
      const classified = classifyEvaluatedMove({
        ply: m.ply,
        color: m.color,
        uci: m.uci,
        san: m.san,
        from: m.from,
        to: m.to,
        fenBefore: m.fenBefore,
        fenAfter: m.fenAfter,
        linesBefore,
        linesAfter,
        isBookMove: isBook,
        complexity,
        prevMoveToSquare: prev?.to,
        prevMoveCaptured: prev?.captured ?? Boolean(prev?.san.includes('x')),
      });

      evaluated[idx] = {
        ...m,
        evalBeforeCp: classified.evalBeforeCp,
        mateBefore: classified.mateBefore,
        evalAfterCp: classified.evalAfterCp,
        mateAfter: classified.mateAfter,
        winProbBefore: classified.winProbBefore,
        winProbAfter: classified.winProbAfter,
        winProbLoss: classified.winProbLoss,
        bestMoveUci: classified.bestMoveUci,
        bestMoveSan: classified.bestMoveSan,
        bestWinProb: classified.bestWinProb,
        linesBefore,
        complexity,
        depth: pass2Depth,
        isSecondPassRefined: true,
        classification: classified.classification,
        reason: classified.reason,
      };
      evaluated = deduplicateEtudeSequences(evaluated);
      onMovesUpdated([...evaluated]);
    }
  }

  evaluated = deduplicateEtudeSequences(evaluated);
  onMovesUpdated([...evaluated]);

  onProgress({
    phase: 'done',
    completed: evaluated.length,
    total: evaluated.length,
    currentDepth: pass2Depth,
  });

  return evaluated;
}
