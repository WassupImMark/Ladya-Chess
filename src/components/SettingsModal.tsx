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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">Быстрый скан (1-й проход)</span>
                    <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                      гл. {settings.quickScanDepth}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={14}
                    value={settings.quickScanDepth}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, quickScanDepth: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">Линии движка (MultiPV)</span>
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

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold">Глубина 2-го прохода (уточнение критических позиций)</span>
                  <span className="font-mono-num font-bold text-[var(--accent-primary)]">
                    {settings.quickScanOnly ? 'Откл.' : `гл. ${settings.analysisDepth}`}
                  </span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={nativeStatus?.available ? 26 : 22}
                  disabled={settings.quickScanOnly}
                  value={settings.analysisDepth}
                  onChange={(e) =>
                    onChangeSettings({ ...settings, analysisDepth: Number(e.target.value) })
                  }
                  className="w-full accent-[var(--accent-primary)] disabled:opacity-40"
                />
              </div>

              <label className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)] text-xs cursor-pointer">
                <div>
                  <div className="font-semibold">Только быстрый скан (1 проход)</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Пропускает глубокий 2-й проход — идеально для мгновенной проверки длинных партий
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

            {/* Native Desktop Engine Card */}
            <div className="p-3 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Cpu className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>Движок анализа на ПК</span>
                </div>
                <span
                  className={`text-[11px] font-semibold ${
                    nativeStatus?.available ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {nativeStatus?.available
                    ? 'Нативный Stockfish активен'
                    : 'Браузерный WASM (1 поток)'}
                </span>
              </div>

              {nativeStatus?.available ? (
                <div className="space-y-2.5 pt-1">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Движок: <span className="text-[var(--text-primary)] font-medium">{nativeStatus.engineName}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Потоки (Threads)</span>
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
                              settings.nativeHashMb ?? nativeStatus.hashMb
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
                              nextHash
                            )
                            .then((st) => setNativeStatus(st));
                        }}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Сейчас используется встроенный однопоточный движок браузера. При локальном запуске на Windows автоматически подключится ваш Stockfish.
                </p>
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
