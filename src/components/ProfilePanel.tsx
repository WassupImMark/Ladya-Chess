import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronUp,
  UserCheck,
  Pencil,
  Check,
  X,
  History,
  Trash2,
  Flame,
  TrendingDown,
  Sliders,
  Layers,
  RefreshCw,
} from 'lucide-react';
import {
  PlayerStyleProfile,
  ProfileGameContribution,
  ProfilePlayMode,
  TraitKey,
} from '../types/chess';
import { MOVE_CLASS_META, ORDERED_MOVE_CLASSES } from '../utils/classifications';
import {
  ALL_TRAIT_KEYS,
  hasProfileFormulaConflict,
  resolveProfilePlaySelection,
  TRAIT_CATEGORY_LABELS,
  TRAIT_DEFINITIONS,
} from '../utils/styleEngine';

interface ProfilePanelProps {
  currentWhiteProfile: PlayerStyleProfile | null;
  currentBlackProfile: PlayerStyleProfile | null;
  savedProfiles: PlayerStyleProfile[];
  onSaveProfileCumulative: (profile: PlayerStyleProfile, side: 'w' | 'b') => void;
  onDeleteSavedProfile: (id: string) => void;
  onDeleteContribution: (profileId: string, contributionId: string) => void;
  onRecalculateProfileFromHistory: (profileId: string) => void;
  onDismissProfileConflict: (profileId: string) => void;
  onRenameProfile: (
    profile: PlayerStyleProfile,
    newName: string,
    target: 'current-w' | 'current-b' | 'saved'
  ) => void;
  onUseInBot: (
    profile: PlayerStyleProfile,
    side: 'w' | 'b',
    options?: {
      mode?: ProfilePlayMode;
      variantId?: string;
      customContributionIds?: string[];
      resolvedAccuracy?: number;
    }
  ) => void;
}

const CATEGORIES: Array<'tactics' | 'positional' | 'psychology' | 'phases'> = [
  'tactics',
  'positional',
  'psychology',
  'phases',
];

function summarizeGameTraits(c: ProfileGameContribution): string {
  const ranked: Array<{ label: string; score: number; dist: number }> = [];
  for (const k of ALL_TRAIT_KEYS) {
    if (k === 'earlyCastling') continue;
    const m = c.traits?.[k];
    if (!m || m.value === null) continue;
    ranked.push({ label: m.label, score: m.value, dist: Math.abs(m.value - 50) });
  }
  ranked.sort((a, b) => b.dist - a.dist);
  return ranked
    .slice(0, 2)
    .map((r) => `${r.label.split(' ')[0]} ${r.score}`)
    .join(' · ');
}

const ProfileCard: React.FC<{
  profile: PlayerStyleProfile;
  sideLabel: string;
  onSaveCumulative?: () => void;
  onDeleteContribution?: (contributionId: string) => void;
  onRecalculateFromHistory?: () => void;
  onDismissConflict?: () => void;
  onRename: (newName: string) => void;
  onSendToBot: (
    side: 'w' | 'b',
    options?: {
      mode?: ProfilePlayMode;
      variantId?: string;
      customContributionIds?: string[];
      resolvedAccuracy?: number;
    }
  ) => void;
  defaultExpanded?: boolean;
}> = ({
  profile,
  sideLabel,
  onSaveCumulative,
  onDeleteContribution,
  onRecalculateFromHistory,
  onDismissConflict,
  onRename,
  onSendToBot,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showGames, setShowGames] = useState(
    Boolean(onDeleteContribution && (profile.gameContributions?.length ?? 0) <= 6)
  );
  const [justSaved, setJustSaved] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(profile.playerName);

  const [playMode, setPlayMode] = useState<ProfilePlayMode>('base');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('unified');
  const [customIds, setCustomIds] = useState<string[]>(() =>
    (profile.gameContributions || []).map((c) => c.contributionId)
  );
  const [customMinElo, setCustomMinElo] = useState<string>('400');
  const [customMaxElo, setCustomMaxElo] = useState<string>('2850');

  const allContributions = profile.gameContributions || [];
  const hasModes = allContributions.length >= 2;
  const showConflictBanner = Boolean(
    onRecalculateFromHistory && onDismissConflict && hasProfileFormulaConflict(profile)
  );

  // Keep customIds synced to existing contribution IDs cleanly
  const validIdSet = useMemo(
    () => new Set(allContributions.map((c) => c.contributionId)),
    [allContributions]
  );
  const effectiveCustomIds = useMemo(() => {
    const filtered = customIds.filter((id) => validIdSet.has(id));
    return filtered;
  }, [customIds, validIdSet]);

  const selection = useMemo(
    () =>
      resolveProfilePlaySelection(
        profile,
        hasModes ? playMode : 'base',
        selectedVariantId,
        effectiveCustomIds
      ),
    [profile, hasModes, playMode, selectedVariantId, effectiveCustomIds]
  );

  const displayedProfile = selection.resolvedProfile;
  const activeVariants =
    playMode === 'prime'
      ? selection.analysis.primeVariants
      : playMode === 'tilt'
        ? selection.analysis.tiltVariants
        : [];
  const shownContributions =
    playMode === 'custom' ? allContributions : selection.contributions;
  const bridgeSet = useMemo(
    () => new Set(selection.activeVariant?.bridgeContributionIds || []),
    [selection.activeVariant]
  );

  const commitRename = () => {
    const clean = draftName.trim();
    if (clean && clean !== profile.playerName) {
      onRename(clean);
    }
    setIsRenaming(false);
  };

  const switchMode = (nextMode: ProfilePlayMode) => {
    setPlayMode(nextMode);
    if (nextMode === 'prime') {
      const first = selection.analysis.primeVariants[0];
      setSelectedVariantId(first ? first.id : 'unified');
    } else if (nextMode === 'tilt') {
      const first = selection.analysis.tiltVariants[0];
      setSelectedVariantId(first ? first.id : 'unified');
    } else if (nextMode === 'custom') {
      if (effectiveCustomIds.length === 0) {
        setCustomIds(allContributions.map((c) => c.contributionId));
      }
      setShowGames(true);
    }
  };

  const toggleCustomGame = (contributionId: string) => {
    setCustomIds((prev) => {
      const current = prev.filter((id) => validIdSet.has(id));
      if (current.includes(contributionId)) {
        if (current.length <= 1) return current; // keep at least 1 game selected
        return current.filter((id) => id !== contributionId);
      }
      return [...current, contributionId];
    });
  };

  const applyCustomEloRange = () => {
    const minE = Math.max(400, parseInt(customMinElo, 10) || 400);
    const maxE = Math.min(2850, parseInt(customMaxElo, 10) || 2850);
    const matched = allContributions
      .filter((c) => c.estimatedElo >= minE && c.estimatedElo <= maxE)
      .map((c) => c.contributionId);
    if (matched.length > 0) {
      setCustomIds(matched);
    }
  };

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
      {/* Conditional Conflict Banner — strictly hidden when no conflict exists */}
      {showConflictBanner && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-200 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Профиль рассчитан по прежней формуле (с привязкой к PGN Elo). Пересчитать по готовым оценкам из Истории без прогона движка?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={onRecalculateFromHistory}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Пересчитать по готовым оценкам
            </button>
            <button
              onClick={onDismissConflict}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-secondary)] whitespace-nowrap"
            >
              Скрыть
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <span>{sideLabel}</span>
            <span aria-hidden="true">·</span>
            {isRenaming ? (
              <span className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={draftName}
                  autoFocus
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') {
                      setDraftName(profile.playerName);
                      setIsRenaming(false);
                    }
                  }}
                  className="px-2 py-0.5 rounded border border-[var(--accent-primary)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] focus:outline-none w-40"
                />
                <button
                  onClick={commitRename}
                  className="p-0.5 rounded text-emerald-400 hover:bg-[var(--bg-hover)]"
                  title="Сохранить имя"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    setDraftName(profile.playerName);
                    setIsRenaming(false);
                  }}
                  className="p-0.5 rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  title="Отмена"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ) : (
              <button
                onClick={() => {
                  setDraftName(profile.playerName);
                  setIsRenaming(true);
                }}
                className="inline-flex items-center gap-1 text-[var(--text-primary)] font-semibold hover:text-[var(--accent-primary)] transition-colors"
                title="Нажмите, чтобы переименовать игрока"
              >
                <span>{profile.playerName}</span>
                <Pencil className="w-3 h-3 opacity-70" />
              </button>
            )}
            {profile.pgnElo && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="font-mono-num"
                  title="Справочный рейтинг из PGN (не влияет на расчёт силы)"
                >
                  PGN {profile.pgnElo}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              Партий: {displayedProfile.gamesCount}
              {hasModes && playMode !== 'base' ? ` из ${profile.gamesCount}` : ''}
            </span>
          </div>
          <h3 className="text-xl font-bold text-[var(--text-primary)]">
            {displayedProfile.title}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-xl leading-relaxed">
            {displayedProfile.titleSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 shrink-0">
          <div className="text-right">
            <div className="text-[11px] text-[var(--text-muted)]">
              Общая сила (потолок) · Базовая (минимум)
            </div>
            <div className="text-2xl font-bold font-mono-num text-[var(--text-primary)]">
              ~{displayedProfile.literalElo ?? displayedProfile.estimatedElo}{' '}
              <span className="text-sm font-medium text-[var(--text-secondary)]">
                · база ~{displayedProfile.estimatedElo}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
              Человечность {displayedProfile.humanityScore ?? 50}% · Деб:{' '}
              {displayedProfile.phaseAccuracies?.opening ?? '—'}% · Мит:{' '}
              {displayedProfile.phaseAccuracies?.middlegame ?? '—'}% · Энд:{' '}
              {displayedProfile.phaseAccuracies?.endgame ?? '—'}%
            </div>
          </div>

          <div className="text-right pl-5 border-l border-[var(--border-hairline)]">
            <div className="text-[11px] text-[var(--text-muted)]">Калиброванная точность</div>
            <div className="text-2xl font-bold font-mono-num text-[var(--accent-primary)]">
              {displayedProfile.calibratedAccuracy}%
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
              Сырая: {displayedProfile.rawAccuracy}% · Оппонент:{' '}
              {displayedProfile.opponentAccuracyAvg}%
            </div>
          </div>
        </div>
      </div>

      {/* Mode Switcher: База / Прайм / Тильт / Свой выбор */}
      {hasModes && (
        <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'base' as ProfilePlayMode,
                    label: 'База',
                    count: allContributions.length,
                    icon: Layers,
                    activeCls: 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]',
                    disabled: false,
                  },
                  {
                    id: 'prime' as ProfilePlayMode,
                    label: 'Прайм',
                    count: selection.analysis.primeContributions.length,
                    icon: Flame,
                    activeCls: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300',
                    disabled: selection.analysis.primeContributions.length === 0,
                  },
                  {
                    id: 'tilt' as ProfilePlayMode,
                    label: 'Тильт',
                    count: selection.analysis.tiltContributions.length,
                    icon: TrendingDown,
                    activeCls: 'border-red-500/60 bg-red-500/15 text-red-300',
                    disabled: selection.analysis.tiltContributions.length === 0,
                  },
                  {
                    id: 'custom' as ProfilePlayMode,
                    label: 'Свой выбор',
                    count: effectiveCustomIds.length || allContributions.length,
                    icon: Sliders,
                    activeCls: 'border-amber-500/60 bg-amber-500/15 text-amber-200',
                    disabled: false,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = playMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={tab.disabled}
                    onClick={() => switchMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      active
                        ? tab.activeCls
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    <span className="font-mono-num text-[11px] opacity-80">({tab.count})</span>
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
              Медиана ~{selection.analysis.medianElo} · Прайм{' '}
              {selection.analysis.primeContributions.length > 0
                ? `≥ ${selection.analysis.primeThresholdElo}`
                : 'нет отрыва'}{' '}
              · Тильт{' '}
              {selection.analysis.tiltContributions.length > 0
                ? `≤ ${selection.analysis.tiltThresholdElo}`
                : 'нет провала'}
            </div>
          </div>

          {/* Style Cluster Team Selector inside Прайм / Тильт */}
          {(playMode === 'prime' || playMode === 'tilt') && activeVariants.length > 0 && (
            <div className="space-y-2">
              {activeVariants.length >= 2 ? (
                <>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Обнаружено {activeVariants.length} отдельных команды стиля (отличаются ≥ 3 ключевыми характеристиками, без учёта рокировки):
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {activeVariants.map((variant) => {
                      const isSel =
                        (selection.activeVariant?.id || activeVariants[0].id) === variant.id;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          onClick={() => setSelectedVariantId(variant.id)}
                          className={`text-left p-3 rounded-md border transition-colors space-y-1 ${
                            isSel
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                              {variant.label}
                            </span>
                            <span className="font-mono-num text-xs font-bold text-[var(--accent-primary)] shrink-0">
                              {variant.profile.calibratedAccuracy}% · ~{variant.profile.estimatedElo}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                            Партий: {variant.contributions.length}
                            {variant.bridgeContributionIds.length > 0
                              ? ` (общих: ${variant.bridgeContributionIds.length})`
                              : ''}{' '}
                            · Потолок ~{variant.profile.literalElo ?? variant.profile.estimatedElo}
                          </div>
                          {variant.divergentTraits.length > 0 && (
                            <div className="text-[11px] text-[var(--text-secondary)] truncate">
                              Отличия:{' '}
                              {variant.divergentTraits
                                .slice(0, 3)
                                .map((d) => `${d.label.split(' ')[0]} ${d.value}`)
                                .join(', ')}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="text-[11px] text-[var(--text-muted)]">
                  Единый вариант режима «{playMode === 'prime' ? 'Прайм' : 'Тильт'}» ({activeVariants[0].contributions.length} парт.): ключевые черты стиля в этих партиях похожи и не распадаются на отдельные команды.
                </div>
              )}
            </div>
          )}

          {/* Custom Selection Toolbar */}
          {playMode === 'custom' && (
            <div className="p-2.5 rounded-md border border-amber-500/30 bg-[var(--bg-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[var(--text-muted)]">Диапазон базовой силы:</span>
                <input
                  type="number"
                  value={customMinElo}
                  onChange={(e) => setCustomMinElo(e.target.value)}
                  className="w-16 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-xs"
                  placeholder="Мин"
                />
                <span>—</span>
                <input
                  type="number"
                  value={customMaxElo}
                  onChange={(e) => setCustomMaxElo(e.target.value)}
                  className="w-16 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono-num text-xs"
                  placeholder="Макс"
                />
                <button
                  type="button"
                  onClick={applyCustomEloRange}
                  className="px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[11px] font-semibold"
                >
                  Применить
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCustomIds(allContributions.map((c) => c.contributionId))}
                  className="px-2 py-1 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]"
                >
                  Все ({allContributions.length})
                </button>
                {selection.analysis.primeContributions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCustomIds(selection.analysis.primeContributions.map((c) => c.contributionId))
                    }
                    className="px-2 py-1 rounded border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15"
                  >
                    Взять Прайм
                  </button>
                )}
                {selection.analysis.tiltContributions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCustomIds(selection.analysis.tiltContributions.map((c) => c.contributionId))
                    }
                    className="px-2 py-1 rounded border border-red-500/30 text-red-300 hover:bg-red-500/15"
                  >
                    Взять Тильт
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Move Class Summary */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-[var(--border-hairline)]">
        {ORDERED_MOVE_CLASSES.filter((c) => (displayedProfile.moveCounts[c] || 0) > 0).map((cls) => {
          const meta = MOVE_CLASS_META[cls];
          return (
            <div
              key={cls}
              className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[var(--bg-surface-alt)] text-xs"
              title={meta.shortDesc}
            >
              <span className="truncate flex items-center gap-1.5">
                <span className="font-mono-num font-bold" style={{ color: meta.color }}>
                  {meta.symbol}
                </span>
                <span className="text-[var(--text-secondary)] truncate">{meta.label}</span>
              </span>
              <span className="font-mono-num font-bold ml-1">{displayedProfile.moveCounts[cls]}</span>
            </div>
          );
        })}
      </div>

      {/* Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
        <div className="flex flex-wrap items-center gap-4">
          <button
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            {expanded ? 'Скрыть 16 характеристик' : `Все ${ALL_TRAIT_KEYS.length} характеристик`}
          </button>

          {(allContributions.length > 0 || profile.legacyAggregate || profile.gamesCount > 1) && (
            <button
              onClick={() => setShowGames((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
            >
              <History className="w-3.5 h-3.5" />
              {showGames
                ? `Скрыть партии (${playMode === 'custom' ? effectiveCustomIds.length : shownContributions.length})`
                : playMode === 'base'
                  ? `Партии в профиле (${profile.gamesCount})`
                  : `Партии варианта (${playMode === 'custom' ? effectiveCustomIds.length : shownContributions.length})`}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSaveCumulative && (
            <button
              onClick={() => {
                onSaveCumulative();
                setJustSaved(true);
                window.setTimeout(() => setJustSaved(false), 1600);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                justSaved
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {justSaved ? <Check className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
              {justSaved ? 'Добавлено в профиль' : 'Добавить в накопительный профиль'}
            </button>
          )}
          <button
            onClick={() =>
              onSendToBot('w', {
                mode: hasModes ? playMode : 'base',
                variantId: selection.activeVariant?.id,
                customContributionIds: playMode === 'custom' ? effectiveCustomIds : undefined,
                resolvedAccuracy: Math.round(displayedProfile.calibratedAccuracy),
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold"
          >
            <Bot className="w-3.5 h-3.5" />
            В бота (Белые)
          </button>
          <button
            onClick={() =>
              onSendToBot('b', {
                mode: hasModes ? playMode : 'base',
                variantId: selection.activeVariant?.id,
                customContributionIds: playMode === 'custom' ? effectiveCustomIds : undefined,
                resolvedAccuracy: Math.round(displayedProfile.calibratedAccuracy),
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-semibold"
          >
            <Bot className="w-3.5 h-3.5" />
            В бота (Чёрные)
          </button>
        </div>
      </div>

      {/* Contributed Games List for active Mode / Variant */}
      {showGames && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              {playMode === 'custom'
                ? `Отметьте нужные партии для сборки своего профиля (${effectiveCustomIds.length} из ${allContributions.length})`
                : playMode === 'base'
                  ? 'Все партии профиля и их индивидуальные статы'
                  : `Партии, вошедшие в выбранный вариант («${playMode === 'prime' ? 'Прайм' : 'Тильт'}»)`}
            </span>
          </div>

          {shownContributions.length > 0 ? (
            <div className="divide-y divide-[var(--border-hairline)] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] max-h-80 overflow-y-auto">
              {shownContributions.map((c) => {
                const isChecked = effectiveCustomIds.includes(c.contributionId);
                const traitPreview = summarizeGameTraits(c);
                return (
                  <div
                    key={c.contributionId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {playMode === 'custom' && (
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleCustomGame(c.contributionId)}
                          className="accent-[var(--accent-primary)] w-3.5 h-3.5 shrink-0 cursor-pointer"
                        />
                      )}
                      <span
                        className={`w-2.5 h-2.5 rounded-sm border border-black/30 shrink-0 ${
                          c.color === 'w' ? 'bg-neutral-100' : 'bg-neutral-800'
                        }`}
                        title={c.color === 'w' ? 'Белые' : 'Чёрные'}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-[var(--text-primary)] truncate">
                            {c.gameTitle}
                          </span>
                          {bridgeSet.has(c.contributionId) && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)] text-[10px] font-semibold shrink-0">
                              общая
                            </span>
                          )}
                        </div>
                        {traitPreview && (
                          <div className="text-[10px] text-[var(--text-muted)] truncate">
                            {traitPreview}
                            {c.opponentName ? ` · против ${c.opponentName}` : ''}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                        {c.calibratedAccuracy}% · Общ. ~{c.literalElo ?? c.estimatedElo}{' '}
                        <span className="text-[var(--text-muted)]">
                          (база ~{c.estimatedElo} · соп. {c.opponentAccuracyAvg}%)
                        </span>
                      </span>
                      {onDeleteContribution && (
                        <button
                          onClick={() => onDeleteContribution(c.contributionId)}
                          title="Удалить эту партию из накопительного профиля и пересчитать"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] hover:border-red-500/40 hover:bg-red-500/15 text-[11px] text-[var(--text-muted)] hover:text-red-300 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="px-3 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[11px] text-[var(--text-muted)]">
              Ранее объединено {profile.gamesCount} партий до появления детального списка.
            </div>
          )}

          {profile.legacyAggregate && profile.legacyAggregate.gamesCount > 0 && playMode === 'base' && (
            <div className="text-[11px] text-[var(--text-muted)]">
              + {profile.legacyAggregate.gamesCount} ранних партий, добавленных до обновления списка.
            </div>
          )}
        </div>
      )}

      {/* Expanded Full 16-Trait Matrix Grouped by Category */}
      {expanded && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span>
              Все {ALL_TRAIT_KEYS.length} характеристик откалиброваны относительно базовой силы (~
              {displayedProfile.estimatedElo} Elo · 50 = норма уровня)
            </span>
            <span className="font-mono-num">
              Компенсация стиля: +{displayedProfile.styleAccuracyOffset}%
            </span>
          </div>

          {CATEGORIES.map((cat) => {
            const catKeys = ALL_TRAIT_KEYS.filter((k) => TRAIT_DEFINITIONS[k].category === cat);
            return (
              <div key={cat} className="space-y-2.5">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  {TRAIT_CATEGORY_LABELS[cat]}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {catKeys.map((key: TraitKey) => {
                    const trait = displayedProfile.traits[key];
                    if (!trait) return null;
                    const isMissing = trait.value === null;
                    return (
                      <div
                        key={key}
                        className="p-3 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {trait.label}
                          </span>
                          {isMissing ? (
                            <span className="text-[11px] font-medium text-amber-400">
                              Недостаточно данных ({trait.samples}/{trait.minSamples})
                            </span>
                          ) : (
                            <span className="text-xs font-bold font-mono-num text-[var(--accent-primary)]">
                              {trait.value} / 100
                            </span>
                          )}
                        </div>

                        <div className="h-1.5 w-full rounded-full bg-black/25 overflow-hidden">
                          <div
                            className="h-full transition-all duration-300"
                            style={{
                              width: isMissing ? '0%' : `${trait.value}%`,
                              backgroundColor: 'var(--accent-primary)',
                            }}
                          />
                        </div>

                        <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                          {trait.description}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          Влияние на бота: {trait.botEffectHint}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const ProfilePanel: React.FC<ProfilePanelProps> = ({
  currentWhiteProfile,
  currentBlackProfile,
  savedProfiles,
  onSaveProfileCumulative,
  onDeleteSavedProfile,
  onDeleteContribution,
  onRecalculateProfileFromHistory,
  onDismissProfileConflict,
  onRenameProfile,
  onUseInBot,
}) => {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-bold">Профиль стиля, режимы Прайм / Тильт и сила игры</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Независимая от PGN оценка общей и базовой силы с учётом сложности позиций и давления соперника, переключение режимов Прайм / База / Тильт / Свой выбор и автоматическое выделение разных команд стиля.
        </p>
      </div>

      {currentWhiteProfile && currentBlackProfile ? (
        <div className="space-y-4">
          <ProfileCard
            profile={currentWhiteProfile}
            sideLabel="Белые в текущей партии"
            defaultExpanded={true}
            onSaveCumulative={() => onSaveProfileCumulative(currentWhiteProfile, 'w')}
            onRename={(newName) => onRenameProfile(currentWhiteProfile, newName, 'current-w')}
            onSendToBot={(side, opts) => onUseInBot(currentWhiteProfile, side, opts)}
          />
          <ProfileCard
            profile={currentBlackProfile}
            sideLabel="Чёрные в текущей партии"
            defaultExpanded={false}
            onSaveCumulative={() => onSaveProfileCumulative(currentBlackProfile, 'b')}
            onRename={(newName) => onRenameProfile(currentBlackProfile, newName, 'current-b')}
            onSendToBot={(side, opts) => onUseInBot(currentBlackProfile, side, opts)}
          />
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center space-y-2">
          <div className="text-sm font-semibold">Текущая партия ещё не проанализирована</div>
          <p className="text-xs text-[var(--text-muted)]">
            Перейдите во вкладку «Анализ партии» и запустите разбор Stockfish, чтобы получить титул, оценку силы и 16 характеристик стиля.
          </p>
        </div>
      )}

      {/* Cumulative Saved Profiles */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">Накопительные профили игроков</h3>
          <span className="text-xs text-[var(--text-muted)] font-mono-num">
            Сохранено: {savedProfiles.length}
          </span>
        </div>

        {savedProfiles.length === 0 ? (
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-xs text-[var(--text-muted)]">
            Нажмите «Добавить в накопительный профиль» на карточке игрока выше — партии объединятся, и вы сможете переключать Прайм, Базу, Тильт и Свой выбор.
          </div>
        ) : (
          <div className="space-y-4">
            {savedProfiles.map((p) => (
              <div key={p.id} className="relative">
                <button
                  onClick={() => onDeleteSavedProfile(p.id)}
                  title="Удалить весь накопительный профиль"
                  className="absolute top-4 right-4 p-1.5 rounded text-[var(--text-muted)] hover:text-red-400 hover:bg-[var(--bg-hover)] z-10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <ProfileCard
                  profile={p}
                  sideLabel="Накопительный профиль"
                  onDeleteContribution={(contributionId) =>
                    onDeleteContribution(p.id, contributionId)
                  }
                  onRecalculateFromHistory={() => onRecalculateProfileFromHistory(p.id)}
                  onDismissConflict={() => onDismissProfileConflict(p.id)}
                  onRename={(newName) => onRenameProfile(p, newName, 'saved')}
                  onSendToBot={(side, opts) => onUseInBot(p, side, opts)}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
