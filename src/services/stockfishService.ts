import { Chess } from 'chess.js';
import { EngineLine, NativeEngineStatus } from '../types/chess';

interface PendingSearch {
  fen: string;
  depth: number;
  multiPv: number;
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
  run: () => Promise<void>;
  cancel: () => void;
}

class StockfishEngineService {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private activeSearch: PendingSearch | null = null;
  private currentLines: Map<number, EngineLine> = new Map();
  private queue: QueuedTask[] = [];
  private processingQueue = false;
  private currentMultiPv = 4;

  private nativeStatus: NativeEngineStatus | null = null;
  private nativeCheckPromise: Promise<NativeEngineStatus> | null = null;
  private activeAbortController: AbortController | null = null;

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
        };
        this.nativeStatus = fallback;
        return fallback;
      } finally {
        this.nativeCheckPromise = null;
      }
    })();

    return this.nativeCheckPromise;
  }

  async configureNativeEngine(threads?: number, hashMb?: number): Promise<NativeEngineStatus> {
    try {
      const res = await fetch('/api/engine/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threads, hashMb }),
      });
      if (!res.ok) throw new Error('Config failed');
      const data = (await res.json()) as NativeEngineStatus;
      this.nativeStatus = data;
      return data;
    } catch {
      return this.getNativeStatus();
    }
  }

  private async ensureWasmReady(): Promise<void> {
    if (this.ready && this.worker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
        this.worker = worker;

        let uciOk = false;
        const timeout = window.setTimeout(() => {
          if (!this.ready) {
            reject(new Error('Таймаут инициализации движка Stockfish WASM'));
          }
        }, 15000);

        worker.onmessage = (e: MessageEvent) => {
          const line = typeof e.data === 'string' ? e.data : String(e.data ?? '');
          if (!uciOk && line === 'uciok') {
            uciOk = true;
            worker.postMessage('setoption name MultiPV value 4');
            worker.postMessage('isready');
            return;
          }
          if (uciOk && !this.ready && line === 'readyok') {
            this.ready = true;
            window.clearTimeout(timeout);
            resolve();
            return;
          }
          this.handleWorkerLine(line);
        };

        worker.onerror = (err) => {
          window.clearTimeout(timeout);
          this.ready = false;
          this.initPromise = null;
          reject(new Error(`Ошибка Web Worker Stockfish: ${err.message}`));
        };

        worker.postMessage('uci');
      } catch (err) {
        this.initPromise = null;
        reject(err instanceof Error ? err : new Error('Не удалось запустить Stockfish Worker'));
      }
    });

    return this.initPromise;
  }

  async ensureReady(): Promise<void> {
    const status = await this.getNativeStatus();
    if (status.available) return;
    return this.ensureWasmReady();
  }

  private handleWorkerLine(line: string) {
    if (!this.activeSearch) return;
    const fen = this.activeSearch.fen;
    const sideToMove = fen.split(' ')[1] === 'b' ? 'b' : 'w';

    if (line.startsWith('info ') && line.includes(' pv ')) {
      const depthMatch = line.match(/\bdepth (\d+)/);
      const multipvMatch = line.match(/\bmultipv (\d+)/);
      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      const pvMatch = line.match(/\bpv (.+)$/);

      if (!pvMatch) return;
      if (line.includes(' upperbound ') || line.includes(' lowerbound ')) return;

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
      const collected = Array.from(this.currentLines.values()).sort((a, b) => a.multipv - b.multipv);
      this.activeSearch = null;
      this.currentLines.clear();
      finished.resolve(collected);
    }
  }

  private async runTask<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let cancelled = false;
      this.queue.push({
        cancel: () => {
          cancelled = true;
          reject(new StockfishCancelledError());
        },
        run: async () => {
          if (cancelled) return;
          try {
            const result = await fn();
            resolve(result);
          } catch (err) {
            reject(err);
          }
        },
      });
      this.drainQueue();
    });
  }

  private async drainQueue() {
    if (this.processingQueue) return;
    this.processingQueue = true;
    while (this.queue.length > 0) {
      const task = this.queue.shift();
      if (task) {
        await task.run();
      }
    }
    this.processingQueue = false;
  }

  cancelPending() {
    while (this.queue.length > 0) {
      const dropped = this.queue.pop();
      dropped?.cancel();
    }
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
      fetch('/api/engine/cancel', { method: 'POST' }).catch(() => {});
    }
    if (this.worker && this.activeSearch) {
      this.worker.postMessage('stop');
    }
  }

  private async evaluateWithNative(
    fen: string,
    depth: number,
    multiPv: number
  ): Promise<EngineLine[]> {
    const controller = new AbortController();
    this.activeAbortController = controller;
    try {
      const res = await fetch('/api/engine/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen, depth, multiPv }),
        signal: controller.signal,
      });

      if (res.status === 499) {
        throw new StockfishCancelledError();
      }
      if (res.status === 503) {
        // Native engine dropped; mark unavailable and fall back to WASM
        if (this.nativeStatus) {
          this.nativeStatus = { ...this.nativeStatus, available: false };
        }
        return this.evaluateWithWasm(fen, depth, multiPv);
      }
      if (!res.ok) {
        throw new Error(`Ошибка локального движка (${res.status})`);
      }
      const data = (await res.json()) as { lines?: EngineLine[] };
      return data.lines ?? [];
    } catch (err) {
      if (err instanceof StockfishCancelledError) throw err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new StockfishCancelledError();
      }
      throw err;
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  private async evaluateWithWasm(
    fen: string,
    depth: number,
    multiPv: number
  ): Promise<EngineLine[]> {
    await this.ensureWasmReady();
    if (!this.worker) throw new Error('Stockfish worker не инициализирован');

    return new Promise<EngineLine[]>((resolve, reject) => {
      if (this.currentMultiPv !== multiPv) {
        this.worker!.postMessage(`setoption name MultiPV value ${multiPv}`);
        this.currentMultiPv = multiPv;
      }
      this.currentLines.clear();
      this.activeSearch = {
        fen,
        depth,
        multiPv,
        resolve,
        reject,
      };
      this.worker!.postMessage(`position fen ${fen}`);
      this.worker!.postMessage(`go depth ${depth}`);
    });
  }

  async evaluatePosition(fen: string, depth: number, multiPv = 4): Promise<EngineLine[]> {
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

    return this.runTask(async () => {
      const status = await this.getNativeStatus();
      if (status.available) {
        return this.evaluateWithNative(fen, depth, multiPv);
      }
      return this.evaluateWithWasm(fen, depth, multiPv);
    });
  }
}

export const stockfishService = new StockfishEngineService();
