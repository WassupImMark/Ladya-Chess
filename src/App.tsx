import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowUpDown,
  ArrowLeftRight,
  Copy,
  Check,
  Pencil,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  BookOpen,
  GitBranch,
  Undo2,
  ArrowUpRight,
  X,
} from 'lucide-react';
import {
  ActiveTab,
  AnalysisMode,
  AnalysisQueueItem,
  AppSettings,
  BotConfig,
  DatabaseQueryConfig,
  EngineLine,
  EvaluatedMove,
  PlayerStyleProfile,
  ProfilePlayMode,
  SavedGameRecord,
  SavedSideBranch,
  TraitKey,
  VariationNode,
} from './types/chess';
import { SAMPLE_GAMES } from './data/sampleGames';
import {
  hydrateStorageFromIndexedDb,
  loadDbConfig,
  loadSavedGames,
  loadSavedProfiles,
  loadSettings,
  saveDbConfig,
  saveGames,
  saveProfiles,
  saveSettings,
} from './services/storage';
import {
  AnalysisProgress,
  extractPliesFromPgn,
  runTwoPassGameAnalysis,
} from './services/gameAnalyzer';
import { stockfishService } from './services/stockfishService';
import { chooseAdaptiveBotMove } from './services/adaptiveBot';
import {
  addContributionToProfile,
  buildPlayerStyleProfile,
  dismissProfileConflict,
  rebuildProfileFromContributions,
  recalculateProfileFromHistory,
  removeContributionFromProfile,
} from './utils/styleEngine';
import { classifyEvaluatedMove, computePositionComplexity } from './utils/classifications';
import { buildExportPgn, triggerPgnDownload } from './utils/pgnExport';
import { soundEngine } from './utils/sound';
import { analysisQueueService } from './services/analysisQueue';
import { ChessBoard, BoardArrow } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { AnalysisPanel, DisplayMoveNode } from './components/AnalysisPanel';
import { ProfilePanel } from './components/ProfilePanel';
import { BotsPanel } from './components/BotsPanel';
import { DatabasePanel } from './components/DatabasePanel';
import { LoadGameModal } from './components/LoadGameModal';
import { SettingsModal } from './components/SettingsModal';
import { HistoryPanel } from './components/HistoryPanel';
import { AnalysisQueueWidget } from './components/AnalysisQueueWidget';
import { QueueModal } from './components/QueueModal';

const DEFAULT_CUSTOM_TRAITS: Record<TraitKey, number> = {
  exchangeAppetite: 50,
  pawnStructureCare: 60,
  earlyCastling: 70,
  nonObviousTactics: 55,
  tacticalDepth: 55,
  kingAggression: 55,
  complexityComposure: 60,
  blunderComplexity: 60,
  endgameTechnique: 60,
  openingDiscipline: 62,
  pieceActivity: 58,
  sacrificialBoldness: 52,
  defensiveResilience: 58,
  advantageConversion: 65,
  initiativeDrive: 58,
  calculationConsistency: 62,
};

function buildNodesFromChess(startFen: string | null, pgnText: string): {
  nodes: DisplayMoveNode[];
  headers: Record<string, string>;
  initialFen: string;
} {
  if (startFen && !pgnText) {
    return { nodes: [], headers: {}, initialFen: startFen };
  }
  const { plies, headers } = extractPliesFromPgn(pgnText);
  const initialFen = headers['FEN'] || new Chess().fen();
  return {
    nodes: plies,
    headers,
    initialFen,
  };
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [dbConfig, setDbConfig] = useState<DatabaseQueryConfig>(() => loadDbConfig());
  const [savedProfiles, setSavedProfiles] = useState<PlayerStyleProfile[]>(() => loadSavedProfiles());
  const [savedGames, setSavedGames] = useState<SavedGameRecord[]>(() => loadSavedGames());

  const [activeTab, setActiveTab] = useState<ActiveTab>('analysis');
  const [orientation, setOrientation] = useState<'w' | 'b'>('w');
  const [loadModalOpen, setLoadModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [copiedFen, setCopiedFen] = useState(false);

  // Background Analysis Queue state
  const [queueItems, setQueueItems] = useState<AnalysisQueueItem[]>([]);
  const [queueIsPaused, setQueueIsPaused] = useState(false);
  const [queueModalOpen, setQueueModalOpen] = useState(false);

  // Game state
  const [initialFen, setInitialFen] = useState<string>(() => new Chess().fen());
  const [moves, setMoves] = useState<DisplayMoveNode[]>(() => {
    try {
      return buildNodesFromChess(null, SAMPLE_GAMES[0].pgn).nodes;
    } catch {
      return [];
    }
  });
  const [gameMeta, setGameMeta] = useState<{
    title: string;
    whiteName: string;
    blackName: string;
    whiteElo?: number;
    blackElo?: number;
    opening?: string;
    result: string;
  }>(() => ({
    title: SAMPLE_GAMES[0].title,
    whiteName: 'Морфи, Пол',
    blackName: 'Герцог Карл / граф Исуар',
    whiteElo: 2520,
    blackElo: 1980,
    opening: 'C41 · Защита Филидора',
    result: '1-0',
  }));
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [activeSavedGameId, setActiveSavedGameId] = useState<string | null>(null);

  // Quick inline player/title editor state
  const [editingMetaOpen, setEditingMetaOpen] = useState(false);
  const [draftMetaTitle, setDraftMetaTitle] = useState('');
  const [draftMetaWhite, setDraftMetaWhite] = useState('');
  const [draftMetaBlack, setDraftMetaBlack] = useState('');
  const [draftMetaWhiteElo, setDraftMetaWhiteElo] = useState('');
  const [draftMetaBlackElo, setDraftMetaBlackElo] = useState('');

  // Variation branch state (non-destructive exploration + saved branches)
  const [variationAnchorPly, setVariationAnchorPly] = useState<number | null>(null);
  const [variationMoves, setVariationMoves] = useState<VariationNode[]>([]);
  const [variationStep, setVariationStep] = useState<number>(0);
  const [variationEvals, setVariationEvals] = useState<Record<number, EvaluatedMove>>({});
  const [isEvaluatingVariationMove, setIsEvaluatingVariationMove] = useState<boolean>(false);
  const [sideBranches, setSideBranches] = useState<SavedSideBranch[]>([]);
  const [activeVariationBranchId, setActiveVariationBranchId] = useState<string | null>(null);
  const variationTokenRef = useRef<number>(0);

  // Analysis state
  const [evaluatedMoves, setEvaluatedMoves] = useState<EvaluatedMove[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress | null>(null);
  const analysisSignalRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  // Live single-position eval
  const [liveLines, setLiveLines] = useState<EngineLine[]>([]);
  const [liveLinesFen, setLiveLinesFen] = useState<string>('');
  const [isLiveEvaluating, setIsLiveEvaluating] = useState(false);
  const [nativeEngineAvailable, setNativeEngineAvailable] = useState(false);
  const [nativeEngineName, setNativeEngineName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    hydrateStorageFromIndexedDb().then((res) => {
      if (!active) return;
      setSavedGames(res.savedGames);
      setSavedProfiles(res.profiles);
    });
    void analysisQueueService.hydrateQueue();
    stockfishService.getNativeStatus().then((st) => {
      if (!active) return;
      setNativeEngineAvailable(st.available);
      setNativeEngineName(st.engineName);
      if (st.available && (settings.nativeThreads || settings.nativeHashMb || settings.workerPoolSize)) {
        stockfishService.configureNativeEngine(
          settings.nativeThreads,
          settings.nativeHashMb,
          settings.workerPoolSize
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (settings.workerPoolSize) {
      stockfishService.setWasmPoolSize(settings.workerPoolSize);
    }
  }, [settings.workerPoolSize]);

  // Profiles computed from evaluatedMoves
  const [currentWhiteProfile, setCurrentWhiteProfile] = useState<PlayerStyleProfile | null>(null);
  const [currentBlackProfile, setCurrentBlackProfile] = useState<PlayerStyleProfile | null>(null);

  // Adaptive Bots state
  const [botConfig, setBotConfig] = useState<BotConfig>({
    enabledWhite: false,
    enabledBlack: false,
    whiteProfileId: 'custom',
    blackProfileId: 'custom',
    customWhiteTraits: { ...DEFAULT_CUSTOM_TRAITS },
    customBlackTraits: { ...DEFAULT_CUSTOM_TRAITS },
    whiteTargetAccuracy: 82,
    blackTargetAccuracy: 82,
    compensateStylePenalty: true,
    usePgnEloCap: false,
    useDynamicContextBlend: true,
    enableOverconfidence: true,
    enableTunnelVision: true,
    useOpeningBookFromDb: false,
    bookMoveMode: 'most_popular',
    usePlayerOpeningMemory: true,
    openingSharpeningPower: 2.2,
    moveDelayMs: 550,
  });
  const [isBotThinking, setIsBotThinking] = useState(false);
  const [bookStatusMessage, setBookStatusMessage] = useState<string | null>(null);
  const [botLog, setBotLog] = useState<string[]>([]);

  // Apply UI Theme & dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-ui-theme', settings.uiTheme);
    if (settings.uiTheme === 'analytical-light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
    soundEngine.setEnabled(settings.soundEnabled);
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveDbConfig(dbConfig);
  }, [dbConfig]);

  // Subscribe to background queue events & auto-reload history when game finishes
  useEffect(() => {
    const unsubQueue = analysisQueueService.subscribe((items, isPaused) => {
      setQueueItems(items);
      setQueueIsPaused(isPaused);
    });
    const unsubFinished = analysisQueueService.onGameFinished((record, item) => {
      setSavedGames(loadSavedGames());
      setSavedProfiles(loadSavedProfiles());
      const hasBrilliant = record.evaluatedMoves.some(
        (m) =>
          m.classification === 'true_brilliant' ||
          m.classification === 'brilliant' ||
          m.classification === 'etude_brilliant'
      );
      if (hasBrilliant) {
        soundEngine.play('brilliant');
      }
    });
    return () => {
      unsubQueue();
      unsubFinished();
    };
  }, []);

  const isInVariation = variationAnchorPly !== null && variationMoves.length > 0 && variationStep > 0;

  // Derived current FEN & board state
  const currentFen = useMemo(() => {
    if (isInVariation) {
      const targetVar = variationMoves[Math.min(variationStep, variationMoves.length) - 1];
      if (targetVar) return targetVar.fenAfter;
    }
    if (currentPly === 0 || moves.length === 0) return initialFen;
    const target = moves[Math.min(currentPly, moves.length) - 1];
    return target ? target.fenAfter : initialFen;
  }, [isInVariation, variationMoves, variationStep, currentPly, moves, initialFen]);

  const currentChess = useMemo(() => {
    try {
      return new Chess(currentFen);
    } catch {
      return new Chess();
    }
  }, [currentFen]);

  const recentFens = useMemo(() => {
    const list: string[] = [initialFen];
    const mainLimit = isInVariation && variationAnchorPly !== null ? variationAnchorPly : currentPly;
    for (let i = 0; i < Math.min(mainLimit, moves.length); i++) {
      list.push(moves[i].fenAfter);
    }
    if (isInVariation) {
      for (let i = 0; i < Math.min(variationStep, variationMoves.length); i++) {
        list.push(variationMoves[i].fenAfter);
      }
    }
    return list;
  }, [initialFen, moves, currentPly, isInVariation, variationAnchorPly, variationMoves, variationStep]);

  const isThreefoldRepetition = useMemo(() => {
    const currentKey = currentFen.split(' ').slice(0, 4).join(' ');
    let count = 0;
    for (const f of recentFens) {
      if (f.split(' ').slice(0, 4).join(' ') === currentKey) count++;
    }
    return count >= 3;
  }, [recentFens, currentFen]);

  const currentVarNode = isInVariation ? variationMoves[variationStep - 1] ?? null : null;
  const currentVarEval = isInVariation ? variationEvals[variationStep] ?? null : null;

  const currentMoveNode = isInVariation
    ? currentVarNode
    : currentPly > 0
      ? moves[currentPly - 1] ?? null
      : null;

  const currentEvalNode = useMemo(() => {
    if (isInVariation) return currentVarEval;
    if (currentPly === 0) return null;
    return evaluatedMoves.find((m) => m.ply === currentPly) ?? null;
  }, [isInVariation, currentVarEval, currentPly, evaluatedMoves]);

  // Next ply's evalBefore gives eval of currentFen cleanly if evaluated
  const nextEvalNode = useMemo(() => {
    if (isInVariation) return null;
    return evaluatedMoves.find((m) => m.ply === currentPly + 1) ?? null;
  }, [isInVariation, currentPly, evaluatedMoves]);

  // Compute eval bar score for currentFen
  const evalBarScore = useMemo(() => {
    if (currentEvalNode) {
      return { cp: currentEvalNode.evalAfterCp, mate: currentEvalNode.mateAfter };
    }
    if (nextEvalNode) {
      return { cp: nextEvalNode.evalBeforeCp, mate: nextEvalNode.mateBefore };
    }
    if (liveLines.length > 0 && liveLinesFen === currentFen) {
      return { cp: liveLines[0].cp, mate: liveLines[0].mate };
    }
    if (liveLines.length > 0) {
      return { cp: liveLines[0].cp, mate: liveLines[0].mate };
    }
    return { cp: 20, mate: null };
  }, [currentEvalNode, nextEvalNode, liveLines, liveLinesFen, currentFen]);

  // Arrows on board
  const boardArrows: BoardArrow[] = useMemo(() => {
    if (!settings.showBestMoveArrow) return [];
    const result: BoardArrow[] = [];

    if (
      currentEvalNode &&
      currentEvalNode.bestMoveUci.length >= 4 &&
      currentEvalNode.bestMoveUci !== currentEvalNode.uci
    ) {
      result.push({
        from: currentEvalNode.bestMoveUci.slice(0, 2),
        to: currentEvalNode.bestMoveUci.slice(2, 4),
        color: '#2E9E5B',
        opacity: 0.78,
        width: 17,
      });
    } else if (liveLines[0]?.pvUci[0] && liveLines[0].pvUci[0].length >= 4) {
      const u = liveLines[0].pvUci[0];
      result.push({
        from: u.slice(0, 2),
        to: u.slice(2, 4),
        color: '#2E9E5B',
        opacity: 0.72,
        width: 16,
      });
      if (settings.showThreatArrows && liveLines[1]?.pvUci[0] && liveLines[1].pvUci[0].length >= 4) {
        const u2 = liveLines[1].pvUci[0];
        result.push({
          from: u2.slice(0, 2),
          to: u2.slice(2, 4),
          color: '#60A5FA',
          opacity: 0.45,
          width: 12,
        });
      }
    }
    return result;
  }, [settings.showBestMoveArrow, settings.showThreatArrows, currentEvalNode, liveLines]);

  // Live debounced evaluation of current position when batch analysis is NOT running
  useEffect(() => {
    if (isAnalyzing || isBotThinking) return;
    if (botConfig.enabledWhite || botConfig.enabledBlack) return;

    let cancelled = false;
    setIsLiveEvaluating(true);
    const liveDepth = nativeEngineAvailable ? 16 : 12;
    const timer = window.setTimeout(async () => {
      try {
        const lines = await stockfishService.evaluatePosition(
          currentFen,
          liveDepth,
          settings.multiPv
        );
        if (!cancelled) {
          setLiveLines(lines);
          setLiveLinesFen(currentFen);
        }
      } catch {
        // ignore if worker stopped or cancelled
      } finally {
        if (!cancelled) setIsLiveEvaluating(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    currentFen,
    isAnalyzing,
    isBotThinking,
    botConfig.enabledWhite,
    botConfig.enabledBlack,
    nativeEngineAvailable,
    settings.multiPv,
  ]);

  const exitVariation = useCallback(() => {
    variationTokenRef.current += 1;
    setIsEvaluatingVariationMove(false);
    setVariationAnchorPly(null);
    setVariationMoves([]);
    setVariationStep(0);
    setVariationEvals({});
    setActiveVariationBranchId(null);
  }, []);

  // Keyboard navigation
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (isInVariation) {
          if (variationStep > 1) setVariationStep((s) => s - 1);
          else exitVariation();
        } else {
          setCurrentPly((p) => Math.max(0, p - 1));
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (isInVariation) {
          setVariationStep((s) => Math.min(variationMoves.length, s + 1));
        } else {
          setCurrentPly((p) => Math.min(moves.length, p + 1));
        }
      } else if (e.key === 'Home') {
        e.preventDefault();
        if (isInVariation) exitVariation();
        else setCurrentPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        if (isInVariation) setVariationStep(variationMoves.length);
        else setCurrentPly(moves.length);
      } else if (e.key === 'Escape' && isInVariation) {
        e.preventDefault();
        exitVariation();
      } else if (e.key.toLowerCase() === 'f') {
        setOrientation((o) => (o === 'w' ? 'b' : 'w'));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [moves.length, isInVariation, variationStep, variationMoves.length, exitVariation]);

  const stopRunningAnalysis = useCallback(() => {
    analysisSignalRef.current.cancelled = true;
    stockfishService.cancelPending();
    setIsAnalyzing(false);
  }, []);

  const handleLoadPgn = useCallback(
    (
      pgn: string,
      customTitle?: string,
      customNames?: { whiteName?: string; blackName?: string }
    ) => {
      stopRunningAnalysis();
      exitVariation();
      setSideBranches([]);
      setBotConfig((b) => ({ ...b, enabledWhite: false, enabledBlack: false }));
      setBookStatusMessage(null);
      setActiveSavedGameId(null);
      setEditingMetaOpen(false);
      try {
        const { nodes, headers, initialFen: startFen } = buildNodesFromChess(null, pgn);
        const wName = customNames?.whiteName || headers['White'] || 'Белые';
        const bName = customNames?.blackName || headers['Black'] || 'Чёрные';
        setInitialFen(startFen);
        setMoves(nodes);
        setCurrentPly(nodes.length);
        setEvaluatedMoves([]);
        setCurrentWhiteProfile(null);
        setCurrentBlackProfile(null);
        setGameMeta({
          title:
            customTitle ||
            headers['Event'] ||
            (customNames?.whiteName || customNames?.blackName ? `${wName} — ${bName}` : `${wName} — ${bName}`),
          whiteName: wName,
          blackName: bName,
          whiteElo: headers['WhiteElo'] ? parseInt(headers['WhiteElo'], 10) : undefined,
          blackElo: headers['BlackElo'] ? parseInt(headers['BlackElo'], 10) : undefined,
          opening: headers['ECO']
            ? `${headers['ECO']}${headers['Opening'] ? ` · ${headers['Opening']}` : ''}`
            : headers['Opening'],
          result: headers['Result'] || '*',
        });
      } catch {
        // invalid pgn handled by modal
      }
    },
    [stopRunningAnalysis, exitVariation]
  );

  const handleLoadFen = useCallback(
    (fen: string, customNames?: { whiteName?: string; blackName?: string }) => {
      stopRunningAnalysis();
      exitVariation();
      setSideBranches([]);
      setBotConfig((b) => ({ ...b, enabledWhite: false, enabledBlack: false }));
      setBookStatusMessage(null);
      setActiveSavedGameId(null);
      setEditingMetaOpen(false);
      setInitialFen(fen);
      setMoves([]);
      setCurrentPly(0);
      setEvaluatedMoves([]);
      setCurrentWhiteProfile(null);
      setCurrentBlackProfile(null);
      const wName = customNames?.whiteName || 'Белые';
      const bName = customNames?.blackName || 'Чёрные';
      setGameMeta({
        title:
          customNames?.whiteName || customNames?.blackName
            ? `${wName} — ${bName}`
            : 'Пользовательская позиция (FEN)',
        whiteName: wName,
        blackName: bName,
        result: '*',
      });
    },
    [stopRunningAnalysis, exitVariation]
  );

  const handleResetBoard = () => {
    handleLoadFen(new Chess().fen());
    setGameMeta({
      title: 'Свободная партия',
      whiteName: 'Игрок (Белые)',
      blackName: 'Игрок (Чёрные)',
      result: '*',
    });
  };

  const evaluateVariationStep = useCallback(
    async (
      stepIndex: number,
      node: VariationNode,
      anchorPly: number,
      prevVarNode: VariationNode | null
    ) => {
      const token = ++variationTokenRef.current;
      setIsEvaluatingVariationMove(true);
      const varDepth = Math.min(nativeEngineAvailable ? 16 : 13, settings.analysisDepth);

      try {
        // Reuse main-line eval or cached live eval for fenBefore when available
        let linesBefore: EngineLine[] | null = null;
        if (stepIndex === 1) {
          const nextMain = evaluatedMoves.find((m) => m.ply === anchorPly + 1);
          if (nextMain && nextMain.linesBefore.length > 0) {
            linesBefore = nextMain.linesBefore;
          }
        }
        if (!linesBefore && liveLines.length > 0 && liveLinesFen === node.fenBefore) {
          linesBefore = liveLines;
        }
        if (!linesBefore) {
          linesBefore = await stockfishService.evaluatePosition(node.fenBefore, varDepth, 4);
        }
        if (variationTokenRef.current !== token) return;

        const linesAfter = await stockfishService.evaluatePosition(node.fenAfter, varDepth, 4);
        if (variationTokenRef.current !== token) return;

        const complexity = computePositionComplexity(node.fenBefore, linesBefore, node.color);
        const prevNode =
          stepIndex === 1
            ? anchorPly > 0
              ? moves[anchorPly - 1]
              : undefined
            : prevVarNode ?? undefined;

        const classified = classifyEvaluatedMove({
          ply: anchorPly + stepIndex,
          color: node.color,
          uci: node.uci,
          san: node.san,
          from: node.from,
          to: node.to,
          fenBefore: node.fenBefore,
          fenAfter: node.fenAfter,
          linesBefore,
          linesAfter,
          isBookMove: false,
          complexity,
          prevMoveToSquare: prevNode?.to,
          prevMoveCaptured: prevNode ? prevNode.san.includes('x') : false,
        });

        const evalMove: EvaluatedMove = {
          ply: anchorPly + stepIndex,
          moveNumber: node.moveNumber,
          color: node.color,
          san: node.san,
          uci: node.uci,
          from: node.from,
          to: node.to,
          fenBefore: node.fenBefore,
          fenAfter: node.fenAfter,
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
          depth: varDepth,
          isSecondPassRefined: false,
          classification: classified.classification,
          reason: classified.reason,
        };

        setVariationEvals((prev) => ({ ...prev, [stepIndex]: evalMove }));
      } catch {
        // cancelled or engine busy
      } finally {
        if (variationTokenRef.current === token) {
          setIsEvaluatingVariationMove(false);
        }
      }
    },
    [settings.analysisDepth, evaluatedMoves, liveLines, liveLinesFen, moves]
  );

  const playMoveSound = (chessAfterMove: Chess, moved: { flags: string; captured?: string }) => {
    if (chessAfterMove.isGameOver()) {
      soundEngine.play('gameover');
    } else if (chessAfterMove.inCheck()) {
      soundEngine.play('check');
    } else if (moved.flags.includes('k') || moved.flags.includes('q')) {
      soundEngine.play('castle');
    } else if (moved.captured) {
      soundEngine.play('capture');
    } else {
      soundEngine.play('move');
    }
  };

  const applyMoveOnBoard = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      const chess = new Chess(currentFen);
      try {
        const moved = chess.move({ from, to, promotion: promotion || 'q' });
        if (!moved) return false;

        const playedUci = `${moved.from}${moved.to}${moved.promotion ?? ''}`;
        const botsActive = botConfig.enabledWhite || botConfig.enabledBlack;

        // Case 1: Already inside a variation branch
        if (isInVariation && variationAnchorPly !== null) {
          const nextInVar = variationMoves[variationStep];
          if (nextInVar && nextInVar.uci === playedUci) {
            setVariationStep(variationStep + 1);
            playMoveSound(chess, moved);
            return true;
          }

          const baseVar = variationMoves.slice(0, variationStep);
          const nextStep = baseVar.length + 1;
          const absPly = variationAnchorPly + nextStep;
          const moveNumber = Math.floor((absPly - 1) / 2) + 1;
          const varNode: VariationNode = {
            plyInBranch: nextStep,
            moveNumber,
            color: moved.color,
            san: moved.san,
            uci: playedUci,
            from: moved.from,
            to: moved.to,
            fenBefore: currentFen,
            fenAfter: chess.fen(),
          };
          const prevVar = baseVar.length > 0 ? baseVar[baseVar.length - 1] : null;
          setVariationMoves([...baseVar, varNode]);
          setVariationStep(nextStep);
          setVariationEvals((prev) => {
            const pruned: Record<number, EvaluatedMove> = {};
            for (const kStr of Object.keys(prev)) {
              const k = Number(kStr);
              if (k <= baseVar.length) pruned[k] = prev[k];
            }
            return pruned;
          });
          playMoveSound(chess, moved);
          if (!botsActive) {
            evaluateVariationStep(nextStep, varNode, variationAnchorPly, prevVar);
          }
          return true;
        }

        // Case 2: User plays the exact next move of the loaded main game -> step forward cleanly
        if (currentPly < moves.length && moves[currentPly]?.uci === playedUci) {
          setCurrentPly(currentPly + 1);
          playMoveSound(chess, moved);
          return true;
        }

        // Case 3: Diverging from a rewound game OR testing tactics at the end of an analyzed game -> enter variation branch!
        if (!botsActive && (currentPly < moves.length || evaluatedMoves.length > 0)) {
          const anchor = currentPly;
          const absPly = anchor + 1;
          const moveNumber = Math.floor((absPly - 1) / 2) + 1;
          const varNode: VariationNode = {
            plyInBranch: 1,
            moveNumber,
            color: moved.color,
            san: moved.san,
            uci: playedUci,
            from: moved.from,
            to: moved.to,
            fenBefore: currentFen,
            fenAfter: chess.fen(),
          };
          setVariationAnchorPly(anchor);
          setVariationMoves([varNode]);
          setVariationStep(1);
          setVariationEvals({});
          playMoveSound(chess, moved);
          evaluateVariationStep(1, varNode, anchor, null);
          return true;
        }

        // Case 4: Free play / new game / bots playing
        const baseMoves = moves.slice(0, currentPly);
        const newPly = baseMoves.length + 1;
        const moveNumber = Math.floor((newPly - 1) / 2) + 1;

        const newNode: DisplayMoveNode = {
          ply: newPly,
          moveNumber,
          color: moved.color,
          san: moved.san,
          uci: playedUci,
          from: moved.from,
          to: moved.to,
          fenBefore: currentFen,
          fenAfter: chess.fen(),
        };

        const nextMoves = [...baseMoves, newNode];
        setMoves(nextMoves);
        setCurrentPly(newPly);
        setEvaluatedMoves((prev) => prev.filter((em) => em.ply <= baseMoves.length));
        playMoveSound(chess, moved);
        return true;
      } catch {
        return false;
      }
    },
    [
      currentFen,
      botConfig.enabledWhite,
      botConfig.enabledBlack,
      isInVariation,
      variationAnchorPly,
      variationMoves,
      variationStep,
      currentPly,
      moves,
      evaluatedMoves.length,
      evaluateVariationStep,
    ]
  );

  const handleExportPgn = useCallback(
    (mode: 'clean' | 'annotated') => {
      if (moves.length === 0) return;
      const pgnText = buildExportPgn({
        initialFen,
        moves,
        evaluatedMoves,
        gameMeta,
        mode,
      });
      const baseName = `${gameMeta.whiteName}-vs-${gameMeta.blackName}`;
      triggerPgnDownload(pgnText, baseName, mode);
    },
    [initialFen, moves, evaluatedMoves, gameMeta]
  );

  const persistSideBranchesToActiveGame = useCallback(
    (nextBranches: SavedSideBranch[]) => {
      if (!activeSavedGameId) return;
      setSavedGames((prev) => {
        const next = prev.map((g) =>
          g.id === activeSavedGameId ? { ...g, sideBranches: nextBranches } : g
        );
        saveGames(next);
        return next;
      });
    },
    [activeSavedGameId]
  );

  const buildPgnForLine = useCallback(
    (lineMoves: DisplayMoveNode[], customTitle?: string) => {
      const chess = new Chess(initialFen);
      chess.setHeader('Event', customTitle || gameMeta.title);
      chess.setHeader('White', gameMeta.whiteName);
      chess.setHeader('Black', gameMeta.blackName);
      if (gameMeta.whiteElo) chess.setHeader('WhiteElo', String(gameMeta.whiteElo));
      if (gameMeta.blackElo) chess.setHeader('BlackElo', String(gameMeta.blackElo));
      chess.setHeader('Result', gameMeta.result || '*');
      for (const m of lineMoves) {
        chess.move({ from: m.from, to: m.to, promotion: m.uci[4] });
      }
      return chess.pgn();
    },
    [initialFen, gameMeta]
  );

  const handleReturnFromVariationSaveBranch = useCallback(() => {
    if (variationAnchorPly === null || variationMoves.length === 0) {
      exitVariation();
      return;
    }
    const first = variationMoves[0];
    const branchId = activeVariationBranchId || `branch-${Date.now()}`;
    const newBranch: SavedSideBranch = {
      id: branchId,
      label: `${first.moveNumber}${first.color === 'w' ? '.' : '...'} ${first.san}`,
      anchorPly: variationAnchorPly,
      moves: [...variationMoves],
      evals: { ...variationEvals },
      createdAt: Date.now(),
    };
    setSideBranches((prev) => {
      const exists = prev.some((b) => b.id === branchId);
      const next = exists ? prev.map((b) => (b.id === branchId ? newBranch : b)) : [newBranch, ...prev];
      persistSideBranchesToActiveGame(next);
      return next;
    });
    setCurrentPly(variationAnchorPly);
    exitVariation();
  }, [
    variationAnchorPly,
    variationMoves,
    variationEvals,
    activeVariationBranchId,
    persistSideBranchesToActiveGame,
    exitVariation,
  ]);

  const handleSaveVariationAsGame = useCallback(() => {
    if (variationAnchorPly === null || variationMoves.length === 0) return;
    const prefix = moves.slice(0, variationAnchorPly);
    const tail: DisplayMoveNode[] = variationMoves.map((vn) => ({
      ply: variationAnchorPly + vn.plyInBranch,
      moveNumber: vn.moveNumber,
      color: vn.color,
      san: vn.san,
      uci: vn.uci,
      from: vn.from,
      to: vn.to,
      fenBefore: vn.fenBefore,
      fenAfter: vn.fenAfter,
    }));
    const fullLine = [...prefix, ...tail];
    const first = variationMoves[0];
    const title = `${gameMeta.title} (вариант ${first.moveNumber}${first.color === 'w' ? '.' : '...'} ${first.san})`;
    const varEvalsList: EvaluatedMove[] = [];
    for (const em of evaluatedMoves) {
      if (em.ply <= variationAnchorPly) varEvalsList.push(em);
    }
    for (const vn of variationMoves) {
      const ve = variationEvals[vn.plyInBranch];
      if (ve) {
        varEvalsList.push({ ...ve, ply: variationAnchorPly + vn.plyInBranch });
      }
    }
    const record: SavedGameRecord = {
      id: `game-var-${Date.now()}`,
      title,
      whiteName: gameMeta.whiteName,
      blackName: gameMeta.blackName,
      whiteElo: gameMeta.whiteElo,
      blackElo: gameMeta.blackElo,
      opening: gameMeta.opening,
      result: '*',
      pgn: buildPgnForLine(fullLine, title),
      createdAt: Date.now(),
      targetDepth: settings.analysisDepth,
      evaluatedMoves: varEvalsList,
    };
    setSavedGames((prev) => {
      const next = [record, ...prev];
      saveGames(next);
      return next;
    });
  }, [
    variationAnchorPly,
    variationMoves,
    moves,
    gameMeta,
    evaluatedMoves,
    variationEvals,
    buildPgnForLine,
    settings.analysisDepth,
  ]);

  const handlePromoteVariation = useCallback(() => {
    if (variationAnchorPly === null || variationMoves.length === 0) return;
    const anchor = variationAnchorPly;
    const oldMoves = [...moves];
    const oldEvals = [...evaluatedMoves];

    // 1. Save the old main line as a separate game in History
    const oldTitle = `${gameMeta.title} (исходная линия)`;
    const oldGameRecord: SavedGameRecord = {
      id: `game-old-${Date.now()}`,
      title: oldTitle,
      whiteName: gameMeta.whiteName,
      blackName: gameMeta.blackName,
      whiteElo: gameMeta.whiteElo,
      blackElo: gameMeta.blackElo,
      opening: gameMeta.opening,
      result: gameMeta.result,
      pgn: buildPgnForLine(oldMoves, oldTitle),
      createdAt: Date.now(),
      targetDepth: settings.analysisDepth,
      evaluatedMoves: oldEvals,
      whiteProfile: currentWhiteProfile || undefined,
      blackProfile: currentBlackProfile || undefined,
      sideBranches,
    };

    // 2. Preserve the old main line's continuation after `anchor` as a saved side branch in the new line
    const oldTail = oldMoves.slice(anchor);
    let nextBranches = sideBranches.filter((b) => b.id !== activeVariationBranchId);
    if (oldTail.length > 0) {
      const oldBranchEvals: Record<number, EvaluatedMove> = {};
      for (const em of oldEvals) {
        if (em.ply > anchor) {
          oldBranchEvals[em.ply - anchor] = em;
        }
      }
      const oldTailBranch: SavedSideBranch = {
        id: `branch-old-${Date.now()}`,
        label: `Исх. ${oldTail[0].moveNumber}${oldTail[0].color === 'w' ? '.' : '...'} ${oldTail[0].san}`,
        anchorPly: anchor,
        moves: oldTail.map((m, idx) => ({
          plyInBranch: idx + 1,
          moveNumber: m.moveNumber,
          color: m.color,
          san: m.san,
          uci: m.uci,
          from: m.from,
          to: m.to,
          fenBefore: m.fenBefore,
          fenAfter: m.fenAfter,
        })),
        evals: oldBranchEvals,
        createdAt: Date.now(),
      };
      nextBranches = [oldTailBranch, ...nextBranches];
    }

    // 3. Promote variationMoves to the new main line
    const promotedNodes: DisplayMoveNode[] = variationMoves.map((vn) => ({
      ply: anchor + vn.plyInBranch,
      moveNumber: vn.moveNumber,
      color: vn.color,
      san: vn.san,
      uci: vn.uci,
      from: vn.from,
      to: vn.to,
      fenBefore: vn.fenBefore,
      fenAfter: vn.fenAfter,
    }));
    const newMainMoves = [...oldMoves.slice(0, anchor), ...promotedNodes];
    const newEvals: EvaluatedMove[] = oldEvals.filter((em) => em.ply <= anchor);
    for (const vn of variationMoves) {
      const ve = variationEvals[vn.plyInBranch];
      if (ve) {
        newEvals.push({ ...ve, ply: anchor + vn.plyInBranch });
      }
    }

    const promotedStepTarget = anchor + Math.max(1, variationStep || variationMoves.length);

    setSavedGames((prev) => {
      const next = [oldGameRecord, ...prev];
      saveGames(next);
      return next;
    });
    setActiveSavedGameId(null);
    setMoves(newMainMoves);
    setEvaluatedMoves(newEvals);
    setSideBranches(nextBranches);
    setCurrentWhiteProfile(null);
    setCurrentBlackProfile(null);
    setCurrentPly(promotedStepTarget);
    exitVariation();
  }, [
    variationAnchorPly,
    variationMoves,
    variationStep,
    variationEvals,
    moves,
    evaluatedMoves,
    gameMeta,
    buildPgnForLine,
    settings.analysisDepth,
    currentWhiteProfile,
    currentBlackProfile,
    sideBranches,
    activeVariationBranchId,
    exitVariation,
  ]);

  const handleDeleteVariation = useCallback(() => {
    if (activeVariationBranchId) {
      setSideBranches((prev) => {
        const next = prev.filter((b) => b.id !== activeVariationBranchId);
        persistSideBranchesToActiveGame(next);
        return next;
      });
    }
    if (variationAnchorPly !== null) {
      setCurrentPly(variationAnchorPly);
    }
    exitVariation();
  }, [activeVariationBranchId, variationAnchorPly, persistSideBranchesToActiveGame, exitVariation]);

  const handleOpenSideBranch = useCallback(
    (branchId: string) => {
      const br = sideBranches.find((b) => b.id === branchId);
      if (!br || br.moves.length === 0) return;
      variationTokenRef.current += 1;
      setIsEvaluatingVariationMove(false);
      setVariationAnchorPly(br.anchorPly);
      setVariationMoves([...br.moves]);
      setVariationStep(br.moves.length);
      setVariationEvals(br.evals ? { ...br.evals } : {});
      setActiveVariationBranchId(br.id);
    },
    [sideBranches]
  );

  const handleDeleteSideBranch = useCallback(
    (branchId: string) => {
      setSideBranches((prev) => {
        const next = prev.filter((b) => b.id !== branchId);
        persistSideBranchesToActiveGame(next);
        return next;
      });
      if (activeVariationBranchId === branchId) {
        exitVariation();
      }
    },
    [activeVariationBranchId, persistSideBranchesToActiveGame, exitVariation]
  );

  const handleStartAnalysis = async () => {
    if (moves.length === 0 || isAnalyzing) return;
    exitVariation();
    setBotConfig((b) => ({ ...b, enabledWhite: false, enabledBlack: false }));
    analysisSignalRef.current = { cancelled: false };
    setIsAnalyzing(true);
    setEvaluatedMoves([]);
    const startPass1Depth = settings.quickScanOnly
      ? settings.quickScanDepth
      : Math.min(settings.quickScanDepth, settings.analysisDepth);
    setAnalysisProgress({
      phase: 'pass1',
      completed: 0,
      total: moves.length,
      currentDepth: startPass1Depth,
    });

    try {
      const finalEvaluated = await runTwoPassGameAnalysis({
        plies: moves,
        targetDepth: settings.analysisDepth,
        quickScanDepth: settings.quickScanDepth,
        quickScanOnly: settings.quickScanOnly,
        multiPv: settings.multiPv,
        analysisMode: settings.analysisMode,
        adaptiveMultiPv: settings.adaptiveMultiPv,
        adaptiveMultiPvThresholdCp: settings.adaptiveMultiPvThresholdCp,
        smartStageSkipping: settings.smartStageSkipping,
        openingReducedDepth: settings.openingReducedDepth,
        mopupReducedDepth: settings.mopupReducedDepth,
        maxNodesPerMove: settings.maxNodesPerMove,
        sessionId: `main-${Date.now()}`,
        signal: analysisSignalRef.current,
        onProgress: (p) => setAnalysisProgress(p),
        onMovesUpdated: (updated) => {
          setEvaluatedMoves(updated);
        },
      });

      if (!analysisSignalRef.current.cancelled && finalEvaluated.length > 0) {
        const wProf = buildPlayerStyleProfile(
          gameMeta.whiteName,
          finalEvaluated,
          'w',
          undefined,
          gameMeta.whiteElo,
          gameMeta.blackElo
        );
        const bProf = buildPlayerStyleProfile(
          gameMeta.blackName,
          finalEvaluated,
          'b',
          undefined,
          gameMeta.blackElo,
          gameMeta.whiteElo
        );
        setCurrentWhiteProfile(wProf);
        setCurrentBlackProfile(bProf);

        // Play celebratory chime if game has Brilliant, True Brilliant, or Etude Brilliant
        const hasBrilliant = finalEvaluated.some(
          (m) =>
            m.classification === 'true_brilliant' ||
            m.classification === 'brilliant' ||
            m.classification === 'etude_brilliant'
        );
        if (hasBrilliant) soundEngine.play('brilliant');

        // Persist analyzed game record locally
        const chess = new Chess(initialFen);
        for (const m of moves) {
          chess.move({ from: m.from, to: m.to, promotion: m.uci[4] });
        }
        const record: SavedGameRecord = {
          id: `game-${Date.now()}`,
          title: gameMeta.title,
          whiteName: gameMeta.whiteName,
          blackName: gameMeta.blackName,
          whiteElo: gameMeta.whiteElo,
          blackElo: gameMeta.blackElo,
          opening: gameMeta.opening,
          result: gameMeta.result,
          pgn: chess.pgn(),
          createdAt: Date.now(),
          targetDepth: settings.quickScanOnly ? settings.quickScanDepth : settings.analysisDepth,
          evaluatedMoves: finalEvaluated,
          whiteProfile: wProf,
          blackProfile: bProf,
          sideBranches: sideBranches.length > 0 ? sideBranches : undefined,
        };
        setActiveSavedGameId(record.id);
        setSavedGames((prev) => {
          const next = [record, ...prev];
          saveGames(next);
          return next;
        });
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Cumulative profile saving (tracks individual game contributions)
  const handleSaveProfileCumulative = (incoming: PlayerStyleProfile, side: 'w' | 'b') => {
    const meta = {
      sourceGameId: activeSavedGameId ?? undefined,
      gameTitle: gameMeta.title || `${gameMeta.whiteName} — ${gameMeta.blackName}`,
      opponentName: side === 'w' ? gameMeta.blackName : gameMeta.whiteName,
      color: side,
    };
    setSavedProfiles((prev) => {
      const idx = prev.findIndex(
        (p) => p.playerName.toLowerCase() === incoming.playerName.toLowerCase()
      );
      let next: PlayerStyleProfile[];
      if (idx >= 0) {
        const updated = addContributionToProfile(prev[idx], incoming, meta);
        next = [...prev];
        next[idx] = updated;
      } else {
        const created = addContributionToProfile(null, incoming, meta, `saved-${Date.now()}`);
        next = [created, ...prev];
      }
      saveProfiles(next);
      return next;
    });
  };

  const handleDeleteProfileContribution = (profileId: string, contributionId: string) => {
    setSavedProfiles((prev) => {
      const next: PlayerStyleProfile[] = [];
      for (const p of prev) {
        if (p.id !== profileId) {
          next.push(p);
          continue;
        }
        const rebuilt = removeContributionFromProfile(p, contributionId);
        if (rebuilt) next.push(rebuilt);
      }
      saveProfiles(next);
      return next;
    });
  };

  const handleDeleteSavedProfile = (id: string) => {
    setSavedProfiles((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveProfiles(next);
      return next;
    });
  };

  const handleRecalculateProfileFromHistory = (id: string) => {
    setSavedProfiles((prev) => {
      const next = prev.map((p) => {
        if (p.id !== id) return p;
        const { profile: updated } = recalculateProfileFromHistory(p, savedGames);
        return updated;
      });
      saveProfiles(next);
      return next;
    });
  };

  const handleDismissProfileConflict = (id: string) => {
    setSavedProfiles((prev) => {
      const next = prev.map((p) => (p.id === id ? dismissProfileConflict(p) : p));
      saveProfiles(next);
      return next;
    });
  };

  const handleUpdateSavedGameMeta = (
    id: string,
    patch: {
      title: string;
      whiteName: string;
      blackName: string;
      whiteElo?: number;
      blackElo?: number;
    }
  ) => {
    setSavedGames((prev) => {
      const next = prev.map((g) => {
        if (g.id !== id) return g;
        return {
          ...g,
          title: patch.title,
          whiteName: patch.whiteName,
          blackName: patch.blackName,
          whiteElo: patch.whiteElo,
          blackElo: patch.blackElo,
          whiteProfile: g.whiteProfile
            ? { ...g.whiteProfile, playerName: patch.whiteName, pgnElo: patch.whiteElo }
            : undefined,
          blackProfile: g.blackProfile
            ? { ...g.blackProfile, playerName: patch.blackName, pgnElo: patch.blackElo }
            : undefined,
        };
      });
      saveGames(next);
      return next;
    });

    if (activeSavedGameId === id) {
      setGameMeta((prev) => ({
        ...prev,
        title: patch.title,
        whiteName: patch.whiteName,
        blackName: patch.blackName,
        whiteElo: patch.whiteElo,
        blackElo: patch.blackElo,
      }));
      setCurrentWhiteProfile((p) =>
        p ? { ...p, playerName: patch.whiteName, pgnElo: patch.whiteElo } : null
      );
      setCurrentBlackProfile((p) =>
        p ? { ...p, playerName: patch.blackName, pgnElo: patch.blackElo } : null
      );
    }
  };

  const handleUpdateActiveGameMeta = (patch: {
    title: string;
    whiteName: string;
    blackName: string;
    whiteElo?: number;
    blackElo?: number;
  }) => {
    setGameMeta((prev) => ({
      ...prev,
      title: patch.title,
      whiteName: patch.whiteName,
      blackName: patch.blackName,
      whiteElo: patch.whiteElo,
      blackElo: patch.blackElo,
    }));
    setCurrentWhiteProfile((p) =>
      p ? { ...p, playerName: patch.whiteName, pgnElo: patch.whiteElo } : null
    );
    setCurrentBlackProfile((p) =>
      p ? { ...p, playerName: patch.blackName, pgnElo: patch.blackElo } : null
    );
    if (activeSavedGameId) {
      handleUpdateSavedGameMeta(activeSavedGameId, patch);
    }
  };

  const handleRenameProfile = (
    profile: PlayerStyleProfile,
    newName: string,
    target: 'current-w' | 'current-b' | 'saved'
  ) => {
    const clean = newName.trim();
    if (!clean) return;
    if (target === 'current-w') {
      handleUpdateActiveGameMeta({
        title: gameMeta.title,
        whiteName: clean,
        blackName: gameMeta.blackName,
        whiteElo: gameMeta.whiteElo,
        blackElo: gameMeta.blackElo,
      });
      return;
    }
    if (target === 'current-b') {
      handleUpdateActiveGameMeta({
        title: gameMeta.title,
        whiteName: gameMeta.whiteName,
        blackName: clean,
        whiteElo: gameMeta.whiteElo,
        blackElo: gameMeta.blackElo,
      });
      return;
    }
    setSavedProfiles((prev) => {
      const next = prev.map((p) =>
        p.id === profile.id ? { ...p, playerName: clean, updatedAt: Date.now() } : p
      );
      saveProfiles(next);
      return next;
    });
  };

  const openMetaEditor = () => {
    setDraftMetaTitle(gameMeta.title);
    setDraftMetaWhite(gameMeta.whiteName);
    setDraftMetaBlack(gameMeta.blackName);
    setDraftMetaWhiteElo(gameMeta.whiteElo ? String(gameMeta.whiteElo) : '');
    setDraftMetaBlackElo(gameMeta.blackElo ? String(gameMeta.blackElo) : '');
    setEditingMetaOpen((v) => !v);
  };

  const commitMetaEditor = () => {
    const parseElo = (s: string) => {
      const n = parseInt(s.trim(), 10);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };
    const whiteName = draftMetaWhite.trim() || 'Белые';
    const blackName = draftMetaBlack.trim() || 'Чёрные';
    const title = draftMetaTitle.trim() || `${whiteName} — ${blackName}`;
    handleUpdateActiveGameMeta({
      title,
      whiteName,
      blackName,
      whiteElo: parseElo(draftMetaWhiteElo),
      blackElo: parseElo(draftMetaBlackElo),
    });
    setEditingMetaOpen(false);
  };

  const handleOpenSavedGame = (record: SavedGameRecord) => {
    handleLoadPgn(record.pgn, record.title, {
      whiteName: record.whiteName,
      blackName: record.blackName,
    });
    setActiveSavedGameId(record.id);
    setGameMeta((prev) => ({
      ...prev,
      title: record.title,
      whiteName: record.whiteName,
      blackName: record.blackName,
      whiteElo: record.whiteElo ?? prev.whiteElo,
      blackElo: record.blackElo ?? prev.blackElo,
    }));
    setEvaluatedMoves(record.evaluatedMoves);
    setCurrentWhiteProfile(record.whiteProfile || null);
    setCurrentBlackProfile(record.blackProfile || null);
    setSideBranches(record.sideBranches ? [...record.sideBranches] : []);
    setActiveTab('analysis');
  };

  const handleDeleteSavedGame = (id: string) => {
    if (activeSavedGameId === id) setActiveSavedGameId(null);
    setSavedGames((prev) => {
      const next = prev.filter((g) => g.id !== id);
      saveGames(next);
      return next;
    });
  };

  const handleClearHistory = () => {
    setActiveSavedGameId(null);
    setSavedGames([]);
    saveGames([]);
  };

  const handleEnqueueBatch = (
    games: Array<{
      title: string;
      whiteName: string;
      blackName: string;
      whiteElo?: number;
      blackElo?: number;
      opening?: string;
      result?: string;
      pgn: string;
      targetDepth?: number;
      analysisMode?: AnalysisMode;
      adaptiveMultiPv?: boolean;
      smartStageSkipping?: boolean;
      maxNodesPerMove?: number;
      addToProfilePlayerName?: string;
      addToProfileColor?: 'w' | 'b';
    }>,
    targetDepth: number
  ) => {
    analysisQueueService.enqueueGames(games, targetDepth);
  };

  const handleBulkAddToProfile = (
    gameIds: string[],
    targetPlayerName: string,
    forcedSide?: 'w' | 'b'
  ) => {
    const cleanName = targetPlayerName.trim();
    if (!cleanName) return;

    let profiles = loadSavedProfiles();
    let targetProf = profiles.find(
      (p) => p.playerName.toLowerCase() === cleanName.toLowerCase()
    );

    for (const gId of gameIds) {
      const game = savedGames.find((g) => g.id === gId);
      if (!game) continue;

      let side: 'w' | 'b' = 'w';
      if (forcedSide) {
        side = forcedSide;
      } else if (game.blackName.toLowerCase().includes(cleanName.toLowerCase())) {
        side = 'b';
      } else {
        side = 'w';
      }

      const sideProfile =
        side === 'w'
          ? game.whiteProfile ??
            buildPlayerStyleProfile(
              game.whiteName,
              game.evaluatedMoves,
              'w',
              undefined,
              game.whiteElo,
              game.blackElo
            )
          : game.blackProfile ??
            buildPlayerStyleProfile(
              game.blackName,
              game.evaluatedMoves,
              'b',
              undefined,
              game.blackElo,
              game.whiteElo
            );

      const meta = {
        sourceGameId: game.id,
        gameTitle: game.title,
        opponentName: side === 'w' ? game.blackName : game.whiteName,
        color: side,
        pgnElo: side === 'w' ? game.whiteElo : game.blackElo,
      };

      targetProf = addContributionToProfile(
        targetProf || null,
        sideProfile,
        meta,
        targetProf ? undefined : `prof-${Date.now()}`
      );
    }

    if (targetProf) {
      const exists = profiles.some((p) => p.id === targetProf!.id);
      let next: PlayerStyleProfile[];
      if (exists) {
        next = profiles.map((p) => (p.id === targetProf!.id ? targetProf! : p));
      } else {
        next = [...profiles, targetProf];
      }
      saveProfiles(next);
      setSavedProfiles(next);
    }
  };

  const handleBulkRemoveFromProfiles = (gameIds: string[]) => {
    const idSet = new Set(gameIds);
    const profiles = loadSavedProfiles();
    const nextProfiles: PlayerStyleProfile[] = [];

    for (const p of profiles) {
      if (!p.gameContributions || p.gameContributions.length === 0) {
        nextProfiles.push(p);
        continue;
      }
      const remaining = p.gameContributions.filter(
        (c) => !c.sourceGameId || !idSet.has(c.sourceGameId)
      );
      if (remaining.length === 0 && (!p.legacyAggregate || p.legacyAggregate.gamesCount === 0)) {
        continue;
      }
      if (remaining.length === p.gameContributions.length) {
        nextProfiles.push(p);
      } else {
        const updated = rebuildProfileFromContributions(
          { id: p.id, playerName: p.playerName, pgnElo: p.pgnElo },
          remaining,
          p.legacyAggregate
        );
        nextProfiles.push(updated);
      }
    }

    saveProfiles(nextProfiles);
    setSavedProfiles(nextProfiles);
  };

  const handleBulkDeleteGames = (gameIds: string[]) => {
    const idSet = new Set(gameIds);
    const nextGames = savedGames.filter((g) => !idSet.has(g.id));
    saveGames(nextGames);
    setSavedGames(nextGames);
    handleBulkRemoveFromProfiles(gameIds);
  };

  const handleToggleGameInProfile = (
    game: SavedGameRecord,
    targetPlayerName: string,
    side: 'w' | 'b'
  ) => {
    const cleanName = targetPlayerName.trim().toLowerCase();
    const profiles = loadSavedProfiles();
    const targetProf = profiles.find((p) => p.playerName.toLowerCase() === cleanName);

    const existingContrib = targetProf?.gameContributions?.find(
      (c) => c.sourceGameId === game.id && c.color === side
    );

    if (existingContrib && targetProf) {
      const updated = removeContributionFromProfile(targetProf, existingContrib.contributionId);
      let next: PlayerStyleProfile[];
      if (updated) {
        next = profiles.map((p) => (p.id === targetProf.id ? updated : p));
      } else {
        next = profiles.filter((p) => p.id !== targetProf.id);
      }
      saveProfiles(next);
      setSavedProfiles(next);
    } else {
      handleBulkAddToProfile([game.id], targetPlayerName, side);
    }
  };

  const handleUseProfileInBot = (
    profile: PlayerStyleProfile,
    side: 'w' | 'b',
    options?: {
      mode?: ProfilePlayMode;
      variantId?: string;
      customContributionIds?: string[];
      resolvedAccuracy?: number;
    }
  ) => {
    const resolvedId =
      profile.id === currentWhiteProfile?.id
        ? '__curr_white__'
        : profile.id === currentBlackProfile?.id
          ? '__curr_black__'
          : profile.id;
    const acc = options?.resolvedAccuracy ?? Math.round(profile.calibratedAccuracy);
    const mode = options?.mode ?? 'base';
    const variantId = options?.variantId ?? 'unified';
    const customIds = options?.customContributionIds;

    setBotConfig((prev) =>
      side === 'w'
        ? {
            ...prev,
            whiteProfileId: resolvedId,
            whiteProfileMode: mode,
            whiteVariantId: variantId,
            whiteCustomContributionIds: customIds ?? prev.whiteCustomContributionIds,
            whiteTargetAccuracy: acc,
          }
        : {
            ...prev,
            blackProfileId: resolvedId,
            blackProfileMode: mode,
            blackVariantId: variantId,
            blackCustomContributionIds: customIds ?? prev.blackCustomContributionIds,
            blackTargetAccuracy: acc,
          }
    );
    setActiveTab('bots');
  };

  const handleContinueWithBotsFromCurrent = () => {
    stopRunningAnalysis();
    const turn = currentChess.turn();
    // Pre-populate profiles if analyzed
    setBotConfig((prev) => ({
      ...prev,
      enabledWhite: turn === 'w',
      enabledBlack: turn === 'b',
      whiteProfileId: currentWhiteProfile ? '__curr_white__' : prev.whiteProfileId,
      blackProfileId: currentBlackProfile ? '__curr_black__' : prev.blackProfileId,
      whiteTargetAccuracy: currentWhiteProfile
        ? Math.round(currentWhiteProfile.calibratedAccuracy)
        : prev.whiteTargetAccuracy,
      blackTargetAccuracy: currentBlackProfile
        ? Math.round(currentBlackProfile.calibratedAccuracy)
        : prev.blackTargetAccuracy,
    }));
    setActiveTab('bots');
  };

  const activeTakeoverPly =
    isInVariation && variationAnchorPly !== null ? variationAnchorPly + variationStep : currentPly;

  const evaluatedMovesBeforeTakeover = useMemo(() => {
    const cutoff = isInVariation && variationAnchorPly !== null ? variationAnchorPly : currentPly;
    return evaluatedMoves.filter((m) => m.ply <= cutoff);
  }, [evaluatedMoves, isInVariation, variationAnchorPly, currentPly]);

  const triggerSingleBotMove = useCallback(async () => {
    if (isBotThinking || currentChess.isGameOver() || isThreefoldRepetition) return;
    setIsBotThinking(true);
    try {
      const side = currentChess.turn();
      const allProfiles = [
        ...(currentWhiteProfile ? [{ ...currentWhiteProfile, id: '__curr_white__' }] : []),
        ...(currentBlackProfile ? [{ ...currentBlackProfile, id: '__curr_black__' }] : []),
        ...savedProfiles,
      ];
      const activePly = activeTakeoverPly;

      const decision = await chooseAdaptiveBotMove({
        fen: currentFen,
        side,
        botConfig,
        dbConfig,
        profiles: allProfiles,
        plyNumber: activePly + 1,
        recentFens,
        pgnElo: side === 'w' ? gameMeta.whiteElo : gameMeta.blackElo,
        opponentPgnElo: side === 'w' ? gameMeta.blackElo : gameMeta.whiteElo,
        evaluatedMovesBeforeTakeover,
        lastMove: currentMoveNode ? { from: currentMoveNode.from, to: currentMoveNode.to } : null,
      });

      if (decision.bookExhausted && botConfig.useOpeningBookFromDb) {
        setBookStatusMessage(
          'Выход за пределы базы — теория закончилась. Бот переключился на движок.'
        );
      } else if (decision.source === 'database') {
        setBookStatusMessage(
          `Внутри дебютной базы (${decision.openingName || 'Теория'} · ${decision.bookGamesCount?.toLocaleString('ru-RU')} партий).`
        );
      }

      const from = decision.uci.slice(0, 2);
      const to = decision.uci.slice(2, 4);
      const promo = decision.uci.length > 4 ? decision.uci[4] : undefined;
      applyMoveOnBoard(from, to, promo);

      setBotLog((prev) => [
        `Ход ${Math.floor(activePly / 2) + 1}${side === 'w' ? '.' : '...'} ${decision.san} — ${decision.explanation}`,
        ...prev.slice(0, 24),
      ]);
    } finally {
      setIsBotThinking(false);
    }
  }, [
    isBotThinking,
    currentChess,
    isThreefoldRepetition,
    currentWhiteProfile,
    currentBlackProfile,
    savedProfiles,
    activeTakeoverPly,
    currentFen,
    botConfig,
    dbConfig,
    recentFens,
    gameMeta.whiteElo,
    gameMeta.blackElo,
    evaluatedMovesBeforeTakeover,
    currentMoveNode,
    applyMoveOnBoard,
  ]);

  // Auto-play loop for active bots
  useEffect(() => {
    if (isAnalyzing || isBotThinking || currentChess.isGameOver() || isThreefoldRepetition) return;
    const turn = currentChess.turn();
    const shouldMove =
      (turn === 'w' && botConfig.enabledWhite) || (turn === 'b' && botConfig.enabledBlack);
    if (!shouldMove) return;

    const timer = window.setTimeout(() => {
      triggerSingleBotMove();
    }, botConfig.moveDelayMs);

    return () => window.clearTimeout(timer);
  }, [
    currentFen,
    isAnalyzing,
    isBotThinking,
    currentChess,
    isThreefoldRepetition,
    botConfig.enabledWhite,
    botConfig.enabledBlack,
    botConfig.moveDelayMs,
    triggerSingleBotMove,
  ]);

  const handleCopyFen = () => {
    navigator.clipboard?.writeText(currentFen).catch(() => {});
    setCopiedFen(true);
    setTimeout(() => setCopiedFen(false), 1500);
  };

  const turn = currentChess.turn();
  const isGameOver = currentChess.isGameOver() || isThreefoldRepetition;
  const gameOverLabel = currentChess.isCheckmate()
    ? `Мат · Победили ${turn === 'w' ? 'Чёрные' : 'Белые'}`
    : currentChess.isStalemate()
      ? 'Пат · Ничья'
      : isThreefoldRepetition
        ? 'Ничья · Троекратное повторение'
        : currentChess.isDraw()
          ? 'Ничья'
          : null;

  const isBoardInteractive =
    !isAnalyzing &&
    !isBotThinking &&
    !((turn === 'w' && botConfig.enabledWhite) || (turn === 'b' && botConfig.enabledBlack));

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* 3-Zone Top Bar Contract */}
      <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            onClick={() => setActiveTab('analysis')}
            className="font-display text-lg font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            Ладья Анализ
          </button>

          {/* Zone 2: 5 Single-line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'analysis' as ActiveTab, label: 'Анализ партии' },
                { id: 'history' as ActiveTab, label: 'История партий' },
                { id: 'profile' as ActiveTab, label: 'Профиль и статы' },
                { id: 'bots' as ActiveTab, label: 'Адаптивные боты' },
                { id: 'database' as ActiveTab, label: 'База и дебюты' },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                onClick={() => setActiveTab(nav.id)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === nav.id
                    ? 'border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              onClick={() => setLoadModalOpen(true)}
              className="px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-text)] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Загрузить партию
            </button>
          </div>
        </div>

        {/* Mobile Nav Row */}
        <div className="md:hidden flex items-center gap-2 px-4 pb-2 overflow-x-auto border-t border-[var(--border-hairline)]">
          {(
            [
              { id: 'analysis' as ActiveTab, label: 'Анализ' },
              { id: 'history' as ActiveTab, label: 'История' },
              { id: 'profile' as ActiveTab, label: 'Профиль' },
              { id: 'bots' as ActiveTab, label: 'Боты' },
              { id: 'database' as ActiveTab, label: 'База' },
            ] as const
          ).map((nav) => (
            <button
              key={nav.id}
              onClick={() => setActiveTab(nav.id)}
              className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap rounded ${
                activeTab === nav.id
                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {nav.label}
            </button>
          ))}
        </div>
      </header>

      {/* Background Analysis Queue Bar */}
      <AnalysisQueueWidget
        items={queueItems}
        isPaused={queueIsPaused}
        onOpenQueueModal={() => setQueueModalOpen(true)}
      />

      {/* Workspace Sub-Toolbar */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] min-w-0">
            <span className="font-semibold text-[var(--text-primary)] truncate max-w-[300px]">
              {gameMeta.title}
            </span>
            <span aria-hidden="true">·</span>
            <button
              onClick={openMetaEditor}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors text-left"
              title="Изменить имена игроков, Elo и название партии"
            >
              <span>
                {gameMeta.whiteName}
                {gameMeta.whiteElo ? ` (${gameMeta.whiteElo})` : ''} — {gameMeta.blackName}
                {gameMeta.blackElo ? ` (${gameMeta.blackElo})` : ''}
              </span>
              <Pencil className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            </button>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{gameOverLabel || gameMeta.result}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={openMetaEditor}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs whitespace-nowrap transition-colors ${
                editingMetaOpen
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]'
              }`}
              title="Быстро изменить имена, рейтинг и название партии"
            >
              <Pencil className="w-3.5 h-3.5" />
              Имена
            </button>

            <button
              onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs whitespace-nowrap"
              title="Перевернуть доску (F)"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              Доска
            </button>

            <button
              onClick={handleCopyFen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs whitespace-nowrap"
              title="Скопировать текущий FEN"
            >
              {copiedFen ? <Check className="w-3.5 h-3.5 text-[var(--accent-primary)]" /> : <Copy className="w-3.5 h-3.5" />}
              FEN
            </button>

            <button
              onClick={() =>
                setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }))
              }
              className="p-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]"
              title={settings.soundEnabled ? 'Выключить звук' : 'Включить звук'}
            >
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4 text-[var(--text-muted)]" />
              )}
            </button>

            <button
              onClick={() => setSettingsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Темы и настройки
            </button>
          </div>
        </div>

        {/* Inline Quick Player & Title Editor */}
        {editingMetaOpen && (
          <div
            className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitMetaEditor();
              if (e.key === 'Escape') setEditingMetaOpen(false);
            }}
          >
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                value={draftMetaWhite}
                onChange={(e) => setDraftMetaWhite(e.target.value)}
                placeholder="Имя Белых"
                className="w-36 sm:w-44 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
              <input
                type="number"
                value={draftMetaWhiteElo}
                onChange={(e) => setDraftMetaWhiteElo(e.target.value)}
                placeholder="Elo Б"
                className="w-20 px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
              <button
                type="button"
                onClick={() => {
                  setDraftMetaWhite(draftMetaBlack);
                  setDraftMetaBlack(draftMetaWhite);
                  setDraftMetaWhiteElo(draftMetaBlackElo);
                  setDraftMetaBlackElo(draftMetaWhiteElo);
                }}
                className="p-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                title="Поменять Белых и Чёрных местами"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
              <input
                type="text"
                value={draftMetaBlack}
                onChange={(e) => setDraftMetaBlack(e.target.value)}
                placeholder="Имя Чёрных"
                className="w-36 sm:w-44 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
              <input
                type="number"
                value={draftMetaBlackElo}
                onChange={(e) => setDraftMetaBlackElo(e.target.value)}
                placeholder="Elo Ч"
                className="w-20 px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
              <input
                type="text"
                value={draftMetaTitle}
                onChange={(e) => setDraftMetaTitle(e.target.value)}
                placeholder="Название партии"
                className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
              <button
                type="button"
                onClick={commitMetaEditor}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white font-semibold whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                Сохранить
              </button>
              <button
                type="button"
                onClick={() => setEditingMetaOpen(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                Отмена
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Studio Grid */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(340px,540px)_1fr] gap-6 items-start">
          {/* Left Sticky Board Column */}
          <div className="space-y-2.5 lg:sticky lg:top-4">
            {/* Top Player Strip */}
            <div className="flex items-center justify-between px-1 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={openMetaEditor}
                  className="font-semibold truncate hover:text-[var(--accent-primary)] transition-colors text-left"
                  title="Нажмите, чтобы изменить имя игрока"
                >
                  {orientation === 'w' ? gameMeta.blackName : gameMeta.whiteName}
                </button>
                {(orientation === 'w' ? gameMeta.blackElo : gameMeta.whiteElo) && (
                  <span className="font-mono-num text-[var(--text-muted)]">
                    {orientation === 'w' ? gameMeta.blackElo : gameMeta.whiteElo}
                  </span>
                )}
                {((orientation === 'w' && botConfig.enabledBlack) ||
                  (orientation === 'b' && botConfig.enabledWhite)) && (
                  <span className="text-[var(--accent-primary)] font-semibold">· Бот</span>
                )}
              </div>
              <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                {turn === (orientation === 'w' ? 'b' : 'w') && !isGameOver ? 'Ход...' : ''}
              </span>
            </div>

            {/* Eval Bar + Chessboard */}
            <div className="flex items-stretch gap-2.5">
              <div className="py-0.5 flex">
                <EvalBar
                  cp={evalBarScore.cp}
                  mate={evalBarScore.mate}
                  orientation={orientation}
                />
              </div>
              <div className="flex-1 min-w-0">
                <ChessBoard
                  fen={currentFen}
                  orientation={orientation}
                  boardTheme={settings.boardTheme}
                  pieceStyle={settings.pieceStyle}
                  lastMove={
                    currentMoveNode
                      ? { from: currentMoveNode.from, to: currentMoveNode.to }
                      : null
                  }
                  moveClassification={currentEvalNode?.classification ?? null}
                  arrows={boardArrows}
                  interactive={isBoardInteractive}
                  onMove={applyMoveOnBoard}
                />
              </div>
            </div>

            {/* Bottom Player Strip */}
            <div className="flex items-center justify-between px-1 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={openMetaEditor}
                  className="font-semibold truncate hover:text-[var(--accent-primary)] transition-colors text-left"
                  title="Нажмите, чтобы изменить имя игрока"
                >
                  {orientation === 'w' ? gameMeta.whiteName : gameMeta.blackName}
                </button>
                {(orientation === 'w' ? gameMeta.whiteElo : gameMeta.blackElo) && (
                  <span className="font-mono-num text-[var(--text-muted)]">
                    {orientation === 'w' ? gameMeta.whiteElo : gameMeta.blackElo}
                  </span>
                )}
                {((orientation === 'w' && botConfig.enabledWhite) ||
                  (orientation === 'b' && botConfig.enabledBlack)) && (
                  <span className="text-[var(--accent-primary)] font-semibold">· Бот</span>
                )}
              </div>
              <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                {turn === orientation && !isGameOver ? 'Ваш ход' : ''}
              </span>
            </div>

            {/* Variation Reminder Strip right under Board */}
            {isInVariation && (
              <div className="px-3 py-2 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <GitBranch className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    Проверка варианта · основная партия сохранена
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={handlePromoteVariation}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap"
                    title="Сделать этот вариант основной линией"
                  >
                    <ArrowUpRight className="w-3 h-3" />
                    Основным
                  </button>
                  <button
                    onClick={handleReturnFromVariationSaveBranch}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-[11px] font-semibold whitespace-nowrap"
                  >
                    <Undo2 className="w-3 h-3" />
                    Вернуться (сохр.)
                  </button>
                </div>
              </div>
            )}

            {/* Active Book Bot Reminder under Board */}
            {botConfig.useOpeningBookFromDb && (botConfig.enabledWhite || botConfig.enabledBlack) && (
              <div className="px-3 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <BookOpen className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <span className="truncate">
                  {bookStatusMessage ||
                    `Активна дебютная библиотека (${dbConfig.minElo}–${dbConfig.maxElo} Elo)`}
                </span>
              </div>
            )}
          </div>

          {/* Right Workspace Panel */}
          <div className="min-w-0">
            {activeTab === 'analysis' && (
              <div className="lg:h-[calc(100vh-140px)] min-h-[540px]">
                <AnalysisPanel
                  moves={moves}
                  evaluatedMoves={evaluatedMoves}
                  currentPly={currentPly}
                  onSelectPly={setCurrentPly}
                  onPlayUciMove={(uci) => {
                    if (uci.length < 4) return;
                    applyMoveOnBoard(uci.slice(0, 2), uci.slice(2, 4), uci.length > 4 ? uci[4] : undefined);
                  }}
                  isAnalyzing={isAnalyzing}
                  analysisProgress={analysisProgress}
                  targetDepth={settings.analysisDepth}
                  quickScanDepth={settings.quickScanDepth}
                  quickScanOnly={settings.quickScanOnly}
                  multiPv={settings.multiPv}
                  nativeEngineName={nativeEngineAvailable ? nativeEngineName : null}
                  liveLines={liveLines}
                  isLiveEvaluating={isLiveEvaluating}
                  whiteName={gameMeta.whiteName}
                  blackName={gameMeta.blackName}
                  whiteElo={gameMeta.whiteElo}
                  blackElo={gameMeta.blackElo}
                  openingTitle={gameMeta.opening}
                  whiteProfile={currentWhiteProfile}
                  blackProfile={currentBlackProfile}
                  onStartAnalysis={handleStartAnalysis}
                  onCancelAnalysis={stopRunningAnalysis}
                  onContinueWithBotsFromCurrent={handleContinueWithBotsFromCurrent}
                  onResetBoard={handleResetBoard}
                  onOpenProfileTab={() => setActiveTab('profile')}
                  variationAnchorPly={variationAnchorPly}
                  variationMoves={variationMoves}
                  variationStep={variationStep}
                  variationEvals={variationEvals}
                  isEvaluatingVariationMove={isEvaluatingVariationMove}
                  onSelectVariationStep={setVariationStep}
                  onExitVariation={exitVariation}
                  sideBranches={sideBranches}
                  onPromoteVariation={handlePromoteVariation}
                  onSaveVariationAsGame={handleSaveVariationAsGame}
                  onReturnFromVariationSaveBranch={handleReturnFromVariationSaveBranch}
                  onDeleteVariation={handleDeleteVariation}
                  onOpenSideBranch={handleOpenSideBranch}
                  onDeleteSideBranch={handleDeleteSideBranch}
                  onExportPgn={handleExportPgn}
                />
              </div>
            )}

            {activeTab === 'history' && (
              <HistoryPanel
                savedGames={savedGames}
                savedProfiles={savedProfiles}
                onOpenGame={handleOpenSavedGame}
                onDeleteGame={handleDeleteSavedGame}
                onUpdateGameMeta={handleUpdateSavedGameMeta}
                onClearHistory={handleClearHistory}
                onGoToAnalysis={() => setActiveTab('analysis')}
                onBulkAddToProfile={handleBulkAddToProfile}
                onBulkRemoveFromProfiles={handleBulkRemoveFromProfiles}
                onBulkDeleteGames={handleBulkDeleteGames}
                onToggleGameInProfile={handleToggleGameInProfile}
              />
            )}

            {activeTab === 'profile' && (
              <ProfilePanel
                currentWhiteProfile={currentWhiteProfile}
                currentBlackProfile={currentBlackProfile}
                savedProfiles={savedProfiles}
                onSaveProfileCumulative={handleSaveProfileCumulative}
                onDeleteSavedProfile={handleDeleteSavedProfile}
                onDeleteContribution={handleDeleteProfileContribution}
                onRecalculateProfileFromHistory={handleRecalculateProfileFromHistory}
                onDismissProfileConflict={handleDismissProfileConflict}
                onRenameProfile={handleRenameProfile}
                onUseInBot={handleUseProfileInBot}
              />
            )}

            {activeTab === 'bots' && (
              <BotsPanel
                botConfig={botConfig}
                onChangeBotConfig={setBotConfig}
                profiles={savedProfiles}
                currentWhiteProfile={currentWhiteProfile}
                currentBlackProfile={currentBlackProfile}
                pgnWhiteElo={gameMeta.whiteElo}
                pgnBlackElo={gameMeta.blackElo}
                evaluatedMovesBeforeTakeover={evaluatedMovesBeforeTakeover}
                dbConfig={dbConfig}
                currentFen={currentFen}
                isBotThinking={isBotThinking}
                bookStatusMessage={bookStatusMessage}
                botLog={botLog}
                turn={turn}
                isGameOver={isGameOver}
                onTriggerBotMoveNow={triggerSingleBotMove}
                onStopBots={() =>
                  setBotConfig((b) => ({ ...b, enabledWhite: false, enabledBlack: false }))
                }
                onRecalculateProfileFromHistory={handleRecalculateProfileFromHistory}
                onDismissProfileConflict={handleDismissProfileConflict}
              />
            )}

            {activeTab === 'database' && (
              <DatabasePanel
                currentFen={currentFen}
                dbConfig={dbConfig}
                onChangeDbConfig={setDbConfig}
                onPlayExplorerMove={(uci) => {
                  const from = uci.slice(0, 2);
                  const to = uci.slice(2, 4);
                  const promo = uci.length > 4 ? uci[4] : undefined;
                  applyMoveOnBoard(from, to, promo);
                }}
                onLoadPgn={(pgn, title) => {
                  handleLoadPgn(pgn, title);
                  setActiveTab('analysis');
                }}
                onEnableBookBot={() => {
                  setBotConfig((b) => ({
                    ...b,
                    useOpeningBookFromDb: true,
                    enabledBlack: orientation === 'w',
                    enabledWhite: orientation === 'b',
                  }));
                  setActiveTab('bots');
                }}
                savedGames={savedGames}
                onDeleteSavedGameFromHistory={handleDeleteSavedGame}
              />
            )}
          </div>
        </div>
      </main>

      <LoadGameModal
        open={loadModalOpen}
        onClose={() => setLoadModalOpen(false)}
        defaultSettings={settings}
        onLoadPgn={(pgn, title, customNames) => {
          handleLoadPgn(pgn, title, customNames);
          setActiveTab('analysis');
        }}
        onLoadFen={(fen, customNames) => {
          handleLoadFen(fen, customNames);
          setActiveTab('analysis');
        }}
        onEnqueueBatch={handleEnqueueBatch}
      />

      <QueueModal
        open={queueModalOpen}
        onClose={() => setQueueModalOpen(false)}
        items={queueItems}
        isPaused={queueIsPaused}
        onOpenGameFromHistory={(id) => {
          const found = savedGames.find((g) => g.id === id);
          if (found) {
            handleOpenSavedGame(found);
          }
        }}
      />

      <SettingsModal
        open={settingsModalOpen}
        onClose={() => {
          setSettingsModalOpen(false);
          stockfishService.getNativeStatus().then((st) => {
            setNativeEngineAvailable(st.available);
            setNativeEngineName(st.engineName);
          });
        }}
        settings={settings}
        onChangeSettings={setSettings}
        onDataImported={() => {
          setSettings(loadSettings());
          setDbConfig(loadDbConfig());
          setSavedProfiles(loadSavedProfiles());
          setSavedGames(loadSavedGames());
        }}
      />
    </div>
  );
}
