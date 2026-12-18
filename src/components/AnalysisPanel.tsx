import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Bot,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RotateCcw,
  BarChart3,
  ListTree,
  ArrowRight,
  Download,
  GitBranch,
  Check,
  Trash2,
  BookmarkPlus,
  ArrowUpRight,
  Save,
} from 'lucide-react';
import {
  EngineLine,
  EvaluatedMove,
  MoveClass,
  PlayerStyleProfile,
  SavedSideBranch,
  VariationNode,
} from '../types/chess';
import { AnalysisProgress } from '../services/gameAnalyzer';
import { MOVE_CLASS_META, ORDERED_MOVE_CLASSES } from '../utils/classifications';
import { EvalChart } from './EvalChart';

export interface DisplayMoveNode {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
}

interface AnalysisPanelProps {
  moves: DisplayMoveNode[];
  evaluatedMoves: EvaluatedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  onPlayUciMove?: (uci: string) => void;
  isAnalyzing: boolean;
  analysisProgress: AnalysisProgress | null;
  targetDepth: number;
  quickScanDepth: number;
  quickScanOnly: boolean;
  multiPv: number;
  nativeEngineName?: string | null;
  liveLines: EngineLine[];
  isLiveEvaluating: boolean;
  whiteName: string;
  blackName: string;
  whiteElo?: number;
  blackElo?: number;
  openingTitle?: string;
  whiteProfile: PlayerStyleProfile | null;
  blackProfile: PlayerStyleProfile | null;
  onStartAnalysis: () => void;
  onCancelAnalysis: () => void;
  onContinueWithBotsFromCurrent: () => void;
  onResetBoard: () => void;
  onOpenProfileTab: () => void;
  // Variation branch props
  variationAnchorPly: number | null;
  variationMoves: VariationNode[];
  variationStep: number;
  variationEvals: Record<number, EvaluatedMove>;
  isEvaluatingVariationMove: boolean;
  onSelectVariationStep: (step: number) => void;
  onExitVariation: () => void;
  // Saved branches & branch promotion
  sideBranches?: SavedSideBranch[];
  onPromoteVariation?: () => void;
  onSaveVariationAsGame?: () => void;
  onReturnFromVariationSaveBranch?: () => void;
  onDeleteVariation?: () => void;
  onOpenSideBranch?: (branchId: string) => void;
  onDeleteSideBranch?: (branchId: string) => void;
  // PGN export
  onExportPgn: (mode: 'clean' | 'annotated') => void;
}

function formatScore(cp: number, mate: number | null): string {
  if (mate !== null) return `M${mate > 0 ? '+' : ''}${mate}`;
  const val = cp / 100;
  return `${val > 0 ? '+' : ''}${val.toFixed(2)}`;
}

function phaseBarColor(pct: number | null): string {
  if (pct === null) return 'rgba(148, 163, 184, 0.22)';
  if (pct >= 88) return '#3f6212';
  if (pct >= 76) return '#4d5c33';
  if (pct >= 62) return '#6b5724';
  return '#7f3328';
}

interface DonutBreakdown {
  goodPct: number;
  inaccPct: number;
  badPct: number;
  total: number;
}

function computeDonutBreakdown(counts: Record<MoveClass, number>): DonutBreakdown {
  const goodClasses: MoveClass[] = [
    'true_brilliant',
    'brilliant',
    'etude_brilliant',
    'tactical_shot',
    'quiet_move',
    'great',
    'best',
    'theory',
    'solid',
    'good',
  ];
  const badClasses: MoveClass[] = ['mistake', 'blunder', 'missed_opportunity', 'missed_win'];

  let good = 0;
  for (const c of goodClasses) good += counts[c] || 0;
  const inacc = counts.inaccuracy || 0;
  let bad = 0;
  for (const c of badClasses) bad += counts[c] || 0;

  const total = Math.max(1, good + inacc + bad);
  return {
    goodPct: Number(((good / total) * 100).toFixed(1)),
    inaccPct: Number(((inacc / total) * 100).toFixed(1)),
    badPct: Number(((bad / total) * 100).toFixed(1)),
    total: good + inacc + bad,
  };
}

const QualityDonut: React.FC<{ label: string; breakdown: DonutBreakdown }> = ({
  label,
  breakdown,
}) => {
  const r = 34;
  const c = 2 * Math.PI * r;
  const goodLen = (breakdown.goodPct / 100) * c;
  const inaccLen = (breakdown.inaccPct / 100) * c;
  const badLen = (breakdown.badPct / 100) * c;

  return (
    <div className="flex flex-col items-center gap-1.5 py-2">
      <div className="relative w-24 h-24">
        <svg viewBox="0 0 90 90" className="w-full h-full -rotate-90">
          <circle cx="45" cy="45" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="14" />
          {goodLen > 0 && (
            <circle
              cx="45"
              cy="45"
              r={r}
              fill="none"
              stroke="#22C55E"
              strokeWidth="14"
              strokeDasharray={`${goodLen} ${c - goodLen}`}
              strokeDashoffset={0}
            />
          )}
          {inaccLen > 0 && (
            <circle
              cx="45"
              cy="45"
              r={r}
              fill="none"
              stroke="#EAB308"
              strokeWidth="14"
              strokeDasharray={`${inaccLen} ${c - inaccLen}`}
              strokeDashoffset={-goodLen}
            />
          )}
          {badLen > 0 && (
            <circle
              cx="45"
              cy="45"
              r={r}
              fill="none"
              stroke="#EF4444"
              strokeWidth="14"
              strokeDasharray={`${badLen} ${c - badLen}`}
              strokeDashoffset={-(goodLen + inaccLen)}
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-xs font-bold font-mono-num text-[var(--text-primary)]">
            {breakdown.goodPct}%
          </span>
          <span className="text-[9px] text-[var(--text-muted)]">точных</span>
        </div>
      </div>
      <div className="text-[11px] font-medium text-[var(--text-secondary)] truncate max-w-[140px]">
        {label}
      </div>
      <div className="flex items-center gap-2 text-[10px] font-mono-num text-[var(--text-muted)]">
        <span className="text-emerald-400">{breakdown.goodPct}%</span>
        <span>·</span>
        <span className="text-amber-400">{breakdown.inaccPct}%</span>
        <span>·</span>
        <span className="text-red-400">{breakdown.badPct}%</span>
      </div>
    </div>
  );
};

export const AnalysisPanel: React.FC<AnalysisPanelProps> = ({
  moves,
  evaluatedMoves,
  currentPly,
  onSelectPly,
  onPlayUciMove,
  isAnalyzing,
  analysisProgress,
  targetDepth,
  quickScanDepth,
  quickScanOnly,
  multiPv,
  nativeEngineName,
  liveLines,
  isLiveEvaluating,
  whiteName,
  blackName,
  whiteElo,
  blackElo,
  openingTitle,
  whiteProfile,
  blackProfile,
  onStartAnalysis,
  onCancelAnalysis,
  onContinueWithBotsFromCurrent,
  onResetBoard,
  onOpenProfileTab,
  variationAnchorPly,
  variationMoves,
  variationStep,
  variationEvals,
  isEvaluatingVariationMove,
  onSelectVariationStep,
  onExitVariation,
  sideBranches = [],
  onPromoteVariation,
  onSaveVariationAsGame,
  onReturnFromVariationSaveBranch,
  onDeleteVariation,
  onOpenSideBranch,
  onDeleteSideBranch,
  onExportPgn,
}) => {
  const [subView, setSubView] = useState<'notation' | 'report'>('notation');
  const [onlyNotableMoves, setOnlyNotableMoves] = useState(false);
  const [pgnMenuOpen, setPgnMenuOpen] = useState(false);
  const [pgnDownloadedMode, setPgnDownloadedMode] = useState<'clean' | 'annotated' | null>(null);
  const pgnMenuRef = useRef<HTMLDivElement>(null);
  const notationContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pgnMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (pgnMenuRef.current && !pgnMenuRef.current.contains(e.target as Node)) {
        setPgnMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [pgnMenuOpen]);

  const evalByPly = useMemo(() => {
    const map = new Map<number, EvaluatedMove>();
    for (const em of evaluatedMoves) {
      map.set(em.ply, em);
    }
    return map;
  }, [evaluatedMoves]);

  const isInVariation = variationAnchorPly !== null && variationMoves.length > 0 && variationStep > 0;
  const activeVarNode = isInVariation ? variationMoves[variationStep - 1] ?? null : null;
  const activeVarEval = isInVariation ? variationEvals[variationStep] ?? null : null;
  const activeVarMeta = activeVarEval ? MOVE_CLASS_META[activeVarEval.classification] : null;

  const anchorMove =
    variationAnchorPly && variationAnchorPly > 0 ? moves[variationAnchorPly - 1] ?? null : null;
  const anchorLabel = anchorMove
    ? `${anchorMove.moveNumber}${anchorMove.color === 'w' ? '.' : '...'} ${anchorMove.san}`
    : 'нач. позиции';

  const activeEval = !isInVariation && currentPly > 0 ? evalByPly.get(currentPly) ?? null : null;
  const activeMeta = activeEval ? MOVE_CLASS_META[activeEval.classification] : null;

  // Group plies into full-move rows
  const moveRows = useMemo(() => {
    const rows: Array<{
      moveNumber: number;
      white?: DisplayMoveNode;
      black?: DisplayMoveNode;
    }> = [];

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (m.color === 'w') {
        rows.push({ moveNumber: m.moveNumber, white: m });
      } else {
        const last = rows[rows.length - 1];
        if (last && last.moveNumber === m.moveNumber && !last.black) {
          last.black = m;
        } else {
          rows.push({ moveNumber: m.moveNumber, black: m });
        }
      }
    }
    if (!onlyNotableMoves || evaluatedMoves.length === 0) return rows;

    const notableSet = new Set<MoveClass>([
      'true_brilliant',
      'brilliant',
      'etude_brilliant',
      'tactical_shot',
      'quiet_move',
      'great',
      'missed_opportunity',
      'missed_win',
      'mistake',
      'blunder',
      'inaccuracy',
    ]);
    return rows.filter((r) => {
      const wc = r.white ? evalByPly.get(r.white.ply)?.classification : undefined;
      const bc = r.black ? evalByPly.get(r.black.ply)?.classification : undefined;
      return (wc && notableSet.has(wc)) || (bc && notableSet.has(bc));
    });
  }, [moves, onlyNotableMoves, evaluatedMoves.length, evalByPly]);

  const keyMoments = useMemo(() => {
    return evaluatedMoves.filter(
      (m) =>
        m.classification === 'true_brilliant' ||
        m.classification === 'brilliant' ||
        m.classification === 'etude_brilliant' ||
        m.classification === 'tactical_shot' ||
        m.classification === 'quiet_move' ||
        m.classification === 'great' ||
        m.classification === 'missed_win' ||
        m.classification === 'missed_opportunity' ||
        m.classification === 'blunder'
    );
  }, [evaluatedMoves]);

  const importantMoves = useMemo(() => {
    return evaluatedMoves.filter(
      (m) =>
        m.classification === 'true_brilliant' ||
        m.classification === 'brilliant' ||
        m.classification === 'etude_brilliant' ||
        m.classification === 'tactical_shot' ||
        m.classification === 'quiet_move' ||
        m.classification === 'great' ||
        m.classification === 'missed_win' ||
        m.classification === 'missed_opportunity' ||
        m.classification === 'mistake' ||
        m.classification === 'blunder'
    );
  }, [evaluatedMoves]);

  const jumpImportantMove = (direction: -1 | 1) => {
    if (importantMoves.length === 0) return;
    if (isInVariation) onExitVariation();
    if (direction > 0) {
      const next = importantMoves.find((m) => m.ply > currentPly) || importantMoves[0];
      onSelectPly(next.ply);
    } else {
      const prevList = importantMoves.filter((m) => m.ply < currentPly);
      const prev = prevList.length > 0 ? prevList[prevList.length - 1] : importantMoves[importantMoves.length - 1];
      onSelectPly(prev.ply);
    }
  };

  useEffect(() => {
    if (subView !== 'notation') return;
    const container = notationContainerRef.current;
    if (!container) return;
    const targetPly = isInVariation && variationAnchorPly ? variationAnchorPly : currentPly;
    if (targetPly <= 0) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const activeBtn = container.querySelector<HTMLElement>(`[data-ply="${targetPly}"]`);
    if (activeBtn) {
      activeBtn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [currentPly, isInVariation, variationAnchorPly, subView, onlyNotableMoves]);

  const jumpToNextClass = (cls: MoveClass) => {
    const matches = evaluatedMoves.filter((m) => m.classification === cls);
    if (matches.length === 0) return;
    const next = matches.find((m) => m.ply > currentPly) || matches[0];
    if (isInVariation) onExitVariation();
    onSelectPly(next.ply);
  };

  const displayLines =
    !isInVariation && activeEval && activeEval.linesBefore.length > 0 && liveLines.length === 0
      ? activeEval.linesBefore
      : liveLines;

  const progressPct =
    analysisProgress && analysisProgress.total > 0
      ? Math.round((analysisProgress.completed / analysisProgress.total) * 100)
      : 0;

  const handleSelectExport = (mode: 'clean' | 'annotated') => {
    onExportPgn(mode);
    setPgnMenuOpen(false);
    setPgnDownloadedMode(mode);
    window.setTimeout(() => setPgnDownloadedMode(null), 1800);
  };

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col h-full overflow-hidden">
      {/* Top Action Strip */}
      <div className="px-4 py-3 border-b border-[var(--border-hairline)] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!isAnalyzing ? (
            <button
              onClick={onStartAnalysis}
              disabled={moves.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {quickScanOnly
                ? `Быстрый скан (гл. ${quickScanDepth})`
                : quickScanDepth < targetDepth
                  ? `Анализ (гл. ${quickScanDepth}→${targetDepth})`
                  : `Анализ (гл. ${targetDepth})`}
            </button>
          ) : (
            <button
              onClick={onCancelAnalysis}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-red-500/40 bg-red-500/15 text-red-300 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Square className="w-3.5 h-3.5" />
              Остановить анализ
            </button>
          )}

          {/* View Switcher: Notation vs Chessis Report */}
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)]">
            <button
              onClick={() => setSubView('notation')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subView === 'notation'
                  ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              Ходы и линии
            </button>
            <button
              onClick={() => setSubView('report')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subView === 'report'
                  ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Отчёт по партии
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {/* PGN Export Menu */}
            <div className="relative" ref={pgnMenuRef}>
              <button
                onClick={() => setPgnMenuOpen((o) => !o)}
                disabled={moves.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-medium disabled:opacity-45 whitespace-nowrap shrink-0"
                title="Скачать партию в формате PGN"
              >
                {pgnDownloadedMode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {pgnDownloadedMode ? 'Скачано' : 'PGN'}
              </button>

              {pgnMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-64 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl z-40 py-1">
                  <button
                    onClick={() => handleSelectExport('clean')}
                    className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] transition-colors space-y-0.5"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Чистый PGN
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Только заголовки и ходы без оценок
                    </div>
                  </button>
                  <button
                    onClick={() => evaluatedMoves.length > 0 && handleSelectExport('annotated')}
                    disabled={evaluatedMoves.length === 0}
                    className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] disabled:opacity-45 disabled:hover:bg-transparent transition-colors space-y-0.5 border-t border-[var(--border-hairline)]"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      С оценками и символами
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {evaluatedMoves.length > 0
                        ? 'Оценки Stockfish, !!, !!✧, ⚡, ◈, ?, разбор'
                        : 'Сначала запустите анализ партии'}
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={onContinueWithBotsFromCurrent}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-semibold whitespace-nowrap shrink-0"
              title="Передать текущую позицию адаптивным ботам для доигрывания"
            >
              <Bot className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              Доиграть
            </button>

            <button
              onClick={onResetBoard}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
              title="Начать новую пустую партию с начальной позиции"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Новая
            </button>
          </div>
        </div>

        {/* Progress Bar during Two-Pass Analysis */}
        {isAnalyzing && analysisProgress && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <span>
                {analysisProgress.phase === 'pass1'
                  ? `Проход 1 · Быстрый скан (гл. ${analysisProgress.currentDepth})`
                  : `Проход 2 · Уточнение критических ходов (гл. ${analysisProgress.currentDepth})`}
              </span>
              <span className="font-mono-num">
                {analysisProgress.completed}/{analysisProgress.total} ({progressPct}%)
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--bg-canvas)] overflow-hidden">
              <div
                className="h-full transition-all duration-200"
                style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent-primary)' }}
              />
            </div>
          </div>
        )}
      </div>

      {/* MAIN BODY: either Move-by-Move Studio or Chessis-style Full Report */}
      {subView === 'report' ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <EvalChart
            moves={evaluatedMoves}
            currentPly={currentPly}
            onSelectPly={(ply) => {
              if (isInVariation) onExitVariation();
              onSelectPly(ply);
            }}
            heightClass="h-32"
          />

          {!whiteProfile || !blackProfile ? (
            <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] p-5 text-center space-y-2">
              <div className="text-sm font-semibold">Отчёт по партии пока не сформирован</div>
              <p className="text-xs text-[var(--text-muted)]">
                Нажмите «Анализировать» выше, чтобы получить точность по фазам, оценку рейтинга (~Elo), таблицу ходов и титулы игроков.
              </p>
            </div>
          ) : (
            <>
              {/* Chessis Phase Accuracy Bars + Estimated Elo (White & Black) */}
              <div className="space-y-3">
                {(
                  [
                    {
                      side: 'w' as const,
                      name: whiteName,
                      elo: whiteElo,
                      prof: whiteProfile,
                    },
                    {
                      side: 'b' as const,
                      name: blackName,
                      elo: blackElo,
                      prof: blackProfile,
                    },
                  ] as const
                ).map(({ side, name, elo, prof }) => (
                  <div
                    key={side}
                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] p-3 space-y-2.5"
                  >
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { label: 'Дебют', val: prof.phaseAccuracies.opening },
                          { label: 'Миттельшпиль', val: prof.phaseAccuracies.middlegame },
                          { label: 'Эндшпиль', val: prof.phaseAccuracies.endgame },
                        ] as const
                      ).map((ph) => (
                        <div key={ph.label} className="space-y-1">
                          <div className="text-[10px] text-center text-[var(--text-muted)]">
                            {ph.label}
                          </div>
                          <div
                            className="h-6 rounded flex items-center justify-center text-xs font-bold font-mono-num text-white/95"
                            style={{ backgroundColor: phaseBarColor(ph.val) }}
                          >
                            {ph.val !== null ? `${ph.val}%` : '—'}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <span
                            className={`w-2.5 h-2.5 rounded-sm border border-black/30 shrink-0 ${
                              side === 'w' ? 'bg-neutral-100' : 'bg-neutral-800'
                            }`}
                          />
                          <span className="truncate">{name}</span>
                          {elo && (
                            <span className="font-mono-num text-[var(--text-muted)] font-normal">
                              ({elo})
                            </span>
                          )}
                        </div>
                        <button
                          onClick={onOpenProfileTab}
                          className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline truncate mt-0.5 text-left"
                        >
                          {prof.title} →
                        </button>
                      </div>

                      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs font-mono-num shrink-0">
                        <div title="Калиброванная точность ходов в партии">
                          <span className="text-[var(--text-muted)]">Точность </span>
                          <span className="font-bold text-[var(--text-primary)]">
                            {prof.calibratedAccuracy}%
                          </span>
                        </div>
                        <div title="Общая сила (потолок): какой уровень не смог бы сыграть в этих позициях сильнее">
                          <span className="text-[var(--text-muted)]">Общая </span>
                          <span className="font-bold text-[var(--accent-primary)]">
                            ~{prof.literalElo ?? prof.estimatedElo}
                          </span>
                        </div>
                        <div title="Базовая сила (минимум): какой уровень справился бы с этими позициями с учётом их сложности и сопротивления соперника">
                          <span className="text-[var(--text-muted)]">База </span>
                          <span className="font-semibold text-[var(--text-secondary)]">
                            ~{prof.estimatedElo}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {openingTitle && (
                <div className="text-center text-xs text-[var(--text-secondary)] py-1 border-y border-[var(--border-hairline)]">
                  Дебют: <span className="font-semibold text-[var(--text-primary)]">{openingTitle}</span>
                </div>
              )}

              {/* Chessis 3-column Interactive Move Breakdown Table */}
              <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] overflow-hidden">
                <div className="grid grid-cols-[1fr_1.6fr_1fr] items-center px-3 py-2 border-b border-[var(--border-hairline)] text-[11px] font-bold bg-[var(--bg-canvas)]">
                  <div className="text-center truncate">
                    {whiteName}
                    {whiteElo ? ` (${whiteElo})` : ''}
                  </div>
                  <div className="text-center text-[var(--text-muted)]">Ходы</div>
                  <div className="text-center truncate">
                    {blackName}
                    {blackElo ? ` (${blackElo})` : ''}
                  </div>
                </div>

                <div className="divide-y divide-[var(--border-hairline)]">
                  {ORDERED_MOVE_CLASSES.map((cls) => {
                    const meta = MOVE_CLASS_META[cls];
                    const wc = whiteProfile.moveCounts[cls] || 0;
                    const bc = blackProfile.moveCounts[cls] || 0;
                    const hasAny = wc > 0 || bc > 0;
                    return (
                      <button
                        key={cls}
                        onClick={() => hasAny && jumpToNextClass(cls)}
                        disabled={!hasAny}
                        title={hasAny ? `Перейти к ходу категории «${meta.label}»` : meta.shortDesc}
                        className={`w-full grid grid-cols-[1fr_1.6fr_1fr] items-center px-3 py-1.5 text-xs transition-colors ${
                          hasAny
                            ? 'hover:bg-[var(--bg-hover)] cursor-pointer'
                            : 'opacity-45 cursor-default'
                        }`}
                      >
                        <span className="font-mono-num font-bold text-center">{wc}</span>
                        <span className="flex items-center justify-center gap-2 min-w-0">
                          <span
                            className="w-6 h-5 rounded flex items-center justify-center font-mono-num text-[10px] font-extrabold text-neutral-950 shrink-0"
                            style={{ backgroundColor: meta.color }}
                          >
                            {meta.symbol}
                          </span>
                          <span className="truncate text-[var(--text-primary)]">{meta.label}</span>
                        </span>
                        <span className="font-mono-num font-bold text-center">{bc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] p-2">
                <QualityDonut
                  label={whiteName}
                  breakdown={computeDonutBreakdown(whiteProfile.moveCounts)}
                />
                <QualityDonut
                  label={blackName}
                  breakdown={computeDonutBreakdown(blackProfile.moveCounts)}
                />
              </div>

              {keyMoments.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[var(--text-secondary)]">
                    Ключевые моменты (клик — показать на доске)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {keyMoments.map((km) => {
                      const meta = MOVE_CLASS_META[km.classification];
                      return (
                        <button
                          key={km.ply}
                          onClick={() => {
                            if (isInVariation) onExitVariation();
                            onSelectPly(km.ply);
                            setSubView('notation');
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-mono-num transition-colors ${
                            !isInVariation && currentPly === km.ply
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <span className="font-extrabold" style={{ color: meta.color }}>
                            {meta.symbol}
                          </span>
                          <span>
                            {km.moveNumber}
                            {km.color === 'w' ? '.' : '...'} {km.san}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {/* Compact Summary Strip */}
          {whiteProfile && blackProfile && (
            <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-mono-num">
                <span title="Точность · Общая сила (потолок) / Базовая сила (минимум)">
                  <span className="text-[var(--text-muted)]">Б: </span>
                  <span className="font-bold">{whiteProfile.calibratedAccuracy}%</span>{' '}
                  <span className="text-[var(--accent-primary)] font-semibold">
                    ~{whiteProfile.literalElo ?? whiteProfile.estimatedElo}
                  </span>
                  <span className="text-[var(--text-muted)]"> / баз. ~{whiteProfile.estimatedElo}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span title="Точность · Общая сила (потолок) / Базовая сила (минимум)">
                  <span className="text-[var(--text-muted)]">Ч: </span>
                  <span className="font-bold">{blackProfile.calibratedAccuracy}%</span>{' '}
                  <span className="text-[var(--accent-primary)] font-semibold">
                    ~{blackProfile.literalElo ?? blackProfile.estimatedElo}
                  </span>
                  <span className="text-[var(--text-muted)]"> / баз. ~{blackProfile.estimatedElo}</span>
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setSubView('report')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap"
                >
                  Полный отчёт
                  <ArrowRight className="w-3 h-3" />
                </button>
                <button
                  onClick={onOpenProfileTab}
                  className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                >
                  16 статов →
                </button>
              </div>
            </div>
          )}

          {/* Eval Chart */}
          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)]">
            <EvalChart
              moves={evaluatedMoves}
              currentPly={currentPly}
              onSelectPly={(ply) => {
                if (isInVariation) onExitVariation();
                onSelectPly(ply);
              }}
              heightClass="h-24"
              showPhaseLabels={false}
            />
          </div>

          {/* Interactive Variation Branch Panel */}
          {isInVariation && activeVarNode && (
            <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--accent-soft)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <GitBranch className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                  <span>Вариант от {anchorLabel}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() =>
                      variationStep > 1
                        ? onSelectVariationStep(variationStep - 1)
                        : onExitVariation()
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[11px] font-medium whitespace-nowrap"
                  >
                    Шаг назад
                  </button>
                  {onPromoteVariation && (
                    <button
                      onClick={onPromoteVariation}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap"
                      title="Сохранить старую основную линию как отдельную партию и сделать этот вариант основным"
                    >
                      <ArrowUpRight className="w-3 h-3" />
                      Сделать основным
                    </button>
                  )}
                  {onReturnFromVariationSaveBranch && (
                    <button
                      onClick={onReturnFromVariationSaveBranch}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-[11px] font-semibold whitespace-nowrap"
                      title="Вернуться к основной линии, сохранив этот вариант как ветку"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      Вернуться (сохр. ветку)
                    </button>
                  )}
                  {onSaveVariationAsGame && (
                    <button
                      onClick={onSaveVariationAsGame}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[11px] font-medium whitespace-nowrap"
                      title="Сохранить эту ветку как отдельную партию в историю"
                    >
                      <Save className="w-3 h-3" />
                      Как партию
                    </button>
                  )}
                  <button
                    onClick={onDeleteVariation ?? onExitVariation}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-medium whitespace-nowrap"
                    title="Удалить текущий вариант и вернуться к основной линии"
                  >
                    <Trash2 className="w-3 h-3" />
                    Удалить
                  </button>
                </div>
              </div>

              {/* Clickable Variation Move Line */}
              <div className="flex flex-wrap items-center gap-1 text-xs font-mono-num">
                {variationMoves.map((vn) => {
                  const vEval = variationEvals[vn.plyInBranch];
                  const vMeta = vEval ? MOVE_CLASS_META[vEval.classification] : null;
                  const prefix =
                    vn.color === 'w'
                      ? `${vn.moveNumber}. `
                      : vn.plyInBranch === 1
                        ? `${vn.moveNumber}... `
                        : '';
                  return (
                    <button
                      key={vn.plyInBranch}
                      onClick={() => onSelectVariationStep(vn.plyInBranch)}
                      className={`px-1.5 py-0.5 rounded inline-flex items-center gap-1 transition-colors ${
                        variationStep === vn.plyInBranch
                          ? 'bg-[var(--bg-surface)] border border-[var(--accent-primary)] text-[var(--text-primary)] font-bold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>
                        {prefix}
                        {vn.san}
                      </span>
                      {vMeta && (
                        <span className="text-[10px] font-extrabold" style={{ color: vMeta.color }}>
                          {vMeta.symbol}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Live Verdict on Experimental Move */}
              {activeVarEval && activeVarMeta ? (
                <div
                  className="px-2.5 py-1.5 rounded border border-[var(--border-hairline)] space-y-0.5"
                  style={{ backgroundColor: activeVarMeta.bgSoft }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 font-bold">
                      <span className="font-mono-num" style={{ color: activeVarMeta.color }}>
                        {activeVarMeta.symbol}
                      </span>
                      <span>
                        {activeVarNode.moveNumber}
                        {activeVarNode.color === 'w' ? '.' : '...'} {activeVarNode.san} —{' '}
                        {activeVarMeta.label}
                      </span>
                    </div>
                    <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                      {formatScore(activeVarEval.evalAfterCp, activeVarEval.mateAfter)} · -
                      {activeVarEval.winProbLoss.toFixed(1)}% Win
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                    {activeVarEval.reason || activeVarMeta.shortDesc}
                    {activeVarEval.bestMoveSan && activeVarEval.bestMoveSan !== activeVarNode.san
                      ? ` · Сильнее: ${activeVarEval.bestMoveSan}`
                      : ''}
                  </p>
                </div>
              ) : (
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {isEvaluatingVariationMove
                    ? `Stockfish оценивает ход ${activeVarNode.san} в варианте...`
                    : 'Оценка хода появится автоматически'}
                </div>
              )}
            </div>
          )}

          {/* Saved Side Branches Strip */}
          {sideBranches.length > 0 && (
            <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] space-y-1.5">
              <div className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
                <GitBranch className="w-3 h-3 text-[var(--accent-primary)]" />
                <span>Сохранённые ветки ({sideBranches.length})</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {sideBranches.map((br) => (
                  <div
                    key={br.id}
                    className="inline-flex items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenSideBranch?.(br.id)}
                      className="px-2 py-1 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium truncate max-w-[200px]"
                      title={`Открыть ветку: ${br.label}`}
                    >
                      {br.label} ({br.moves.length})
                    </button>
                    {onDeleteSideBranch && (
                      <button
                        type="button"
                        onClick={() => onDeleteSideBranch(br.id)}
                        className="px-1.5 py-1 border-l border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10"
                        title="Удалить ветку"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Main-Game Move Classification Verdict */}
          {!isInVariation && activeEval && activeMeta && (
            <div
              className="px-4 py-2.5 border-b border-[var(--border-hairline)] space-y-1"
              style={{ backgroundColor: activeMeta.bgSoft }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="font-mono-num font-extrabold text-sm"
                    style={{ color: activeMeta.color }}
                  >
                    {activeMeta.symbol}
                  </span>
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {activeEval.moveNumber}
                    {activeEval.color === 'w' ? '.' : '...'} {activeEval.san} — {activeMeta.label}
                  </span>
                </div>
                <span className="text-[11px] font-mono-num text-[var(--text-secondary)]">
                  гл. {activeEval.depth}
                  {activeEval.isSecondPassRefined ? ' (уточн.)' : ''} · -{activeEval.winProbLoss.toFixed(1)}% Win
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                {activeEval.reason || activeMeta.shortDesc}
                {activeEval.bestMoveSan && activeEval.bestMoveSan !== activeEval.san
                  ? ` · Сильнее: ${activeEval.bestMoveSan}`
                  : ''}
              </p>
            </div>
          )}

          {/* Clickable Multi-PV Engine Lines */}
          <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="truncate">
                {nativeEngineName
                  ? `Линии (${nativeEngineName}) · клик сыграет ход`
                  : 'Линии Stockfish · клик по линии сыграет ход'}
              </span>
              <span className="font-mono-num shrink-0">
                {isLiveEvaluating ? 'Расчёт...' : displayLines[0] ? `гл. ${displayLines[0].depth}` : 'Готово'}
              </span>
            </div>
            {displayLines.length === 0 ? (
              <div className="text-[11px] text-[var(--text-muted)]">
                Наведите или сделайте ход для оценки позиции
              </div>
            ) : (
              <div className="space-y-0.5">
                {displayLines.slice(0, multiPv).map((line) => (
                  <button
                    key={line.multipv}
                    onClick={() => {
                      const firstUci = line.pvUci[0];
                      if (firstUci && onPlayUciMove) onPlayUciMove(firstUci);
                    }}
                    className="w-full text-left flex items-center gap-2 text-xs px-1.5 py-0.5 rounded hover:bg-[var(--bg-hover)] transition-colors"
                  >
                    <span className="w-14 font-mono-num font-bold text-[var(--text-primary)] shrink-0">
                      {formatScore(line.cp, line.mate)}
                    </span>
                    <span className="font-mono-num text-[11px] text-[var(--text-secondary)] truncate">
                      {line.pvSan.slice(0, 6).join(' ')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Move List Filter */}
          {evaluatedMoves.length > 0 && (
            <div className="px-3 py-1.5 border-b border-[var(--border-hairline)] flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-muted)]">Нотация партии</span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setOnlyNotableMoves(false)}
                  className={`px-2 py-0.5 rounded ${
                    !onlyNotableMoves
                      ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Все ({moves.length})
                </button>
                <button
                  onClick={() => setOnlyNotableMoves(true)}
                  className={`px-2 py-0.5 rounded ${
                    onlyNotableMoves
                      ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Яркие / ошибки
                </button>
              </div>
            </div>
          )}

          <div ref={notationContainerRef} className="flex-1 overflow-y-auto px-2 py-1.5 min-h-[160px]">
            {moveRows.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] p-4 text-center">
                {onlyNotableMoves
                  ? 'В выбранном фильтре нет ходов.'
                  : 'Сделайте первый ход на доске или загрузите PGN партии сверху.'}
              </div>
            ) : (
              <div className="space-y-0.5">
                {moveRows.map((row) => {
                  const wEval = row.white ? evalByPly.get(row.white.ply) : undefined;
                  const bEval = row.black ? evalByPly.get(row.black.ply) : undefined;
                  const wMeta = wEval ? MOVE_CLASS_META[wEval.classification] : null;
                  const bMeta = bEval ? MOVE_CLASS_META[bEval.classification] : null;

                  return (
                    <div
                      key={row.moveNumber}
                      className="grid grid-cols-[36px_1fr_1fr] items-center text-xs rounded hover:bg-[var(--bg-surface-alt)]"
                    >
                      <span className="px-2 py-1 font-mono-num text-[var(--text-muted)] text-[11px]">
                        {row.moveNumber}.
                      </span>

                      {row.white ? (
                        <button
                          data-ply={row.white.ply}
                          onClick={() => {
                            if (isInVariation) onExitVariation();
                            onSelectPly(row.white!.ply);
                          }}
                          className={`px-2 py-1 text-left font-mono-num rounded flex items-center justify-between gap-1 transition-colors ${
                            !isInVariation && currentPly === row.white.ply
                              ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-bold'
                              : isInVariation && variationAnchorPly === row.white.ply
                                ? 'border border-[var(--accent-primary)]/40 text-[var(--text-primary)]'
                                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <span>{row.white.san}</span>
                          {wMeta && (
                            <span
                              className="text-[10px] font-bold"
                              style={{ color: wMeta.color }}
                              title={`${wMeta.label} (-${wEval!.winProbLoss.toFixed(1)}% Win)`}
                            >
                              {wMeta.symbol}
                            </span>
                          )}
                        </button>
                      ) : (
                        <span className="px-2 py-1 text-[var(--text-muted)]">...</span>
                      )}

                      {row.black ? (
                        <button
                          data-ply={row.black.ply}
                          onClick={() => {
                            if (isInVariation) onExitVariation();
                            onSelectPly(row.black!.ply);
                          }}
                          className={`px-2 py-1 text-left font-mono-num rounded flex items-center justify-between gap-1 transition-colors ${
                            !isInVariation && currentPly === row.black.ply
                              ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-bold'
                              : isInVariation && variationAnchorPly === row.black.ply
                                ? 'border border-[var(--accent-primary)]/40 text-[var(--text-primary)]'
                                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <span>{row.black.san}</span>
                          {bMeta && (
                            <span
                              className="text-[10px] font-bold"
                              style={{ color: bMeta.color }}
                              title={`${bMeta.label} (-${bEval!.winProbLoss.toFixed(1)}% Win)`}
                            >
                              {bMeta.symbol}
                            </span>
                          )}
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Playback Controls (Variation-aware + Important Move Jumps) */}
      <div className="p-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] flex items-center justify-between gap-1">
        {importantMoves.length > 0 && (
          <button
            onClick={() => jumpImportantMove(-1)}
            className="px-2 py-2 rounded hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0"
            title="Предыдущая ошибка или яркий ход"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Важный</span>
          </button>
        )}
        <button
          onClick={() => (isInVariation ? onExitVariation() : onSelectPly(0))}
          disabled={!isInVariation && currentPly === 0}
          className="flex-1 py-2 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 flex items-center justify-center"
          title={isInVariation ? 'Вернуться в основную партию' : 'В начало (Home)'}
        >
          <ChevronFirst className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            if (isInVariation) {
              if (variationStep > 1) onSelectVariationStep(variationStep - 1);
              else onExitVariation();
            } else {
              onSelectPly(Math.max(0, currentPly - 1));
            }
          }}
          disabled={!isInVariation && currentPly === 0}
          className="flex-1 py-2 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 flex items-center justify-center"
          title="Назад (←)"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            if (isInVariation) {
              onSelectVariationStep(Math.min(variationMoves.length, variationStep + 1));
            } else {
              onSelectPly(Math.min(moves.length, currentPly + 1));
            }
          }}
          disabled={isInVariation ? variationStep >= variationMoves.length : currentPly >= moves.length}
          className="flex-1 py-2 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 flex items-center justify-center"
          title="Вперёд (→)"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            if (isInVariation) {
              onSelectVariationStep(variationMoves.length);
            } else {
              onSelectPly(moves.length);
            }
          }}
          disabled={isInVariation ? variationStep >= variationMoves.length : currentPly >= moves.length}
          className="flex-1 py-2 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 flex items-center justify-center"
          title="В конец (End)"
        >
          <ChevronLast className="w-4 h-4" />
        </button>
        {importantMoves.length > 0 && (
          <button
            onClick={() => jumpImportantMove(1)}
            className="px-2 py-2 rounded hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0"
            title="Следующая ошибка или яркий ход"
          >
            <span className="hidden sm:inline">Важный</span>
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
