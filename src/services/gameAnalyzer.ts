import { Chess } from 'chess.js';
import { EvaluatedMove, EngineLine } from '../types/chess';
import {
  classifyEvaluatedMove,
  computePositionComplexity,
  deduplicateEtudeSequences,
} from '../utils/classifications';
import { stockfishService } from './stockfishService';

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

export interface ParsedPly {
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

export function extractPliesFromPgn(pgnOrMoves: string): {
  plies: ParsedPly[];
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

  const plies: ParsedPly[] = [];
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

export interface AnalysisProgress {
  phase: 'pass1' | 'pass2' | 'done';
  completed: number;
  total: number;
  currentDepth: number;
}

export async function runTwoPassGameAnalysis(options: {
  plies: ParsedPly[];
  targetDepth: number;
  quickScanDepth?: number;
  quickScanOnly?: boolean;
  multiPv: number;
  signal: { cancelled: boolean };
  onProgress: (progress: AnalysisProgress) => void;
  onMovesUpdated: (moves: EvaluatedMove[]) => void;
}): Promise<EvaluatedMove[]> {
  const {
    plies,
    targetDepth,
    quickScanDepth = 10,
    quickScanOnly = false,
    multiPv,
    signal,
    onProgress,
    onMovesUpdated,
  } = options;
  if (plies.length === 0) return [];

  const safeQuickDepth = Math.max(6, Math.min(14, Math.round(quickScanDepth)));
  const pass1Depth = quickScanOnly ? safeQuickDepth : Math.min(safeQuickDepth, targetDepth);
  const pass2Depth = Math.max(pass1Depth, targetDepth);

  // Cache evaluated FENs across adjacent moves so fenAfter(i) == fenBefore(i+1)
  const evalCache = new Map<string, EngineLine[]>();

  const getEval = async (fen: string, depth: number, force = false): Promise<EngineLine[]> => {
    const key = `${fen}|${depth}`;
    if (!force && evalCache.has(key)) {
      return evalCache.get(key)!;
    }
    const lines = await stockfishService.evaluatePosition(fen, depth, multiPv);
    evalCache.set(key, lines);
    return lines;
  };

  // PASS 1: Fast depth scan
  let evaluated: EvaluatedMove[] = [];
  for (let i = 0; i < plies.length; i++) {
    if (signal.cancelled) break;
    const p = plies[i];
    const prev = i > 0 ? plies[i - 1] : undefined;
    onProgress({ phase: 'pass1', completed: i, total: plies.length, currentDepth: pass1Depth });

    const linesBefore = await getEval(p.fenBefore, pass1Depth);
    if (signal.cancelled) break;
    const linesAfter = await getEval(p.fenAfter, pass1Depth);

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
      depth: pass1Depth,
      isSecondPassRefined: false,
      classification: classified.classification,
      reason: classified.reason,
    };

    evaluated.push(evalMove);
    onMovesUpdated([...evaluated]);
  }

  evaluated = deduplicateEtudeSequences(evaluated);
  onMovesUpdated([...evaluated]);

  // PASS 2: Background refinement of critical/sharp positions up to targetDepth (16-26)
  if (!signal.cancelled && !quickScanOnly && pass2Depth > pass1Depth) {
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

      const linesBefore = await getEval(m.fenBefore, pass2Depth);
      if (signal.cancelled) break;
      const linesAfter = await getEval(m.fenAfter, pass2Depth);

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
    currentDepth: quickScanOnly ? pass1Depth : pass2Depth,
  });

  return evaluated;
}
