import {
  AnalysisQueueItem,
  PlayerStyleProfile,
  QueueItemProgress,
  SavedGameRecord,
} from '../types/chess';
import { extractPliesFromPgn, runTwoPassGameAnalysis } from './gameAnalyzer';
import { loadSavedGames, loadSavedProfiles, saveGames, saveProfiles } from './storage';
import { addContributionToProfile, buildPlayerStyleProfile } from '../utils/styleEngine';

const STORAGE_KEY = 'ladya_analysis_queue_v1';

export type QueueListener = (items: AnalysisQueueItem[], isPaused: boolean) => void;
export type GameFinishedListener = (record: SavedGameRecord, item: AnalysisQueueItem) => void;

class AnalysisQueueService {
  private items: AnalysisQueueItem[] = [];
  private isPaused = false;
  private isProcessing = false;
  private currentAbortSignal: { cancelled: boolean } | null = null;
  private listeners = new Set<QueueListener>();
  private gameFinishedListeners = new Set<GameFinishedListener>();

  constructor() {
    this.loadState();
  }

  private loadState(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Reset any item that was stuck in 'analyzing' before reload to 'pending'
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

  private persistState(): void {
    try {
      // Keep at most 60 recent queue items in storage
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items.slice(0, 60)));
    } catch {
      // ignore storage quota errors
    }
  }

  private notify(): void {
    this.persistState();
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
      addToProfilePlayerName?: string;
      addToProfileColor?: 'w' | 'b';
    }>,
    defaultDepth = 14
  ): void {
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
      targetDepth: g.targetDepth ?? defaultDepth,
      status: 'pending',
      addToProfilePlayerName: g.addToProfilePlayerName,
      addToProfileColor: g.addToProfileColor,
      createdAt: now + idx,
    }));

    this.items = [...this.items, ...newItems];
    this.notify();
    this.triggerProcessing();
  }

  public pause(): void {
    this.isPaused = true;
    if (this.currentAbortSignal) {
      this.currentAbortSignal.cancelled = true;
    }
    // Set active item status to 'paused'
    const active = this.items.find((it) => it.status === 'analyzing');
    if (active) {
      active.status = 'paused';
    }
    this.notify();
  }

  public resume(): void {
    this.isPaused = false;
    // Unpause any paused items back to 'pending'
    for (const it of this.items) {
      if (it.status === 'paused') {
        it.status = 'pending';
      }
    }
    this.notify();
    this.triggerProcessing();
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

    if (target.status === 'analyzing' && this.currentAbortSignal) {
      this.currentAbortSignal.cancelled = true;
    }

    this.items = this.items.filter((it) => it.id !== id);
    this.notify();
    this.triggerProcessing();
  }

  public clearFinished(): void {
    this.items = this.items.filter((it) => it.status === 'pending' || it.status === 'analyzing' || it.status === 'paused');
    this.notify();
  }

  public clearAll(): void {
    if (this.currentAbortSignal) {
      this.currentAbortSignal.cancelled = true;
    }
    this.items = [];
    this.notify();
  }

  private triggerProcessing(): void {
    if (this.isProcessing || this.isPaused) return;

    const nextPending = this.items.find((it) => it.status === 'pending');
    if (!nextPending) return;

    this.isProcessing = true;
    this.processItem(nextPending)
      .catch((err) => {
        console.error('Error processing queue item:', err);
      })
      .finally(() => {
        this.isProcessing = false;
        if (!this.isPaused) {
          // Process next after a short breathing tick
          setTimeout(() => this.triggerProcessing(), 200);
        }
      });
  }

  private async processItem(item: AnalysisQueueItem): Promise<void> {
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

      const evaluatedMoves = await runTwoPassGameAnalysis({
        plies,
        targetDepth: item.targetDepth,
        quickScanDepth: Math.min(10, item.targetDepth),
        quickScanOnly: false,
        multiPv: 4,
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
        if (this.isPaused) {
          item.status = 'paused';
        } else {
          item.status = 'pending';
        }
        this.notify();
        return;
      }

      if (evaluatedMoves.length === 0) {
        item.status = 'error';
        item.errorText = 'Анализ завершился без оценённых ходов.';
        this.notify();
        return;
      }

      // Compute style profiles
      const whiteName = item.whiteName || headers['White'] || 'Белые';
      const blackName = item.blackName || headers['Black'] || 'Чёрные';
      const whiteElo = item.whiteElo ?? (headers['WhiteElo'] ? parseInt(headers['WhiteElo'], 10) : undefined);
      const blackElo = item.blackElo ?? (headers['BlackElo'] ? parseInt(headers['BlackElo'], 10) : undefined);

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

      // Save to SavedGameRecord in History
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

      const existingGames = loadSavedGames();
      const updatedGames = [record, ...existingGames.filter((g) => g.id !== record.id)].slice(0, 40);
      saveGames(updatedGames);

      // If marked for profile inclusion, automatically add contribution to matching player profile
      if (item.addToProfilePlayerName) {
        this.addGameToProfile(record, item.addToProfilePlayerName, item.addToProfileColor);
      }

      item.status = 'done';
      item.resultGameId = record.id;
      item.completedAt = Date.now();
      if (item.progress) {
        item.progress.phase = 'done';
        item.progress.completed = item.progress.total;
      }
      this.notify();

      for (const cb of this.gameFinishedListeners) {
        try {
          cb(record, item);
        } catch (cbErr) {
          console.error('Error in gameFinished listener:', cbErr);
        }
      }
    } catch (err) {
      if (signal.cancelled) {
        if (this.isPaused) item.status = 'paused';
        else item.status = 'pending';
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

    // Determine color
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

    // Find existing profile or match by name
    let existing = profiles.find((p) => p.playerName.toLowerCase() === cleanTarget);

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

    let nextProfiles: PlayerStyleProfile[];
    if (existing) {
      nextProfiles = profiles.map((p) => (p.id === existing!.id ? updatedProfile : p));
    } else {
      nextProfiles = [...profiles, updatedProfile];
    }
    saveProfiles(nextProfiles);
  }
}

export const analysisQueueService = new AnalysisQueueService();
