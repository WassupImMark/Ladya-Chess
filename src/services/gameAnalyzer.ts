import { AnalysisMode, EvaluatedMove } from '../types/chess';
import {
  analyzeGameCore,
  AnalysisProgressCore,
  extractPliesFromPgnCore,
  ParsedPlyCore,
} from '../utils/coreGameAnalyzer';
import { stockfishService } from './stockfishService';
import { loadSettings } from './storage';

export type ParsedPly = ParsedPlyCore;
export type AnalysisProgress = AnalysisProgressCore;

export function extractPliesFromPgn(pgnOrMoves: string): {
  plies: ParsedPly[];
  headers: Record<string, string>;
} {
  return extractPliesFromPgnCore(pgnOrMoves);
}

export async function runTwoPassGameAnalysis(options: {
  plies: ParsedPly[];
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
  onProgress: (progress: AnalysisProgress) => void;
  onMovesUpdated: (moves: EvaluatedMove[]) => void;
}): Promise<EvaluatedMove[]> {
  const settings = loadSettings();
  return analyzeGameCore({
    plies: options.plies,
    targetDepth: options.targetDepth,
    analysisMode: options.analysisMode ?? settings.analysisMode,
    quickScanDepth: options.quickScanDepth ?? settings.quickScanDepth,
    quickScanOnly: options.quickScanOnly ?? settings.quickScanOnly,
    multiPv: options.multiPv || settings.multiPv,
    adaptiveMultiPv: options.adaptiveMultiPv ?? settings.adaptiveMultiPv,
    adaptiveMultiPvThresholdCp:
      options.adaptiveMultiPvThresholdCp ?? settings.adaptiveMultiPvThresholdCp,
    smartStageSkipping: options.smartStageSkipping ?? settings.smartStageSkipping,
    openingReducedDepth: options.openingReducedDepth ?? settings.openingReducedDepth,
    mopupReducedDepth: options.mopupReducedDepth ?? settings.mopupReducedDepth,
    maxNodesPerMove: options.maxNodesPerMove ?? settings.maxNodesPerMove,
    sessionId: options.sessionId,
    signal: options.signal,
    evaluatePosition: (fen, depth, multiPv, evalOpts) =>
      stockfishService.evaluatePosition(fen, depth, multiPv, evalOpts),
    onProgress: options.onProgress,
    onMovesUpdated: options.onMovesUpdated,
  });
}
