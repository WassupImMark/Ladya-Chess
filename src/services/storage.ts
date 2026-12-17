import {
  AppSettings,
  DatabaseQueryConfig,
  ImportedPlayerGame,
  PlayerStyleProfile,
  SavedGameRecord,
} from '../types/chess';
import { STARTER_DATABASE_GAMES } from '../data/starterDatabaseGames';
import { normalizeStyleProfile } from '../utils/styleEngine';

const KEYS = {
  SETTINGS: 'ladya_settings_v1',
  PROFILES: 'ladya_profiles_v1',
  GAMES: 'ladya_games_v1',
  DB_CONFIG: 'ladya_db_config_v1',
  LOCAL_DB_GAMES: 'ladya_local_db_games_v1',
};

export const DEFAULT_SETTINGS: AppSettings = {
  uiTheme: 'studio-dark',
  boardTheme: 'emerald',
  pieceStyle: 'cburnett',
  analysisDepth: 17,
  quickScanDepth: 10,
  quickScanOnly: false,
  multiPv: 4,
  soundEnabled: true,
  showBestMoveArrow: true,
  showThreatArrows: true,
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
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEYS.SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    const merged: AppSettings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    const ps = String(merged.pieceStyle || 'cburnett');
    if (ps === 'classic') merged.pieceStyle = 'cburnett';
    else if (ps === 'neo') merged.pieceStyle = 'alpha';
    else if (!['cburnett', 'merida', 'alpha', 'california'].includes(ps)) {
      merged.pieceStyle = 'cburnett';
    }
    merged.quickScanDepth = Math.max(6, Math.min(14, Number(merged.quickScanDepth) || 10));
    merged.quickScanOnly = Boolean(merged.quickScanOnly);
    merged.multiPv = Math.max(1, Math.min(6, Number(merged.multiPv) || 4));
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadDbConfig(): DatabaseQueryConfig {
  try {
    const raw = localStorage.getItem(KEYS.DB_CONFIG);
    if (!raw) return DEFAULT_DB_CONFIG;
    return { ...DEFAULT_DB_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_DB_CONFIG;
  }
}

export function saveDbConfig(cfg: DatabaseQueryConfig): void {
  try {
    localStorage.setItem(KEYS.DB_CONFIG, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function loadSavedProfiles(): PlayerStyleProfile[] {
  try {
    const raw = localStorage.getItem(KEYS.PROFILES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeStyleProfile) : [];
  } catch {
    return [];
  }
}

export function saveProfiles(profiles: PlayerStyleProfile[]): void {
  try {
    localStorage.setItem(KEYS.PROFILES, JSON.stringify(profiles));
  } catch {
    // ignore
  }
}

export function loadSavedGames(): SavedGameRecord[] {
  try {
    const raw = localStorage.getItem(KEYS.GAMES);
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

export function saveGames(games: SavedGameRecord[]): void {
  try {
    // Cap saved games at 30 to avoid localStorage 5MB limit
    localStorage.setItem(KEYS.GAMES, JSON.stringify(games.slice(0, 30)));
  } catch {
    // If quota exceeded, keep fewer games
    try {
      localStorage.setItem(KEYS.GAMES, JSON.stringify(games.slice(0, 10)));
    } catch {
      // ignore
    }
  }
}

export function loadLocalDbGames(): ImportedPlayerGame[] {
  try {
    const raw = localStorage.getItem(KEYS.LOCAL_DB_GAMES);
    if (raw === null) {
      saveLocalDbGames(STARTER_DATABASE_GAMES);
      return STARTER_DATABASE_GAMES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return STARTER_DATABASE_GAMES;
  }
}

export function saveLocalDbGames(games: ImportedPlayerGame[]): void {
  try {
    localStorage.setItem(KEYS.LOCAL_DB_GAMES, JSON.stringify(games.slice(0, 200)));
  } catch {
    try {
      localStorage.setItem(KEYS.LOCAL_DB_GAMES, JSON.stringify(games.slice(0, 80)));
    } catch {
      // ignore
    }
  }
}

export function exportWorkspaceJson(): string {
  return JSON.stringify(
    {
      version: 1,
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
