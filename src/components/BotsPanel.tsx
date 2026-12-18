import React, { useEffect, useState } from 'react';
import { Bot, Play, Square, BookOpen, Sliders, Sparkles } from 'lucide-react';
import {
  BotConfig,
  DatabaseQueryConfig,
  EvaluatedMove,
  PlayerStyleProfile,
  TraitKey,
} from '../types/chess';
import { TRAIT_DEFINITIONS } from '../utils/styleEngine';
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
}) => {
  const [openingPreview, setOpeningPreview] = useState<PlayerOpeningMemoryResult | null>(null);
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

  return (
    <div className="space-y-4">
      {/* Control Banner */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">Доигрывание позиции адаптивными ботами</h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Вероятностный выбор линий Multi-PV по температуре Elo с потолком рейтинга PGN, мягким распознаванием мата и имитацией человеческих промахов.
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

        {/* Side & Engine Toggles */}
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
          <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] cursor-pointer text-xs">
            <span className="font-medium">Потолок Elo и мягкий мат</span>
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
            <span className="font-medium">Компенсация (≥1450 Elo)</span>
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
              targetAccuracy: botConfig.whiteTargetAccuracy,
              resolved: whiteResolved,
              customTraits: botConfig.customWhiteTraits,
            },
            {
              side: 'b' as const,
              title: 'Бот Чёрных',
              profileId: botConfig.blackProfileId,
              targetAccuracy: botConfig.blackTargetAccuracy,
              resolved: blackResolved,
              customTraits: botConfig.customBlackTraits,
            },
          ] as const
        ).map((panel) => {
          const currPct = Math.round(panel.resolved.currContextWeight * 100);
          return (
            <div
              key={panel.side}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span className="text-sm font-bold">{panel.title}</span>
                  </div>
                  <span className="text-[11px] font-mono-num text-[var(--accent-primary)] font-semibold">
                    ~{panel.resolved.effectiveElo} Elo · {panel.resolved.effectiveTargetAccuracy}%
                  </span>
                </div>
                <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                  Человечность {panel.resolved.humanityScore}%
                  {panel.resolved.pgnEloUsed ? ` · PGN ${panel.resolved.pgnEloUsed}` : ''}
                  {currPct > 0 ? ` · Контекст ${currPct}/${100 - currPct}` : ''}
                  {panel.resolved.styleOffset > 0 ? ` · +${panel.resolved.styleOffset}%` : ''}
                </div>
              </div>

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
                        whiteTargetAccuracy: found ? Math.round(found.calibratedAccuracy) : panel.targetAccuracy,
                      });
                    } else {
                      onChangeBotConfig({
                        ...botConfig,
                        blackProfileId: val,
                        blackTargetAccuracy: found ? Math.round(found.calibratedAccuracy) : panel.targetAccuracy,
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

              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-[var(--text-muted)]">Целевая точность (если без PGN-потолка)</span>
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
