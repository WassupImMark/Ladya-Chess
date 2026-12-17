import React, { useMemo, useState } from 'react';
import { FolderOpen, History, Search, Trash2 } from 'lucide-react';
import { EvaluatedMove, MoveClass, SavedGameRecord } from '../types/chess';
import { MOVE_CLASS_META } from '../utils/classifications';
import { buildPlayerStyleProfile } from '../utils/styleEngine';

interface HistoryPanelProps {
  savedGames: SavedGameRecord[];
  onOpenGame: (record: SavedGameRecord) => void;
  onDeleteGame: (id: string) => void;
  onClearHistory: () => void;
  onGoToAnalysis: () => void;
}

type HistoryFilter = 'all' | 'highlights' | 'mistakes';

const SUMMARY_CLASSES: MoveClass[] = [
  'true_brilliant',
  'brilliant',
  'tactical_shot',
  'quiet_move',
  'great',
  'inaccuracy',
  'mistake',
  'blunder',
  'missed_win',
  'missed_opportunity',
];

function computeClassCounts(
  evaluatedMoves: EvaluatedMove[],
  color: 'w' | 'b'
): Record<MoveClass, number> {
  const counts: Record<MoveClass, number> = {
    true_brilliant: 0,
    brilliant: 0,
    tactical_shot: 0,
    quiet_move: 0,
    great: 0,
    best: 0,
    theory: 0,
    solid: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    missed_opportunity: 0,
    missed_win: 0,
  };
  for (const m of evaluatedMoves) {
    if (m.color === color) {
      counts[m.classification] = (counts[m.classification] || 0) + 1;
    }
  }
  return counts;
}

function formatHistoryDate(ts: number): string {
  try {
    return new Date(ts).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  savedGames,
  onOpenGame,
  onDeleteGame,
  onClearHistory,
  onGoToAnalysis,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const enrichedGames = useMemo(() => {
    return savedGames.map((g) => {
      const whiteProfile =
        g.whiteProfile ??
        (g.evaluatedMoves.length > 0
          ? buildPlayerStyleProfile(g.whiteName, g.evaluatedMoves, 'w', undefined, g.whiteElo, g.blackElo)
          : undefined);
      const blackProfile =
        g.blackProfile ??
        (g.evaluatedMoves.length > 0
          ? buildPlayerStyleProfile(g.blackName, g.evaluatedMoves, 'b', undefined, g.blackElo, g.whiteElo)
          : undefined);

      const whiteCounts = computeClassCounts(g.evaluatedMoves, 'w');
      const blackCounts = computeClassCounts(g.evaluatedMoves, 'b');

      const hasHighlights =
        whiteCounts.true_brilliant +
          whiteCounts.brilliant +
          whiteCounts.tactical_shot +
          whiteCounts.quiet_move +
          whiteCounts.great +
          blackCounts.true_brilliant +
          blackCounts.brilliant +
          blackCounts.tactical_shot +
          blackCounts.quiet_move +
          blackCounts.great >
        0;

      const hasMistakes =
        whiteCounts.mistake +
          whiteCounts.blunder +
          whiteCounts.missed_win +
          whiteCounts.missed_opportunity +
          blackCounts.mistake +
          blackCounts.blunder +
          blackCounts.missed_win +
          blackCounts.missed_opportunity >
        0;

      return {
        record: g,
        whiteProfile,
        blackProfile,
        whiteCounts,
        blackCounts,
        hasHighlights,
        hasMistakes,
      };
    });
  }, [savedGames]);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedGames.filter((item) => {
      if (filter === 'highlights' && !item.hasHighlights) return false;
      if (filter === 'mistakes' && !item.hasMistakes) return false;
      if (!q) return true;
      const g = item.record;
      return (
        g.title.toLowerCase().includes(q) ||
        g.whiteName.toLowerCase().includes(q) ||
        g.blackName.toLowerCase().includes(q) ||
        (g.opening && g.opening.toLowerCase().includes(q))
      );
    });
  }, [enrichedGames, filter, searchQuery]);

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
            <History className="w-4 h-4 text-[var(--accent-primary)]" />
            <span>История разобранных партий</span>
          </div>
          <div className="text-xs text-[var(--text-muted)] font-mono-num">
            Сохранено партий: {savedGames.length} · мгновенное открытие без повторного пересчёта
          </div>
        </div>

        {savedGames.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <button
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap"
                >
                  Подтвердить очистку
                </button>
                <button
                  onClick={() => setConfirmClear(false)}
                  className="px-2.5 py-1.5 rounded border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
                >
                  Отмена
                </button>
              </>
            ) : (
              <button
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-secondary)] whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Очистить всё
              </button>
            )}
          </div>
        )}
      </div>

      {/* Search & Filter Controls */}
      {savedGames.length > 0 && (
        <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по игроку, дебюту или названию..."
              className="w-full pl-8 pr-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
            {(
              [
                { id: 'all' as HistoryFilter, label: 'Все' },
                { id: 'highlights' as HistoryFilter, label: 'С яркими ходами' },
                { id: 'mistakes' as HistoryFilter, label: 'С ошибками' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  filter === f.id
                    ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Games List */}
      <div className="p-4 space-y-3 max-h-[calc(100vh-240px)] overflow-y-auto">
        {savedGames.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-3">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              История пока пуста
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              После завершения анализа любой партии она автоматически сохранится здесь с точностью, примерным рейтингом и сводкой ходов.
            </p>
            <button
              onClick={onGoToAnalysis}
              className="px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold"
            >
              Перейти к анализу
            </button>
          </div>
        ) : filteredGames.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            По вашему фильтру или запросу партий не найдено.
          </div>
        ) : (
          filteredGames.map(
            ({ record, whiteProfile, blackProfile, whiteCounts, blackCounts }) => {
              const totalMoves = Math.ceil(record.evaluatedMoves.length / 2);
              const renderBadges = (counts: Record<MoveClass, number>) => {
                const entries = SUMMARY_CLASSES.filter((cls) => (counts[cls] || 0) > 0);
                if (entries.length === 0) {
                  return (
                    <span className="text-[11px] text-[var(--text-muted)]">ровная игра</span>
                  );
                }
                return (
                  <span className="inline-flex flex-wrap items-center gap-2 font-mono-num text-[11px]">
                    {entries.map((cls) => {
                      const meta = MOVE_CLASS_META[cls];
                      return (
                        <span
                          key={cls}
                          title={`${meta.label}: ${counts[cls]}`}
                          className="inline-flex items-center gap-0.5"
                        >
                          <span className="font-extrabold" style={{ color: meta.color }}>
                            {meta.symbol}
                          </span>
                          <span className="text-[var(--text-secondary)]">{counts[cls]}</span>
                        </span>
                      );
                    })}
                  </span>
                );
              };

              return (
                <div
                  key={record.id}
                  className="p-3.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] space-y-2.5"
                >
                  {/* Top metadata line (unboxed typography, tabular numerals) */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {record.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] font-mono-num">
                        <span>{formatHistoryDate(record.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{totalMoves} ход.</span>
                        <span aria-hidden="true">·</span>
                        <span>гл. {record.targetDepth}</span>
                        {record.opening && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans text-[var(--text-secondary)]">
                              {record.opening}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => onOpenGame(record)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Открыть
                      </button>
                      <button
                        onClick={() => onDeleteGame(record.id)}
                        className="p-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-red-500/15 hover:text-red-400 hover:border-red-500/30 text-[var(--text-muted)] transition-colors"
                        title="Удалить партию из истории"
                        aria-label="Удалить партию"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Players + Elo + Accuracy + Class Symbols */}
                  <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 gap-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-num text-[11px] text-[var(--text-muted)] w-4 shrink-0">
                          Б
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] truncate">
                          {record.whiteName}
                        </span>
                        {record.whiteElo && (
                          <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                            ({record.whiteElo})
                          </span>
                        )}
                        {whiteProfile && (
                          <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                            · {whiteProfile.calibratedAccuracy}% · ~{whiteProfile.estimatedElo} Elo
                          </span>
                        )}
                      </div>
                      <div>{renderBadges(whiteCounts)}</div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-num text-[11px] text-[var(--text-muted)] w-4 shrink-0">
                          Ч
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] truncate">
                          {record.blackName}
                        </span>
                        {record.blackElo && (
                          <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                            ({record.blackElo})
                          </span>
                        )}
                        {blackProfile && (
                          <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                            · {blackProfile.calibratedAccuracy}% · ~{blackProfile.estimatedElo} Elo
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        {renderBadges(blackCounts)}
                        <span className="font-mono-num font-bold text-[var(--text-primary)]">
                          {record.result}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            }
          )
        )}
      </div>
    </div>
  );
};
