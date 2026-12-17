import React, { useState } from 'react';
import { Chess } from 'chess.js';
import { Upload, Search, X, FileText, Globe } from 'lucide-react';
import { ImportedPlayerGame } from '../types/chess';
import { SAMPLE_GAMES } from '../data/sampleGames';
import { fetchChessComUserGames, fetchLichessUserGames } from '../services/databaseApi';

interface LoadGameModalProps {
  open: boolean;
  onClose: () => void;
  onLoadPgn: (pgn: string, title?: string, customNames?: { whiteName?: string; blackName?: string }) => void;
  onLoadFen: (fen: string, customNames?: { whiteName?: string; blackName?: string }) => void;
}

export const LoadGameModal: React.FC<LoadGameModalProps> = ({
  open,
  onClose,
  onLoadPgn,
  onLoadFen,
}) => {
  const [tab, setTab] = useState<'pgn' | 'player' | 'presets'>('pgn');
  const [textInput, setTextInput] = useState('');
  const [customWhite, setCustomWhite] = useState('');
  const [customBlack, setCustomBlack] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [platform, setPlatform] = useState<'lichess' | 'chesscom'>('lichess');
  const [username, setUsername] = useState('');
  const [loadingGames, setLoadingGames] = useState(false);
  const [playerGames, setPlayerGames] = useState<ImportedPlayerGame[]>([]);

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
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setTextInput(content);
      setError(null);
    };
    reader.readAsText(file);
  };

  const handleSearchPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoadingGames(true);
    try {
      const games =
        platform === 'lichess'
          ? await fetchLichessUserGames(username, 12)
          : await fetchChessComUserGames(username, 12);
      setPlayerGames(games);
      if (games.length === 0) {
        setError('Подходящие классические/быстрые партии не найдены.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки партий игрока');
    } finally {
      setLoadingGames(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-lg font-bold">Загрузка партии или позиции</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-5 pt-3 border-b border-[var(--border-hairline)]">
          <button
            onClick={() => {
              setTab('pgn');
              setError(null);
            }}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              tab === 'pgn'
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Вставить PGN / FEN
          </button>
          <button
            onClick={() => {
              setTab('player');
              setError(null);
            }}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              tab === 'player'
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            По нику (Lichess / Chess.com)
          </button>
          <button
            onClick={() => {
              setTab('presets');
              setError(null);
            }}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              tab === 'presets'
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Готовые примеры
          </button>
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-md border border-red-500/40 bg-red-500/10 text-xs text-red-300">
              {error}
            </div>
          )}

          {tab === 'pgn' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--text-secondary)]">
                  Вставьте запись ходов в формате PGN или позицию FEN
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-medium cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  Файл .pgn
                  <input type="file" accept=".pgn,.txt" className="hidden" onChange={handleFileUpload} />
                </label>
              </div>
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                rows={7}
                placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ... или строка FEN"
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3 text-xs font-mono-num text-[var(--text-primary)] focus:outline-none"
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
              <div className="flex justify-end gap-2">
                <button
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Отмена
                </button>
                <button
                  onClick={handleLoadText}
                  className="px-4 py-2 text-xs font-semibold rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-text)]"
                >
                  Открыть на доске
                </button>
              </div>
            </div>
          )}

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
                  placeholder="Ник игрока (например, MagnusCarlsen)"
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                />

                <button
                  type="submit"
                  disabled={loadingGames}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-60"
                >
                  <Search className="w-3.5 h-3.5" />
                  {loadingGames ? 'Загрузка...' : 'Найти партии'}
                </button>
              </form>

              <p className="text-[11px] text-[var(--text-muted)]">
                Архивы загружаются через последовательную очередь с задержкой 400 мс для соблюдения лимитов API.
              </p>

              {loadingGames && (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-12 rounded-md bg-[var(--bg-surface-alt)] animate-pulse border border-[var(--border-hairline)]"
                    />
                  ))}
                </div>
              )}

              {!loadingGames && playerGames.length > 0 && (
                <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-md">
                  {playerGames.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => {
                        onLoadPgn(g.pgn, `${g.white} — ${g.black}`);
                        onClose();
                      }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {g.white} {g.whiteElo ? `(${g.whiteElo})` : ''} — {g.black}{' '}
                          {g.blackElo ? `(${g.blackElo})` : ''}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                          <span>{g.result}</span>
                          {g.speed && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span>{g.speed}</span>
                            </>
                          )}
                          {g.date && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span className="font-mono-num">{g.date}</span>
                            </>
                          )}
                          {g.opening && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span>{g.opening}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <Globe className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'presets' && (
            <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-md">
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
                    <div className="text-sm font-semibold">{preset.title}</div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">{preset.subtitle}</div>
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
