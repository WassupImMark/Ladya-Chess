import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  Play,
  Download,
  BookOpen,
  Upload,
  Trash2,
  UserPlus,
  LogIn,
  LogOut,
  PackagePlus,
} from 'lucide-react';
import {
  DatabaseQueryConfig,
  ExplorerResponse,
  ImportedPlayerGame,
  TimeSpeed,
} from '../types/chess';
import {
  clearExplorerCache,
  fetchChessComUserGames,
  fetchExplorerGamePgn,
  fetchLichessUserGames,
  mapEloRangeToBrackets,
  parseMultiPgnToLocalGames,
  queryOpeningExplorer,
} from '../services/databaseApi';
import { STARTER_DATABASE_GAMES } from '../data/starterDatabaseGames';
import { loadLocalDbGames, saveLocalDbGames } from '../services/storage';

interface DatabasePanelProps {
  currentFen: string;
  dbConfig: DatabaseQueryConfig;
  onChangeDbConfig: (cfg: DatabaseQueryConfig) => void;
  onPlayExplorerMove: (uci: string) => void;
  onLoadPgn: (pgn: string, title?: string) => void;
  onEnableBookBot: () => void;
}

const SPEED_OPTIONS: Array<{ id: TimeSpeed; label: string }> = [
  { id: 'ultraBullet', label: 'Ультрабуллет' },
  { id: 'bullet', label: 'Пуля' },
  { id: 'blitz', label: 'Блиц' },
  { id: 'rapid', label: 'Рапид' },
  { id: 'classical', label: 'Классика' },
  { id: 'correspondence', label: 'Переписка' },
];

export const DatabasePanel: React.FC<DatabasePanelProps> = ({
  currentFen,
  dbConfig,
  onChangeDbConfig,
  onPlayExplorerMove,
  onLoadPgn,
  onEnableBookBot,
}) => {
  const [data, setData] = useState<ExplorerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingPgnId, setLoadingPgnId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLichess401, setIsLichess401] = useState(false);

  // Server-backed Lichess OAuth session state
  const [lichessConnected, setLichessConnected] = useState(false);
  const [lichessUser, setLichessUser] = useState<string | null>(null);
  const [authConnecting, setAuthConnecting] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  // Local custom-Elo DB state
  const [localGames, setLocalGames] = useState<ImportedPlayerGame[]>(() => loadLocalDbGames());
  const [importPlatform, setImportPlatform] = useState<'chesscom' | 'lichess'>('chesscom');
  const [importUser, setImportUser] = useState('hikaru');
  const [importCount, setImportCount] = useState(25);
  const [importingLocal, setImportingLocal] = useState(false);
  const [localImportNotice, setLocalImportNotice] = useState<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refreshAuthStatus = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      if (!res.ok) return false;
      const json = (await res.json()) as { connected: boolean; username: string | null };
      setLichessConnected(Boolean(json.connected));
      setLichessUser(json.username || null);
      if (json.connected) {
        clearExplorerCache();
        setError(null);
        setIsLichess401(false);
      }
      return Boolean(json.connected);
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    refreshAuthStatus();
  }, [refreshAuthStatus]);

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setAuthConnecting(false);
        await refreshAuthStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setAuthConnecting(false);
        setError(String(event.data.error || 'Вход через Lichess отменён'));
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [refreshAuthStatus, stopPolling]);

  const handleLichessLogin = async () => {
    setError(null);
    setAuthConnecting(true);
    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      if (!resp.ok) throw new Error('Не удалось получить ссылку авторизации');
      const { url } = (await resp.json()) as { url: string };

      const popup = window.open(url, 'lichess_oauth_popup', 'width=600,height=720');
      if (!popup) {
        setAuthConnecting(false);
        setError('Браузер заблокировал всплывающее окно. Разрешите всплывающие окна для этого сайта.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      let tick = 0;
      pollTimerRef.current = window.setInterval(async () => {
        tick++;
        const closed = popup.closed;
        // Poll server session both on popup close and every ~1s in case COOP severed window.opener
        if (closed || tick % 2 === 0) {
          const ok = await refreshAuthStatus();
          if (ok) {
            stopPolling();
            popupRef.current = null;
            setAuthConnecting(false);
            try {
              if (!closed) popup.close();
            } catch {
              // ignore
            }
            return;
          }
        }
        if (closed) {
          stopPolling();
          popupRef.current = null;
          setAuthConnecting(false);
        }
      }, 500);
    } catch (err) {
      setAuthConnecting(false);
      setError(err instanceof Error ? err.message : 'Не удалось открыть окно Lichess');
    }
  };

  const handleLichessLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // ignore
    }
    clearExplorerCache();
    setLichessConnected(false);
    setLichessUser(null);
  };

  const fetchNow = async () => {
    setLoading(true);
    setError(null);
    setIsLichess401(false);
    try {
      const res = await queryOpeningExplorer(currentFen, dbConfig, localGames);
      setData(res);
    } catch (err) {
      setData(null);
      const msg = err instanceof Error ? err.message : 'Ошибка запроса к базе партий';
      if (msg === 'LICHESS_401') {
        setLichessConnected(false);
        setLichessUser(null);
        setIsLichess401(true);
        setError(
          'Для доступа к общей базе Lichess (по Elo и контролю времени) нужен вход в аккаунт Lichess в 1 клик.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchNow();
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentFen,
    dbConfig.source,
    dbConfig.minElo,
    dbConfig.maxElo,
    dbConfig.sinceYear,
    dbConfig.untilYear,
    dbConfig.maxMoves,
    dbConfig.minGamesThreshold,
    dbConfig.playerUsername,
    dbConfig.playerColor,
    dbConfig.speeds.join(','),
    localGames.length,
    lichessConnected,
  ]);

  const toggleSpeed = (speed: TimeSpeed) => {
    const exists = dbConfig.speeds.includes(speed);
    const next = exists
      ? dbConfig.speeds.filter((s) => s !== speed)
      : [...dbConfig.speeds, speed];
    if (next.length === 0) return;
    onChangeDbConfig({ ...dbConfig, speeds: next });
  };

  const handleLoadDbGame = async (gameId: string, title: string) => {
    if (dbConfig.source === 'local') {
      const found = localGames.find((g) => g.id === gameId);
      if (found) {
        onLoadPgn(found.pgn, title);
      }
      return;
    }

    setLoadingPgnId(gameId);
    setError(null);
    try {
      const pgn = await fetchExplorerGamePgn(gameId, dbConfig.source === 'masters');
      onLoadPgn(pgn, title);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось скачать PGN партии');
    } finally {
      setLoadingPgnId(null);
    }
  };

  const handleImportToLocalDb = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportingLocal(true);
    setLocalImportNotice(null);
    setError(null);
    try {
      const fetched =
        importPlatform === 'chesscom'
          ? await fetchChessComUserGames(importUser, importCount)
          : await fetchLichessUserGames(importUser, importCount);

      if (fetched.length === 0) {
        setLocalImportNotice('Партии для этого ника не найдены.');
      } else {
        const merged = [...fetched, ...localGames].filter(
          (item, index, arr) => arr.findIndex((x) => x.id === item.id) === index
        );
        const capped = merged.slice(0, 200);
        setLocalGames(capped);
        saveLocalDbGames(capped);
        setLocalImportNotice(
          `Добавлено ${fetched.length} партий (${importUser}). Всего в локальной базе: ${capped.length}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка импорта партий в локальную базу');
    } finally {
      setImportingLocal(false);
    }
  };

  const handleRestoreStarterPack = () => {
    const merged = [...STARTER_DATABASE_GAMES, ...localGames].filter(
      (item, index, arr) => arr.findIndex((x) => x.id === item.id) === index
    );
    const capped = merged.slice(0, 200);
    setLocalGames(capped);
    saveLocalDbGames(capped);
    setLocalImportNotice(
      `Загружен стартовый пакет (18 партий, 920–2350 Elo). Всего: ${capped.length}.`
    );
  };

  const handleUploadMultiPgn = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseMultiPgnToLocalGames(String(reader.result || ''));
      if (parsed.length === 0) {
        setError('В файле не найдены корректные PGN-партии.');
        return;
      }
      const merged = [...parsed, ...localGames].slice(0, 200);
      setLocalGames(merged);
      saveLocalDbGames(merged);
      setLocalImportNotice(`Загружено ${parsed.length} партий из файла.`);
    };
    reader.readAsText(file);
  };

  const activeBrackets = mapEloRangeToBrackets(dbConfig.minElo, dbConfig.maxElo);

  return (
    <div className="space-y-4">
      {/* Configuration Card */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">Настройки базы партий</h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Фильтры для анализа дебютов и игры против самой частой теории выбранной выборки
            </p>
          </div>
          <button
            onClick={onEnableBookBot}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Играть против этой базы
          </button>
        </div>

        {/* Source Switch */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
          {[
            { id: 'masters' as const, label: 'Мастера (2.5M+)' },
            { id: 'local' as const, label: 'Своя база (Elo / PGN)' },
            { id: 'lichess' as const, label: 'База Lichess' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => onChangeDbConfig({ ...dbConfig, source: item.id })}
              className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                dbConfig.source === item.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Lichess OAuth PKCE Bar */}
        {dbConfig.source === 'lichess' && (
          <div className="p-3 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
            {lichessConnected ? (
              <>
                <div className="text-xs">
                  <span className="text-[var(--text-muted)]">Аккаунт Lichess подключён: </span>
                  <span className="font-semibold text-[var(--accent-primary)]">
                    {lichessUser || 'Подключено'}
                  </span>
                </div>
                <button
                  onClick={handleLichessLogout}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-xs font-medium"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Выйти
                </button>
              </>
            ) : (
              <>
                <div className="text-xs text-[var(--text-secondary)]">
                  Войдите через Lichess в 1 клик, чтобы открыть базу по любому рейтингу Elo и контролю времени.
                </div>
                <button
                  onClick={handleLichessLogin}
                  disabled={authConnecting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {authConnecting ? 'Ожидание входа...' : 'Войти через Lichess'}
                </button>
              </>
            )}
          </div>
        )}

        {/* Masters Filters */}
        {dbConfig.source === 'masters' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">Год от</label>
              <input
                type="number"
                min={1850}
                max={2026}
                value={dbConfig.sinceYear}
                onChange={(e) =>
                  onChangeDbConfig({ ...dbConfig, sinceYear: Number(e.target.value) || 1950 })
                }
                className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">Год до</label>
              <input
                type="number"
                min={1900}
                max={2026}
                value={dbConfig.untilYear}
                onChange={(e) =>
                  onChangeDbConfig({ ...dbConfig, untilYear: Number(e.target.value) || 2026 })
                }
                className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">Ходов в выдаче</label>
              <input
                type="number"
                min={1}
                max={25}
                value={dbConfig.maxMoves}
                onChange={(e) =>
                  onChangeDbConfig({
                    ...dbConfig,
                    maxMoves: Math.max(1, Math.min(25, Number(e.target.value) || 10)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">Мин. партий (порог)</label>
              <input
                type="number"
                min={1}
                max={5000}
                value={dbConfig.minGamesThreshold}
                onChange={(e) =>
                  onChangeDbConfig({
                    ...dbConfig,
                    minGamesThreshold: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
              />
            </div>
          </div>
        )}

        {/* Elo + Speed Filters for Local & Lichess */}
        {(dbConfig.source === 'local' || dbConfig.source === 'lichess') && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">Elo от</label>
                <input
                  type="number"
                  min={0}
                  max={2800}
                  step={100}
                  value={dbConfig.minElo}
                  onChange={(e) =>
                    onChangeDbConfig({ ...dbConfig, minElo: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">Elo до</label>
                <input
                  type="number"
                  min={600}
                  max={3200}
                  step={100}
                  value={dbConfig.maxElo}
                  onChange={(e) =>
                    onChangeDbConfig({ ...dbConfig, maxElo: Number(e.target.value) || 2500 })
                  }
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">Ходов в выдаче</label>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={dbConfig.maxMoves}
                  onChange={(e) =>
                    onChangeDbConfig({
                      ...dbConfig,
                      maxMoves: Math.max(1, Math.min(25, Number(e.target.value) || 10)),
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">Мин. партий (порог)</label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={dbConfig.minGamesThreshold}
                  onChange={(e) =>
                    onChangeDbConfig({
                      ...dbConfig,
                      minGamesThreshold: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
                />
              </div>
            </div>

            {dbConfig.source === 'lichess' && (
              <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                Корзины Lichess: {activeBrackets.join(', ')}
              </div>
            )}

            <div>
              <div className="text-[11px] text-[var(--text-muted)] mb-1.5">Контроль времени</div>
              <div className="flex flex-wrap gap-1.5">
                {SPEED_OPTIONS.map((sp) => {
                  const active = dbConfig.speeds.includes(sp.id);
                  return (
                    <button
                      key={sp.id}
                      onClick={() => toggleSpeed(sp.id)}
                      className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                      }`}
                    >
                      {sp.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Local DB Importer */}
        {dbConfig.source === 'local' && (
          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold">
                Локальная база ({localGames.length} партий, макс. 200)
              </span>
              <div className="flex items-center gap-3">
                <button
                  onClick={handleRestoreStarterPack}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline font-medium"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  Стартовый пакет (920–2350 Elo)
                </button>
                {localGames.length > 0 && (
                  <button
                    onClick={() => {
                      setLocalGames([]);
                      saveLocalDbGames([]);
                      setLocalImportNotice('Локальная база очищена.');
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-red-400"
                  >
                    <Trash2 className="w-3 h-3" />
                    Очистить
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleImportToLocalDb} className="flex flex-wrap items-center gap-2">
              <select
                value={importPlatform}
                onChange={(e) =>
                  setImportPlatform(e.target.value === 'lichess' ? 'lichess' : 'chesscom')
                }
                className="px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs"
              >
                <option value="chesscom">Chess.com</option>
                <option value="lichess">Lichess</option>
              </select>

              <input
                type="text"
                value={importUser}
                onChange={(e) => setImportUser(e.target.value)}
                placeholder="Ник игрока (например, hikaru)"
                className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs"
              />

              <input
                type="number"
                min={5}
                max={60}
                value={importCount}
                onChange={(e) =>
                  setImportCount(Math.max(5, Math.min(60, Number(e.target.value) || 25)))
                }
                className="w-16 px-2 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-num"
                title="Сколько партий загрузить"
              />

              <button
                type="submit"
                disabled={importingLocal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold disabled:opacity-60"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {importingLocal ? 'Загрузка...' : 'Добавить в базу'}
              </button>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-medium cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Файл .pgn
                <input type="file" accept=".pgn,.txt" className="hidden" onChange={handleUploadMultiPgn} />
              </label>
            </form>

            {localImportNotice && (
              <div className="text-[11px] text-[var(--accent-primary)] font-medium">
                {localImportNotice}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Results Card */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">
              {data?.opening?.name
                ? `${data.opening.eco ? `${data.opening.eco} · ` : ''}${data.opening.name}`
                : 'Статистика текущей позиции'}
            </div>
            {data && (
              <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                Всего партий в выборке: {data.totalGames.toLocaleString('ru-RU')}
              </div>
            )}
          </div>
          <button
            onClick={fetchNow}
            disabled={loading}
            className="p-1.5 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
            title="Обновить"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-md border border-red-500/40 bg-red-500/10 text-xs text-red-300 space-y-2">
            <div>{error}</div>
            {isLichess401 && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={handleLichessLogin}
                  disabled={authConnecting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Войти через Lichess
                </button>
                <button
                  onClick={() => onChangeDbConfig({ ...dbConfig, source: 'masters' })}
                  className="px-3 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium"
                >
                  База Мастеров (без входа)
                </button>
                <button
                  onClick={() => onChangeDbConfig({ ...dbConfig, source: 'local' })}
                  className="px-3 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium"
                >
                  Своя база (Elo / PGN)
                </button>
              </div>
            )}
          </div>
        )}

        {loading && !data && (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-8 rounded bg-[var(--bg-surface-alt)] animate-pulse" />
            ))}
          </div>
        )}

        {data && data.moves.length === 0 && !error && (
          <div className="py-5 text-center text-xs text-[var(--text-muted)]">
            {dbConfig.source === 'local' && localGames.length === 0
              ? 'Локальная база пуста — нажмите «Стартовый пакет» или загрузите партии с Chess.com/Lichess.'
              : 'Для текущей позиции и выбранных фильтров партии не найдены — вы вышли на уникальную новинку.'}
          </div>
        )}

        {data && data.moves.length > 0 && (
          <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-md overflow-hidden">
            {data.moves.map((m) => {
              const wPct = (m.white / m.total) * 100;
              const dPct = (m.draws / m.total) * 100;
              const bPct = (m.black / m.total) * 100;
              return (
                <button
                  key={m.uci}
                  onClick={() => onPlayExplorerMove(m.uci)}
                  className="w-full px-3 py-2 hover:bg-[var(--bg-hover)] transition-colors flex items-center gap-3 text-left"
                >
                  <span className="w-12 text-xs font-bold font-mono-num text-[var(--text-primary)] shrink-0">
                    {m.san}
                  </span>
                  <span className="w-20 text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                    {m.total.toLocaleString('ru-RU')}
                  </span>
                  <div className="flex-1 h-3 rounded-sm overflow-hidden flex bg-black/20">
                    <div
                      style={{ width: `${wPct}%`, backgroundColor: '#F3F1ED' }}
                      title={`Победа Белых: ${wPct.toFixed(0)}%`}
                    />
                    <div
                      style={{ width: `${dPct}%`, backgroundColor: '#78716C' }}
                      title={`Ничьи: ${dPct.toFixed(0)}%`}
                    />
                    <div
                      style={{ width: `${bPct}%`, backgroundColor: '#1C1917' }}
                      title={`Победа Чёрных: ${bPct.toFixed(0)}%`}
                    />
                  </div>
                  <span className="w-14 text-right text-[11px] font-mono-num text-[var(--text-secondary)] shrink-0">
                    {wPct.toFixed(0)}%
                  </span>
                  <Play className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                </button>
              );
            })}
          </div>
        )}

        {/* Real Games List */}
        {data && (data.topGames.length > 0 || data.recentGames.length > 0) && (
          <div className="pt-2 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              Реальные партии из этой позиции
            </div>
            <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-md">
              {(data.topGames.length > 0 ? data.topGames : data.recentGames).slice(0, 5).map((g) => (
                <div
                  key={g.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      {g.white.name} {g.white.rating ? `(${g.white.rating})` : ''} — {g.black.name}{' '}
                      {g.black.rating ? `(${g.black.rating})` : ''}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                      {g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2'}
                      {g.year ? ` · ${g.year}` : ''}
                      {g.speed ? ` · ${g.speed}` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      handleLoadDbGame(g.id, `${g.white.name} — ${g.black.name}`)
                    }
                    disabled={loadingPgnId === g.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-[11px] font-medium shrink-0"
                  >
                    <Download className="w-3 h-3" />
                    {loadingPgnId === g.id ? '...' : 'Открыть'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
