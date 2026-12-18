import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { Chess } from 'chess.js';

export interface NativeEngineLine {
  multipv: number;
  depth: number;
  cp: number;
  mate: number | null;
  pvUci: string[];
  pvSan: string[];
}

export interface NativeEngineStatus {
  available: boolean;
  engineName: string | null;
  binaryPathConfigured: boolean;
  threads: number;
  maxThreads: number;
  hashMb: number;
  poolSize: number;
  maxPoolSize: number;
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

function findExecutableInDir(dirPath: string): string | null {
  try {
    if (!fs.existsSync(dirPath)) return null;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    const exact = entries.find(
      (e) => e.isFile() && /^stockfish.*\.exe$/i.test(e.name)
    );
    if (exact) return path.join(dirPath, exact.name);
  } catch {
    // ignore permission/fs errors
  }
  return null;
}

function resolveNativeBinaryPath(): string | null {
  const envPath = process.env['STOCKFISH_PATH']?.trim();
  if (envPath) {
    const resolved = path.resolve(envPath);
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        return resolved;
      }
    } catch {
      return null;
    }
    return null;
  }

  if (process.platform === 'win32') {
    const preferred = 'D:\\stockfish\\stockfish-windows-x86-64-universal.exe';
    try {
      if (fs.existsSync(preferred) && fs.statSync(preferred).isFile()) {
        return preferred;
      }
    } catch {
      // ignore
    }
    const fromD = findExecutableInDir('D:\\stockfish');
    if (fromD) return fromD;

    const fromLocal = findExecutableInDir(path.resolve('stockfish'));
    if (fromLocal) return fromLocal;
  }

  return null;
}

interface PendingSearch {
  id: number;
  sessionId?: string;
  fen: string;
  depth: number;
  multiPv: number;
  maxNodes: number;
  cancelled: boolean;
  timeoutId?: ReturnType<typeof setTimeout>;
  resolve: (lines: NativeEngineLine[]) => void;
  reject: (err: Error) => void;
}

interface QueuedItem {
  id: number;
  sessionId?: string;
  cancelled: boolean;
  run: () => Promise<void>;
  cancel: () => void;
}

export class NativeStockfishCancelledError extends Error {
  constructor() {
    super('Native Stockfish evaluation cancelled');
    this.name = 'NativeStockfishCancelledError';
  }
}

/**
 * Single persistent Stockfish child process worker.
 * Stays alive across moves and games; only emits `ucinewgame` when switching game sessionId.
 */
class NativeStockfishWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  public engineName: string | null = null;
  private resolvedPath: string | null = null;
  private activeSearch: PendingSearch | null = null;
  private currentLines: Map<number, NativeEngineLine> = new Map();
  private queue: QueuedItem[] = [];
  private processingQueue = false;

  private threads: number;
  private hashMb: number;
  private currentMultiPv = 1;
  private appliedThreads: number;
  private appliedHashMb: number;
  private lastSessionId: string | null = null;
  private awaitingReadyResolve: (() => void) | null = null;

  constructor(threads: number, hashMb: number) {
    this.threads = threads;
    this.hashMb = hashMb;
    this.appliedThreads = threads;
    this.appliedHashMb = hashMb;
  }

  public getLoad(): number {
    return this.queue.length + (this.activeSearch ? 1 : 0);
  }

  public isBusy(): boolean {
    return this.activeSearch !== null || this.queue.length > 0;
  }

  private sendCommand(cmd: string): void {
    if (this.proc && !this.proc.killed && this.proc.stdin.writable) {
      this.proc.stdin.write(`${cmd}\n`);
    }
  }

  public cleanupProcess(): void {
    if (this.proc) {
      try {
        if (this.proc.stdin.writable) {
          this.proc.stdin.write('quit\n');
        }
      } catch {
        // ignore
      }
      try {
        this.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.proc = null;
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
        clearTimeout(this.activeSearch.timeoutId);
      }
      this.activeSearch.reject(new NativeStockfishCancelledError());
      this.activeSearch = null;
    }
    this.currentLines.clear();
  }

  async ensureReady(binPath: string): Promise<void> {
    if (this.ready && this.proc && this.resolvedPath === binPath) {
      return;
    }

    if (this.resolvedPath && this.resolvedPath !== binPath) {
      this.cleanupProcess();
    }

    if (this.initPromise) return this.initPromise;

    this.resolvedPath = binPath;
    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        const child = spawn(binPath, [], {
          cwd: path.dirname(binPath),
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        this.proc = child;

        let uciOk = false;
        const timeout = setTimeout(() => {
          if (!this.ready) {
            this.cleanupProcess();
            reject(new Error('Таймаут запуска локального Stockfish'));
          }
        }, 12000);

        const rl = readline.createInterface({ input: child.stdout });
        rl.on('line', (rawLine: string) => {
          const line = rawLine.trim();
          if (!line) return;

          if (line.startsWith('id name ')) {
            this.engineName = line.slice('id name '.length).trim();
          }

          if (!uciOk && line === 'uciok') {
            uciOk = true;
            this.sendCommand(`setoption name Threads value ${this.threads}`);
            this.sendCommand(`setoption name Hash value ${this.hashMb}`);
            this.sendCommand(`setoption name MultiPV value ${this.currentMultiPv}`);
            this.appliedThreads = this.threads;
            this.appliedHashMb = this.hashMb;
            this.sendCommand('isready');
            return;
          }

          if (uciOk && !this.ready && line === 'readyok') {
            this.ready = true;
            clearTimeout(timeout);
            resolve();
            return;
          }

          if (line === 'readyok' && this.awaitingReadyResolve) {
            const r = this.awaitingReadyResolve;
            this.awaitingReadyResolve = null;
            r();
            return;
          }

          this.handleEngineLine(line);
        });

        child.stderr.on('data', () => {
          // ignore non-fatal notices
        });

        child.on('error', (err) => {
          clearTimeout(timeout);
          this.cleanupProcess();
          reject(err);
        });

        child.on('exit', () => {
          clearTimeout(timeout);
          if (!this.ready) {
            this.cleanupProcess();
            reject(new Error('Локальный Stockfish завершился при запуске'));
          } else {
            this.cleanupProcess();
          }
        });

        this.sendCommand('uci');
      } catch (err) {
        this.cleanupProcess();
        reject(err instanceof Error ? err : new Error('Ошибка запуска Stockfish'));
      }
    });

    return this.initPromise;
  }

  private waitReady(timeoutMs = 5000): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (!this.proc || !this.ready) {
        resolve(false);
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.awaitingReadyResolve = null;
        this.cleanupProcess();
        resolve(false);
      }, timeoutMs);

      this.awaitingReadyResolve = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(true);
      };
      this.sendCommand('isready');
    });
  }

  private handleEngineLine(line: string): void {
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
        clearTimeout(finished.timeoutId);
      }
      const collected = Array.from(this.currentLines.values()).sort(
        (a, b) => a.multipv - b.multipv
      );
      this.activeSearch = null;
      this.currentLines.clear();
      if (finished.cancelled) {
        finished.reject(new NativeStockfishCancelledError());
      } else {
        finished.resolve(collected);
      }
    }
  }

  private async drainQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      if (item && !item.cancelled) {
        await item.run();
      }
    }
    this.processingQueue = false;
  }

  public updateConfig(threads: number, hashMb: number): void {
    this.threads = threads;
    this.hashMb = hashMb;
    if (this.ready && !this.activeSearch) {
      if (this.appliedThreads !== this.threads) {
        this.sendCommand(`setoption name Threads value ${this.threads}`);
        this.appliedThreads = this.threads;
      }
      if (this.appliedHashMb !== this.hashMb) {
        this.sendCommand(`setoption name Hash value ${this.hashMb}`);
        this.appliedHashMb = this.hashMb;
      }
    }
  }

  public cancelAll(): void {
    while (this.queue.length > 0) {
      const item = this.queue.pop();
      item?.cancel();
    }
    if (this.activeSearch) {
      this.activeSearch.cancelled = true;
      this.sendCommand('stop');
    }
  }

  public cancelRequest(requestId: number): boolean {
    let found = false;
    for (const item of this.queue) {
      if (item.id === requestId) {
        item.cancel();
        found = true;
      }
    }
    if (this.activeSearch && this.activeSearch.id === requestId) {
      this.activeSearch.cancelled = true;
      this.sendCommand('stop');
      found = true;
    }
    return found;
  }

  public cancelSession(sessionId: string): void {
    for (const item of this.queue) {
      if (item.sessionId === sessionId) {
        item.cancel();
      }
    }
    if (this.activeSearch && this.activeSearch.sessionId === sessionId) {
      this.activeSearch.cancelled = true;
      this.sendCommand('stop');
    }
  }

  public enqueueEvaluation(
    binPath: string,
    requestId: number,
    safeFen: string,
    safeDepth: number,
    safeMultiPv: number,
    safeMaxNodes: number,
    sessionId?: string
  ): Promise<NativeEngineLine[]> {
    return new Promise<NativeEngineLine[]>((resolve, reject) => {
      const item: QueuedItem = {
        id: requestId,
        sessionId,
        cancelled: false,
        cancel: () => {
          if (item.cancelled) return;
          item.cancelled = true;
          reject(new NativeStockfishCancelledError());
        },
        run: async () => {
          if (item.cancelled) return;
          try {
            await this.ensureReady(binPath);
            if (item.cancelled) {
              reject(new NativeStockfishCancelledError());
              return;
            }

            if (this.appliedThreads !== this.threads) {
              this.sendCommand(`setoption name Threads value ${this.threads}`);
              this.appliedThreads = this.threads;
            }
            if (this.appliedHashMb !== this.hashMb) {
              this.sendCommand(`setoption name Hash value ${this.hashMb}`);
              this.appliedHashMb = this.hashMb;
            }

            const effectiveSession = sessionId || '__single__';
            if (this.lastSessionId !== effectiveSession) {
              this.sendCommand('ucinewgame');
              this.lastSessionId = effectiveSession;
              const isOk = await this.waitReady(5000);
              if (!isOk) {
                await this.ensureReady(binPath);
              }
              if (item.cancelled) {
                reject(new NativeStockfishCancelledError());
                return;
              }
            }

            if (this.currentMultiPv !== safeMultiPv) {
              this.sendCommand(`setoption name MultiPV value ${safeMultiPv}`);
              this.currentMultiPv = safeMultiPv;
            }

            const searchTimeoutMs = Math.max(20000, safeDepth * 2500);

            const result = await new Promise<NativeEngineLine[]>((res, rej) => {
              this.currentLines.clear();
              const timeoutId = setTimeout(() => {
                if (this.activeSearch && this.activeSearch.id === requestId) {
                  const partial = Array.from(this.currentLines.values()).sort(
                    (a, b) => a.multipv - b.multipv
                  );
                  this.sendCommand('stop');
                  this.cleanupProcess();
                  if (partial.length > 0 && !item.cancelled) {
                    res(partial);
                  } else {
                    rej(new Error(`Таймаут оценки Stockfish на глубине ${safeDepth}`));
                  }
                }
              }, searchTimeoutMs);

              this.activeSearch = {
                id: requestId,
                sessionId,
                fen: safeFen,
                depth: safeDepth,
                multiPv: safeMultiPv,
                maxNodes: safeMaxNodes,
                cancelled: false,
                timeoutId,
                resolve: res,
                reject: rej,
              };
              this.sendCommand(`position fen ${safeFen}`);
              if (safeMaxNodes > 0) {
                this.sendCommand(`go depth ${safeDepth} nodes ${safeMaxNodes}`);
              } else {
                this.sendCommand(`go depth ${safeDepth}`);
              }
            });
            resolve(result);
          } catch (err) {
            reject(err);
          }
        },
      };

      this.queue.push(item);
      this.drainQueue();
    });
  }
}

/**
 * Multi-worker Stockfish process pool.
 * Keeps 3-4 persistent Stockfish processes (Threads=2 each, Hash=256MB) with game-level session affinity.
 */
class NativeStockfishPoolService {
  private workers: NativeStockfishWorker[] = [];
  private sessionWorkerMap = new Map<string, number>();
  private nextId = 1;

  private maxThreads = Math.max(1, os.cpus().length || 4);
  private maxPoolSize = 6;

  // Leave 1-2 CPU cores free for OS/UI, default Threads=2 per worker
  private threads: number;
  private poolSize: number;
  private hashMb: number;

  constructor() {
    const reservedCores = this.maxThreads >= 8 ? 2 : 1;
    const usableCores = Math.max(1, this.maxThreads - reservedCores);
    const defaultThreads =
      Number(process.env['STOCKFISH_THREADS']) || (usableCores >= 4 ? 2 : 1);
    this.threads = this.clampThreads(defaultThreads);

    const autoPool = Math.max(
      1,
      Math.min(4, Math.floor(usableCores / Math.max(1, this.threads)))
    );
    this.poolSize = this.clampPoolSize(
      Number(process.env['STOCKFISH_POOL_SIZE']) || autoPool
    );
    this.hashMb = this.clampHash(Number(process.env['STOCKFISH_HASH']) || 256);

    this.syncPoolSize();
  }

  private clampThreads(value: number): number {
    if (!Number.isFinite(value)) return 2;
    return Math.max(1, Math.min(this.maxThreads, Math.round(value)));
  }

  private clampPoolSize(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.max(1, Math.min(this.maxPoolSize, Math.round(value)));
  }

  private clampHash(value: number): number {
    if (!Number.isFinite(value)) return 256;
    return Math.max(16, Math.min(2048, Math.round(value)));
  }

  private syncPoolSize(): void {
    while (this.workers.length < this.poolSize) {
      this.workers.push(new NativeStockfishWorker(this.threads, this.hashMb));
    }
    while (this.workers.length > this.poolSize) {
      const removedIdx = this.workers.length - 1;
      const w = this.workers.pop();
      w?.cancelAll();
      w?.cleanupProcess();
      // Remove any stale session mappings pointing to removed worker
      for (const [sid, wIdx] of this.sessionWorkerMap.entries()) {
        if (wIdx === removedIdx) {
          this.sessionWorkerMap.delete(sid);
        }
      }
    }
  }

  private pickWorkerForSession(sessionId?: string): NativeStockfishWorker {
    this.syncPoolSize();
    if (sessionId) {
      const boundIdx = this.sessionWorkerMap.get(sessionId);
      if (boundIdx !== undefined && boundIdx < this.workers.length) {
        return this.workers[boundIdx];
      }
    }

    // Choose least loaded worker (preferring one not bound to another active session)
    const boundIndices = new Set(this.sessionWorkerMap.values());
    let bestIdx = 0;
    let bestScore = Infinity;

    for (let i = 0; i < this.workers.length; i++) {
      const load = this.workers[i].getLoad();
      const boundPenalty = boundIndices.has(i) ? 100 : 0;
      const score = load + boundPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (sessionId) {
      this.sessionWorkerMap.set(sessionId, bestIdx);
    }
    return this.workers[bestIdx];
  }

  async getStatus(): Promise<NativeEngineStatus> {
    const binPath = resolveNativeBinaryPath();
    if (!binPath) {
      return {
        available: false,
        engineName: null,
        binaryPathConfigured: false,
        threads: this.threads,
        maxThreads: this.maxThreads,
        hashMb: this.hashMb,
        poolSize: this.poolSize,
        maxPoolSize: this.maxPoolSize,
      };
    }

    try {
      this.syncPoolSize();
      await this.workers[0].ensureReady(binPath);
      return {
        available: true,
        engineName: this.workers[0].engineName || path.basename(binPath),
        binaryPathConfigured: true,
        threads: this.threads,
        maxThreads: this.maxThreads,
        hashMb: this.hashMb,
        poolSize: this.poolSize,
        maxPoolSize: this.maxPoolSize,
      };
    } catch {
      return {
        available: false,
        engineName: null,
        binaryPathConfigured: true,
        threads: this.threads,
        maxThreads: this.maxThreads,
        hashMb: this.hashMb,
        poolSize: this.poolSize,
        maxPoolSize: this.maxPoolSize,
      };
    }
  }

  async setConfig(
    threads?: number,
    hashMb?: number,
    poolSize?: number
  ): Promise<NativeEngineStatus> {
    if (typeof threads === 'number') {
      this.threads = this.clampThreads(threads);
    }
    if (typeof hashMb === 'number') {
      this.hashMb = this.clampHash(hashMb);
    }
    if (typeof poolSize === 'number') {
      this.poolSize = this.clampPoolSize(poolSize);
    }
    this.syncPoolSize();
    for (const w of this.workers) {
      w.updateConfig(this.threads, this.hashMb);
    }
    return this.getStatus();
  }

  releaseSession(sessionId: string): void {
    this.sessionWorkerMap.delete(sessionId);
  }

  cancelSession(sessionId: string): void {
    const idx = this.sessionWorkerMap.get(sessionId);
    if (idx !== undefined && this.workers[idx]) {
      this.workers[idx].cancelSession(sessionId);
    }
    this.sessionWorkerMap.delete(sessionId);
  }

  cancelAll(): void {
    for (const w of this.workers) {
      w.cancelAll();
    }
    this.sessionWorkerMap.clear();
  }

  cancelRequest(requestId: number): void {
    for (const w of this.workers) {
      if (w.cancelRequest(requestId)) break;
    }
  }

  evaluatePosition(
    fen: string,
    depth: number,
    multiPv: number,
    maxNodes = 200000,
    sessionId?: string
  ): { requestId: number; promise: Promise<NativeEngineLine[]> } {
    // Strictly validate FEN via chess.js so untrusted input cannot inject UCI lines
    const chess = new Chess(fen);
    const safeFen = chess.fen();
    const safeDepth = Math.max(1, Math.min(30, Math.round(depth)));
    const safeMultiPv = Math.max(1, Math.min(12, Math.round(multiPv)));
    const safeMaxNodes = Math.max(0, Math.min(5000000, Math.round(maxNodes)));

    if (chess.isCheckmate()) {
      const loser = chess.turn();
      const mateScore = loser === 'w' ? -1 : 1;
      return {
        requestId: 0,
        promise: Promise.resolve([
          {
            multipv: 1,
            depth: safeDepth,
            cp: mateScore > 0 ? 10000 : -10000,
            mate: mateScore,
            pvUci: [],
            pvSan: [],
          },
        ]),
      };
    }

    if (chess.isDraw() || chess.isStalemate()) {
      return {
        requestId: 0,
        promise: Promise.resolve([
          {
            multipv: 1,
            depth: safeDepth,
            cp: 0,
            mate: null,
            pvUci: [],
            pvSan: [],
          },
        ]),
      };
    }

    const binPath = resolveNativeBinaryPath();
    if (!binPath) {
      return {
        requestId: 0,
        promise: Promise.reject(new Error('Локальный Stockfish не найден')),
      };
    }

    const requestId = this.nextId++;
    const worker = this.pickWorkerForSession(sessionId);
    const promise = worker.enqueueEvaluation(
      binPath,
      requestId,
      safeFen,
      safeDepth,
      safeMultiPv,
      safeMaxNodes,
      sessionId
    );

    return { requestId, promise };
  }

  shutdown(): void {
    for (const w of this.workers) {
      w.cancelAll();
      w.cleanupProcess();
    }
    this.sessionWorkerMap.clear();
  }
}

export const nativeStockfish = new NativeStockfishPoolService();
