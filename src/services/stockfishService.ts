import { Chess } from 'chess.js';
import { EngineLine, NativeEngineStatus } from '../types/chess';

interface PendingSearch {
  fen: string;
  depth: number;
  multiPv: number;
  timeoutId?: number;
  resolve: (lines: EngineLine[]) => void;
  reject: (err: Error) => void;
}

function pvUciToSan(fen: string, pvUci: string[]): string[] {
  const chess = new Chess(fen);
  const sanList: string[] = [];
  for (const uci of pvUci) {
    if (uci.length < 4) break;
    try {
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length > 4 ? uci[4] : undefined;
      const moved = chess.move({ from, to, promotion });
      if (!moved) break;
      sanList.push(moved.san);
    } catch {
      break;
    }
  }
  return sanList;
}

export class StockfishCancelledError extends Error {
  constructor() {
    super('Оценка Stockfish отменена');
    this.name = 'StockfishCancelledError';
  }
}

interface QueuedTask {
  sessionId?: string;
  cancelled: boolean;
  run: () => Promise<void>;
  cancel: () => void;
}

/**
 * Single WASM Stockfish Worker with persistent state, 32 MB Hash,
 * sessionId-aware ucinewgame, and hard hang-protection timeouts.
 */
class WasmWorkerSlot {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private activeSearch: PendingSearch | null = null;
  private currentLines: Map<number, EngineLine> = new Map();
  private queue: QueuedTask[] = [];
  private processingQueue = false;
  private currentMultiPv = 1;
  private lastSessionId: string | null = null;
  private awaitingReadyResolve: (() => void) | null = null;

  public getLoad(): number {
    return this.queue.length + (this.activeSearch ? 1 : 0);
  }

  public terminate(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
    this.ready = false;
    this.initPromise = null;
    this.lastSessionId = null;
    this.currentMultiPv = 1;
    if (this.awaitingReadyResolve) {
      this.awaitingReadyResolve();
      this.awaitingReadyResolve = null;
    }
    if (this.activeSearch) {
      if (this.activeSearch.timeoutId) {
        window.clearTimeout(this.activeSearch.timeoutId);
      }
      this.activeSearch.reject(new StockfishCancelledError());
      this.activeSearch = null;
    }
    this.currentLines.clear();
  }

  public async ensureReady(): Promise<void> {
    if (this.ready && this.worker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
        this.worker = worker;

        let uciOk = false;
        const timeout = window.setTimeout(() => {
          if (!this.ready) {
            this.terminate();
            reject(new Error('Таймаут инициализации движка Stockfish WASM'));
          }
        }, 15000);

        worker.onmessage = (e: MessageEvent) => {
          const line = typeof e.data === 'string' ? e.data : String(e.data ?? '');
          if (!uciOk && line === 'uciok') {
            uciOk = true;
            worker.postMessage('setoption name Hash value 32');
            worker.postMessage(`setoption name MultiPV value ${this.currentMultiPv}`);
            worker.postMessage('isready');
            return;
          }
          if (uciOk && !this.ready && line === 'readyok') {
            this.ready = true;
            window.clearTimeout(timeout);
            resolve();
            return;
          }
          if (line === 'readyok' && this.awaitingReadyResolve) {
            const r = this.awaitingReadyResolve;
            this.awaitingReadyResolve = null;
            r();
            return;
          }
          this.handleWorkerLine(line);
        };

        worker.onerror = (err) => {
          window.clearTimeout(timeout);
          this.terminate();
          reject(new Error(`Ошибка Web Worker Stockfish: ${err.message}`));
        };

        worker.postMessage('uci');
      } catch (err) {
        this.terminate();
        reject(err instanceof Error ? err : new Error('Не удалось запустить Stockfish Worker'));
      }
    });

    return this.initPromise;
  }

  private waitReady(timeoutMs = 5000): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (!this.worker || !this.ready) {
        resolve(false);
        return;
      }
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.awaitingReadyResolve = null;
        this.terminate();
        resolve(false);
      }, timeoutMs);

      this.awaitingReadyResolve = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(true);
      };
      this.worker.postMessage('isready');
    });
  }

  private handleWorkerLine(line: string): void {
    if (!this.activeSearch) return;
    const fen = this.activeSearch.fen;
    const sideToMove = fen.split(' ')[1] === 'b' ? 'b' : 'w';

    if (line.startsWith('info ') && line.includes(' pv ')) {
      if (line.includes(' upperbound ') || line.includes(' lowerbound ')) return;

      const depthMatch = line.match(/\bdepth (\d+)/);
      const multipvMatch = line.match(/\bmultipv (\d+)/);
      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      const pvMatch = line.match(/\bpv (.+)$/);
      if (!pvMatch) return;

      const depth = depthMatch ? parseInt(depthMatch[1], 10) : 1;
      const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;
      const pvUci = pvMatch[1].trim().split(/\s+/).slice(0, 8);

      let cp = 0;
      let mate: number | null = null;
      if (mateMatch) {
        const rawMate = parseInt(mateMatch[1], 10);
        mate = sideToMove === 'b' ? -rawMate : rawMate;
        cp = mate > 0 ? 10000 - Math.abs(mate) * 10 : -10000 + Math.abs(mate) * 10;
      } else if (cpMatch) {
        const rawCp = parseInt(cpMatch[1], 10);
        cp = sideToMove === 'b' ? -rawCp : rawCp;
      }

      const pvSan = pvUciToSan(fen, pvUci);

      this.currentLines.set(multipv, {
        multipv,
        depth,
        cp,
        mate,
        pvUci,
        pvSan,
      });
    } else if (line.startsWith('bestmove')) {
      const finished = this.activeSearch;
      if (finished.timeoutId) {
        window.clearTimeout(finished.timeoutId);
      }
      const collected = Array.from(this.currentLines.values()).sort(
        (a, b) => a.multipv - b.multipv
      );
      this.activeSearch = null;
      this.currentLines.clear();
      finished.resolve(collected);
    }
  }

  private async drainQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    while (this.queue.length > 0) {
      const task = this.queue.shift();
      if (task && !task.cancelled) {
        await task.run();
      }
    }
    this.processingQueue = false;
  }

  public cancelAll(): void {
    while (this.queue.length > 0) {
      const dropped = this.queue.pop();
      dropped?.cancel();
    }
    if (this.worker && this.activeSearch) {
      if (this.activeSearch.timeoutId) {
        window.clearTimeout(this.activeSearch.timeoutId);
      }
      const aborted = this.activeSearch;
      this.activeSearch = null;
      this.currentLines.clear();
      try {
        this.worker.postMessage('stop');
      } catch {
        // ignore
      }
      aborted.reject(new StockfishCancelledError());
    }
  }

  public evaluate(
    fen: string,
    depth: number,
    multiPv: number,
    maxNodes = 0,
    sessionId?: string
  ): Promise<EngineLine[]> {
    return new Promise<EngineLine[]>((resolve, reject) => {
      const task: QueuedTask = {
        sessionId,
        cancelled: false,
        cancel: () => {
          if (task.cancelled) return;
          task.cancelled = true;
          reject(new StockfishCancelledError());
        },
        run: async () => {
          if (task.cancelled) return;
          try {
            await this.ensureReady();
            if (task.cancelled || !this.worker) {
              reject(new StockfishCancelledError());
              return;
            }

            const effectiveSession = sessionId || '__single__';
            if (this.lastSessionId !== effectiveSession) {
              this.worker.postMessage('ucinewgame');
              this.lastSessionId = effectiveSession;
              const ok = await this.waitReady(5000);
              if (!ok) {
                await this.ensureReady();
              }
              if (task.cancelled || !this.worker) {
                reject(new StockfishCancelledError());
                return;
              }
            }

            if (this.currentMultiPv !== multiPv) {
              this.worker.postMessage(`setoption name MultiPV value ${multiPv}`);
              this.currentMultiPv = multiPv;
            }

            const timeoutMs = Math.max(25000, depth * 3000);

            const lines = await new Promise<EngineLine[]>((res, rej) => {
              this.currentLines.clear();
              const timeoutId = window.setTimeout(() => {
                if (this.activeSearch && this.activeSearch.resolve === res) {
                  const partial = Array.from(this.currentLines.values()).sort(
                    (a, b) => a.multipv - b.multipv
                  );
                  this.terminate();
                  if (partial.length > 0 && !task.cancelled) {
                    res(partial);
                  } else {
                    rej(new Error(`Таймаут Stockfish WASM на глубине ${depth}`));
                  }
                }
              }, timeoutMs);

              this.activeSearch = {
                fen,
                depth,
                multiPv,
                timeoutId,
                resolve: res,
                reject: rej,
              };

              this.worker!.postMessage(`position fen ${fen}`);
              if (maxNodes > 0) {
                this.worker!.postMessage(`go depth ${depth} nodes ${maxNodes}`);
              } else {
                this.worker!.postMessage(`go depth ${depth}`);
              }
            });

            resolve(lines);
          } catch (err) {
            reject(err);
          }
        },
      };

      this.queue.push(task);
      this.drainQueue();
    });
  }
}

class StockfishEngineService {
  private wasmPool: WasmWorkerSlot[] = [];
  private wasmPoolSize: number;
  private sessionSlotMap = new Map<string, number>();

  private nativeStatus: NativeEngineStatus | null = null;
  private nativeCheckPromise: Promise<NativeEngineStatus> | null = null;
  private activeAbortControllers = new Set<AbortController>();

  constructor() {
    const cores =
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 4;
    this.wasmPoolSize = Math.max(1, Math.min(2, cores >= 4 ? 2 : 1));
    this.syncWasmPool();
  }

  private syncWasmPool(): void {
    while (this.wasmPool.length < this.wasmPoolSize) {
      this.wasmPool.push(new WasmWorkerSlot());
    }
    while (this.wasmPool.length > this.wasmPoolSize) {
      const removedIdx = this.wasmPool.length - 1;
      const w = this.wasmPool.pop();
      w?.cancelAll();
      w?.terminate();
      for (const [sid, idx] of this.sessionSlotMap.entries()) {
        if (idx === removedIdx) {
          this.sessionSlotMap.delete(sid);
        }
      }
    }
  }

  public setWasmPoolSize(size: number): void {
    this.wasmPoolSize = Math.max(1, Math.min(4, Math.round(size || 1)));
    this.syncWasmPool();
  }

  private pickWasmSlot(sessionId?: string): WasmWorkerSlot {
    this.syncWasmPool();
    if (sessionId) {
      const existingIdx = this.sessionSlotMap.get(sessionId);
      if (existingIdx !== undefined && existingIdx < this.wasmPool.length) {
        return this.wasmPool[existingIdx];
      }
    }
    let bestIdx = 0;
    let bestLoad = Infinity;
    for (let i = 0; i < this.wasmPool.length; i++) {
      const load = this.wasmPool[i].getLoad();
      if (load < bestLoad) {
        bestLoad = load;
        bestIdx = i;
      }
    }
    if (sessionId) {
      this.sessionSlotMap.set(sessionId, bestIdx);
    }
    return this.wasmPool[bestIdx];
  }

  async getNativeStatus(): Promise<NativeEngineStatus> {
    if (this.nativeStatus) return this.nativeStatus;
    return this.refreshNativeStatus();
  }

  async refreshNativeStatus(): Promise<NativeEngineStatus> {
    if (this.nativeCheckPromise) return this.nativeCheckPromise;

    this.nativeCheckPromise = (async () => {
      try {
        const res = await fetch('/api/engine/status');
        if (!res.ok) throw new Error('Status error');
        const data = (await res.json()) as NativeEngineStatus;
        this.nativeStatus = data;
        return data;
      } catch {
        const fallback: NativeEngineStatus = {
          available: false,
          engineName: null,
          binaryPathConfigured: false,
          threads: 1,
          maxThreads: 1,
          hashMb: 256,
          poolSize: 1,
          maxPoolSize: 6,
        };
        this.nativeStatus = fallback;
        return fallback;
      } finally {
        this.nativeCheckPromise = null;
      }
    })();

    return this.nativeCheckPromise;
  }

  async configureNativeEngine(
    threads?: number,
    hashMb?: number,
    poolSize?: number
  ): Promise<NativeEngineStatus> {
    if (typeof poolSize === 'number') {
      this.setWasmPoolSize(poolSize);
    }
    try {
      const res = await fetch('/api/engine/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threads, hashMb, poolSize }),
      });
      if (!res.ok) throw new Error('Config failed');
      const data = (await res.json()) as NativeEngineStatus;
      this.nativeStatus = data;
      return data;
    } catch {
      return this.getNativeStatus();
    }
  }

  async ensureReady(): Promise<void> {
    const status = await this.getNativeStatus();
    if (status.available) return;
    this.syncWasmPool();
    await this.wasmPool[0].ensureReady();
  }

  cancelPending() {
    for (const controller of this.activeAbortControllers) {
      controller.abort();
    }
    this.activeAbortControllers.clear();
    fetch('/api/engine/cancel', { method: 'POST' }).catch(() => {});

    for (const w of this.wasmPool) {
      w.cancelAll();
    }
  }

  private async evaluateWithNative(
    fen: string,
    depth: number,
    multiPv: number,
    maxNodes?: number,
    sessionId?: string
  ): Promise<EngineLine[]> {
    const controller = new AbortController();
    this.activeAbortControllers.add(controller);
    const timeoutMs = Math.max(25000, depth * 3000);
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const res = await fetch('/api/engine/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen, depth, multiPv, maxNodes, sessionId }),
        signal: controller.signal,
      });

      if (res.status === 499) {
        throw new StockfishCancelledError();
      }
      if (res.status === 503) {
        if (this.nativeStatus) {
          this.nativeStatus = { ...this.nativeStatus, available: false };
        }
        return this.pickWasmSlot(sessionId).evaluate(fen, depth, multiPv, maxNodes ?? 0, sessionId);
      }
      if (!res.ok) {
        throw new Error(`Ошибка локального движка (${res.status})`);
      }
      const data = (await res.json()) as { lines?: EngineLine[] };
      return data.lines ?? [];
    } catch (err) {
      if (err instanceof StockfishCancelledError) throw err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          throw new Error(`Таймаут ответа движка на глубине ${depth}`);
        }
        throw new StockfishCancelledError();
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
      this.activeAbortControllers.delete(controller);
    }
  }

  async evaluatePosition(
    fen: string,
    depth: number,
    multiPv = 3,
    options?: { maxNodes?: number; sessionId?: string }
  ): Promise<EngineLine[]> {
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      const loser = chess.turn();
      const mateScore = loser === 'w' ? -1 : 1;
      return [
        {
          multipv: 1,
          depth,
          cp: mateScore > 0 ? 10000 : -10000,
          mate: mateScore,
          pvUci: [],
          pvSan: [],
        },
      ];
    }
    if (chess.isDraw() || chess.isStalemate()) {
      return [
        {
          multipv: 1,
          depth,
          cp: 0,
          mate: null,
          pvUci: [],
          pvSan: [],
        },
      ];
    }

    const status = await this.getNativeStatus();
    if (status.available) {
      return this.evaluateWithNative(
        fen,
        depth,
        multiPv,
        options?.maxNodes,
        options?.sessionId
      );
    }
    return this.pickWasmSlot(options?.sessionId).evaluate(
      fen,
      depth,
      multiPv,
      options?.maxNodes ?? 0,
      options?.sessionId
    );
  }
}

export const stockfishService = new StockfishEngineService();
