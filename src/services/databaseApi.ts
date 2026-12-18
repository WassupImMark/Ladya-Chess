import { Chess } from 'chess.js';
import {
  DatabaseQueryConfig,
  ExplorerGameRef,
  ExplorerMoveStat,
  ExplorerResponse,
  ImportedPlayerGame,
  PlayerOutcomeStats6,
  SavedGameRecord,
} from '../types/chess';
import { loadLocalDbGames, loadSavedGames } from './storage';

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

export function doesPlayerMatchName(candidate: string | undefined, target: string): boolean {
  const cleanTarget = target.trim().toLowerCase();
  if (!cleanTarget) return true;
  const cleanCandidate = (candidate || '').trim().toLowerCase();
  if (!cleanCandidate) return false;
  if (cleanCandidate === cleanTarget) return true;
  if (cleanCandidate.includes(cleanTarget)) return true;
  // Support matching e.g. "Robert James Fischer" against "Fischer" or vice versa
  const targetTokens = cleanTarget.split(/[\s,]+/).filter((t) => t.length >= 3);
  if (targetTokens.length > 0 && targetTokens.every((t) => cleanCandidate.includes(t))) {
    return true;
  }
  return false;
}

function emptyStats6(): PlayerOutcomeStats6 {
  return {
    playerWhiteWins: 0,
    playerBlackWins: 0,
    playerWhiteDraws: 0,
    playerBlackDraws: 0,
    opponentWhiteWins: 0,
    opponentBlackWins: 0,
  };
}

function addOutcomeToStats6(
  stats: PlayerOutcomeStats6,
  playerSide: 'w' | 'b',
  result: string
): void {
  if (playerSide === 'w') {
    if (result === '1-0') stats.playerWhiteWins++;
    else if (result === '0-1') stats.opponentBlackWins++;
    else stats.playerWhiteDraws++;
  } else {
    if (result === '0-1') stats.playerBlackWins++;
    else if (result === '1-0') stats.opponentWhiteWins++;
    else stats.playerBlackDraws++;
  }
}

function extractYearFromDate(dateStr?: string): number | null {
  if (!dateStr) return null;
  const m = dateStr.match(/^(\d{4})/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  return Number.isFinite(y) ? y : null;
}

export function parseMultiPgnToLocalGames(pgnText: string): ImportedPlayerGame[] {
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
        id: `local-pgn-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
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

interface UnifiedDbGame {
  id: string;
  sourceKind: 'local' | 'history';
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  speed?: string;
  date?: string;
  pgn: string;
}

function buildUnifiedGamesList(
  config: DatabaseQueryConfig,
  localGamesInput?: ImportedPlayerGame[],
  savedGamesInput?: SavedGameRecord[]
): UnifiedDbGame[] {
  const result: UnifiedDbGame[] = [];
  const includeLocal = config.playerFilterEnabled ? config.playerFilterIncludeLocal !== false : true;
  const includeHistory = config.playerFilterEnabled
    ? config.playerFilterIncludeHistory !== false
    : false;

  if (includeLocal) {
    const locals = localGamesInput ?? loadLocalDbGames();
    for (const g of locals) {
      result.push({
        id: g.id,
        sourceKind: 'local',
        white: g.white,
        black: g.black,
        whiteElo: g.whiteElo,
        blackElo: g.blackElo,
        result: g.result,
        speed: g.speed,
        date: g.date,
        pgn: g.pgn,
      });
    }
  }

  if (includeHistory) {
    const saved = savedGamesInput ?? loadSavedGames();
    for (const g of saved) {
      result.push({
        id: g.id,
        sourceKind: 'history',
        white: g.whiteName,
        black: g.blackName,
        whiteElo: g.whiteElo,
        blackElo: g.blackElo,
        result: g.result,
        speed: 'classical',
        date: new Date(g.createdAt).toISOString().slice(0, 10),
        pgn: g.pgn,
      });
    }
  }

  return result;
}

export function queryLocalDatabaseExplorer(
  fen: string,
  config: DatabaseQueryConfig,
  gamesInput?: ImportedPlayerGame[],
  savedGamesInput?: SavedGameRecord[]
): ExplorerResponse {
  const games = buildUnifiedGamesList(config, gamesInput, savedGamesInput);
  const targetKey = normalizeFenPositionKey(fen);
  const minElo = Math.min(config.minElo, config.maxElo);
  const maxElo = Math.max(config.minElo, config.maxElo);

  const playerFilterActive = Boolean(
    config.playerFilterEnabled && config.playerFilterName && config.playerFilterName.trim()
  );
  const filterName = config.playerFilterName?.trim() || '';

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
      stats6: PlayerOutcomeStats6;
      matchedGameIds: string[];
    }
  >();

  let totalWhite = 0;
  let totalDraws = 0;
  let totalBlack = 0;
  const totalStats6 = emptyStats6();
  const matchedGames: ExplorerGameRef[] = [];
  const allMatchedIds: string[] = [];

  for (const g of games) {
    // Filter by speed if present
    if (g.speed && config.speeds.length > 0 && !config.speeds.includes(g.speed as never)) {
      continue;
    }

    // Filter by year if available
    const year = extractYearFromDate(g.date);
    if (year !== null && (year < config.sinceYear || year > config.untilYear)) {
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

    // Optional Player Name Filter (any color)
    let playerSideInGame: 'w' | 'b' | null = null;
    if (playerFilterActive) {
      const matchW = doesPlayerMatchName(g.white, filterName);
      const matchB = doesPlayerMatchName(g.black, filterName);
      if (!matchW && !matchB) continue;
      playerSideInGame = matchW ? 'w' : 'b';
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
            stats6: emptyStats6(),
            matchedGameIds: [],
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

          if (playerSideInGame) {
            addOutcomeToStats6(prev.stats6, playerSideInGame, g.result);
            addOutcomeToStats6(totalStats6, playerSideInGame, g.result);
          }

          prev.matchedGameIds.push(g.id);
          allMatchedIds.push(g.id);

          if (avgElo !== null) {
            prev.ratingSum += avgElo;
            prev.ratingCount++;
          }
          moveMap.set(uci, prev);

          if (matchedGames.length < 40) {
            matchedGames.push({
              id: g.id,
              sourceKind: g.sourceKind,
              winner: g.result === '1-0' ? 'white' : g.result === '0-1' ? 'black' : null,
              white: { name: g.white, rating: g.whiteElo || 0 },
              black: { name: g.black, rating: g.blackElo || 0 },
              year: year ?? undefined,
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
      playerStats6: playerFilterActive ? m.stats6 : undefined,
      matchedGameIds: m.matchedGameIds,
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
      eco: playerFilterActive ? 'ИГРОК' : 'LOCAL',
      name: playerFilterActive
        ? `Фильтр игрока «${filterName}» (${games.length} партий проверено)`
        : `Локальная база (${games.length} партий)`,
    },
    playerStats6: playerFilterActive ? totalStats6 : undefined,
    matchedGameIds: allMatchedIds,
    moves,
    topGames: matchedGames,
    recentGames: matchedGames,
  };
}

function mergeStats6(a: PlayerOutcomeStats6, b: PlayerOutcomeStats6): PlayerOutcomeStats6 {
  return {
    playerWhiteWins: a.playerWhiteWins + b.playerWhiteWins,
    playerBlackWins: a.playerBlackWins + b.playerBlackWins,
    playerWhiteDraws: a.playerWhiteDraws + b.playerWhiteDraws,
    playerBlackDraws: a.playerBlackDraws + b.playerBlackDraws,
    opponentWhiteWins: a.opponentWhiteWins + b.opponentWhiteWins,
    opponentBlackWins: a.opponentBlackWins + b.opponentBlackWins,
  };
}

async function fetchLichessPlayerColorRaw(
  fen: string,
  player: string,
  color: 'white' | 'black',
  config: DatabaseQueryConfig
): Promise<ExplorerResponse | null> {
  const params = new URLSearchParams({
    fen,
    variant: 'standard',
    player,
    color,
    moves: String(Math.max(1, Math.min(25, config.maxMoves))),
    recentGames: '6',
    topGames: '6',
  });
  if (config.speeds.length > 0) params.set('speeds', config.speeds.join(','));
  const url = `/api/lichess/explorer/player?${params.toString()}`;
  const cacheKey = `p6:${url}`;
  if (responseCache.has(cacheKey)) {
    return responseCache.get(cacheKey) as ExplorerResponse;
  }
  try {
    const res = await fetchWithBackoff(url, { Accept: 'application/json' }, 1, true);
    if (!res.ok) return null;
    const raw = await res.json();
    const white = Number(raw.white || 0);
    const draws = Number(raw.draws || 0);
    const black = Number(raw.black || 0);
    const moves: ExplorerMoveStat[] = (Array.isArray(raw.moves) ? raw.moves : []).map(
      (m: Record<string, unknown>) => {
        const mw = Number(m.white || 0);
        const md = Number(m.draws || 0);
        const mb = Number(m.black || 0);
        const stats6 = emptyStats6();
        if (color === 'white') {
          stats6.playerWhiteWins = mw;
          stats6.playerWhiteDraws = md;
          stats6.opponentBlackWins = mb;
        } else {
          stats6.playerBlackWins = mb;
          stats6.playerBlackDraws = md;
          stats6.opponentWhiteWins = mw;
        }
        return {
          uci: String(m.uci || ''),
          san: String(m.san || ''),
          white: mw,
          draws: md,
          black: mb,
          total: mw + md + mb,
          playerStats6: stats6,
        };
      }
    );

    const totalStats6 = emptyStats6();
    if (color === 'white') {
      totalStats6.playerWhiteWins = white;
      totalStats6.playerWhiteDraws = draws;
      totalStats6.opponentBlackWins = black;
    } else {
      totalStats6.playerBlackWins = black;
      totalStats6.playerBlackDraws = draws;
      totalStats6.opponentWhiteWins = white;
    }

    const resp: ExplorerResponse = {
      white,
      draws,
      black,
      totalGames: white + draws + black,
      playerStats6: totalStats6,
      moves,
      topGames: [],
      recentGames: [],
    };
    responseCache.set(cacheKey, resp);
    return resp;
  } catch {
    return null;
  }
}

/**
 * Combined 6-stat player query across local DB + History + optional online Lichess Explorer (both colors).
 */
export async function queryPlayer6StatsExplorer(
  fen: string,
  config: DatabaseQueryConfig,
  localGames?: ImportedPlayerGame[],
  savedGames?: SavedGameRecord[]
): Promise<ExplorerResponse> {
  const localResp = queryLocalDatabaseExplorer(
    fen,
    { ...config, playerFilterEnabled: true },
    localGames,
    savedGames
  );

  const filterName = config.playerFilterName?.trim() || '';
  if (!config.playerFilterIncludeOnline || !filterName || /\s/.test(filterName)) {
    return localResp;
  }

  const [whiteOnline, blackOnline] = await Promise.all([
    fetchLichessPlayerColorRaw(fen, filterName, 'white', config),
    fetchLichessPlayerColorRaw(fen, filterName, 'black', config),
  ]);

  const moveMap = new Map<string, ExplorerMoveStat>();
  for (const m of localResp.moves) {
    moveMap.set(m.uci, {
      ...m,
      playerStats6: m.playerStats6 ? { ...m.playerStats6 } : emptyStats6(),
    });
  }

  let totalWhite = localResp.white;
  let totalDraws = localResp.draws;
  let totalBlack = localResp.black;
  let totalStats6 = localResp.playerStats6 ? { ...localResp.playerStats6 } : emptyStats6();

  for (const sideResp of [whiteOnline, blackOnline]) {
    if (!sideResp) continue;
    totalWhite += sideResp.white;
    totalDraws += sideResp.draws;
    totalBlack += sideResp.black;
    if (sideResp.playerStats6) {
      totalStats6 = mergeStats6(totalStats6, sideResp.playerStats6);
    }
    for (const m of sideResp.moves) {
      const existing = moveMap.get(m.uci);
      if (existing) {
        existing.white += m.white;
        existing.draws += m.draws;
        existing.black += m.black;
        existing.total += m.total;
        existing.playerStats6 = mergeStats6(
          existing.playerStats6 || emptyStats6(),
          m.playerStats6 || emptyStats6()
        );
      } else {
        moveMap.set(m.uci, {
          ...m,
          playerStats6: m.playerStats6 ? { ...m.playerStats6 } : emptyStats6(),
        });
      }
    }
  }

  const mergedMoves = Array.from(moveMap.values())
    .filter((m) => m.total >= Math.max(1, config.minGamesThreshold))
    .sort((a, b) => b.total - a.total)
    .slice(0, config.maxMoves);

  return {
    white: totalWhite,
    draws: totalDraws,
    black: totalBlack,
    totalGames: totalWhite + totalDraws + totalBlack,
    opening: {
      eco: 'ИГРОК',
      name: `6-стат фильтр «${filterName}» (локал + Lichess)`,
    },
    playerStats6: totalStats6,
    matchedGameIds: localResp.matchedGameIds,
    moves: mergedMoves,
    topGames: localResp.topGames,
    recentGames: localResp.recentGames,
  };
}

export interface SharpenedOpeningCandidate {
  uci: string;
  san: string;
  rawCount: number;
  rawPct: number;
  sharpenedProb: number;
  source: 'online' | 'local';
}

export interface PlayerOpeningMemoryResult {
  playerName: string;
  totalPositions: number;
  source: 'online' | 'local' | 'hybrid';
  candidates: SharpenedOpeningCandidate[];
}

/**
 * Resolves a player's favorite opening continuations at `fen` for `sideToMove`
 * from online Lichess Player Explorer (when username looks real) + local/history DB,
 * applying sharpened power weights p_i = (w_i^k) / sum(w_j^k) so minor 10% deviations are suppressed.
 */
export async function queryPlayerOpeningMemory(
  fen: string,
  playerName: string,
  sideToMove: 'w' | 'b',
  sharpeningPower = 2.2,
  localGamesInput?: ImportedPlayerGame[],
  savedGamesInput?: SavedGameRecord[]
): Promise<PlayerOpeningMemoryResult | null> {
  const cleanName = playerName.trim();
  if (!cleanName || cleanName === 'Пользовательский профиль' || cleanName === 'Белые' || cleanName === 'Чёрные') {
    return null;
  }

  const moveCounts = new Map<string, { uci: string; san: string; count: number; online: boolean }>();
  let usedOnline = false;
  let usedLocal = false;

  // 1. Check online Lichess player explorer if single-token nickname
  if (!/\s/.test(cleanName) && cleanName.length >= 2) {
    try {
      const params = new URLSearchParams({
        fen,
        variant: 'standard',
        player: cleanName,
        color: sideToMove === 'w' ? 'white' : 'black',
        moves: '10',
        recentGames: '0',
        topGames: '0',
      });
      const url = `/api/lichess/explorer/player?${params.toString()}`;
      const cacheKey = `mem:${url}`;
      let raw: { moves?: Array<Record<string, unknown>> } | null = null;

      if (responseCache.has(cacheKey)) {
        raw = responseCache.get(cacheKey) as { moves?: Array<Record<string, unknown>> };
      } else {
        const res = await fetchWithBackoff(url, { Accept: 'application/json' }, 1, true);
        if (res.ok) {
          raw = await res.json();
          responseCache.set(cacheKey, raw);
        }
      }

      if (raw && Array.isArray(raw.moves) && raw.moves.length > 0) {
        usedOnline = true;
        for (const m of raw.moves) {
          const uci = String(m.uci || '');
          const san = String(m.san || '');
          const total = Number(m.white || 0) + Number(m.draws || 0) + Number(m.black || 0);
          if (uci && total > 0) {
            moveCounts.set(uci, { uci, san, count: total, online: true });
          }
        }
      }
    } catch {
      // gracefully fall back to local games
    }
  }

  // 2. Scan local DB + saved history games matching this player & color
  const targetKey = normalizeFenPositionKey(fen);
  const localGames = localGamesInput ?? loadLocalDbGames();
  const savedGames = savedGamesInput ?? loadSavedGames();

  const pool: Array<{ white: string; black: string; pgn: string }> = [];
  for (const g of savedGames) {
    pool.push({ white: g.whiteName, black: g.blackName, pgn: g.pgn });
  }
  for (const g of localGames) {
    pool.push({ white: g.white, black: g.black, pgn: g.pgn });
  }

  for (const g of pool) {
    const matchesColor =
      sideToMove === 'w'
        ? doesPlayerMatchName(g.white, cleanName)
        : doesPlayerMatchName(g.black, cleanName);
    if (!matchesColor) continue;

    try {
      const chess = new Chess();
      chess.loadPgn(g.pgn);
      const history = chess.history({ verbose: true });
      const replay = new Chess();
      const startFenHeader = chess.getHeaders()['FEN'];
      if (startFenHeader) replay.load(startFenHeader);

      for (const h of history) {
        if (normalizeFenPositionKey(replay.fen()) === targetKey) {
          const uci = `${h.from}${h.to}${h.promotion ?? ''}`;
          const prev = moveCounts.get(uci);
          if (prev) {
            prev.count += 1;
          } else {
            moveCounts.set(uci, { uci, san: h.san, count: 1, online: false });
          }
          usedLocal = true;
          break;
        }
        replay.move(h.san);
      }
    } catch {
      // ignore invalid PGN
    }
  }

  const entries = Array.from(moveCounts.values()).filter((e) => e.count > 0);
  if (entries.length === 0) return null;

  const totalPositions = entries.reduce((s, e) => s + e.count, 0);
  const k = Math.max(1.0, Math.min(5.0, sharpeningPower));
  const powered = entries.map((e) => Math.pow(e.count / totalPositions, k));
  const poweredSum = powered.reduce((s, p) => s + p, 0);

  const candidates: SharpenedOpeningCandidate[] = entries
    .map((e, idx) => ({
      uci: e.uci,
      san: e.san,
      rawCount: e.count,
      rawPct: (e.count / totalPositions) * 100,
      sharpenedProb: poweredSum > 0 ? powered[idx] / poweredSum : 1 / entries.length,
      source: (e.online ? 'online' : 'local') as 'online' | 'local',
    }))
    .sort((a, b) => b.sharpenedProb - a.sharpenedProb);

  return {
    playerName: cleanName,
    totalPositions,
    source: usedOnline && usedLocal ? 'hybrid' : usedOnline ? 'online' : 'local',
    candidates,
  };
}

export async function queryOpeningExplorer(
  fen: string,
  config: DatabaseQueryConfig,
  localGames?: ImportedPlayerGame[],
  savedGames?: SavedGameRecord[]
): Promise<ExplorerResponse> {
  if (config.playerFilterEnabled && config.playerFilterName?.trim()) {
    return queryPlayer6StatsExplorer(fen, config, localGames, savedGames);
  }

  if (config.source === 'local') {
    return queryLocalDatabaseExplorer(fen, config, localGames, savedGames);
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
    sourceKind: 'online',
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
  const recentArchives = archives.slice(-24).reverse();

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
