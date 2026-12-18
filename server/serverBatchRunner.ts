import type {
  AnalysisQueueItem,
  SavedGameRecord,
} from '../src/types/chess.ts';
import {
  analyzeGameCore,
  extractPliesFromPgnCore,
} from '../src/utils/coreGameAnalyzer.ts';
import { buildPlayerStyleProfile } from '../src/utils/styleEngine.ts';
import {
  NativeStockfishCancelledError,
  nativeStockfish,
} from './nativeStockfish.ts';

interface ServerBatchEntry {
  item: AnalysisQueueItem;
  signal: { cancelled: boolean };
  completedRecord?: SavedGameRecord;
  syncedToClient?: boolean;
}

class ServerBatchRunner {
  private entries = new Map<string, ServerBatchEntry>();
  private orderedIds: string[] = [];
  private isPaused = false;
  private activeCount = 0;

  public async enqueue(items: AnalysisQueueItem[]): Promise<{
    accepted: number;
    items: AnalysisQueueItem[];
  }> {
    for (const raw of items) {
      const id = raw.id || `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (this.entries.has(id)) continue;
      const normalized: AnalysisQueueItem = {
        ...raw,
        id,
        status: raw.status === 'analyzing' ? 'pending' : raw.status || 'pending',
      };
      this.entries.set(id, {
        item: normalized,
        signal: { cancelled: false },
      });
      this.orderedIds.push(id);
    }

    this.triggerPump();
    return {
      accepted: items.length,
      items: this.getItems(),
    };
  }

  public getItems(): AnalysisQueueItem[] {
    const out: AnalysisQueueItem[] = [];
    for (const id of this.orderedIds) {
      const entry = this.entries.get(id);
      if (entry) out.push({ ...entry.item });
    }
    return out;
  }

  public getStatus() {
    const finishedRecords: Array<{ itemId: string; record: SavedGameRecord; item: AnalysisQueueItem }> = [];
    for (const id of this.orderedIds) {
      const entry = this.entries.get(id);
      if (entry && entry.item.status === 'done' && entry.completedRecord && !entry.syncedToClient) {
        finishedRecords.push({
          itemId: id,
          record: entry.completedRecord,
          item: { ...entry.item },
        });
      }
    }
    return {
      isPaused: this.isPaused,
      activeCount: this.activeCount,
      items: this.getItems(),
      finishedRecords,
    };
  }

  public ackSynced(itemIds: string[]): void {
    for (const id of itemIds) {
      const entry = this.entries.get(id);
      if (entry) {
        entry.syncedToClient = true;
        // Free heavy EvaluatedMove memory on server once client persisted to IndexedDB
        entry.completedRecord = undefined;
      }
    }
  }

  public pause(): void {
    this.isPaused = true;
    for (const id of this.orderedIds) {
      const entry = this.entries.get(id);
      if (entry && entry.item.status === 'analyzing') {
        entry.signal.cancelled = true;
        entry.item.status = 'paused';
        nativeStockfish.cancelSession(id);
      }
    }
  }

  public resume(): void {
    this.isPaused = false;
    for (const id of this.orderedIds) {
      const entry = this.entries.get(id);
      if (entry && entry.item.status === 'paused') {
        entry.signal = { cancelled: false };
        entry.item.status = 'pending';
      }
    }
    this.triggerPump();
  }

  public remove(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.item.status === 'analyzing') {
      entry.signal.cancelled = true;
      nativeStockfish.cancelSession(id);
    }
    this.entries.delete(id);
    this.orderedIds = this.orderedIds.filter((x) => x !== id);
    this.triggerPump();
  }

  public clearFinished(): void {
    const keepIds: string[] = [];
    for (const id of this.orderedIds) {
      const entry = this.entries.get(id);
      if (!entry) continue;
      if (
        entry.item.status === 'pending' ||
        entry.item.status === 'analyzing' ||
        entry.item.status === 'paused'
      ) {
        keepIds.push(id);
      } else {
        this.entries.delete(id);
      }
    }
    this.orderedIds = keepIds;
  }

  public cancelAll(): void {
    for (const id of this.orderedIds) {
      const entry = this.entries.get(id);
      if (entry && entry.item.status === 'analyzing') {
        entry.signal.cancelled = true;
        nativeStockfish.cancelSession(id);
      }
    }
    this.entries.clear();
    this.orderedIds = [];
    this.isPaused = false;
  }

  private async triggerPump(): Promise<void> {
    if (this.isPaused) return;
    const status = await nativeStockfish.getStatus();
    if (!status.available) return;

    const concurrency = Math.max(1, Math.min(6, status.poolSize || 1));
    while (!this.isPaused && this.activeCount < concurrency) {
      const nextId = this.orderedIds.find((id) => {
        const e = this.entries.get(id);
        return e && e.item.status === 'pending';
      });
      if (!nextId) break;
      const entry = this.entries.get(nextId);
      if (!entry) break;

      this.activeCount++;
      this.runOne(entry).finally(() => {
        this.activeCount = Math.max(0, this.activeCount - 1);
        nativeStockfish.releaseSession(entry.item.id);
        if (!this.isPaused) {
          setImmediate(() => void this.triggerPump());
        }
      });
    }
  }

  private async runOne(entry: ServerBatchEntry): Promise<void> {
    const item = entry.item;
    item.status = 'analyzing';
    item.progress = {
      phase: 'pass1',
      completed: 0,
      total: 1,
      currentDepth: item.targetDepth,
    };
    entry.signal = { cancelled: false };

    try {
      const { plies, headers } = extractPliesFromPgnCore(item.pgn);
      if (plies.length === 0) {
        item.status = 'error';
        item.errorText = 'Партия не содержит ходов или формат PGN не распознан.';
        return;
      }

      const evaluatedMoves = await analyzeGameCore({
        plies,
        targetDepth: item.targetDepth,
        analysisMode: item.analysisMode ?? 'adaptive_single',
        quickScanDepth: item.quickScanDepth ?? Math.min(10, item.targetDepth),
        quickScanOnly: item.quickScanOnly ?? false,
        multiPv: item.multiPv ?? 3,
        adaptiveMultiPv: item.adaptiveMultiPv ?? true,
        adaptiveMultiPvThresholdCp: item.adaptiveMultiPvThresholdCp ?? 15,
        smartStageSkipping: item.smartStageSkipping ?? true,
        openingReducedDepth: item.openingReducedDepth ?? 9,
        mopupReducedDepth: item.mopupReducedDepth ?? 10,
        maxNodesPerMove: item.maxNodesPerMove ?? 200000,
        sessionId: item.id,
        signal: entry.signal,
        evaluatePosition: async (fen, depth, multiPv, opts) => {
          const { promise } = nativeStockfish.evaluatePosition(
            fen,
            depth,
            multiPv,
            opts?.maxNodes ?? item.maxNodesPerMove ?? 200000,
            opts?.sessionId ?? item.id
          );
          return promise;
        },
        onProgress: (p) => {
          if (entry.signal.cancelled) return;
          item.progress = {
            phase: p.phase,
            completed: p.completed,
            total: p.total,
            currentDepth: p.currentDepth,
          };
        },
        onMovesUpdated: () => {},
      });

      if (entry.signal.cancelled) {
        item.status = this.isPaused ? 'paused' : 'pending';
        return;
      }

      if (evaluatedMoves.length === 0) {
        item.status = 'error';
        item.errorText = 'Анализ завершился без оценённых ходов.';
        return;
      }

      const whiteName = item.whiteName || headers['White'] || 'Белые';
      const blackName = item.blackName || headers['Black'] || 'Чёрные';
      const whiteElo =
        item.whiteElo ?? (headers['WhiteElo'] ? parseInt(headers['WhiteElo'], 10) : undefined);
      const blackElo =
        item.blackElo ?? (headers['BlackElo'] ? parseInt(headers['BlackElo'], 10) : undefined);

      const wProf = buildPlayerStyleProfile(
        whiteName,
        evaluatedMoves,
        'w',
        undefined,
        whiteElo,
        blackElo
      );
      const bProf = buildPlayerStyleProfile(
        blackName,
        evaluatedMoves,
        'b',
        undefined,
        blackElo,
        whiteElo
      );

      const record: SavedGameRecord = {
        id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: item.title || `${whiteName} — ${blackName}`,
        whiteName,
        blackName,
        whiteElo: Number.isFinite(whiteElo) ? whiteElo : undefined,
        blackElo: Number.isFinite(blackElo) ? blackElo : undefined,
        opening: item.opening || headers['Opening'] || headers['ECO'],
        result: item.result || headers['Result'] || '*',
        pgn: item.pgn,
        createdAt: Date.now(),
        targetDepth: item.targetDepth,
        evaluatedMoves,
        whiteProfile: wProf,
        blackProfile: bProf,
      };

      entry.completedRecord = record;
      entry.syncedToClient = false;
      item.status = 'done';
      item.resultGameId = record.id;
      item.completedAt = Date.now();
      if (item.progress) {
        item.progress.phase = 'done';
        item.progress.completed = item.progress.total;
      }
    } catch (err) {
      if (entry.signal.cancelled || err instanceof NativeStockfishCancelledError) {
        item.status = this.isPaused ? 'paused' : 'pending';
      } else {
        item.status = 'error';
        item.errorText = err instanceof Error ? err.message : 'Ошибка при анализе партии';
      }
    }
  }
}

export const serverBatchRunner = new ServerBatchRunner();
