import React, { useEffect, useState } from 'react';
import { X, Download, Upload, Cpu } from 'lucide-react';
import { AppSettings, BoardTheme, NativeEngineStatus, PieceStyle, UiTheme } from '../types/chess';
import { exportWorkspaceJson, importWorkspaceJson } from '../services/storage';
import { stockfishService } from '../services/stockfishService';

import { ChessPieceSvg } from './ChessPieces';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChangeSettings: (next: AppSettings) => void;
  onDataImported: () => void;
}

const UI_THEMES: Array<{ id: UiTheme; label: string; desc: string }> = [
  { id: 'studio-dark', label: 'Тёмная студия', desc: 'Классический графит в стиле Chess.com' },
  { id: 'slate-minimal', label: 'Угольный минимализм', desc: 'Глубокий сланец со стальным акцентом' },
  { id: 'analytical-light', label: 'Светлая аналитическая', desc: 'Дневной контраст с чистой бумагой' },
];

const BOARD_THEMES: Array<{ id: BoardTheme; label: string; light: string; dark: string }> = [
  { id: 'emerald', label: 'Изумруд', light: '#EEEED2', dark: '#769656' },
  { id: 'walnut', label: 'Орех', light: '#F0D9B5', dark: '#B58863' },
  { id: 'tournament-blue', label: 'Турнирный синий', light: '#DEE3E6', dark: '#7A97AD' },
  { id: 'graphite', label: 'Графит', light: '#D4D4D8', dark: '#52525B' },
];

const PIECE_STYLES: Array<{ id: PieceStyle; label: string; desc: string }> = [
  { id: 'cburnett', label: 'Cburnett', desc: 'Стандарт Lichess' },
  { id: 'merida', label: 'Merida', desc: 'Классический турнирный' },
  { id: 'alpha', label: 'Alpha', desc: 'Чистый современный (Neo)' },
  { id: 'california', label: 'California', desc: 'Крупный контурный' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onChangeSettings,
  onDataImported,
}) => {
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [nativeStatus, setNativeStatus] = useState<NativeEngineStatus | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    stockfishService.refreshNativeStatus().then((st) => {
      if (active) setNativeStatus(st);
    });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleExport = () => {
    const json = exportWorkspaceJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ladya-chess-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = importWorkspaceJson(String(reader.result || '{}'));
        setImportStatus(
          `Импортировано: профилей ${res.profilesCount}, партий ${res.gamesCount}.`
        );
        onDataImported();
      } catch {
        setImportStatus('Ошибка чтения JSON файла.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-base font-bold">Оформление, движок и перенос данных</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto space-y-5">
          {/* UI Theme */}
          <div className="space-y-2">
            <div className="text-xs font-bold">Тема интерфейса</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {UI_THEMES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => onChangeSettings({ ...settings, uiTheme: t.id })}
                  className={`p-3 rounded-md border text-left transition-colors ${
                    settings.uiTheme === t.id
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="text-xs font-semibold">{t.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{t.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Board Theme */}
          <div className="space-y-2">
            <div className="text-xs font-bold">Цвет доски</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {BOARD_THEMES.map((bt) => (
                <button
                  key={bt.id}
                  onClick={() => onChangeSettings({ ...settings, boardTheme: bt.id })}
                  className={`p-2.5 rounded-md border flex items-center gap-2 text-xs font-medium ${
                    settings.boardTheme === bt.id
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]'
                  }`}
                >
                  <span className="w-5 h-5 rounded-sm overflow-hidden grid grid-cols-2 shrink-0 border border-black/20">
                    <span style={{ backgroundColor: bt.light }} />
                    <span style={{ backgroundColor: bt.dark }} />
                    <span style={{ backgroundColor: bt.dark }} />
                    <span style={{ backgroundColor: bt.light }} />
                  </span>
                  <span className="truncate">{bt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Piece Style & Engine Depth */}
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-bold">Набор фигур</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PIECE_STYLES.map((ps) => (
                  <button
                    key={ps.id}
                    onClick={() => onChangeSettings({ ...settings, pieceStyle: ps.id })}
                    className={`p-2.5 rounded-md border text-left transition-colors ${
                      settings.pieceStyle === ps.id
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-1 mb-1.5">
                      <div className="w-7 h-7">
                        <ChessPieceSvg type="n" color="w" styleVariant={ps.id} />
                      </div>
                      <div className="w-7 h-7">
                        <ChessPieceSvg type="q" color="b" styleVariant={ps.id} />
                      </div>
                    </div>
                    <div className="text-xs font-semibold">{ps.label}</div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate">{ps.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 p-3 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                <div>
                  <div className="text-xs font-bold">Режим анализа Stockfish</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Адаптивный 1-проходный режим в 3–5 раз быстрее в пакетах с полной точностью критических ходов
                  </div>
                </div>
                <div className="flex rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        analysisMode: 'adaptive_single',
                        quickScanOnly: false,
                      })
                    }
                    className={`px-2.5 py-1 rounded font-medium transition-colors ${
                      settings.analysisMode === 'adaptive_single'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Адаптивный 1-проходный
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        analysisMode: 'two_pass',
                      })
                    }
                    className={`px-2.5 py-1 rounded font-medium transition-colors ${
                      settings.analysisMode === 'two_pass'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    2 прохода
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">Целевая глубина анализа</span>
                    <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                      гл. {settings.analysisDepth}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={nativeStatus?.available ? 26 : 22}
                    value={settings.analysisDepth}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, analysisDepth: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">Макс. линий (MultiPV)</span>
                    <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                      {settings.multiPv}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    value={settings.multiPv}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, multiPv: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </div>
              </div>

              {settings.analysisMode === 'two_pass' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-[var(--border-hairline)]">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">Быстрый скан (1-й проход)</span>
                      <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                        гл. {settings.quickScanDepth}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={18}
                      value={settings.quickScanDepth}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, quickScanDepth: Number(e.target.value) })
                      }
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </div>

                  <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                    <div>
                      <div className="font-semibold">Только быстрый скан</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Без 2-го уточняющего прохода
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.quickScanOnly}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, quickScanOnly: e.target.checked })
                      }
                      className="accent-[var(--accent-primary)] w-4 h-4 shrink-0"
                    />
                  </label>
                </div>
              )}

              {/* Adaptive MultiPV & Smart Stage Skipping */}
              <div className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]">
                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                  <div>
                    <div className="font-semibold">Адаптивный MultiPV (1 → {Math.max(3, settings.multiPv)})</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Оценивает MultiPV=1 по умолчанию, расширяет до MultiPV≥3 при отклонении или в острых позициях
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.adaptiveMultiPv}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, adaptiveMultiPv: e.target.checked })
                    }
                    className="accent-[var(--accent-primary)] w-4 h-4 shrink-0"
                  />
                </label>

                {settings.adaptiveMultiPv && (
                  <div className="space-y-1 pl-2 border-l-2 border-[var(--accent-primary)]/40">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--text-secondary)]">Порог включения MultiPV</span>
                      <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                        {settings.adaptiveMultiPvThresholdCp} сП
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={60}
                      step={5}
                      value={settings.adaptiveMultiPvThresholdCp}
                      onChange={(e) =>
                        onChangeSettings({
                          ...settings,
                          adaptiveMultiPvThresholdCp: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                  <div>
                    <div className="font-semibold">Умное ускорение дебюта и добивания</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Пониженная глубина на спокойных первых 6 ходах (|оценка| ≤ 1.5) и при перевесе &gt; 6.0 / эндшпиле ≤ 5 фигур
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.smartStageSkipping}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, smartStageSkipping: e.target.checked })
                    }
                    className="accent-[var(--accent-primary)] w-4 h-4 shrink-0"
                  />
                </label>

                {settings.smartStageSkipping && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-2 border-l-2 border-[var(--accent-primary)]/40">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Глубина дебюта (1–6 ход)</span>
                        <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                          гл. {settings.openingReducedDepth}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={14}
                        value={settings.openingReducedDepth}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            openingReducedDepth: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Глубина добивания</span>
                        <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                          гл. {settings.mopupReducedDepth}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={14}
                        value={settings.mopupReducedDepth}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            mopupReducedDepth: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">Лимит узлов на ход (Nodes Cap)</span>
                    <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                      {settings.maxNodesPerMove === 0
                        ? 'Без лимита'
                        : `${Math.round(settings.maxNodesPerMove / 1000)}k узлов`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1000000}
                    step={50000}
                    value={settings.maxNodesPerMove}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, maxNodesPerMove: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </div>
              </div>
            </div>

            {/* Native Desktop Engine & Pool Card */}
            <div className="p-3 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Cpu className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>Движок и пул процессов</span>
                </div>
                <span
                  className={`text-[11px] font-semibold ${
                    nativeStatus?.available ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {nativeStatus?.available
                    ? 'Нативный Stockfish активен (серверный фон)'
                    : 'Браузерный WASM пул'}
                </span>
              </div>

              {nativeStatus?.available ? (
                <div className="space-y-2.5 pt-1">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Движок: <span className="text-[var(--text-primary)] font-medium">{nativeStatus.engineName}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Потоки / процесс</span>
                        <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                          {settings.nativeThreads ?? nativeStatus.threads} / {nativeStatus.maxThreads}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={nativeStatus.maxThreads}
                        value={Math.min(
                          nativeStatus.maxThreads,
                          settings.nativeThreads ?? nativeStatus.threads
                        )}
                        onChange={(e) => {
                          const nextThreads = Number(e.target.value);
                          onChangeSettings({ ...settings, nativeThreads: nextThreads });
                          stockfishService
                            .configureNativeEngine(
                              nextThreads,
                              settings.nativeHashMb ?? nativeStatus.hashMb,
                              settings.workerPoolSize ?? nativeStatus.poolSize
                            )
                            .then((st) => setNativeStatus(st));
                        }}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Пул партий</span>
                        <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                          {settings.workerPoolSize ?? nativeStatus.poolSize ?? 2} / {nativeStatus.maxPoolSize ?? 6}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={nativeStatus.maxPoolSize ?? 6}
                        value={Math.min(
                          nativeStatus.maxPoolSize ?? 6,
                          settings.workerPoolSize ?? nativeStatus.poolSize ?? 2
                        )}
                        onChange={(e) => {
                          const nextPool = Number(e.target.value);
                          onChangeSettings({ ...settings, workerPoolSize: nextPool });
                          stockfishService
                            .configureNativeEngine(
                              settings.nativeThreads ?? nativeStatus.threads,
                              settings.nativeHashMb ?? nativeStatus.hashMb,
                              nextPool
                            )
                            .then((st) => setNativeStatus(st));
                        }}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Память Hash</span>
                        <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                          {settings.nativeHashMb ?? nativeStatus.hashMb} МБ
                        </span>
                      </div>
                      <input
                        type="range"
                        min={64}
                        max={2048}
                        step={64}
                        value={settings.nativeHashMb ?? nativeStatus.hashMb}
                        onChange={(e) => {
                          const nextHash = Number(e.target.value);
                          onChangeSettings({ ...settings, nativeHashMb: nextHash });
                          stockfishService
                            .configureNativeEngine(
                              settings.nativeThreads ?? nativeStatus.threads,
                              nextHash,
                              settings.workerPoolSize ?? nativeStatus.poolSize
                            )
                            .then((st) => setNativeStatus(st));
                        }}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    В браузере используется пул WASM-воркеров с автоперезапуском при зависании. При локальном запуске на ПК автоматически подключится нативный Stockfish.
                  </p>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--text-secondary)]">Параллельные WASM-воркеры</span>
                      <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                        {settings.workerPoolSize ?? 2} / 4
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={4}
                      value={Math.min(4, settings.workerPoolSize ?? 2)}
                      onChange={(e) => {
                        const nextPool = Number(e.target.value);
                        onChangeSettings({ ...settings, workerPoolSize: nextPool });
                        stockfishService.setWasmPoolSize(nextPool);
                      }}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-xs cursor-pointer">
              <span>Звуки ходов и взятий</span>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) =>
                  onChangeSettings({ ...settings, soundEnabled: e.target.checked })
                }
                className="accent-[var(--accent-primary)] w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-md bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-xs cursor-pointer">
              <span>Стрелка лучшего хода</span>
              <input
                type="checkbox"
                checked={settings.showBestMoveArrow}
                onChange={(e) =>
                  onChangeSettings({ ...settings, showBestMoveArrow: e.target.checked })
                }
                className="accent-[var(--accent-primary)] w-4 h-4"
              />
            </label>
          </div>

          {/* Local Backup */}
          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
            <div className="text-xs font-bold">Локальное сохранение и перенос на ПК</div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Все профили и партии хранятся локально без облака. Вы можете выгрузить базу в файл JSON и перенести её в десктопную сборку.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                Экспорт в JSON
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-hover)] text-xs font-medium cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Импорт из JSON
                <input type="file" accept=".json" className="hidden" onChange={handleImportFile} />
              </label>
              {importStatus && <span className="text-xs text-[var(--accent-primary)]">{importStatus}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
