import { Chess } from 'chess.js';
import {
  DatabaseQueryConfig,
  ExplorerGameRef,
  ExplorerMoveStat,
  ExplorerResponse,
  ImportedPlayerGame,
} from '../types/chess';
import { loadLocalDbGames } from './storage';

const LICHESS_BRACKETS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500];

const responseCache = new Map<string, unknown>();

export function clearExplorerCache(): void {
  responseCache.clear();
}

class RateLimitedQueue {
  private lastRun = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly minIntervalMs = 400;

  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const task = this.chain.then(async () => {
      const now = Date.now();
      const wait = Math.max(0, this.minIntervalMs - (now - this.lastRun));
      if (wait > 0) {
        await new Promise((r) => setTimeout(r, wait));
      }
      this.lastRun = Date.now();
      return fn();
    });
    this.chain = task.catch(() => {});
    return task;
  }
}

const apiQueue = new RateLimitedQueue();

async function fetchWithBackoff(
  url: string,
  headers?: Record<string, string>,
  retries = 2,
  withCredentials = false
): Promise<Response> {
  return apiQueue.enqueue(async () => {
    let attempt = 0;
    while (true) {
      const res = await fetch(url, {
        headers,
        credentials: withCredentials ? 'include' : 'omit',
      });
      if (res.status === 429 && attempt < retries) {
        attempt++;
        await new Promise((r) => setTimeout(r, 1100 * attempt));
        continue;
      }
      return res;
    }
  });
}

export function mapEloRangeToBrackets(minElo: number, maxElo: number): number[] {
  const min = Math.min(minElo, maxElo);
  const max = Math.max(minElo, maxElo);
  const matched = LICHESS_BRACKETS.filter((b, idx) => {
    const next = LICHESS_BRACKETS[idx + 1] ?? 3200;
    return next > min && b <= max;
  });
  return matched.length > 0 ? matched : [1600, 1800, 2000];
}

function normalizeFenPositionKey(fen: string): string {
  const parts = fen.split(' ');
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

export function parseMultiPgnToLocalGames(pgnText: string): ImportedPlayerGame[] {
  // Split PGN text into blocks starting with [Event or move 1.
  const rawChunks = pgnText
    .replace(/\r\n/g, '\n')
    .split(/\n(?=\[Event\s)/g)
    .map((c) => c.trim())
    .filter(Boolean);

  const games: ImportedPlayerGame[] = [];
  for (let idx = 0; idx < rawChunks.length; idx++) {
    const chunk = rawChunks[idx];
    try {
      const chess = new Chess();
      chess.loadPgn(chunk);
      if (chess.history().length === 0) continue;
      const headers = chess.getHeaders();
      const white = headers['White'] || 'Белые';
      const black = headers['Black'] || 'Чёрные';
      const whiteElo = headers['WhiteElo'] ? parseInt(headers['WhiteElo'], 10) : undefined;
      const blackElo = headers['BlackElo'] ? parseInt(headers['BlackElo'], 10) : undefined;
      const result = headers['Result'] || '*';

      games.push({
        id: `local-pgn-${Date.now()}-${idx}`,
        platform: 'chesscom',
        white,
        black,
        whiteElo: Number.isFinite(whiteElo) ? whiteElo : undefined,
        blackElo: Number.isFinite(blackElo) ? blackElo : undefined,
        result,
        speed: 'classical',
        date: headers['Date'],
        opening: headers['Opening'] || headers['ECO'],
        pgn: chunk,
      });
    } catch {
      // skip invalid chunk
    }
  }
  return games;
}

export function queryLocalDatabaseExplorer(
  fen: string,
  config: DatabaseQueryConfig,
  gamesInput?: ImportedPlayerGame[]
): ExplorerResponse {
  const games = gamesInput ?? loadLocalDbGames();
  const targetKey = normalizeFenPositionKey(fen);
  const minElo = Math.min(config.minElo, config.maxElo);
  const maxElo = Math.max(config.minElo, config.maxElo);

  const moveMap = new Map<
    string,
    {
      uci: string;
      san: string;
      white: number;
      draws: number;
      black: number;
      ratingSum: number;
      ratingCount: number;
    }
  >();

  let totalWhite = 0;
  let totalDraws = 0;
  let totalBlack = 0;
  const matchedGames: ExplorerGameRef[] = [];

  for (const g of games) {
    // Filter by speed if present
    if (g.speed && config.speeds.length > 0 && !config.speeds.includes(g.speed as never)) {
      continue;
    }
    // Filter by Elo if available
    const avgElo =
      g.whiteElo && g.blackElo
        ? (g.whiteElo + g.blackElo) / 2
        : g.whiteElo || g.blackElo || null;
    if (avgElo !== null && (avgElo < minElo || avgElo > maxElo)) {
      continue;
    }

    try {
      const chess = new Chess();
      chess.loadPgn(g.pgn);
      const history = chess.history({ verbose: true });
      const replay = new Chess();
      const startFenHeader = chess.getHeaders()['FEN'];
      if (startFenHeader) replay.load(startFenHeader);

      for (const h of history) {
        const key = normalizeFenPositionKey(replay.fen());
        if (key === targetKey) {
          const uci = `${h.from}${h.to}${h.promotion ?? ''}`;
          const prev = moveMap.get(uci) || {
            uci,
            san: h.san,
            white: 0,
            draws: 0,
            black: 0,
            ratingSum: 0,
            ratingCount: 0,
          };

          if (g.result === '1-0') {
            prev.white++;
            totalWhite++;
          } else if (g.result === '0-1') {
            prev.black++;
            totalBlack++;
          } else {
            prev.draws++;
            totalDraws++;
          }

          if (avgElo !== null) {
            prev.ratingSum += avgElo;
            prev.ratingCount++;
          }
          moveMap.set(uci, prev);

          if (matchedGames.length < 8) {
            matchedGames.push({
              id: g.id,
              winner: g.result === '1-0' ? 'white' : g.result === '0-1' ? 'black' : null,
              white: { name: g.white, rating: g.whiteElo || 0 },
              black: { name: g.black, rating: g.blackElo || 0 },
              speed: g.speed,
            });
          }
          break;
        }
        replay.move(h.san);
      }
    } catch {
      // skip unparseable game
    }
  }

  const moves: ExplorerMoveStat[] = Array.from(moveMap.values())
    .map((m) => ({
      uci: m.uci,
      san: m.san,
      white: m.white,
      draws: m.draws,
      black: m.black,
      total: m.white + m.draws + m.black,
      averageRating: m.ratingCount > 0 ? Math.round(m.ratingSum / m.ratingCount) : undefined,
    }))
    .filter((m) => m.total >= Math.max(1, config.minGamesThreshold))
    .sort((a, b) => b.total - a.total)
    .slice(0, config.maxMoves);

  return {
    white: totalWhite,
    draws: totalDraws,
    black: totalBlack,
    totalGames: totalWhite + totalDraws + totalBlack,
    opening: {
      eco: 'LOCAL',
      name: `Локальная коллекция (${games.length} партий)`,
    },
    moves,
    topGames: matchedGames,
    recentGames: matchedGames,
  };
}

export async function queryOpeningExplorer(
  fen: string,
  config: DatabaseQueryConfig,
  localGames?: ImportedPlayerGame[]
): Promise<ExplorerResponse> {
  if (config.source === 'local') {
    return queryLocalDatabaseExplorer(fen, config, localGames);
  }

  const brackets = mapEloRangeToBrackets(config.minElo, config.maxElo);
  const speedsParam = config.speeds.join(',');
  const ratingsParam = brackets.join(',');

  const params = new URLSearchParams({
    fen,
    variant: 'standard',
    moves: String(Math.max(1, Math.min(25, config.maxMoves))),
    recentGames: '6',
    topGames: '6',
  });

  let dbType: 'masters' | 'lichess' | 'player' = 'masters';
  if (config.source === 'masters') {
    dbType = 'masters';
    if (config.sinceYear > 1900) params.set('since', String(config.sinceYear));
    if (config.untilYear < 2026) params.set('until', String(config.untilYear));
  } else if (config.source === 'player') {
    dbType = 'player';
    params.set('player', config.playerUsername.trim() || 'hikaru');
    params.set('color', config.playerColor);
    if (speedsParam) params.set('speeds', speedsParam);
  } else {
    dbType = 'lichess';
    if (speedsParam) params.set('speeds', speedsParam);
    if (ratingsParam) params.set('ratings', ratingsParam);
  }

  const url = `/api/lichess/explorer/${dbType}?${params.toString()}`;
  const cacheKey = `${url}|min=${config.minGamesThreshold}`;
  if (responseCache.has(cacheKey)) {
    return responseCache.get(cacheKey) as ExplorerResponse;
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  const res = await fetchWithBackoff(url, headers, 2, true);
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('LICHESS_401');
    }
    if (res.status === 429) {
      throw new Error('Превышен лимит запросов к базе Lichess (429). Подождите пару секунд и повторите.');
    }
    throw new Error(`Ошибка ответа базы Lichess (${res.status})`);
  }

  const raw = await res.json();
  const white = Number(raw.white || 0);
  const draws = Number(raw.draws || 0);
  const black = Number(raw.black || 0);
  const totalGames = white + draws + black;

  const moves: ExplorerMoveStat[] = (Array.isArray(raw.moves) ? raw.moves : [])
    .map((m: Record<string, unknown>) => {
      const mw = Number(m.white || 0);
      const md = Number(m.draws || 0);
      const mb = Number(m.black || 0);
      return {
        uci: String(m.uci || ''),
        san: String(m.san || ''),
        white: mw,
        draws: md,
        black: mb,
        total: mw + md + mb,
        averageRating: typeof m.averageRating === 'number' ? m.averageRating : undefined,
      };
    })
    .filter((m: ExplorerMoveStat) => m.total >= Math.max(1, config.minGamesThreshold));

  const normalizeGame = (g: Record<string, unknown>): ExplorerGameRef => ({
    id: String(g.id || ''),
    winner: g.winner === 'white' || g.winner === 'black' ? g.winner : null,
    white: (g.white as { name: string; rating: number }) || { name: 'Белые', rating: 0 },
    black: (g.black as { name: string; rating: number }) || { name: 'Чёрные', rating: 0 },
    year: typeof g.year === 'number' ? g.year : undefined,
    month: typeof g.month === 'string' ? g.month : undefined,
    speed: typeof g.speed === 'string' ? g.speed : undefined,
  });

  const result: ExplorerResponse = {
    white,
    draws,
    black,
    totalGames,
    opening: raw.opening
      ? { eco: String(raw.opening.eco || ''), name: String(raw.opening.name || '') }
      : undefined,
    moves,
    topGames: Array.isArray(raw.topGames) ? raw.topGames.map(normalizeGame) : [],
    recentGames: Array.isArray(raw.recentGames) ? raw.recentGames.map(normalizeGame) : [],
  };

  responseCache.set(cacheKey, result);
  return result;
}

export async function fetchExplorerGamePgn(gameId: string, isMaster: boolean): Promise<string> {
  const url = isMaster
    ? `https://explorer.lichess.ovh/masters/pgn/${gameId}`
    : `https://lichess.org/game/export/${gameId}?clocks=false&evals=false`;

  const cacheKey = `pgn:${url}`;
  if (responseCache.has(cacheKey)) {
    return responseCache.get(cacheKey) as string;
  }

  const res = await fetchWithBackoff(url);
  if (!res.ok) {
    throw new Error(`Не удалось загрузить PGN партии ${gameId} (${res.status})`);
  }
  const text = await res.text();
  responseCache.set(cacheKey, text);
  return text;
}

export async function fetchLichessUserGames(
  username: string,
  maxGames = 12
): Promise<ImportedPlayerGame[]> {
  const clean = username.trim();
  if (!clean) throw new Error('Введите ник игрока Lichess');

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(clean)}?max=${maxGames}&pgnInJson=true&opening=true`;
  const res = await fetchWithBackoff(url, { Accept: 'application/x-ndjson' });
  if (res.status === 404) {
    throw new Error(`Игрок «${clean}» не найден на Lichess`);
  }
  if (!res.ok) {
    throw new Error(`Ошибка загрузки партий Lichess (${res.status})`);
  }

  const ndjson = await res.text();
  const lines = ndjson
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const games: ImportedPlayerGame[] = [];
  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (!obj.pgn) continue;
      const whiteUser = obj.players?.white?.user?.name || 'Белые';
      const blackUser = obj.players?.black?.user?.name || 'Чёрные';
      const result =
        obj.winner === 'white' ? '1-0' : obj.winner === 'black' ? '0-1' : '1/2-1/2';

      games.push({
        id: `lichess-${obj.id}`,
        platform: 'lichess',
        white: whiteUser,
        black: blackUser,
        whiteElo: obj.players?.white?.rating,
        blackElo: obj.players?.black?.rating,
        result,
        speed: obj.speed,
        date: obj.createdAt ? new Date(obj.createdAt).toISOString().slice(0, 10) : undefined,
        opening: obj.opening?.name,
        pgn: obj.pgn,
      });
    } catch {
      // skip malformed line
    }
  }
  return games;
}

export async function fetchChessComUserGames(
  username: string,
  maxGames = 12
): Promise<ImportedPlayerGame[]> {
  const clean = username.trim().toLowerCase();
  if (!clean) throw new Error('Введите ник игрока Chess.com');

  const archivesUrl = `https://api.chess.com/pub/player/${encodeURIComponent(clean)}/games/archives`;
  const archivesRes = await fetchWithBackoff(archivesUrl, { Accept: 'application/json' });
  if (archivesRes.status === 404) {
    throw new Error(`Игрок «${username}» не найден на Chess.com`);
  }
  if (!archivesRes.ok) {
    throw new Error(`Ошибка архива Chess.com (${archivesRes.status})`);
  }

  const archivesJson = await archivesRes.json();
  const archives: string[] = Array.isArray(archivesJson.archives) ? archivesJson.archives : [];
  if (archives.length === 0) return [];

  const collected: ImportedPlayerGame[] = [];
  const recentArchives = archives.slice(-3).reverse();

  for (const monthUrl of recentArchives) {
    if (collected.length >= maxGames) break;
    const cacheKey = `chesscom:${monthUrl}`;
    let monthData: { games?: Array<Record<string, unknown>> };

    if (responseCache.has(cacheKey)) {
      monthData = responseCache.get(cacheKey) as { games?: Array<Record<string, unknown>> };
    } else {
      const mRes = await fetchWithBackoff(monthUrl, { Accept: 'application/json' });
      if (!mRes.ok) {
        if (mRes.status === 429) {
          throw new Error('Chess.com временно ограничил запросы (429). Попробуйте через несколько секунд.');
        }
        continue;
      }
      monthData = await mRes.json();
      responseCache.set(cacheKey, monthData);
    }

    const monthGames = Array.isArray(monthData.games) ? [...monthData.games].reverse() : [];
    for (const g of monthGames) {
      if (collected.length >= maxGames) break;
      if (typeof g.pgn !== 'string' || !g.pgn) continue;
      if (g.rules && g.rules !== 'chess') continue;

      const w = (g.white as { username?: string; rating?: number; result?: string }) || {};
      const b = (g.black as { username?: string; rating?: number; result?: string }) || {};
      const result = w.result === 'win' ? '1-0' : b.result === 'win' ? '0-1' : '1/2-1/2';
      const endTime = typeof g.end_time === 'number' ? new Date(g.end_time * 1000).toISOString().slice(0, 10) : undefined;

      collected.push({
        id: `chesscom-${String(g.uuid || Math.random())}`,
        platform: 'chesscom',
        white: w.username || 'Белые',
        black: b.username || 'Чёрные',
        whiteElo: w.rating,
        blackElo: b.rating,
        result,
        speed: typeof g.time_class === 'string' ? g.time_class : undefined,
        date: endTime,
        pgn: g.pgn,
      });
    }
  }

  return collected;
}
