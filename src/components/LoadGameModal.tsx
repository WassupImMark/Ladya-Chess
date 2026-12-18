import React, { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Upload,
  Search,
  X,
  FileText,
  Globe,
  Layers,
  CheckSquare,
  Square,
  Play,
  UserCheck,
} from 'lucide-react';
import { AnalysisMode, AppSettings, ImportedPlayerGame } from '../types/chess';
import { SAMPLE_GAMES } from '../data/sampleGames';
import { loadSettings } from '../services/storage';
import {
  fetchChessComUserGames,
  fetchLichessUserGames,
  parseMultiPgnToLocalGames,
} from '../services/databaseApi';

interface LoadGameModalProps {
  open: boolean;
  onClose: () => void;
  defaultSettings?: AppSettings;
  onLoadPgn: (
    pgn: string,
    title?: string,
    customNames?: { whiteName?: string; blackName?: string }
  ) => void;
  onLoadFen: (fen: string, customNames?: { whiteName?: string; blackName?: string }) => void;
  onEnqueueBatch?: (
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
  ) => void;
}

type TabType = 'pgn' | 'player' | 'batch_pgn' | 'presets';

export const LoadGameModal: React.FC<LoadGameModalProps> = ({
  open,
  onClose,
  defaultSettings,
  onLoadPgn,
  onLoadFen,
  onEnqueueBatch,
}) => {
  const effectiveSettings = defaultSettings ?? loadSettings();
  const [tab, setTab] = useState<TabType>('pgn');
  const [textInput, setTextInput] = useState('');
  const [customWhite, setCustomWhite] = useState('');
  const [customBlack, setCustomBlack] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Player search tab
  const [platform, setPlatform] = useState<'lichess' | 'chesscom'>('lichess');
  const [username, setUsername] = useState('');
  const [fetchCount, setFetchCount] = useState<number>(50);
  const [loadingGames, setLoadingGames] = useState(false);
  const [playerGames, setPlayerGames] = useState<ImportedPlayerGame[]>([]);
  const [selectedPlayerGameIds, setSelectedPlayerGameIds] = useState<Set<string>>(new Set());

  // Batch PGN tab
  const [batchPgnText, setBatchPgnText] = useState('');
  const [batchParsedGames, setBatchParsedGames] = useState<ImportedPlayerGame[]>([]);
  const [selectedBatchGameIds, setSelectedBatchGameIds] = useState<Set<string>>(new Set());

  // Common batch settings inherited from global settings
  const [batchTargetDepth, setBatchTargetDepth] = useState<number>(effectiveSettings.analysisDepth);
  const [batchAnalysisMode, setBatchAnalysisMode] = useState<AnalysisMode>(
    effectiveSettings.analysisMode
  );
  const [batchAdaptiveMultiPv, setBatchAdaptiveMultiPv] = useState<boolean>(
    effectiveSettings.adaptiveMultiPv
  );
  const [batchSmartSkipping, setBatchSmartSkipping] = useState<boolean>(
    effectiveSettings.smartStageSkipping
  );
  const [batchMaxNodes, setBatchMaxNodes] = useState<number>(effectiveSettings.maxNodesPerMove);
  const [batchProfilePlayer, setBatchProfilePlayer] = useState('');
  const [batchProfileColor, setBatchProfileColor] = useState<'auto' | 'w' | 'b'>('auto');

  useEffect(() => {
    if (!open) return;
    const s = defaultSettings ?? loadSettings();
    setBatchTargetDepth(s.analysisDepth);
    setBatchAnalysisMode(s.analysisMode);
    setBatchAdaptiveMultiPv(s.adaptiveMultiPv);
    setBatchSmartSkipping(s.smartStageSkipping);
    setBatchMaxNodes(s.maxNodesPerMove);
  }, [open, defaultSettings]);

  if (!open) return null;

  const customNamesArg =
    customWhite.trim() || customBlack.trim()
      ? {
          whiteName: customWhite.trim() || undefined,
          blackName: customBlack.trim() || undefined,
        }
      : undefined;

  const handleLoadText = () => {
    setError(null);
    const trimmed = textInput.trim();
    if (!trimmed) {
      setError('Вставьте текст PGN или строку FEN.');
      return;
    }

    // Try FEN first if single line with slashes
    if (!trimmed.includes('\n') && trimmed.split('/').length === 8) {
      try {
        const c = new Chess(trimmed);
        onLoadFen(c.fen(), customNamesArg);
        onClose();
        return;
      } catch {
        // fall through to PGN
      }
    }

    // Check if multiple games are pasted
    const multi = parseMultiPgnToLocalGames(trimmed);
    if (multi.length > 1) {
      setBatchParsedGames(multi);
      setSelectedBatchGameIds(new Set(multi.map((g) => g.id)));
      setTab('batch_pgn');
      return;
    }

    try {
      const c = new Chess();
      c.loadPgn(trimmed);
      onLoadPgn(trimmed, undefined, customNamesArg);
      onClose();
    } catch {
      setError('Не удалось распознать PGN или FEN. Проверьте формат записи.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (files.length === 1) {
      const file = files[0];
      const reader = new FileReader();
      reader.onload = () => {
        const content = String(reader.result || '');
        const multi = parseMultiPgnToLocalGames(content);
        if (multi.length > 1) {
          setBatchPgnText(content);
          setBatchParsedGames(multi);
          setSelectedBatchGameIds(new Set(multi.map((g) => g.id)));
          setTab('batch_pgn');
        } else {
          setTextInput(content);
        }
        setError(null);
      };
      reader.readAsText(file);
    } else {
      // Multiple files selected
      const readers = Array.from(files).map(
        (f) =>
          new Promise<string>((resolve) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || ''));
            r.readAsText(f);
          })
      );

      Promise.all(readers).then((contents) => {
        const combined = contents.join('\n\n');
        setBatchPgnText(combined);
        const multi = parseMultiPgnToLocalGames(combined);
        setBatchParsedGames(multi);
        setSelectedBatchGameIds(new Set(multi.map((g) => g.id)));
        setTab('batch_pgn');
        setError(null);
      });
    }
  };

  const handleSearchPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('Введите имя пользователя.');
      return;
    }
    setError(null);
    setLoadingGames(true);
    try {
      const games =
        platform === 'lichess'
          ? await fetchLichessUserGames(username.trim(), fetchCount)
          : await fetchChessComUserGames(username.trim(), fetchCount);
      setPlayerGames(games);
      setSelectedPlayerGameIds(new Set(games.map((g) => g.id)));
      if (!batchProfilePlayer) {
        setBatchProfilePlayer(username.trim());
      }
      if (games.length === 0) {
        setError('Подходящие классические/быстрые партии не найдены.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки партий игрока');
    } finally {
      setLoadingGames(false);
    }
  };

  const handleParseBatchText = () => {
    setError(null);
    const multi = parseMultiPgnToLocalGames(batchPgnText.trim());
    if (multi.length === 0) {
      setError('Не удалось распознать партии. Проверьте разделители [Event ...] в тексте.');
      return;
    }
    setBatchParsedGames(multi);
    setSelectedBatchGameIds(new Set(multi.map((g) => g.id)));
  };

  const sendSelectedToQueue = (
    gamesPool: ImportedPlayerGame[],
    selectedIds: Set<string>,
    suggestedProfilePlayer: string
  ) => {
    if (!onEnqueueBatch) return;
    const selected = gamesPool.filter((g) => selectedIds.has(g.id));
    if (selected.length === 0) {
      setError('Выберите хотя бы одну партию галочкой.');
      return;
    }

    const playerName = batchProfilePlayer.trim() || (suggestedProfilePlayer.trim() ? suggestedProfilePlayer.trim() : undefined);
    const forcedColor = batchProfileColor === 'auto' ? undefined : batchProfileColor;

    onEnqueueBatch(
      selected.map((g) => ({
        title: `${g.white} — ${g.black}`,
        whiteName: g.white,
        blackName: g.black,
        whiteElo: g.whiteElo,
        blackElo: g.blackElo,
        opening: g.opening,
        result: g.result,
        pgn: g.pgn,
        targetDepth: batchTargetDepth,
        analysisMode: batchAnalysisMode,
        adaptiveMultiPv: batchAdaptiveMultiPv,
        smartStageSkipping: batchSmartSkipping,
        maxNodesPerMove: batchMaxNodes,
        addToProfilePlayerName: playerName,
        addToProfileColor: forcedColor,
      })),
      batchTargetDepth
    );

    onClose();
  };

  const renderBatchOptionsBar = () => (
    <div className="p-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--text-muted)]">Глубина:</span>
        <div className="flex items-center gap-1.5">
          <input
            type="range"
            min={6}
            max={26}
            value={batchTargetDepth}
            onChange={(e) => setBatchTargetDepth(Number(e.target.value))}
            className="w-20 accent-[var(--accent-primary)]"
          />
          <span className="font-mono-num font-bold text-[var(--accent-primary)] w-6 text-right">
            {batchTargetDepth}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--text-muted)]">Режим:</span>
        <select
          value={batchAnalysisMode}
          onChange={(e) => setBatchAnalysisMode(e.target.value as AnalysisMode)}
          className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-primary)]"
        >
          <option value="adaptive_single">1-проходный (быстр.)</option>
          <option value="two_pass">2-проходный</option>
        </select>
      </div>

      <label className="flex items-center justify-between gap-2 cursor-pointer">
        <span className="text-[var(--text-secondary)]">Адапт. MultiPV</span>
        <input
          type="checkbox"
          checked={batchAdaptiveMultiPv}
          onChange={(e) => setBatchAdaptiveMultiPv(e.target.checked)}
          className="accent-[var(--accent-primary)] w-3.5 h-3.5"
        />
      </label>

      <label className="flex items-center justify-between gap-2 cursor-pointer">
        <span className="text-[var(--text-secondary)]">Умный пропуск стадий</span>
        <input
          type="checkbox"
          checked={batchSmartSkipping}
          onChange={(e) => setBatchSmartSkipping(e.target.checked)}
          className="accent-[var(--accent-primary)] w-3.5 h-3.5"
        />
      </label>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-3xl rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold tracking-tight">Загрузка партий</h2>
            <span className="text-xs text-[var(--text-muted)]">· одиночная и пакетная очередь</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-5 pt-2 border-b border-[var(--border-hairline)] shrink-0 overflow-x-auto">
          <button
            onClick={() => {
              setTab('pgn');
              setError(null);
            }}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === 'pgn'
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Одиночный PGN / FEN
          </button>

          <button
            onClick={() => {
              setTab('batch_pgn');
              setError(null);
            }}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === 'batch_pgn'
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Пакетный PGN
            {batchParsedGames.length > 0 && (
              <span className="ml-1 text-[10px] font-mono-num text-[var(--text-secondary)]">
                ({batchParsedGames.length})
              </span>
            )}
          </button>

          <button
            onClick={() => {
              setTab('player');
              setError(null);
            }}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === 'player'
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            По нику (Lichess / Chess.com)
            {playerGames.length > 0 && (
              <span className="ml-1 text-[10px] font-mono-num text-[var(--text-secondary)]">
                ({playerGames.length})
              </span>
            )}
          </button>

          <button
            onClick={() => {
              setTab('presets');
              setError(null);
            }}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === 'presets'
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Готовые примеры
          </button>
        </div>

        {/* Content Area */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* TAB 1: Single PGN / FEN */}
          {tab === 'pgn' && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--text-secondary)]">
                  Вставьте PGN или FEN. Если вставите несколько партий, они автоматически откроются в пакетном режиме.
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-medium cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Загрузить файл(ы)
                  <input
                    type="file"
                    multiple
                    accept=".pgn,.txt"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                </label>
              </div>

              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                rows={7}
                placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ... или строка FEN"
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3 text-xs font-mono-num text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                    Имя Белых (необязательно)
                  </label>
                  <input
                    type="text"
                    value={customWhite}
                    onChange={(e) => setCustomWhite(e.target.value)}
                    placeholder="Из заголовка PGN или «Белые»"
                    className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                    Имя Чёрных (необязательно)
                  </label>
                  <input
                    type="text"
                    value={customBlack}
                    onChange={(e) => setCustomBlack(e.target.value)}
                    placeholder="Из заголовка PGN или «Чёрные»"
                    className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Отмена
                </button>
                <button
                  onClick={handleLoadText}
                  className="px-4 py-2 text-xs font-semibold rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white"
                >
                  Открыть на доске
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: Batch PGN */}
          {tab === 'batch_pgn' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  Загрузите сразу несколько партий из одного или нескольких файлов .pgn для фонового анализа.
                </p>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-medium cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Выбрать файлы (.pgn)
                  <input
                    type="file"
                    multiple
                    accept=".pgn,.txt"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                </label>
              </div>

              {batchParsedGames.length === 0 ? (
                <div className="space-y-3">
                  <textarea
                    value={batchPgnText}
                    onChange={(e) => setBatchPgnText(e.target.value)}
                    rows={8}
                    placeholder="Вставьте объединённый текст нескольких партий PGN, например:&#10;[Event &quot;Game 1&quot;]&#10;1. e4 e5 ...&#10;&#10;[Event &quot;Game 2&quot;]&#10;1. d4 d5 ..."
                    className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3 text-xs font-mono-num text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                  <div className="flex justify-end">
                    <button
                      onClick={handleParseBatchText}
                      disabled={!batchPgnText.trim()}
                      className="px-4 py-2 text-xs font-semibold rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white disabled:opacity-50"
                    >
                      Распознать партии
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Batch Controls Toolbar */}
                  <div className="p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          if (selectedBatchGameIds.size === batchParsedGames.length) {
                            setSelectedBatchGameIds(new Set());
                          } else {
                            setSelectedBatchGameIds(new Set(batchParsedGames.map((g) => g.id)));
                          }
                        }}
                        className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        {selectedBatchGameIds.size === batchParsedGames.length ? (
                          <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                        Выбрано: <span className="font-mono-num font-bold">{selectedBatchGameIds.size}</span> из {batchParsedGames.length}
                      </button>

                      <button
                        onClick={() => {
                          setBatchParsedGames([]);
                          setBatchPgnText('');
                          setSelectedBatchGameIds(new Set());
                        }}
                        className="text-[11px] text-[var(--text-muted)] hover:text-red-400 ml-2"
                      >
                        Сбросить
                      </button>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
                        Лимит узлов: {batchMaxNodes === 0 ? 'нет' : `${Math.round(batchMaxNodes / 1000)}k`}
                      </span>
                    </div>
                  </div>

                  {renderBatchOptionsBar()}

                  {/* Profile Association Setting */}
                  <div className="p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-[var(--text-secondary)] flex items-center gap-1.5 shrink-0">
                      <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                      Пополнять профиль игрока:
                    </span>
                    <input
                      type="text"
                      value={batchProfilePlayer}
                      onChange={(e) => setBatchProfilePlayer(e.target.value)}
                      placeholder="Имя игрока (необязательно)"
                      className="flex-1 min-w-[150px] px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)]"
                    />
                    <select
                      value={batchProfileColor}
                      onChange={(e) => setBatchProfileColor(e.target.value as 'auto' | 'w' | 'b')}
                      className="px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]"
                    >
                      <option value="auto">Цвет: авто</option>
                      <option value="w">Только Белые</option>
                      <option value="b">Только Чёрные</option>
                    </select>
                  </div>

                  {/* Games Table */}
                  <div className="max-h-[36vh] overflow-y-auto divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-lg">
                    {batchParsedGames.map((g) => {
                      const isSelected = selectedBatchGameIds.has(g.id);
                      return (
                        <div
                          key={g.id}
                          className={`px-3 py-2 flex items-center justify-between gap-3 text-xs transition-colors ${
                            isSelected ? 'bg-[var(--accent-primary)]/5' : 'hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                const next = new Set(selectedBatchGameIds);
                                if (isSelected) next.delete(g.id);
                                else next.add(g.id);
                                setSelectedBatchGameIds(next);
                              }}
                              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>

                            <div className="min-w-0">
                              <div className="font-semibold truncate">
                                {g.white} {g.whiteElo ? `(${g.whiteElo})` : ''} — {g.black}{' '}
                                {g.blackElo ? `(${g.blackElo})` : ''}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                <span className="font-mono-num">{g.result}</span>
                                {g.date && <span className="ml-1.5 font-mono-num">· {g.date}</span>}
                                {g.opening && <span className="ml-1.5">· {g.opening}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => {
                                onLoadPgn(g.pgn, `${g.white} — ${g.black}`);
                                onClose();
                              }}
                              className="px-2.5 py-1 rounded text-[11px] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                            >
                              Открыть на доске
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Actions Footer */}
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Партии будут анализироваться последовательно в фоне.
                    </span>
                    <button
                      onClick={() =>
                        sendSelectedToQueue(batchParsedGames, selectedBatchGameIds, batchProfilePlayer)
                      }
                      disabled={selectedBatchGameIds.size === 0}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Запустить фоновый анализ ({selectedBatchGameIds.size})
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Player Search (Lichess / Chess.com) with batch options */}
          {tab === 'player' && (
            <div className="space-y-4">
              <form onSubmit={handleSearchPlayer} className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setPlatform('lichess')}
                    className={`px-3 py-1.5 text-xs font-medium rounded ${
                      platform === 'lichess'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Lichess
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlatform('chesscom')}
                    className={`px-3 py-1.5 text-xs font-medium rounded ${
                      platform === 'chesscom'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Chess.com
                  </button>
                </div>

                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Никнейм игрока (например, MagnusCarlsen)"
                  className="flex-1 min-w-[170px] px-3 py-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                />

                <select
                  value={fetchCount}
                  onChange={(e) => setFetchCount(Number(e.target.value))}
                  className="px-2.5 py-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                >
                  <option value={10}>10 партий</option>
                  <option value={25}>25 партий</option>
                  <option value={50}>50 партий</option>
                  <option value={100}>100 партий</option>
                  <option value={250}>250 партий</option>
                  <option value={500}>500 партий</option>
                </select>

                <button
                  type="submit"
                  disabled={loadingGames}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-60"
                >
                  <Search className="w-3.5 h-3.5" />
                  {loadingGames ? 'Загрузка...' : 'Найти'}
                </button>
              </form>

              {loadingGames && (
                <div className="space-y-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-12 rounded-md bg-[var(--bg-surface-alt)] animate-pulse border border-[var(--border-hairline)]"
                    />
                  ))}
                </div>
              )}

              {!loadingGames && playerGames.length > 0 && (
                <div className="space-y-3">
                  {/* Batch Controls Toolbar */}
                  <div className="p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] flex flex-wrap items-center justify-between gap-3 text-xs">
                    <button
                      onClick={() => {
                        if (selectedPlayerGameIds.size === playerGames.length) {
                          setSelectedPlayerGameIds(new Set());
                        } else {
                          setSelectedPlayerGameIds(new Set(playerGames.map((g) => g.id)));
                        }
                      }}
                      className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {selectedPlayerGameIds.size === playerGames.length ? (
                        <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                      Выбрано: <span className="font-mono-num font-bold">{selectedPlayerGameIds.size}</span> из {playerGames.length}
                    </button>

                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
                        Лимит узлов: {batchMaxNodes === 0 ? 'нет' : `${Math.round(batchMaxNodes / 1000)}k`}
                      </span>
                    </div>
                  </div>

                  {renderBatchOptionsBar()}

                  {/* Profile Association Setting */}
                  <div className="p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-[var(--text-secondary)] flex items-center gap-1.5 shrink-0">
                      <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                      Пополнять профиль игрока:
                    </span>
                    <input
                      type="text"
                      value={batchProfilePlayer}
                      onChange={(e) => setBatchProfilePlayer(e.target.value)}
                      placeholder={username.trim() || 'Имя игрока'}
                      className="flex-1 min-w-[150px] px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)]"
                    />
                  </div>

                  {/* Games Table */}
                  <div className="max-h-[36vh] overflow-y-auto divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-lg">
                    {playerGames.map((g) => {
                      const isSelected = selectedPlayerGameIds.has(g.id);
                      return (
                        <div
                          key={g.id}
                          className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors ${
                            isSelected ? 'bg-[var(--accent-primary)]/5' : 'hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                const next = new Set(selectedPlayerGameIds);
                                if (isSelected) next.delete(g.id);
                                else next.add(g.id);
                                setSelectedPlayerGameIds(next);
                              }}
                              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>

                            <div className="min-w-0">
                              <div className="font-semibold truncate">
                                {g.white} {g.whiteElo ? `(${g.whiteElo})` : ''} — {g.black}{' '}
                                {g.blackElo ? `(${g.blackElo})` : ''}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                <span className="font-mono-num">{g.result}</span>
                                {g.speed && <span className="ml-1.5">· {g.speed}</span>}
                                {g.date && <span className="ml-1.5 font-mono-num">· {g.date}</span>}
                                {g.opening && <span className="ml-1.5">· {g.opening}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => {
                                onLoadPgn(g.pgn, `${g.white} — ${g.black}`);
                                onClose();
                              }}
                              className="px-2.5 py-1 rounded text-[11px] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                            >
                              Открыть на доске
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Actions Footer */}
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Партии отправятся в фоновую очередь Stockfish.
                    </span>
                    <button
                      onClick={() =>
                        sendSelectedToQueue(playerGames, selectedPlayerGameIds, username.trim())
                      }
                      disabled={selectedPlayerGameIds.size === 0}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Запустить фоновый анализ ({selectedPlayerGameIds.size})
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Presets */}
          {tab === 'presets' && (
            <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-lg">
              {SAMPLE_GAMES.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => {
                    onLoadPgn(preset.pgn, preset.title);
                    onClose();
                  }}
                  className="w-full text-left px-4 py-3 hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-semibold">{preset.title}</div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{preset.subtitle}</div>
                  </div>
                  <FileText className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
