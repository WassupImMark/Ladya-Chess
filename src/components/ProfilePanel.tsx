import React, { useState } from 'react';
import { Bot, Trash2, ChevronDown, ChevronUp, UserCheck, Pencil, Check, X, History } from 'lucide-react';
import { PlayerStyleProfile, TraitKey } from '../types/chess';
import { MOVE_CLASS_META, ORDERED_MOVE_CLASSES } from '../utils/classifications';
import {
  ALL_TRAIT_KEYS,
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
  onRenameProfile: (
    profile: PlayerStyleProfile,
    newName: string,
    target: 'current-w' | 'current-b' | 'saved'
  ) => void;
  onUseInBot: (profile: PlayerStyleProfile, side: 'w' | 'b') => void;
}

const CATEGORIES: Array<'tactics' | 'positional' | 'psychology' | 'phases'> = [
  'tactics',
  'positional',
  'psychology',
  'phases',
];

const ProfileCard: React.FC<{
  profile: PlayerStyleProfile;
  sideLabel: string;
  onSaveCumulative?: () => void;
  onDeleteContribution?: (contributionId: string) => void;
  onRename: (newName: string) => void;
  onSendToBot: (side: 'w' | 'b') => void;
  defaultExpanded?: boolean;
}> = ({
  profile,
  sideLabel,
  onSaveCumulative,
  onDeleteContribution,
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

  const contributions = profile.gameContributions || [];

  const commitRename = () => {
    const clean = draftName.trim();
    if (clean && clean !== profile.playerName) {
      onRename(clean);
    }
    setIsRenaming(false);
  };

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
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
                <span className="font-mono-num">PGN {profile.pgnElo} Elo</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">Партий: {profile.gamesCount}</span>
          </div>
          <h3 className="text-xl font-bold text-[var(--text-primary)]">{profile.title}</h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-xl leading-relaxed">
            {profile.titleSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 shrink-0">
          <div className="text-right">
            <div className="text-[11px] text-[var(--text-muted)]">
              Сила игры · Базовый уровень
            </div>
            <div className="text-2xl font-bold font-mono-num text-[var(--text-primary)]">
              ~{profile.literalElo ?? profile.estimatedElo}{' '}
              <span className="text-sm font-medium text-[var(--text-secondary)]">
                · база ~{profile.estimatedElo}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
              Человечность {profile.humanityScore ?? 50}% · Деб: {profile.phaseAccuracies?.opening ?? '—'}% · Мит: {profile.phaseAccuracies?.middlegame ?? '—'}% · Энд: {profile.phaseAccuracies?.endgame ?? '—'}%
            </div>
          </div>

          <div className="text-right pl-5 border-l border-[var(--border-hairline)]">
            <div className="text-[11px] text-[var(--text-muted)]">Калиброванная точность</div>
            <div className="text-2xl font-bold font-mono-num text-[var(--accent-primary)]">
              {profile.calibratedAccuracy}%
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
              Сырая: {profile.rawAccuracy}% · Оппонент: {profile.opponentAccuracyAvg}%
            </div>
          </div>
        </div>
      </div>

      {/* Compact Move Class Summary */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-[var(--border-hairline)]">
        {ORDERED_MOVE_CLASSES.filter((c) => (profile.moveCounts[c] || 0) > 0).map((cls) => {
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
              <span className="font-mono-num font-bold ml-1">{profile.moveCounts[cls]}</span>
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

          {onDeleteContribution && (contributions.length > 0 || profile.legacyAggregate || profile.gamesCount > 1) && (
            <button
              onClick={() => setShowGames((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
            >
              <History className="w-3.5 h-3.5" />
              {showGames
                ? `Скрыть партии (${profile.gamesCount})`
                : `Партии в профиле (${profile.gamesCount})`}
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
            onClick={() => onSendToBot('w')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold"
          >
            <Bot className="w-3.5 h-3.5" />
            В бота (Белые)
          </button>
          <button
            onClick={() => onSendToBot('b')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-semibold"
          >
            <Bot className="w-3.5 h-3.5" />
            В бота (Чёрные)
          </button>
        </div>
      </div>

      {/* Contributed Games List with Per-Game Removal */}
      {onDeleteContribution && showGames && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>Партии в накопительной статистике (удаление мгновенно пересчитает все статы и Elo)</span>
          </div>

          {contributions.length > 0 ? (
            <div className="divide-y divide-[var(--border-hairline)] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]">
              {contributions.map((c) => (
                <div
                  key={c.contributionId}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-sm border border-black/30 shrink-0 ${
                        c.color === 'w' ? 'bg-neutral-100' : 'bg-neutral-800'
                      }`}
                      title={c.color === 'w' ? 'Белые' : 'Чёрные'}
                    />
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {c.gameTitle}
                    </span>
                    {c.opponentName && !c.gameTitle.toLowerCase().includes(c.opponentName.toLowerCase()) && (
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        · против {c.opponentName}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                      {c.calibratedAccuracy}% · Сила ~{c.literalElo ?? c.estimatedElo}{' '}
                      <span className="text-[var(--text-muted)]">(база ~{c.estimatedElo})</span>
                    </span>
                    <button
                      onClick={() => onDeleteContribution(c.contributionId)}
                      title="Удалить эту партию из накопительного профиля и пересчитать"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] hover:border-red-500/40 hover:bg-red-500/15 text-[11px] text-[var(--text-muted)] hover:text-red-300 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      Удалить
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-3 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[11px] text-[var(--text-muted)]">
              Ранее объединено {profile.gamesCount} партий до появления списка. Новые добавленные партии будут отображаться здесь и удаляться по одной.
            </div>
          )}

          {profile.legacyAggregate && profile.legacyAggregate.gamesCount > 0 && (
            <div className="text-[11px] text-[var(--text-muted)]">
              + {profile.legacyAggregate.gamesCount} ранних партий, добавленных до обновления списка (их можно сбросить только удалением всего профиля).
            </div>
          )}
        </div>
      )}

      {/* Expanded Full 16-Trait Matrix Grouped by Category */}
      {expanded && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span>
              Все {ALL_TRAIT_KEYS.length} характеристик откалиброваны относительно базового уровня (~{profile.pgnElo ?? profile.estimatedElo} Elo · 50 = норма лиги)
            </span>
            <span className="font-mono-num">
              Компенсация стиля: +{profile.styleAccuracyOffset}%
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
                    const trait = profile.traits[key];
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
  onRenameProfile,
  onUseInBot,
}) => {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-bold">Профиль стиля, титул, оценка Elo и характеристики</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          16 характеристик по тактике, жертвам, защите, реализации, структуре и фазам партии с примерной оценкой рейтинговой силы (~Elo) и поправкой на игру соперника. Короткие фазы помечаются как «Недостаточно данных».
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
            onSendToBot={(side) => onUseInBot(currentWhiteProfile, side)}
          />
          <ProfileCard
            profile={currentBlackProfile}
            sideLabel="Чёрные в текущей партии"
            defaultExpanded={false}
            onSaveCumulative={() => onSaveProfileCumulative(currentBlackProfile, 'b')}
            onRename={(newName) => onRenameProfile(currentBlackProfile, newName, 'current-b')}
            onSendToBot={(side) => onUseInBot(currentBlackProfile, side)}
          />
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center space-y-2">
          <div className="text-sm font-semibold">Текущая партия ещё не проанализирована</div>
          <p className="text-xs text-[var(--text-muted)]">
            Перейдите во вкладку «Анализ партии» и запустите двухпроходный разбор Stockfish, чтобы получить титул, оценку Elo и 16 характеристик стиля.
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
            Нажмите «Добавить в накопительный профиль» на карточке игрока выше — новые партии того же ника будут взвешенно объединяться, уточняя все 16 характеристик и оценку Elo.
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
                  onRename={(newName) => onRenameProfile(p, newName, 'saved')}
                  onSendToBot={(side) => onUseInBot(p, side)}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
