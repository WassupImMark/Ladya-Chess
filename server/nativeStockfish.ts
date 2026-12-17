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
  fen: string;
  depth: number;
  multiPv: number;
  cancelled: boolean;
  resolve: (lines: NativeEngineLine[]) => void;
  reject: (err: Error) => void;
}

interface QueuedItem {
  id: number;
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

class NativeStockfishService {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private engineName: string | null = null;
  private resolvedPath: string | null = null;
  private activeSearch: PendingSearch | null = null;
  private currentLines: Map<number, NativeEngineLine> = new Map();
  private queue: QueuedItem[] = [];
  private processingQueue = false;
  private nextId = 1;

  private maxThreads = Math.max(1, os.cpus().length || 4);
  private threads = this.clampThreads(
    Number(process.env['STOCKFISH_THREADS']) || Math.max(1, this.maxThreads - 1)
  );
  private hashMb = this.clampHash(Number(process.env['STOCKFISH_HASH']) || 256);
  private currentMultiPv = 4;
  private appliedThreads = this.threads;
  private appliedHashMb = this.hashMb;

  private clampThreads(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.max(1, Math.min(this.maxThreads, Math.round(value)));
  }

  private clampHash(value: number): number {
    if (!Number.isFinite(value)) return 256;
    return Math.max(16, Math.min(2048, Math.round(value)));
  }

  private sendCommand(cmd: string): void {
    if (this.proc && !this.proc.killed && this.proc.stdin.writable) {
      this.proc.stdin.write(`${cmd}\n`);
    }
  }

  private cleanupProcess(): void {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.ready = false;
    this.initPromise = null;
    if (this.activeSearch) {
      this.activeSearch.reject(new Error('Процесс Stockfish остановлен'));
      this.activeSearch = null;
    }
    this.currentLines.clear();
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
      };
    }

    try {
      await this.ensureReady();
      return {
        available: true,
        engineName: this.engineName || path.basename(binPath),
        binaryPathConfigured: true,
        threads: this.threads,
        maxThreads: this.maxThreads,
        hashMb: this.hashMb,
      };
    } catch {
      return {
        available: false,
        engineName: null,
        binaryPathConfigured: true,
        threads: this.threads,
        maxThreads: this.maxThreads,
        hashMb: this.hashMb,
      };
    }
  }

  async ensureReady(): Promise<void> {
    const binPath = resolveNativeBinaryPath();
    if (!binPath) {
      throw new Error('Локальный Stockfish не найден');
    }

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

          this.handleEngineLine(line);
        });

        child.stderr.on('data', () => {
          // Stockfish occasionally writes non-fatal notices; ignore unless process exits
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

  async setConfig(threads?: number, hashMb?: number): Promise<NativeEngineStatus> {
    if (typeof threads === 'number') {
      this.threads = this.clampThreads(threads);
    }
    if (typeof hashMb === 'number') {
      this.hashMb = this.clampHash(hashMb);
    }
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
    return this.getStatus();
  }

  cancelAll(): void {
    while (this.queue.length > 0) {
      const item = this.queue.pop();
      item?.cancel();
    }
    if (this.activeSearch) {
      this.activeSearch.cancelled = true;
      this.sendCommand('stop');
    }
  }

  cancelRequest(requestId: number): void {
    for (const item of this.queue) {
      if (item.id === requestId) {
        item.cancel();
      }
    }
    if (this.activeSearch && this.activeSearch.id === requestId) {
      this.activeSearch.cancelled = true;
      this.sendCommand('stop');
    }
  }

  evaluatePosition(
    fen: string,
    depth: number,
    multiPv: number
  ): { requestId: number; promise: Promise<NativeEngineLine[]> } {
    // Strictly validate FEN via chess.js so untrusted input cannot inject UCI lines
    const chess = new Chess(fen);
    const safeFen = chess.fen();
    const safeDepth = Math.max(1, Math.min(30, Math.round(depth)));
    const safeMultiPv = Math.max(1, Math.min(12, Math.round(multiPv)));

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

    const requestId = this.nextId++;
    const promise = new Promise<NativeEngineLine[]>((resolve, reject) => {
      const item: QueuedItem = {
        id: requestId,
        cancelled: false,
        cancel: () => {
          if (item.cancelled) return;
          item.cancelled = true;
          reject(new NativeStockfishCancelledError());
        },
        run: async () => {
          if (item.cancelled) return;
          try {
            await this.ensureReady();
            if (item.cancelled) {
              reject(new NativeStockfishCancelledError());
              return;
            }
            const result = await new Promise<NativeEngineLine[]>((res, rej) => {
              if (this.appliedThreads !== this.threads) {
                this.sendCommand(`setoption name Threads value ${this.threads}`);
                this.appliedThreads = this.threads;
              }
              if (this.appliedHashMb !== this.hashMb) {
                this.sendCommand(`setoption name Hash value ${this.hashMb}`);
                this.appliedHashMb = this.hashMb;
              }
              if (this.currentMultiPv !== safeMultiPv) {
                this.sendCommand(`setoption name MultiPV value ${safeMultiPv}`);
                this.currentMultiPv = safeMultiPv;
              }
              this.currentLines.clear();
              this.activeSearch = {
                id: requestId,
                fen: safeFen,
                depth: safeDepth,
                multiPv: safeMultiPv,
                cancelled: false,
                resolve: res,
                reject: rej,
              };
              this.sendCommand(`position fen ${safeFen}`);
              this.sendCommand(`go depth ${safeDepth}`);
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

    return { requestId, promise };
  }

  shutdown(): void {
    this.cancelAll();
    this.cleanupProcess();
  }
}

export const nativeStockfish = new NativeStockfishService();
