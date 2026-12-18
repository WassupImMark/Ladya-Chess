import {
  AnalysisMode,
  AnalysisQueueItem,
  PlayerStyleProfile,
  SavedGameRecord,
} from '../types/chess';
import { extractPliesFromPgn, runTwoPassGameAnalysis } from './gameAnalyzer';
import { hasIndexedDbSupport, idbGet, idbSet } from './indexedDb';
import { stockfishService } from './stockfishService';
import {
  loadSavedGames,
  loadSavedProfiles,
  loadSettings,
  saveGames,
  saveProfiles,
} from './storage';
import { addContributionToProfile, buildPlayerStyleProfile } from '../utils/styleEngine';

const LEGACY_STORAGE_KEY = 'ladya_analysis_queue_v1';
const IDB_QUEUE_KEY = 'analysis_queue_v2';

export type QueueListener = (items: AnalysisQueueItem[], isPaused: boolean) => void;
export type GameFinishedListener = (record: SavedGameRecord, item: AnalysisQueueItem) => void;

interface ServerBatchStatusResponse {
  isPaused: boolean;
  activeCount: number;
  items: AnalysisQueueItem[];
  finishedRecords: Array<{
    itemId: string;
    record: SavedGameRecord;
    item: AnalysisQueueItem;
  }>;
}

class AnalysisQueueService {
  private items: AnalysisQueueItem[] = [];
  private isPaused = false;
  private isProcessing = false;
  private currentAbortSignal: { cancelled: boolean } | null = null;
  private listeners = new Set<QueueListener>();
  private gameFinishedListeners = new Set<GameFinishedListener>();

  private serverModeActive = false;
  private pollTimerId: number | null = null;
  private hydrationPromise: Promise<void> | null = null;
  private visibilityListenerAttached = false;

  constructor() {
    this.loadSyncFallback();
    this.attachVisibilitySync();
  }

  private attachVisibilitySync(): void {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    this.visibilityListenerAttached = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.serverModeActive) {
        void this.pollServerBatch();
      }
    });
  }

  private loadSyncFallback(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.items = parsed.map((it: AnalysisQueueItem) => ({
            ...it,
            status: it.status === 'analyzing' ? 'pending' : it.status,
          }));
        }
      }
    } catch {
      this.items = [];
    }
  }

  public async hydrateQueue(): Promise<void> {
    if (this.hydrationPromise) return this.hydrationPromise;
    this.hydrationPromise = (async () => {
      if (hasIndexedDbSupport()) {
        const stored = await idbGet<AnalysisQueueItem[]>(IDB_QUEUE_KEY);
        if (Array.isArray(stored)) {
          this.items = stored.map((it) => ({
            ...it,
            status: it.status === 'analyzing' ? 'pending' : it.status,
          }));
        } else if (this.items.length > 0) {
          await idbSet(IDB_QUEUE_KEY, this.items);
        }
      }

      // Check if server batch already has active/finished items on reload
      const status = await stockfishService.getNativeStatus();
      if (status.available) {
        const pendingLocal = this.items.filter(
          (it) => it.status === 'pending' || it.status === 'paused'
        );
        if (pendingLocal.length > 0) {
          this.serverModeActive = true;
          this.startServerPolling();
        }
        await this.pollServerBatch();
      }

      this.notify(false);
    })();
    return this.hydrationPromise;
  }

  private persistState(): void {
    if (hasIndexedDbSupport()) {
      void idbSet(IDB_QUEUE_KEY, this.items);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(this.items.slice(0, 60)));
      } catch {
        // ignore quota errors
      }
    }
  }

  private notify(persist = true): void {
    if (persist) {
      this.persistState();
    }
    const itemsCopy = [...this.items];
    for (const listener of this.listeners) {
      try {
        listener(itemsCopy, this.isPaused);
      } catch (err) {
        console.error('Queue listener error:', err);
      }
    }
  }

  public subscribe(listener: QueueListener): () => void {
    this.listeners.add(listener);
    listener([...this.items], this.isPaused);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onGameFinished(listener: GameFinishedListener): () => void {
    this.gameFinishedListeners.add(listener);
    return () => {
      this.gameFinishedListeners.delete(listener);
    };
  }

  public getItems(): AnalysisQueueItem[] {
    return [...this.items];
  }

  public getIsPaused(): boolean {
    return this.isPaused;
  }

  public getActiveItem(): AnalysisQueueItem | null {
    return this.items.find((it) => it.status === 'analyzing') || null;
  }

  public enqueueGames(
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
      quickScanDepth?: number;
      quickScanOnly?: boolean;
      multiPv?: number;
      adaptiveMultiPv?: boolean;
      adaptiveMultiPvThresholdCp?: number;
      smartStageSkipping?: boolean;
      openingReducedDepth?: number;
      mopupReducedDepth?: number;
      maxNodesPerMove?: number;
      addToProfilePlayerName?: string;
      addToProfileColor?: 'w' | 'b';
    }>,
    defaultDepth?: number
  ): void {
    const settings = loadSettings();
    const resolvedDefaultDepth = defaultDepth ?? settings.analysisDepth;
    const now = Date.now();
    const newItems: AnalysisQueueItem[] = games.map((g, idx) => ({
      id: `queue-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      title: g.title || `${g.whiteName} — ${g.blackName}`,
      whiteName: g.whiteName || 'Белые',
      blackName: g.blackName || 'Чёрные',
      whiteElo: g.whiteElo,
      blackElo: g.blackElo,
      opening: g.opening,
      result: g.result || '*',
      pgn: g.pgn,
      targetDepth: g.targetDepth ?? resolvedDefaultDepth,
      analysisMode: g.analysisMode ?? settings.analysisMode,
      quickScanDepth: g.quickScanDepth ?? settings.quickScanDepth,
      quickScanOnly: g.quickScanOnly ?? settings.quickScanOnly,
      multiPv: g.multiPv ?? settings.multiPv,
      adaptiveMultiPv: g.adaptiveMultiPv ?? settings.adaptiveMultiPv,
      adaptiveMultiPvThresholdCp:
        g.adaptiveMultiPvThresholdCp ?? settings.adaptiveMultiPvThresholdCp,
      smartStageSkipping: g.smartStageSkipping ?? settings.smartStageSkipping,
      openingReducedDepth: g.openingReducedDepth ?? settings.openingReducedDepth,
      mopupReducedDepth: g.mopupReducedDepth ?? settings.mopupReducedDepth,
      maxNodesPerMove: g.maxNodesPerMove ?? settings.maxNodesPerMove,
      status: 'pending',
      addToProfilePlayerName: g.addToProfilePlayerName,
      addToProfileColor: g.addToProfileColor,
      createdAt: now + idx,
    }));

    this.items = [...this.items, ...newItems];
    this.notify();
    void this.dispatchEnqueue(newItems);
  }

  private async dispatchEnqueue(newItems: AnalysisQueueItem[]): Promise<void> {
    const status = await stockfishService.getNativeStatus();
    if (status.available) {
      try {
        // Send pending items to server parallel batch runner
        const res = await fetch('/api/batch/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: newItems }),
        });
        if (res.ok) {
          this.serverModeActive = true;
          this.startServerPolling();
          if (this.isPaused) {
            fetch('/api/batch/pause', { method: 'POST' }).catch(() => {});
          }
          return;
        }
      } catch {
        // fallback to client WASM processing below
      }
    }

    this.serverModeActive = false;
    this.triggerWasmProcessing();
  }

  private startServerPolling(): void {
    if (this.pollTimerId !== null || typeof window === 'undefined') return;
    this.pollTimerId = window.setInterval(() => {
      void this.pollServerBatch();
    }, 800);
  }

  private stopServerPolling(): void {
    if (this.pollTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.pollTimerId);
      this.pollTimerId = null;
    }
  }

  private async pollServerBatch(): Promise<void> {
    try {
      const res = await fetch('/api/batch/status');
      if (!res.ok) return;
      const data = (await res.json()) as ServerBatchStatusResponse;

      if (data.finishedRecords && data.finishedRecords.length > 0) {
        const ackIds: string[] = [];
        for (const fin of data.finishedRecords) {
          this.persistCompletedRecord(fin.record, fin.item);
          ackIds.push(fin.itemId);
        }
        fetch('/api/batch/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemIds: ackIds }),
        }).catch(() => {});
      }

      if (Array.isArray(data.items) && data.items.length > 0) {
        const serverMap = new Map<string, AnalysisQueueItem>(
          data.items.map((it) => [it.id, it])
        );
        this.items = this.items.map((localIt) => serverMap.get(localIt.id) ?? localIt);
        for (const srvIt of data.items) {
          if (!this.items.some((x) => x.id === srvIt.id)) {
            this.items.push(srvIt);
          }
        }
        this.isPaused = data.isPaused;
        this.notify();
      }

      const stillActive = this.items.some(
        (it) => it.status === 'pending' || it.status === 'analyzing'
      );
      if (!stillActive && data.activeCount === 0) {
        this.stopServerPolling();
      }
    } catch {
      // ignore transient network glitches during polling
    }
  }

  private persistCompletedRecord(record: SavedGameRecord, item: AnalysisQueueItem): void {
    const existingGames = loadSavedGames();
    if (!existingGames.some((g) => g.id === record.id)) {
      const updatedGames = [record, ...existingGames];
      saveGames(updatedGames);
    }

    if (item.addToProfilePlayerName) {
      this.addGameToProfile(record, item.addToProfilePlayerName, item.addToProfileColor);
    }

    for (const cb of this.gameFinishedListeners) {
      try {
        cb(record, item);
      } catch (cbErr) {
        console.error('Error in gameFinished listener:', cbErr);
      }
    }
  }

  public pause(): void {
    this.isPaused = true;
    if (this.serverModeActive) {
      fetch('/api/batch/pause', { method: 'POST' }).catch(() => {});
    }
    if (this.currentAbortSignal) {
      this.currentAbortSignal.cancelled = true;
    }
    const active = this.items.find((it) => it.status === 'analyzing');
    if (active) {
      active.status = 'paused';
    }
    this.notify();
  }

  public resume(): void {
    this.isPaused = false;
    for (const it of this.items) {
      if (it.status === 'paused') {
        it.status = 'pending';
      }
    }
    this.notify();

    if (this.serverModeActive) {
      fetch('/api/batch/resume', { method: 'POST' }).catch(() => {});
      this.startServerPolling();
    } else {
      this.triggerWasmProcessing();
    }
  }

  public togglePause(): void {
    if (this.isPaused) {
      this.resume();
    } else {
      this.pause();
    }
  }

  public removeItem(id: string): void {
    const target = this.items.find((it) => it.id === id);
    if (!target) return;

    if (this.serverModeActive) {
      fetch('/api/batch/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      }).catch(() => {});
    }

    if (target.status === 'analyzing' && this.currentAbortSignal) {
      this.currentAbortSignal.cancelled = true;
    }

    this.items = this.items.filter((it) => it.id !== id);
    this.notify();
    if (!this.serverModeActive) {
      this.triggerWasmProcessing();
    }
  }

  public clearFinished(): void {
    if (this.serverModeActive) {
      fetch('/api/batch/clear-finished', { method: 'POST' }).catch(() => {});
    }
    this.items = this.items.filter(
      (it) => it.status === 'pending' || it.status === 'analyzing' || it.status === 'paused'
    );
    this.notify();
  }

  public clearAll(): void {
    if (this.serverModeActive) {
      fetch('/api/batch/cancel', { method: 'POST' }).catch(() => {});
      this.stopServerPolling();
    }
    if (this.currentAbortSignal) {
      this.currentAbortSignal.cancelled = true;
    }
    this.items = [];
    this.isPaused = false;
    this.notify();
  }

  private triggerWasmProcessing(): void {
    if (this.isProcessing || this.isPaused || this.serverModeActive) return;

    const nextPending = this.items.find((it) => it.status === 'pending');
    if (!nextPending) return;

    this.isProcessing = true;
    this.processItemWasm(nextPending)
      .catch((err) => {
        console.error('Error processing queue item:', err);
      })
      .finally(() => {
        this.isProcessing = false;
        if (!this.isPaused && !this.serverModeActive) {
          setTimeout(() => this.triggerWasmProcessing(), 120);
        }
      });
  }

  private async processItemWasm(item: AnalysisQueueItem): Promise<void> {
    item.status = 'analyzing';
    item.progress = { phase: 'pass1', completed: 0, total: 1, currentDepth: item.targetDepth };
    this.notify();

    const signal = { cancelled: false };
    this.currentAbortSignal = signal;

    try {
      const { plies, headers } = extractPliesFromPgn(item.pgn);
      if (plies.length === 0) {
        item.status = 'error';
        item.errorText = 'Партия не содержит ходов или формат PGN не распознан.';
        this.notify();
        return;
      }

      const settings = loadSettings();
      const evaluatedMoves = await runTwoPassGameAnalysis({
        plies,
        targetDepth: item.targetDepth,
        analysisMode: item.analysisMode ?? settings.analysisMode,
        quickScanDepth: item.quickScanDepth ?? settings.quickScanDepth,
        quickScanOnly: item.quickScanOnly ?? false,
        multiPv: item.multiPv ?? settings.multiPv,
        adaptiveMultiPv: item.adaptiveMultiPv ?? settings.adaptiveMultiPv,
        adaptiveMultiPvThresholdCp:
          item.adaptiveMultiPvThresholdCp ?? settings.adaptiveMultiPvThresholdCp,
        smartStageSkipping: item.smartStageSkipping ?? settings.smartStageSkipping,
        openingReducedDepth: item.openingReducedDepth ?? settings.openingReducedDepth,
        mopupReducedDepth: item.mopupReducedDepth ?? settings.mopupReducedDepth,
        maxNodesPerMove: item.maxNodesPerMove ?? settings.maxNodesPerMove,
        sessionId: item.id,
        signal,
        onProgress: (p) => {
          if (signal.cancelled) return;
          item.progress = {
            phase: p.phase,
            completed: p.completed,
            total: p.total,
            currentDepth: p.currentDepth,
          };
          this.notify();
        },
        onMovesUpdated: () => {},
      });

      if (signal.cancelled) {
        item.status = this.isPaused ? 'paused' : 'pending';
        this.notify();
        return;
      }

      if (evaluatedMoves.length === 0) {
        item.status = 'error';
        item.errorText = 'Анализ завершился без оценённых ходов.';
        this.notify();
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

      item.status = 'done';
      item.resultGameId = record.id;
      item.completedAt = Date.now();
      if (item.progress) {
        item.progress.phase = 'done';
        item.progress.completed = item.progress.total;
      }
      this.notify();

      this.persistCompletedRecord(record, item);
    } catch (err) {
      if (signal.cancelled) {
        item.status = this.isPaused ? 'paused' : 'pending';
      } else {
        item.status = 'error';
        item.errorText = err instanceof Error ? err.message : 'Ошибка при анализе партии';
      }
      this.notify();
    } finally {
      this.currentAbortSignal = null;
    }
  }

  private addGameToProfile(
    record: SavedGameRecord,
    targetPlayerName: string,
    forcedColor?: 'w' | 'b'
  ): void {
    const profiles = loadSavedProfiles();
    const cleanTarget = targetPlayerName.trim().toLowerCase();

    let side: 'w' | 'b' = 'w';
    if (forcedColor) {
      side = forcedColor;
    } else if (record.blackName.toLowerCase().includes(cleanTarget)) {
      side = 'b';
    } else {
      side = 'w';
    }

    const sideProfile = side === 'w' ? record.whiteProfile : record.blackProfile;
    if (!sideProfile) return;

    const existing = profiles.find((p) => p.playerName.toLowerCase() === cleanTarget);

    const contributionMeta = {
      sourceGameId: record.id,
      gameTitle: record.title,
      opponentName: side === 'w' ? record.blackName : record.whiteName,
      color: side,
      pgnElo: side === 'w' ? record.whiteElo : record.blackElo,
    };

    const updatedProfile = addContributionToProfile(
      existing || null,
      sideProfile,
      contributionMeta,
      existing ? undefined : `prof-${Date.now()}`
    );

    const nextProfiles: PlayerStyleProfile[] = existing
      ? profiles.map((p) => (p.id === existing.id ? updatedProfile : p))
      : [...profiles, updatedProfile];
    saveProfiles(nextProfiles);
  }
}

export const analysisQueueService = new AnalysisQueueService();
