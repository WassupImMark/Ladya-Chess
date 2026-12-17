import React from 'react';
import {
  X,
  Play,
  Pause,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  ExternalLink,
  UserCheck,
} from 'lucide-react';
import { AnalysisQueueItem } from '../types/chess';
import { analysisQueueService } from '../services/analysisQueue';

interface QueueModalProps {
  open: boolean;
  onClose: () => void;
  items: AnalysisQueueItem[];
  isPaused: boolean;
  onOpenGameFromHistory?: (gameId: string) => void;
}

export const QueueModal: React.FC<QueueModalProps> = ({
  open,
  onClose,
  items,
  isPaused,
  onOpenGameFromHistory,
}) => {
  if (!open) return null;

  const total = items.length;
  const doneCount = items.filter((i) => i.status === 'done').length;
  const pendingCount = items.filter((i) => i.status === 'pending' || i.status === 'paused').length;
  const activeItem = items.find((i) => i.status === 'analyzing');

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-2xl rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--accent-primary)]" />
            <h2 className="text-base font-bold tracking-tight">Очередь фонового анализа</h2>
            <span className="text-xs text-[var(--text-muted)] font-mono-num">
              ({doneCount}/{total} завершено)
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Global Toolbar */}
        <div className="px-5 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => analysisQueueService.togglePause()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                isPaused
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-[var(--bg-canvas)] border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
              }`}
            >
              {isPaused ? (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Возобновить очередь
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  Приостановить (Пауза)
                </>
              )}
            </button>

            {isPaused && (
              <span className="text-[11px] text-amber-400 font-medium">
                Очередь на паузе
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {doneCount > 0 && (
              <button
                onClick={() => analysisQueueService.clearFinished()}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              >
                Очистить завершённые ({doneCount})
              </button>
            )}

            {total > 0 && (
              <button
                onClick={() => {
                  if (window.confirm('Очистить всю очередь анализа?')) {
                    analysisQueueService.clearAll();
                  }
                }}
                className="text-[11px] text-red-400 hover:text-red-300 ml-1 transition-colors"
              >
                Очистить всё
              </button>
            )}
          </div>
        </div>

        {/* List of items */}
        <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              Очередь пуста. Вы можете добавить несколько партий через «Загрузить партию» → «Пакетный PGN» или «По нику».
            </div>
          ) : (
            items.map((item, index) => {
              const isAnalyzing = item.status === 'analyzing';
              const isDone = item.status === 'done';
              const isError = item.status === 'error';
              const isItemPaused = item.status === 'paused';

              const progress = item.progress;
              const percent =
                progress && progress.total > 0
                  ? Math.round((progress.completed / progress.total) * 100)
                  : 0;

              return (
                <div
                  key={item.id}
                  className={`p-3 rounded-lg border text-xs transition-colors ${
                    isAnalyzing
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/5'
                      : isDone
                      ? 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] opacity-85'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 shrink-0">
                        {isAnalyzing && (
                          <div className="w-4 h-4 rounded-full border-2 border-[var(--accent-primary)] border-t-transparent animate-spin" />
                        )}
                        {isDone && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        )}
                        {isError && (
                          <AlertCircle className="w-4 h-4 text-red-400" />
                        )}
                        {(item.status === 'pending' || isItemPaused) && (
                          <Clock className="w-4 h-4 text-[var(--text-muted)]" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate">
                          <span className="text-[var(--text-muted)] font-mono-num mr-1.5 text-xs">
                            #{index + 1}
                          </span>
                          {item.whiteName} {item.whiteElo ? `(${item.whiteElo})` : ''} — {item.blackName}{' '}
                          {item.blackElo ? `(${item.blackElo})` : ''}
                        </div>

                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono-num">{item.result || '*'}</span>
                          <span>·</span>
                          <span>Глубина: <span className="font-mono-num font-medium">{item.targetDepth}</span></span>
                          {item.opening && (
                            <>
                              <span>·</span>
                              <span className="truncate max-w-[200px]">{item.opening}</span>
                            </>
                          )}
                          {item.addToProfilePlayerName && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-[var(--accent-primary)]">
                                <UserCheck className="w-3 h-3" />
                                Профиль: {item.addToProfilePlayerName}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Progress Bar & Status Text */}
                        {isAnalyzing && progress && (
                          <div className="mt-2 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-num">
                              <span>
                                {progress.phase === 'pass1' ? 'Быстрый проход' : 'Глубокий анализ'}: ход {progress.completed}/{progress.total}
                              </span>
                              <span>{percent}% (гл. {progress.currentDepth})</span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-[var(--border-hairline)] overflow-hidden">
                              <div
                                className="h-full bg-[var(--accent-primary)] transition-all duration-200"
                                style={{ width: `${percent}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {isError && (
                          <div className="mt-1 text-[11px] text-red-400">
                            {item.errorText || 'Ошибка анализа'}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Actions on Item */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isDone && item.resultGameId && onOpenGameFromHistory && (
                        <button
                          onClick={() => {
                            onOpenGameFromHistory(item.resultGameId!);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[11px] text-[var(--text-primary)]"
                          title="Открыть партию в анализе"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Открыть
                        </button>
                      )}

                      <button
                        onClick={() => analysisQueueService.removeItem(item.id)}
                        className="p-1 rounded text-[var(--text-muted)] hover:text-red-400 hover:bg-[var(--bg-hover)] transition-colors"
                        title="Удалить из очереди"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
