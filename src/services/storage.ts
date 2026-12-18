import {
  AppSettings,
  DatabaseQueryConfig,
  ImportedPlayerGame,
  PlayerStyleProfile,
  SavedGameRecord,
} from '../types/chess';
import { STARTER_DATABASE_GAMES } from '../data/starterDatabaseGames';
import { normalizeStyleProfile } from '../utils/styleEngine';
import { hasIndexedDbSupport, idbGet, idbSet } from './indexedDb';

const KEYS = {
  SETTINGS: 'ladya_settings_v1',
  PROFILES: 'ladya_profiles_v1',
  GAMES: 'ladya_games_v1',
  DB_CONFIG: 'ladya_db_config_v1',
  LOCAL_DB_GAMES: 'ladya_local_db_games_v1',
};

const IDB_KEYS = {
  GAMES: 'saved_games_v2',
  LOCAL_DB_GAMES: 'local_db_games_v2',
  PROFILES: 'saved_profiles_v2',
};

export const MAX_SAVED_GAMES = 2000;
export const MAX_LOCAL_DB_GAMES = 10000;

let memorySavedGames: SavedGameRecord[] | null = null;
let memoryLocalDbGames: ImportedPlayerGame[] | null = null;
let memoryProfiles: PlayerStyleProfile[] | null = null;
let hydrationPromise: Promise<{
  savedGames: SavedGameRecord[];
  localDbGames: ImportedPlayerGame[];
  profiles: PlayerStyleProfile[];
}> | null = null;

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export const DEFAULT_SETTINGS: AppSettings = {
  uiTheme: 'studio-dark',
  boardTheme: 'emerald',
  pieceStyle: 'cburnett',
  analysisMode: 'adaptive_single',
  analysisDepth: 14,
  quickScanDepth: 10,
  quickScanOnly: false,
  multiPv: 3,
  adaptiveMultiPv: true,
  adaptiveMultiPvThresholdCp: 15,
  smartStageSkipping: true,
  openingReducedDepth: 9,
  mopupReducedDepth: 10,
  maxNodesPerMove: 200000,
  soundEnabled: true,
  showBestMoveArrow: true,
  showThreatArrows: true,
  nativeHashMb: 256,
};

export const DEFAULT_DB_CONFIG: DatabaseQueryConfig = {
  source: 'masters',
  minElo: 1400,
  maxElo: 2400,
  sinceYear: 1950,
  untilYear: 2026,
  speeds: ['blitz', 'rapid', 'classical'],
  maxMoves: 10,
  minGamesThreshold: 1,
  playerUsername: 'hikaru',
  playerColor: 'white',
  playerFilterEnabled: false,
  playerFilterName: '',
  playerFilterIncludeHistory: true,
  playerFilterIncludeLocal: true,
  playerFilterIncludeOnline: false,
};

export function loadSettings(): AppSettings {
  if (!hasLocalStorage()) return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(KEYS.SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const merged: AppSettings = { ...DEFAULT_SETTINGS, ...parsed };
    const ps = String(merged.pieceStyle || 'cburnett');
    if (ps === 'classic') merged.pieceStyle = 'cburnett';
    else if (ps === 'neo') merged.pieceStyle = 'alpha';
    else if (!['cburnett', 'merida', 'alpha', 'california'].includes(ps)) {
      merged.pieceStyle = 'cburnett';
    }
    merged.analysisMode =
      merged.analysisMode === 'two_pass' ? 'two_pass' : 'adaptive_single';
    merged.analysisDepth = Math.max(6, Math.min(26, Number(merged.analysisDepth) || 14));
    merged.quickScanDepth = Math.max(6, Math.min(18, Number(merged.quickScanDepth) || 10));
    merged.quickScanOnly = Boolean(merged.quickScanOnly);
    merged.multiPv = Math.max(1, Math.min(6, Number(merged.multiPv) || 3));
    merged.adaptiveMultiPv =
      parsed.adaptiveMultiPv !== undefined ? Boolean(parsed.adaptiveMultiPv) : true;
    merged.adaptiveMultiPvThresholdCp = Math.max(
      5,
      Math.min(100, Number(parsed.adaptiveMultiPvThresholdCp) || 15)
    );
    merged.smartStageSkipping =
      parsed.smartStageSkipping !== undefined ? Boolean(parsed.smartStageSkipping) : true;
    merged.openingReducedDepth = Math.max(
      6,
      Math.min(16, Number(merged.openingReducedDepth) || 9)
    );
    merged.mopupReducedDepth = Math.max(
      6,
      Math.min(16, Number(merged.mopupReducedDepth) || 10)
    );
    merged.maxNodesPerMove =
      parsed.maxNodesPerMove !== undefined
        ? Math.max(0, Math.min(2000000, Number(parsed.maxNodesPerMove) || 0))
        : 200000;
    if (merged.workerPoolSize !== undefined) {
      merged.workerPoolSize = Math.max(1, Math.min(6, Number(merged.workerPoolSize) || 1));
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadDbConfig(): DatabaseQueryConfig {
  if (!hasLocalStorage()) return DEFAULT_DB_CONFIG;
  try {
    const raw = window.localStorage.getItem(KEYS.DB_CONFIG);
    if (!raw) return DEFAULT_DB_CONFIG;
    return { ...DEFAULT_DB_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_DB_CONFIG;
  }
}

export function saveDbConfig(cfg: DatabaseQueryConfig): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.DB_CONFIG, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

function readLocalStorageProfiles(): PlayerStyleProfile[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(KEYS.PROFILES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeStyleProfile) : [];
  } catch {
    return [];
  }
}

function readLocalStorageGames(): SavedGameRecord[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(KEYS.GAMES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((g: SavedGameRecord) => ({
      ...g,
      whiteProfile: g.whiteProfile ? normalizeStyleProfile(g.whiteProfile) : undefined,
      blackProfile: g.blackProfile ? normalizeStyleProfile(g.blackProfile) : undefined,
    }));
  } catch {
    return [];
  }
}

function readLocalStorageLocalDbGames(): ImportedPlayerGame[] {
  if (!hasLocalStorage()) return STARTER_DATABASE_GAMES;
  try {
    const raw = window.localStorage.getItem(KEYS.LOCAL_DB_GAMES);
    if (raw === null) {
      return STARTER_DATABASE_GAMES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return STARTER_DATABASE_GAMES;
  }
}

export function loadSavedProfiles(): PlayerStyleProfile[] {
  if (memoryProfiles !== null) return memoryProfiles;
  memoryProfiles = readLocalStorageProfiles();
  return memoryProfiles;
}

export function saveProfiles(profiles: PlayerStyleProfile[]): void {
  memoryProfiles = profiles;
  if (hasIndexedDbSupport()) {
    void idbSet(IDB_KEYS.PROFILES, profiles);
  }
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(KEYS.PROFILES, JSON.stringify(profiles));
    } catch {
      // ignore quota overflow since IndexedDB holds full copy
    }
  }
}

export function loadSavedGames(): SavedGameRecord[] {
  if (memorySavedGames !== null) return memorySavedGames;
  memorySavedGames = readLocalStorageGames();
  return memorySavedGames;
}

export function saveGames(games: SavedGameRecord[]): void {
  const bounded = games.slice(0, MAX_SAVED_GAMES);
  memorySavedGames = bounded;
  if (hasIndexedDbSupport()) {
    void idbSet(IDB_KEYS.GAMES, bounded);
  }
  if (hasLocalStorage()) {
    try {
      // Keep small recent slice in localStorage only for quick cold boot before IDB hydrates
      window.localStorage.setItem(KEYS.GAMES, JSON.stringify(bounded.slice(0, 15)));
    } catch {
      try {
        window.localStorage.setItem(KEYS.GAMES, JSON.stringify(bounded.slice(0, 5)));
      } catch {
        // ignore
      }
    }
  }
}

export function loadLocalDbGames(): ImportedPlayerGame[] {
  if (memoryLocalDbGames !== null) return memoryLocalDbGames;
  memoryLocalDbGames = readLocalStorageLocalDbGames();
  return memoryLocalDbGames;
}

export function saveLocalDbGames(games: ImportedPlayerGame[]): void {
  const bounded = games.slice(0, MAX_LOCAL_DB_GAMES);
  memoryLocalDbGames = bounded;
  if (hasIndexedDbSupport()) {
    void idbSet(IDB_KEYS.LOCAL_DB_GAMES, bounded);
  }
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(KEYS.LOCAL_DB_GAMES, JSON.stringify(bounded.slice(0, 80)));
    } catch {
      try {
        window.localStorage.setItem(KEYS.LOCAL_DB_GAMES, JSON.stringify(bounded.slice(0, 20)));
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Hydrates in-memory stores from IndexedDB (migrating legacy localStorage records automatically).
 * Safe to call multiple times; resolves once per session after initial hydration.
 */
export async function hydrateStorageFromIndexedDb(): Promise<{
  savedGames: SavedGameRecord[];
  localDbGames: ImportedPlayerGame[];
  profiles: PlayerStyleProfile[];
}> {
  if (!hasIndexedDbSupport()) {
    return {
      savedGames: loadSavedGames(),
      localDbGames: loadLocalDbGames(),
      profiles: loadSavedProfiles(),
    };
  }
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    const [idbGames, idbLocalDb, idbProfiles] = await Promise.all([
      idbGet<SavedGameRecord[]>(IDB_KEYS.GAMES),
      idbGet<ImportedPlayerGame[]>(IDB_KEYS.LOCAL_DB_GAMES),
      idbGet<PlayerStyleProfile[]>(IDB_KEYS.PROFILES),
    ]);

    if (Array.isArray(idbGames)) {
      memorySavedGames = idbGames.map((g) => ({
        ...g,
        whiteProfile: g.whiteProfile ? normalizeStyleProfile(g.whiteProfile) : undefined,
        blackProfile: g.blackProfile ? normalizeStyleProfile(g.blackProfile) : undefined,
      }));
    } else {
      const lsGames = loadSavedGames();
      if (lsGames.length > 0) {
        await idbSet(IDB_KEYS.GAMES, lsGames);
      }
    }

    if (Array.isArray(idbLocalDb)) {
      memoryLocalDbGames = idbLocalDb;
    } else {
      const lsLocal = loadLocalDbGames();
      await idbSet(IDB_KEYS.LOCAL_DB_GAMES, lsLocal);
    }

    if (Array.isArray(idbProfiles)) {
      memoryProfiles = idbProfiles.map(normalizeStyleProfile);
    } else {
      const lsProfiles = loadSavedProfiles();
      if (lsProfiles.length > 0) {
        await idbSet(IDB_KEYS.PROFILES, lsProfiles);
      }
    }

    return {
      savedGames: memorySavedGames ?? [],
      localDbGames: memoryLocalDbGames ?? STARTER_DATABASE_GAMES,
      profiles: memoryProfiles ?? [],
    };
  })();

  return hydrationPromise;
}

export function exportWorkspaceJson(): string {
  return JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      settings: loadSettings(),
      dbConfig: loadDbConfig(),
      profiles: loadSavedProfiles(),
      games: loadSavedGames(),
      localDbGames: loadLocalDbGames(),
    },
    null,
    2
  );
}

export function importWorkspaceJson(jsonText: string): {
  profilesCount: number;
  gamesCount: number;
} {
  const data = JSON.parse(jsonText);
  if (data.settings) saveSettings({ ...DEFAULT_SETTINGS, ...data.settings });
  if (data.dbConfig) saveDbConfig({ ...DEFAULT_DB_CONFIG, ...data.dbConfig });
  const profiles = Array.isArray(data.profiles) ? data.profiles : [];
  const games = Array.isArray(data.games) ? data.games : [];
  const localDb = Array.isArray(data.localDbGames) ? data.localDbGames : [];
  saveProfiles(profiles);
  saveGames(games);
  if (localDb.length > 0) saveLocalDbGames(localDb);
  return { profilesCount: profiles.length, gamesCount: games.length };
}
