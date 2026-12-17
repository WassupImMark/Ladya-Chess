import React from 'react';
import { Play, Pause, Layers, X, CheckCircle2 } from 'lucide-react';
import { AnalysisQueueItem } from '../types/chess';
import { analysisQueueService } from '../services/analysisQueue';

interface AnalysisQueueWidgetProps {
  items: AnalysisQueueItem[];
  isPaused: boolean;
  onOpenQueueModal: () => void;
}

export const AnalysisQueueWidget: React.FC<AnalysisQueueWidgetProps> = ({
  items,
  isPaused,
  onOpenQueueModal,
}) => {
  if (items.length === 0) return null;

  const total = items.length;
  const doneCount = items.filter((i) => i.status === 'done').length;
  const activeItem = items.find((i) => i.status === 'analyzing');
  const pendingCount = items.filter((i) => i.status === 'pending' || i.status === 'paused').length;

  const progress = activeItem?.progress;
  const percent =
    progress && progress.total > 0
      ? Math.round((progress.completed / progress.total) * 100)
      : 0;

  const isAllDone = total > 0 && doneCount === total;

  return (
    <div className="w-full bg-[var(--bg-surface-alt)] border-b border-[var(--border-hairline)] px-4 sm:px-6 py-1.5 transition-colors">
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2.5 text-xs">
        {/* Left info */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onOpenQueueModal}
            className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors shrink-0"
          >
            {activeItem && !isPaused ? (
              <div className="w-3.5 h-3.5 rounded-full border-2 border-[var(--accent-primary)] border-t-transparent animate-spin shrink-0" />
            ) : isAllDone ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Layers className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
            )}
            <span>
              {isAllDone
                ? 'Очередь завершена'
                : `Фон: ${doneCount + (activeItem ? 1 : 0)}/${total}`}
            </span>
          </button>

          {activeItem && (
            <div className="flex items-center gap-2 min-w-0 text-[var(--text-secondary)]">
              <span className="truncate max-w-[160px] sm:max-w-[240px] font-medium text-[var(--text-primary)]">
                {activeItem.whiteName} — {activeItem.blackName}
              </span>

              {progress && (
                <span className="font-mono-num text-[11px] text-[var(--text-muted)] whitespace-nowrap shrink-0">
                  ход {progress.completed}/{progress.total} (гл. {progress.currentDepth})
                </span>
              )}

              {progress && (
                <div className="hidden sm:block w-16 h-1.5 rounded-full bg-[var(--border-hairline)] overflow-hidden shrink-0">
                  <div
                    className="h-full bg-[var(--accent-primary)] transition-all duration-200"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {isPaused && !isAllDone && (
            <span className="text-[11px] text-amber-400 font-medium whitespace-nowrap">
              [Пауза]
            </span>
          )}

          {isAllDone && (
            <span className="text-[11px] text-emerald-400 font-medium whitespace-nowrap">
              Все {total} партий сохранены в Историю
            </span>
          )}
        </div>

        {/* Right buttons */}
        <div className="flex items-center gap-2 shrink-0">
          {!isAllDone && (
            <button
              onClick={() => analysisQueueService.togglePause()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] transition-colors whitespace-nowrap"
              title={isPaused ? 'Возобновить анализ' : 'Приостановить анализ'}
            >
              {isPaused ? (
                <>
                  <Play className="w-3 h-3 fill-current text-emerald-400" />
                  <span>Продолжить</span>
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3 fill-current text-amber-400" />
                  <span>Пауза</span>
                </>
              )}
            </button>
          )}

          <button
            onClick={onOpenQueueModal}
            className="px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            Список очереди ({pendingCount > 0 ? `${pendingCount} в очереди` : 'детали'})
          </button>

          {isAllDone && (
            <button
              onClick={() => analysisQueueService.clearFinished()}
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              title="Закрыть плашку"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
