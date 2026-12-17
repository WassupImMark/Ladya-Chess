import React, { useMemo, useState } from 'react';
import {
  FolderOpen,
  History,
  Search,
  Trash2,
  Pencil,
  Check,
  X,
  ArrowLeftRight,
  CheckSquare,
  Square,
  Star,
  UserCheck,
  ChevronDown,
} from 'lucide-react';
import { EvaluatedMove, MoveClass, PlayerStyleProfile, SavedGameRecord } from '../types/chess';
import { MOVE_CLASS_META } from '../utils/classifications';
import { buildPlayerStyleProfile } from '../utils/styleEngine';

interface HistoryPanelProps {
  savedGames: SavedGameRecord[];
  savedProfiles: PlayerStyleProfile[];
  onOpenGame: (record: SavedGameRecord) => void;
  onDeleteGame: (id: string) => void;
  onUpdateGameMeta: (
    id: string,
    patch: {
      title: string;
      whiteName: string;
      blackName: string;
      whiteElo?: number;
      blackElo?: number;
    }
  ) => void;
  onClearHistory: () => void;
  onGoToAnalysis: () => void;
  onBulkAddToProfile: (gameIds: string[], targetPlayerName: string, side?: 'w' | 'b') => void;
  onBulkRemoveFromProfiles: (gameIds: string[]) => void;
  onBulkDeleteGames: (gameIds: string[]) => void;
  onToggleGameInProfile: (game: SavedGameRecord, targetPlayerName: string, side: 'w' | 'b') => void;
}

type HistoryFilter = 'all' | 'highlights' | 'mistakes' | 'in_profile';

const SUMMARY_CLASSES: MoveClass[] = [
  'true_brilliant',
  'brilliant',
  'etude_brilliant',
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
    etude_brilliant: 0,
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
  savedProfiles,
  onOpenGame,
  onDeleteGame,
  onUpdateGameMeta,
  onClearHistory,
  onGoToAnalysis,
  onBulkAddToProfile,
  onBulkRemoveFromProfiles,
  onBulkDeleteGames,
  onToggleGameInProfile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftWhite, setDraftWhite] = useState('');
  const [draftBlack, setDraftBlack] = useState('');
  const [draftWhiteElo, setDraftWhiteElo] = useState('');
  const [draftBlackElo, setDraftBlackElo] = useState('');

  // Bulk selection state
  const [selectedGameIds, setSelectedGameIds] = useState<Set<string>>(new Set());
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkPlayerName, setBulkPlayerName] = useState('');
  const [bulkSide, setBulkSide] = useState<'auto' | 'w' | 'b'>('auto');

  // Map each savedGame to profile names that include it
  const profileLinksMap = useMemo(() => {
    const map = new Map<
      string,
      { whiteProfileNames: string[]; blackProfileNames: string[] }
    >();
    for (const g of savedGames) {
      map.set(g.id, { whiteProfileNames: [], blackProfileNames: [] });
    }
    for (const p of savedProfiles) {
      if (p.gameContributions) {
        for (const c of p.gameContributions) {
          if (c.sourceGameId && map.has(c.sourceGameId)) {
            const entry = map.get(c.sourceGameId)!;
            if (c.color === 'w') {
              if (!entry.whiteProfileNames.includes(p.playerName)) {
                entry.whiteProfileNames.push(p.playerName);
              }
            } else {
              if (!entry.blackProfileNames.includes(p.playerName)) {
                entry.blackProfileNames.push(p.playerName);
              }
            }
          }
        }
      }
    }
    return map;
  }, [savedGames, savedProfiles]);

  const startEdit = (record: SavedGameRecord) => {
    setEditingId(record.id);
    setDraftTitle(record.title);
    setDraftWhite(record.whiteName);
    setDraftBlack(record.blackName);
    setDraftWhiteElo(record.whiteElo ? String(record.whiteElo) : '');
    setDraftBlackElo(record.blackElo ? String(record.blackElo) : '');
  };

  const commitEdit = (id: string) => {
    const parseElo = (s: string) => {
      const n = parseInt(s.trim(), 10);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };
    const whiteName = draftWhite.trim() || 'Белые';
    const blackName = draftBlack.trim() || 'Чёрные';
    const title = draftTitle.trim() || `${whiteName} — ${blackName}`;
    onUpdateGameMeta(id, {
      title,
      whiteName,
      blackName,
      whiteElo: parseElo(draftWhiteElo),
      blackElo: parseElo(draftBlackElo),
    });
    setEditingId(null);
  };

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
          whiteCounts.etude_brilliant +
          whiteCounts.tactical_shot +
          whiteCounts.quiet_move +
          whiteCounts.great +
          blackCounts.true_brilliant +
          blackCounts.brilliant +
          blackCounts.etude_brilliant +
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

      const links = profileLinksMap.get(g.id) || { whiteProfileNames: [], blackProfileNames: [] };
      const isInAnyProfile =
        links.whiteProfileNames.length > 0 || links.blackProfileNames.length > 0;

      return {
        record: g,
        whiteProfile,
        blackProfile,
        whiteCounts,
        blackCounts,
        hasHighlights,
        hasMistakes,
        isInAnyProfile,
        links,
      };
    });
  }, [savedGames, profileLinksMap]);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedGames.filter((item) => {
      if (filter === 'highlights' && !item.hasHighlights) return false;
      if (filter === 'mistakes' && !item.hasMistakes) return false;
      if (filter === 'in_profile' && !item.isInAnyProfile) return false;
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

  // Suggested profile names from saved profiles and recent game players
  const suggestedPlayers = useMemo(() => {
    const set = new Set<string>();
    for (const p of savedProfiles) {
      if (p.playerName) set.add(p.playerName);
    }
    for (const g of savedGames) {
      if (g.whiteName && g.whiteName !== 'Белые') set.add(g.whiteName);
      if (g.blackName && g.blackName !== 'Чёрные') set.add(g.blackName);
    }
    return Array.from(set).slice(0, 10);
  }, [savedProfiles, savedGames]);

  const handleSelectAll = () => {
    if (selectedGameIds.size === filteredGames.length) {
      setSelectedGameIds(new Set());
    } else {
      setSelectedGameIds(new Set(filteredGames.map((g) => g.record.id)));
    }
  };

  const handleExecuteBulkAddToProfile = () => {
    if (selectedGameIds.size === 0) return;
    const player = bulkPlayerName.trim();
    if (!player) return;
    const forcedColor = bulkSide === 'auto' ? undefined : bulkSide;
    onBulkAddToProfile(Array.from(selectedGameIds), player, forcedColor);
    setBulkModalOpen(false);
    setSelectedGameIds(new Set());
  };

  const handleExecuteBulkRemove = () => {
    if (selectedGameIds.size === 0) return;
    if (window.confirm(`Удалить ${selectedGameIds.size} выбранных партий из всех профилей ботов?`)) {
      onBulkRemoveFromProfiles(Array.from(selectedGameIds));
      setSelectedGameIds(new Set());
    }
  };

  const handleExecuteBulkDeleteGames = () => {
    if (selectedGameIds.size === 0) return;
    if (window.confirm(`Безвозвратно удалить ${selectedGameIds.size} выбранных партий из истории?`)) {
      onBulkDeleteGames(Array.from(selectedGameIds));
      setSelectedGameIds(new Set());
    }
  };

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
            Сохранено: {savedGames.length} · мгновенный просмотр и управление стилями ботов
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
              placeholder="Поиск по игрокам, дебюту или названию..."
              className="w-full pl-8 pr-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => setFilter('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Все ({savedGames.length})
            </button>
            <button
              onClick={() => setFilter('in_profile')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filter === 'in_profile'
                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              В профиле бота
            </button>
            <button
              onClick={() => setFilter('highlights')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filter === 'highlights'
                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Бриллианты и тактика
            </button>
            <button
              onClick={() => setFilter('mistakes')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filter === 'mistakes'
                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              С ошибками
            </button>
          </div>
        </div>
      )}

      {/* Bulk Selection Bar */}
      {filteredGames.length > 0 && (
        <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={handleSelectAll}
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              {selectedGameIds.size > 0 && selectedGameIds.size === filteredGames.length ? (
                <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
              ) : (
                <Square className="w-4 h-4" />
              )}
              <span>
                {selectedGameIds.size > 0
                  ? `Выбрано: ${selectedGameIds.size} из ${filteredGames.length}`
                  : 'Выбрать все партии'}
              </span>
            </button>

            {selectedGameIds.size > 0 && (
              <button
                onClick={() => setSelectedGameIds(new Set())}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] ml-1"
              >
                Снять выбор
              </button>
            )}
          </div>

          {selectedGameIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => {
                  if (!bulkPlayerName && suggestedPlayers.length > 0) {
                    setBulkPlayerName(suggestedPlayers[0]);
                  }
                  setBulkModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold whitespace-nowrap shadow-xs"
              >
                <UserCheck className="w-3.5 h-3.5" />
                В профиль бота ({selectedGameIds.size})
              </button>

              <button
                onClick={handleExecuteBulkRemove}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-secondary)] whitespace-nowrap"
                title="Убрать выбранные партии из всех накопительных профилей"
              >
                <X className="w-3.5 h-3.5 text-amber-400" />
                Убрать из профилей
              </button>

              <button
                onClick={handleExecuteBulkDeleteGames}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-xs text-red-300 whitespace-nowrap"
                title="Удалить выбранные партии из истории"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Удалить
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal for Bulk Profile Selection */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                <h3 className="font-bold text-sm">Добавление партий в стиль бота</h3>
              </div>
              <button
                onClick={() => setBulkModalOpen(false)}
                className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              Будет добавлено партий: <span className="font-mono-num font-bold text-[var(--text-primary)]">{selectedGameIds.size}</span>. Статистика, точность и стиль игры выбранного игрока автоматически обновятся.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                  Имя игрока / профиля бота:
                </label>
                <input
                  type="text"
                  value={bulkPlayerName}
                  onChange={(e) => setBulkPlayerName(e.target.value)}
                  placeholder="Например, MaratShachmaty"
                  className="w-full px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              {suggestedPlayers.length > 0 && (
                <div>
                  <span className="text-[11px] text-[var(--text-muted)]">Быстрый выбор из базы:</span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {suggestedPlayers.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => setBulkPlayerName(name)}
                        className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
                          bulkPlayerName.toLowerCase() === name.toLowerCase()
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                  Сторона игрока в партиях:
                </label>
                <select
                  value={bulkSide}
                  onChange={(e) => setBulkSide(e.target.value as 'auto' | 'w' | 'b')}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                >
                  <option value="auto">Определять автоматически по имени в партии</option>
                  <option value="w">Всегда брать ходы Белых</option>
                  <option value="b">Всегда брать ходы Чёрных</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="px-3 py-1.5 rounded text-xs border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkAddToProfile}
                disabled={!bulkPlayerName.trim()}
                className="px-4 py-1.5 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-50"
              >
                Добавить в профиль
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Games List */}
      <div className="p-4 overflow-y-auto space-y-3 max-h-[75vh]">
        {savedGames.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              История пока пуста
            </div>
            <div className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              Запустите анализ партии на вкладке «Анализ» или воспользуйтесь пакетной загрузкой нескольких партий.
            </div>
            <div className="pt-2">
              <button
                onClick={onGoToAnalysis}
                className="px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold"
              >
                Перейти к доске
              </button>
            </div>
          </div>
        ) : filteredGames.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            По вашему фильтру или запросу партий не найдено.
          </div>
        ) : (
          filteredGames.map(
            ({ record, whiteProfile, blackProfile, whiteCounts, blackCounts, links }) => {
              const totalMoves = Math.ceil(record.evaluatedMoves.length / 2);
              const isSelected = selectedGameIds.has(record.id);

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
                  className={`p-3.5 rounded-lg border transition-colors space-y-2.5 ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/5'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]'
                  }`}
                >
                  {/* Top metadata line with checkbox */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          const next = new Set(selectedGameIds);
                          if (isSelected) next.delete(record.id);
                          else next.add(record.id);
                          setSelectedGameIds(next);
                        }}
                        className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 transition-colors"
                        title={isSelected ? 'Снять выбор' : 'Выбрать партию'}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>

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
                        onClick={() =>
                          editingId === record.id ? setEditingId(null) : startEdit(record)
                        }
                        className={`p-1.5 rounded border transition-colors ${
                          editingId === record.id
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                        title="Изменить имена, Elo и название"
                        aria-label="Переименовать партию"
                      >
                        <Pencil className="w-3.5 h-3.5" />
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

                  {editingId === record.id && (
                    <div
                      className="p-3 rounded border border-[var(--accent-primary)]/40 bg-[var(--bg-canvas)] space-y-2"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitEdit(record.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftWhite}
                            onChange={(e) => setDraftWhite(e.target.value)}
                            placeholder="Белые"
                            className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                          <input
                            type="number"
                            value={draftWhiteElo}
                            onChange={(e) => setDraftWhiteElo(e.target.value)}
                            placeholder="Elo"
                            className="w-16 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-mono-num text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftBlack}
                            onChange={(e) => setDraftBlack(e.target.value)}
                            placeholder="Чёрные"
                            className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                          <input
                            type="number"
                            value={draftBlackElo}
                            onChange={(e) => setDraftBlackElo(e.target.value)}
                            placeholder="Elo"
                            className="w-16 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-mono-num text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          placeholder="Название партии"
                          className="flex-1 min-w-[180px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setDraftWhite(draftBlack);
                            setDraftBlack(draftWhite);
                            setDraftWhiteElo(draftBlackElo);
                            setDraftBlackElo(draftWhiteElo);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[11px] text-[var(--text-secondary)] whitespace-nowrap"
                          title="Поменять Белых и Чёрных местами"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          Местами
                        </button>
                        <button
                          type="button"
                          onClick={() => commitEdit(record.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold whitespace-nowrap"
                        >
                          <Check className="w-3 h-3" />
                          Сохранить
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
                        >
                          <X className="w-3 h-3" />
                          Отмена
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Players + Elo + Accuracy + Class Symbols */}
                  <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 gap-2 text-xs">
                    {/* White player row */}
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
                            · {whiteProfile.calibratedAccuracy}% · Сила ~
                            <span className="text-[var(--accent-primary)] font-semibold">
                              {whiteProfile.literalElo ?? whiteProfile.estimatedElo}
                            </span>{' '}
                            <span className="text-[var(--text-muted)]">
                              (база ~{whiteProfile.estimatedElo})
                            </span>
                          </span>
                        )}

                        {/* Individual White Profile Toggle / Status */}
                        {links.whiteProfileNames.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleGameInProfile(
                                record,
                                links.whiteProfileNames[0],
                                'w'
                              )
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
                            title="Партия включена в профиль бота. Нажмите, чтобы убрать её из профиля."
                          >
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            <span>В профиле: {links.whiteProfileNames[0]}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleGameInProfile(record, record.whiteName, 'w')
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
                            title={`Добавить ходы Белых в профиль игрока ${record.whiteName}`}
                          >
                            <Star className="w-3 h-3" />
                            <span>В профиль Белых</span>
                          </button>
                        )}
                      </div>
                      <div>{renderBadges(whiteCounts)}</div>
                    </div>

                    {/* Black player row */}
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
                            · {blackProfile.calibratedAccuracy}% · Сила ~
                            <span className="text-[var(--accent-primary)] font-semibold">
                              {blackProfile.literalElo ?? blackProfile.estimatedElo}
                            </span>{' '}
                            <span className="text-[var(--text-muted)]">
                              (база ~{blackProfile.estimatedElo})
                            </span>
                          </span>
                        )}

                        {/* Individual Black Profile Toggle / Status */}
                        {links.blackProfileNames.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleGameInProfile(
                                record,
                                links.blackProfileNames[0],
                                'b'
                              )
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
                            title="Партия включена в профиль бота. Нажмите, чтобы убрать её из профиля."
                          >
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            <span>В профиле: {links.blackProfileNames[0]}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleGameInProfile(record, record.blackName, 'b')
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
                            title={`Добавить ходы Чёрных в профиль игрока ${record.blackName}`}
                          >
                            <Star className="w-3 h-3" />
                            <span>В профиль Чёрных</span>
                          </button>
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
