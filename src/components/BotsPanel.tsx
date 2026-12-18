import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Play,
  Square,
  BookOpen,
  Sliders,
  Sparkles,
  Flame,
  TrendingDown,
  Layers,
  History,
  RefreshCw,
} from 'lucide-react';
import {
  BotConfig,
  DatabaseQueryConfig,
  EvaluatedMove,
  PlayerStyleProfile,
  ProfilePlayMode,
  TraitKey,
} from '../types/chess';
import {
  hasProfileFormulaConflict,
  resolveProfilePlaySelection,
  TRAIT_DEFINITIONS,
} from '../utils/styleEngine';
import { resolveBotTraits } from '../services/adaptiveBot';
import {
  PlayerOpeningMemoryResult,
  queryPlayerOpeningMemory,
} from '../services/databaseApi';

interface BotsPanelProps {
  botConfig: BotConfig;
  onChangeBotConfig: (cfg: BotConfig) => void;
  profiles: PlayerStyleProfile[];
  currentWhiteProfile: PlayerStyleProfile | null;
  currentBlackProfile: PlayerStyleProfile | null;
  pgnWhiteElo?: number;
  pgnBlackElo?: number;
  evaluatedMovesBeforeTakeover: EvaluatedMove[];
  dbConfig: DatabaseQueryConfig;
  currentFen?: string;
  isBotThinking: boolean;
  bookStatusMessage: string | null;
  botLog: string[];
  turn: 'w' | 'b';
  isGameOver: boolean;
  onTriggerBotMoveNow: () => void;
  onStopBots: () => void;
  onRecalculateProfileFromHistory?: (profileId: string) => void;
  onDismissProfileConflict?: (profileId: string) => void;
}

const SLIDER_TRAITS: TraitKey[] = [
  'exchangeAppetite',
  'pawnStructureCare',
  'earlyCastling',
  'openingDiscipline',
  'pieceActivity',
  'nonObviousTactics',
  'tacticalDepth',
  'sacrificialBoldness',
  'initiativeDrive',
  'kingAggression',
  'complexityComposure',
  'blunderComplexity',
  'defensiveResilience',
  'advantageConversion',
  'calculationConsistency',
  'endgameTechnique',
];

export const BotsPanel: React.FC<BotsPanelProps> = ({
  botConfig,
  onChangeBotConfig,
  profiles,
  currentWhiteProfile,
  currentBlackProfile,
  pgnWhiteElo,
  pgnBlackElo,
  evaluatedMovesBeforeTakeover,
  dbConfig,
  currentFen,
  isBotThinking,
  bookStatusMessage,
  botLog,
  turn,
  isGameOver,
  onTriggerBotMoveNow,
  onStopBots,
  onRecalculateProfileFromHistory,
  onDismissProfileConflict,
}) => {
  const [openingPreview, setOpeningPreview] = useState<PlayerOpeningMemoryResult | null>(null);
  const [openGamesSide, setOpenGamesSide] = useState<Record<'w' | 'b', boolean>>({
    w: false,
    b: false,
  });
  const [customRangeBySide, setCustomRangeBySide] = useState<
    Record<'w' | 'b', { min: string; max: string }>
  >({
    w: { min: '400', max: '2850' },
    b: { min: '400', max: '2850' },
  });

  const allAvailableProfiles: PlayerStyleProfile[] = [
    ...(currentWhiteProfile
      ? [
          {
            ...currentWhiteProfile,
            id: '__curr_white__',
            playerName: `${currentWhiteProfile.playerName} (Белые из партии)`,
          },
        ]
      : []),
    ...(currentBlackProfile
      ? [
          {
            ...currentBlackProfile,
            id: '__curr_black__',
            playerName: `${currentBlackProfile.playerName} (Чёрные из партии)`,
          },
        ]
      : []),
    ...profiles,
  ];

  const whiteResolved = resolveBotTraits(botConfig, 'w', allAvailableProfiles, {
    pgnElo: pgnWhiteElo,
    opponentPgnElo: pgnBlackElo,
    evaluatedMovesBeforeTakeover,
  });
  const blackResolved = resolveBotTraits(botConfig, 'b', allAvailableProfiles, {
    pgnElo: pgnBlackElo,
    opponentPgnElo: pgnWhiteElo,
    evaluatedMovesBeforeTakeover,
  });

  const activeTurnProfileId = turn === 'w' ? botConfig.whiteProfileId : botConfig.blackProfileId;
  const activeTurnProfile =
    activeTurnProfileId !== 'custom'
      ? allAvailableProfiles.find((p) => p.id === activeTurnProfileId)
      : undefined;
  const activeTurnPlayerName = activeTurnProfile
    ? activeTurnProfile.playerName.replace(/\s*\((Белые|Чёрные) из партии\)$/, '').trim()
    : '';
  const sharpeningPower = botConfig.openingSharpeningPower ?? 2.2;

  useEffect(() => {
    if (botConfig.usePlayerOpeningMemory === false || !activeTurnPlayerName) {
      setOpeningPreview(null);
      return;
    }
    const fenToQuery =
      currentFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    let cancelled = false;
    queryPlayerOpeningMemory(fenToQuery, activeTurnPlayerName, turn, sharpeningPower)
      .then((res) => {
        if (!cancelled) setOpeningPreview(res);
      })
      .catch(() => {
        if (!cancelled) setOpeningPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [botConfig.usePlayerOpeningMemory, activeTurnPlayerName, turn, sharpeningPower, currentFen]);

  const updateCustomTrait = (side: 'w' | 'b', key: TraitKey, val: number) => {
    if (side === 'w') {
      onChangeBotConfig({
        ...botConfig,
        whiteProfileId: 'custom',
        customWhiteTraits: { ...botConfig.customWhiteTraits, [key]: val },
      });
    } else {
      onChangeBotConfig({
        ...botConfig,
        blackProfileId: 'custom',
        customBlackTraits: { ...botConfig.customBlackTraits, [key]: val },
      });
    }
  };

  const updateSideSelection = (
    side: 'w' | 'b',
    rawProfile: PlayerStyleProfile,
    nextMode: ProfilePlayMode,
    nextVariantId?: string,
    nextCustomIds?: string[]
  ) => {
    const sel = resolveProfilePlaySelection(rawProfile, nextMode, nextVariantId, nextCustomIds);
    const nextAcc = Math.round(sel.resolvedProfile.calibratedAccuracy);
    if (side === 'w') {
      onChangeBotConfig({
        ...botConfig,
        whiteProfileMode: nextMode,
        whiteVariantId: sel.activeVariant?.id ?? nextVariantId,
        whiteCustomContributionIds: nextCustomIds ?? botConfig.whiteCustomContributionIds,
        whiteTargetAccuracy: nextAcc,
      });
    } else {
      onChangeBotConfig({
        ...botConfig,
        blackProfileMode: nextMode,
        blackVariantId: sel.activeVariant?.id ?? nextVariantId,
        blackCustomContributionIds: nextCustomIds ?? botConfig.blackCustomContributionIds,
        blackTargetAccuracy: nextAcc,
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Control Banner */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">Доигрывание позиции адаптивными ботами</h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Игра по реальной силе и точности без привязки к PGN Elo, с переключением режимов База / Прайм / Тильт / Свой выбор и команд стиля.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {botConfig.enabledWhite || botConfig.enabledBlack ? (
              <button
                onClick={onStopBots}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-500/40 bg-red-500/15 text-red-300 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                Остановить ботов
              </button>
            ) : null}
            <button
              onClick={onTriggerBotMoveNow}
              disabled={isBotThinking || isGameOver}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {isBotThinking ? 'Бот думает...' : `Сделать ход за ${turn === 'w' ? 'Белых' : 'Чёрных'}`}
            </button>
          </div>
        </div>

        {/* Side & Legacy Override Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--border-hairline)]">
          <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs">
            <span className="font-medium">Бот играет за Белых</span>
            <input
              type="checkbox"
              checked={botConfig.enabledWhite}
              onChange={(e) => onChangeBotConfig({ ...botConfig, enabledWhite: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs">
            <span className="font-medium">Бот играет за Чёрных</span>
            <input
              type="checkbox"
              checked={botConfig.enabledBlack}
              onChange={(e) => onChangeBotConfig({ ...botConfig, enabledBlack: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label
            className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs"
            title="По умолчанию выключено: бот играет по реальной силе ходов, не ориентируясь на паспортный рейтинг из PGN"
          >
            <span className="font-medium">PGN-потолок (устар.)</span>
            <input
              type="checkbox"
              checked={botConfig.usePgnEloCap}
              onChange={(e) => onChangeBotConfig({ ...botConfig, usePgnEloCap: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
        </div>

        {/* Human Simulation Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs">
            <span className="font-medium">Контекст 70/30</span>
            <input
              type="checkbox"
              checked={botConfig.useDynamicContextBlend}
              onChange={(e) =>
                onChangeBotConfig({ ...botConfig, useDynamicContextBlend: e.target.checked })
              }
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs">
            <span className="font-medium">Растерянность при перевесе</span>
            <input
              type="checkbox"
              checked={botConfig.enableOverconfidence}
              onChange={(e) =>
                onChangeBotConfig({ ...botConfig, enableOverconfidence: e.target.checked })
              }
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs">
            <span className="font-medium">Туннельное зрение</span>
            <input
              type="checkbox"
              checked={botConfig.enableTunnelVision}
              onChange={(e) =>
                onChangeBotConfig({ ...botConfig, enableTunnelVision: e.target.checked })
              }
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs">
            <span className="font-medium">Компенсация (≥1350 Elo)</span>
            <input
              type="checkbox"
              checked={botConfig.compensateStylePenalty}
              onChange={(e) =>
                onChangeBotConfig({ ...botConfig, compensateStylePenalty: e.target.checked })
              }
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
        </div>

        {/* Opening Book & Player Repertoire Memory */}
        <div className="p-3 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
              <input
                type="checkbox"
                checked={botConfig.usePlayerOpeningMemory !== false}
                onChange={(e) =>
                  onChangeBotConfig({ ...botConfig, usePlayerOpeningMemory: e.target.checked })
                }
                className="accent-[var(--accent-primary)] w-4 h-4"
              />
              <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />
              Память любимых дебютов игрока (Lichess + локальная база)
            </label>

            {botConfig.usePlayerOpeningMemory !== false && (
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-[var(--text-muted)]">Усиление фаворитов (k):</span>
                <input
                  type="range"
                  min={1.2}
                  max={4.0}
                  step={0.2}
                  value={sharpeningPower}
                  onChange={(e) =>
                    onChangeBotConfig({
                      ...botConfig,
                      openingSharpeningPower: Number(e.target.value),
                    })
                  }
                  className="w-24 accent-[var(--accent-primary)]"
                />
                <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                  {sharpeningPower.toFixed(1)}
                </span>
              </div>
            )}
          </div>

          {botConfig.usePlayerOpeningMemory !== false && (
            <div className="text-[11px] text-[var(--text-muted)]">
              Пример для k={sharpeningPower.toFixed(1)}: 90% / 10% →{' '}
              <span className="font-mono-num text-[var(--text-primary)] font-semibold">
                {(
                  (Math.pow(0.9, sharpeningPower) /
                    (Math.pow(0.9, sharpeningPower) + Math.pow(0.1, sharpeningPower))) *
                  100
                ).toFixed(1)}
                %
              </span>{' '}
              / {(
                (Math.pow(0.1, sharpeningPower) /
                  (Math.pow(0.9, sharpeningPower) + Math.pow(0.1, sharpeningPower))) *
                100
              ).toFixed(1)}
              % (редкие отклонения занижаются).
            </div>
          )}

          {openingPreview && openingPreview.candidates.length > 0 && (
            <div className="p-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] space-y-1">
              <div className="flex items-center justify-between text-[var(--text-secondary)]">
                <span>
                  Прогноз для <strong className="text-[var(--text-primary)]">{openingPreview.playerName}</strong> ({turn === 'w' ? 'Белые' : 'Чёрные'})
                </span>
                <span className="font-mono-num text-[var(--text-muted)]">
                  {openingPreview.totalPositions} парт.
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {openingPreview.candidates.slice(0, 3).map((c) => (
                  <span
                    key={c.uci}
                    className="px-2 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono-num"
                  >
                    <strong className="text-[var(--text-primary)]">{c.san}</strong>{' '}
                    <span className="text-[var(--accent-primary)] font-bold">
                      {(c.sharpenedProb * 100).toFixed(1)}%
                    </span>{' '}
                    <span className="text-[var(--text-muted)]">(было {c.rawPct.toFixed(0)}%)</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
              <input
                type="checkbox"
                checked={botConfig.useOpeningBookFromDb}
                onChange={(e) =>
                  onChangeBotConfig({ ...botConfig, useOpeningBookFromDb: e.target.checked })
                }
                className="accent-[var(--accent-primary)] w-4 h-4"
              />
              <BookOpen className="w-4 h-4 text-[var(--accent-primary)]" />
              Общая дебютная библиотека (база {dbConfig.minElo}–{dbConfig.maxElo} Elo)
            </label>

            {botConfig.useOpeningBookFromDb && (
              <select
                value={botConfig.bookMoveMode}
                onChange={(e) =>
                  onChangeBotConfig({
                    ...botConfig,
                    bookMoveMode:
                      e.target.value === 'weighted_top3' ? 'weighted_top3' : 'most_popular',
                  })
                }
                className="px-2 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs"
              >
                <option value="most_popular">Строго самый частый ход</option>
                <option value="weighted_top3">Случайный из топ-3 по частоте</option>
              </select>
            )}
          </div>

          {bookStatusMessage && (
            <div className="text-xs text-amber-300 font-medium">{bookStatusMessage}</div>
          )}
        </div>
      </div>

      {/* White & Black Bot Profile Configs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(
          [
            {
              side: 'w' as const,
              title: 'Бот Белых',
              profileId: botConfig.whiteProfileId,
              profileMode: botConfig.whiteProfileMode ?? 'base',
              variantId: botConfig.whiteVariantId,
              customIds: botConfig.whiteCustomContributionIds,
              targetAccuracy: botConfig.whiteTargetAccuracy,
              resolved: whiteResolved,
              customTraits: botConfig.customWhiteTraits,
            },
            {
              side: 'b' as const,
              title: 'Бот Чёрных',
              profileId: botConfig.blackProfileId,
              profileMode: botConfig.blackProfileMode ?? 'base',
              variantId: botConfig.blackVariantId,
              customIds: botConfig.blackCustomContributionIds,
              targetAccuracy: botConfig.blackTargetAccuracy,
              resolved: blackResolved,
              customTraits: botConfig.customBlackTraits,
            },
          ] as const
        ).map((panel) => {
          const currPct = Math.round(panel.resolved.currContextWeight * 100);
          const rawProfile =
            panel.profileId !== 'custom'
              ? allAvailableProfiles.find((p) => p.id === panel.profileId)
              : undefined;
          const allContribs = rawProfile?.gameContributions || [];
          const hasMultiModes = Boolean(rawProfile && allContribs.length >= 2);
          const selection = rawProfile
            ? resolveProfilePlaySelection(
                rawProfile,
                hasMultiModes ? panel.profileMode : 'base',
                panel.variantId,
                panel.customIds
              )
            : null;
          const variants =
            selection && panel.profileMode === 'prime'
              ? selection.analysis.primeVariants
              : selection && panel.profileMode === 'tilt'
                ? selection.analysis.tiltVariants
                : [];
          const effectiveCustomIds =
            panel.customIds && panel.customIds.length > 0
              ? panel.customIds
              : allContribs.map((c) => c.contributionId);
          const isSavedCumulative = Boolean(
            rawProfile &&
              rawProfile.id !== '__curr_white__' &&
              rawProfile.id !== '__curr_black__'
          );
          const showConflict = Boolean(
            isSavedCumulative &&
              rawProfile &&
              onRecalculateProfileFromHistory &&
              onDismissProfileConflict &&
              hasProfileFormulaConflict(rawProfile)
          );
          const showGamesDrawer = openGamesSide[panel.side];

          return (
            <div
              key={panel.side}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Bot className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                    <span className="text-sm font-bold truncate">{panel.title}</span>
                  </div>
                  <span className="text-[11px] font-mono-num text-[var(--accent-primary)] font-semibold shrink-0">
                    база ~{panel.resolved.effectiveElo} · общ. ~{panel.resolved.literalElo} ·{' '}
                    {panel.resolved.effectiveTargetAccuracy}%
                  </span>
                </div>
                <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                  Человечность {panel.resolved.humanityScore}%
                  {panel.resolved.variantLabel ? ` · ${panel.resolved.variantLabel}` : ''}
                  {panel.resolved.pgnEloUsed ? ` · PGN ${panel.resolved.pgnEloUsed}` : ''}
                  {currPct > 0 ? ` · Контекст ${currPct}/${100 - currPct}` : ''}
                  {panel.resolved.styleOffset > 0 ? ` · +${panel.resolved.styleOffset}%` : ''}
                </div>
              </div>

              {/* Conditional conflict notice — strictly hidden if no conflict */}
              {showConflict && rawProfile && (
                <div className="p-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 space-y-2 text-[11px]">
                  <div className="flex items-center gap-1.5 text-amber-200 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Старый профиль (с PGN Elo). Пересчитать по готовой Истории?</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRecalculateProfileFromHistory?.(rawProfile.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Пересчитать
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissProfileConflict?.(rawProfile.id)}
                      className="px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      Скрыть
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                  Источник характеристик
                </label>
                <select
                  value={panel.profileId}
                  onChange={(e) => {
                    const val = e.target.value;
                    const found = allAvailableProfiles.find((p) => p.id === val);
                    if (panel.side === 'w') {
                      onChangeBotConfig({
                        ...botConfig,
                        whiteProfileId: val,
                        whiteProfileMode: 'base',
                        whiteVariantId: 'unified',
                        whiteCustomContributionIds: found?.gameContributions?.map(
                          (c) => c.contributionId
                        ),
                        whiteTargetAccuracy: found
                          ? Math.round(found.calibratedAccuracy)
                          : panel.targetAccuracy,
                      });
                    } else {
                      onChangeBotConfig({
                        ...botConfig,
                        blackProfileId: val,
                        blackProfileMode: 'base',
                        blackVariantId: 'unified',
                        blackCustomContributionIds: found?.gameContributions?.map(
                          (c) => c.contributionId
                        ),
                        blackTargetAccuracy: found
                          ? Math.round(found.calibratedAccuracy)
                          : panel.targetAccuracy,
                      });
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs"
                >
                  <option value="custom">Ручная настройка характеристик</option>
                  {allAvailableProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.playerName} · база ~{p.estimatedElo ?? 1200} Elo · {p.calibratedAccuracy}% · {p.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mode & Cluster Selector inside Bot Card */}
              {hasMultiModes && rawProfile && selection && (
                <div className="p-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        {
                          id: 'base' as ProfilePlayMode,
                          label: 'База',
                          count: allContribs.length,
                          icon: Layers,
                          disabled: false,
                        },
                        {
                          id: 'prime' as ProfilePlayMode,
                          label: 'Прайм',
                          count: selection.analysis.primeContributions.length,
                          icon: Flame,
                          disabled: selection.analysis.primeContributions.length === 0,
                        },
                        {
                          id: 'tilt' as ProfilePlayMode,
                          label: 'Тильт',
                          count: selection.analysis.tiltContributions.length,
                          icon: TrendingDown,
                          disabled: selection.analysis.tiltContributions.length === 0,
                        },
                        {
                          id: 'custom' as ProfilePlayMode,
                          label: 'Свой',
                          count: effectiveCustomIds.length,
                          icon: Sliders,
                          disabled: false,
                        },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      const active = panel.profileMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={m.disabled}
                          onClick={() => updateSideSelection(panel.side, rawProfile, m.id)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold disabled:opacity-40 ${
                            active
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{m.label}</span>
                          <span className="font-mono-num opacity-75">({m.count})</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Style Cluster Variants inside Прайм / Тильт */}
                  {(panel.profileMode === 'prime' || panel.profileMode === 'tilt') &&
                    variants.length >= 2 && (
                      <div className="space-y-1">
                        <div className="text-[10px] text-[var(--text-muted)]">
                          Вариант стиля (команда):
                        </div>
                        <div className="space-y-1">
                          {variants.map((v) => {
                            const active =
                              (selection.activeVariant?.id || variants[0].id) === v.id;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() =>
                                  updateSideSelection(
                                    panel.side,
                                    rawProfile,
                                    panel.profileMode,
                                    v.id
                                  )
                                }
                                className={`w-full text-left px-2.5 py-1.5 rounded border text-[11px] transition-colors ${
                                  active
                                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold truncate">{v.label}</span>
                                  <span className="font-mono-num font-bold text-[var(--accent-primary)] shrink-0">
                                    {v.profile.calibratedAccuracy}% · ~{v.profile.estimatedElo}
                                  </span>
                                </div>
                                {v.divergentTraits.length > 0 && (
                                  <div className="text-[10px] text-[var(--text-muted)] truncate">
                                    {v.divergentTraits
                                      .slice(0, 3)
                                      .map((d) => `${d.label.split(' ')[0]} ${d.value}`)
                                      .join(' · ')}{' '}
                                    ({v.contributions.length} парт.)
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* Custom Elo Range Filter */}
                  {panel.profileMode === 'custom' && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <input
                        type="number"
                        value={customRangeBySide[panel.side].min}
                        onChange={(e) =>
                          setCustomRangeBySide((prev) => ({
                            ...prev,
                            [panel.side]: { ...prev[panel.side], min: e.target.value },
                          }))
                        }
                        className="w-14 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num"
                      />
                      <span>—</span>
                      <input
                        type="number"
                        value={customRangeBySide[panel.side].max}
                        onChange={(e) =>
                          setCustomRangeBySide((prev) => ({
                            ...prev,
                            [panel.side]: { ...prev[panel.side], max: e.target.value },
                          }))
                        }
                        className="w-14 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const minE = parseInt(customRangeBySide[panel.side].min, 10) || 400;
                          const maxE = parseInt(customRangeBySide[panel.side].max, 10) || 2850;
                          const ids = allContribs
                            .filter((c) => c.estimatedElo >= minE && c.estimatedElo <= maxE)
                            .map((c) => c.contributionId);
                          if (ids.length > 0) {
                            updateSideSelection(
                              panel.side,
                              rawProfile,
                              'custom',
                              undefined,
                              ids
                            );
                          }
                        }}
                        className="px-2 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] font-semibold"
                      >
                        Ок
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenGamesSide((prev) => ({ ...prev, [panel.side]: true }))
                        }
                        className="px-2 py-0.5 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]"
                      >
                        Выбрать вручную
                      </button>
                    </div>
                  )}

                  {/* Toggle Constituent Games Inspector */}
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGamesSide((prev) => ({ ...prev, [panel.side]: !prev[panel.side] }))
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
                  >
                    <History className="w-3 h-3" />
                    {showGamesDrawer
                      ? 'Скрыть состав партий'
                      : `Состав партий варианта (${
                          panel.profileMode === 'custom'
                            ? effectiveCustomIds.length
                            : selection.contributions.length
                        })`}
                  </button>

                  {showGamesDrawer && (
                    <div className="divide-y divide-[var(--border-hairline)] rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] max-h-48 overflow-y-auto">
                      {(panel.profileMode === 'custom'
                        ? allContribs
                        : selection.contributions
                      ).map((c) => {
                        const checked = effectiveCustomIds.includes(c.contributionId);
                        return (
                          <div
                            key={c.contributionId}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 text-[11px]"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {panel.profileMode === 'custom' && (
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked
                                      ? effectiveCustomIds.length > 1
                                        ? effectiveCustomIds.filter((id) => id !== c.contributionId)
                                        : effectiveCustomIds
                                      : [...effectiveCustomIds, c.contributionId];
                                    updateSideSelection(
                                      panel.side,
                                      rawProfile,
                                      'custom',
                                      undefined,
                                      next
                                    );
                                  }}
                                  className="accent-[var(--accent-primary)] w-3 h-3 shrink-0"
                                />
                              )}
                              <span
                                className={`w-2 h-2 rounded-sm shrink-0 ${
                                  c.color === 'w' ? 'bg-neutral-100' : 'bg-neutral-700'
                                }`}
                              />
                              <span className="truncate font-medium">{c.gameTitle}</span>
                            </div>
                            <span className="font-mono-num text-[10px] text-[var(--text-muted)] shrink-0">
                              {c.calibratedAccuracy}% · ~{c.estimatedElo} (общ. ~
                              {c.literalElo ?? c.estimatedElo})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-[var(--text-muted)]">
                    Целевая точность бота (ближе к оригиналу)
                  </span>
                  <span className="font-mono-num font-semibold">{panel.targetAccuracy}%</span>
                </div>
                <input
                  type="range"
                  min={42}
                  max={98}
                  value={panel.targetAccuracy}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onChangeBotConfig(
                      panel.side === 'w'
                        ? { ...botConfig, whiteTargetAccuracy: v }
                        : { ...botConfig, blackTargetAccuracy: v }
                    );
                  }}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </div>

              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  <Sliders className="w-3.5 h-3.5" />
                  16 черт стиля (относительно ~{panel.resolved.effectiveElo} Elo)
                </div>
                {SLIDER_TRAITS.map((tk) => {
                  const val =
                    panel.profileId === 'custom' ? panel.customTraits[tk] : panel.resolved.traits[tk];
                  return (
                    <div key={tk} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">
                          {TRAIT_DEFINITIONS[tk].label}
                        </span>
                        <span className="font-mono-num text-[var(--text-muted)]">{val}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={val}
                        onChange={(e) => updateCustomTrait(panel.side, tk, Number(e.target.value))}
                        className="w-full h-1.5 accent-[var(--accent-primary)]"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Decision Log */}
      {botLog.length > 0 && (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2">
          <div className="text-xs font-bold">Журнал решений ботов</div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs text-[var(--text-secondary)]">
            {botLog.map((entry, idx) => (
              <div key={idx} className="py-1 border-b border-[var(--border-hairline)] last:border-b-0">
                {entry}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
