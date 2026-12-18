export type UiTheme = 'studio-dark' | 'slate-minimal' | 'analytical-light';
export type BoardTheme = 'emerald' | 'walnut' | 'tournament-blue' | 'graphite';
export type PieceStyle = 'cburnett' | 'merida' | 'alpha' | 'california';

export type MoveClass =
  | 'true_brilliant'
  | 'brilliant'
  | 'etude_brilliant'
  | 'tactical_shot'
  | 'quiet_move'
  | 'great'
  | 'best'
  | 'theory'
  | 'solid'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed_opportunity'
  | 'missed_win';

export interface MoveClassMeta {
  id: MoveClass;
  label: string;
  shortDesc: string;
  symbol: string;
  color: string;
  bgSoft: string;
  order: number;
}

export interface VariationNode {
  plyInBranch: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
}

export interface SavedSideBranch {
  id: string;
  label: string;
  anchorPly: number;
  moves: VariationNode[];
  evals?: Record<number, EvaluatedMove>;
  createdAt: number;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  /** Score normalized from White's perspective in centipawns */
  cp: number;
  /** Mate in N moves from White's perspective (+ white mates, - black mates) */
  mate: number | null;
  pvUci: string[];
  pvSan: string[];
}

export interface EvaluatedMove {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  /** Eval before move from White perspective */
  evalBeforeCp: number;
  mateBefore: number | null;
  /** Eval after move from White perspective */
  evalAfterCp: number;
  mateAfter: number | null;
  /** Mover's win probability before and after (0..100) */
  winProbBefore: number;
  winProbAfter: number;
  winProbLoss: number;
  /** Best engine move available before this move */
  bestMoveUci: string;
  bestMoveSan: string;
  bestWinProb: number;
  /** Top PV lines evaluated before this move */
  linesBefore: EngineLine[];
  /** Complexity score 0..100 of the position before the move */
  complexity: number;
  /** Pass depth reached for this ply */
  depth: number;
  isSecondPassRefined: boolean;
  classification: MoveClass;
  /** Explanation for brilliant / true brilliant / missed win */
  reason?: string;
}

export type TraitKey =
  | 'exchangeAppetite'
  | 'pawnStructureCare'
  | 'earlyCastling'
  | 'nonObviousTactics'
  | 'tacticalDepth'
  | 'kingAggression'
  | 'complexityComposure'
  | 'blunderComplexity'
  | 'endgameTechnique'
  | 'openingDiscipline'
  | 'pieceActivity'
  | 'sacrificialBoldness'
  | 'defensiveResilience'
  | 'advantageConversion'
  | 'initiativeDrive'
  | 'calculationConsistency';

export interface TraitMetric {
  key: TraitKey;
  label: string;
  description: string;
  /** 0..100 or null when insufficient data */
  value: number | null;
  /** Number of relevant moves/positions observed */
  samples: number;
  /** Minimum samples needed for reliable assessment */
  minSamples: number;
  botEffectHint: string;
}

export interface PhaseAccuracies {
  opening: number | null;
  middlegame: number | null;
  endgame: number | null;
}

export type ProfilePlayMode = 'base' | 'prime' | 'tilt' | 'custom';

export interface ProfileGameContribution {
  contributionId: string;
  sourceGameId?: string;
  gameTitle: string;
  opponentName?: string;
  color: 'w' | 'b';
  addedAt: number;
  pgnElo?: number;
  rawAccuracy: number;
  calibratedAccuracy: number;
  opponentAccuracyAvg: number;
  estimatedElo: number;
  literalElo?: number;
  formulaVersion?: number;
  phaseAccuracies: PhaseAccuracies;
  traits: Record<TraitKey, TraitMetric>;
  moveCounts: Record<MoveClass, number>;
}

export interface ProfileLegacyAggregate {
  gamesCount: number;
  pgnElo?: number;
  rawAccuracy: number;
  calibratedAccuracy: number;
  opponentAccuracyAvg: number;
  estimatedElo: number;
  literalElo?: number;
  phaseAccuracies: PhaseAccuracies;
  traits: Record<TraitKey, TraitMetric>;
  moveCounts: Record<MoveClass, number>;
}

export interface PlayerStyleProfile {
  id: string;
  playerName: string;
  gamesCount: number;
  updatedAt: number;
  /** Official or PGN rating if present in game headers */
  pgnElo?: number;
  /** Raw accuracy 0..100 */
  rawAccuracy: number;
  /** Calibrated accuracy factoring opponent blunders and position sharpness */
  calibratedAccuracy: number;
  /** Opponent average blunder/mistake rate observed against this player */
  opponentAccuracyAvg: number;
  /** Realistic baseline performance Elo anchored with PGN/opponent (used by adaptive bots) */
  estimatedElo: number;
  /** Literal game strength Elo based purely on move precision and tactics without PGN anchor */
  literalElo?: number;
  /** 0..100 score reflecting human fallibility (higher at lower Elo / volatile play) */
  humanityScore?: number;
  /** Phase-by-phase accuracy breakdown (Chessis style) */
  phaseAccuracies: PhaseAccuracies;
  /** Estimated accuracy drop from enforcing stylistic habits (compensated by bots) */
  styleAccuracyOffset: number;
  /** Dynamic title earned from dominant traits */
  title: string;
  titleSubtitle: string;
  traits: Record<TraitKey, TraitMetric>;
  moveCounts: Record<MoveClass, number>;
  /** Individual games contributed to a cumulative profile (enables removing single games) */
  gameContributions?: ProfileGameContribution[];
  /** Aggregate of pre-update multi-game data when migrating legacy cumulative profiles */
  legacyAggregate?: ProfileLegacyAggregate;
  /** Formula version used when building/updating this profile (v2+ = no PGN Elo anchor) */
  formulaVersion?: number;
  /** True if user dismissed legacy formula conflict notice without recalculating */
  conflictDismissed?: boolean;
}

export interface BotConfig {
  enabledWhite: boolean;
  enabledBlack: boolean;
  whiteProfileId: string | 'custom';
  blackProfileId: string | 'custom';
  /** Active play mode for saved profile ('base' | 'prime' | 'tilt' | 'custom') */
  whiteProfileMode?: ProfilePlayMode;
  blackProfileMode?: ProfilePlayMode;
  /** Selected style-cluster variant inside Prime/Tilt ('unified' or cluster id) */
  whiteVariantId?: string;
  blackVariantId?: string;
  /** Selected contribution IDs when profile mode is 'custom' */
  whiteCustomContributionIds?: string[];
  blackCustomContributionIds?: string[];
  customWhiteTraits: Record<TraitKey, number>;
  customBlackTraits: Record<TraitKey, number>;
  whiteTargetAccuracy: number;
  blackTargetAccuracy: number;
  compensateStylePenalty: boolean;
  /** Optional legacy PGN Elo clamp (disabled by default; performance Elo drives bot strength) */
  usePgnEloCap: boolean;
  /** Blend 70% current game up to takeover ply + 30% saved profile */
  useDynamicContextBlend: boolean;
  /** Relax attention / widen error budget at huge winning advantage */
  enableOverconfidence: boolean;
  /** Penalize quiet opposite-wing prophylactic moves outside local battle zone */
  enableTunnelVision: boolean;
  /** Use selected online database's most frequent move while games remain */
  useOpeningBookFromDb: boolean;
  bookMoveMode: 'most_popular' | 'weighted_top3';
  /** Prefer player's own favorite openings (online + local DB) with sharpened probability */
  usePlayerOpeningMemory?: boolean;
  /** Exponent k for sharpening player opening probabilities p^k (default 2.2) */
  openingSharpeningPower?: number;
  moveDelayMs: number;
}

export type DbSource = 'masters' | 'local' | 'lichess' | 'player';

export type TimeSpeed =
  | 'ultraBullet'
  | 'bullet'
  | 'blitz'
  | 'rapid'
  | 'classical'
  | 'correspondence';

export interface PlayerOutcomeStats6 {
  playerWhiteWins: number;
  playerBlackWins: number;
  playerWhiteDraws: number;
  playerBlackDraws: number;
  opponentWhiteWins: number;
  opponentBlackWins: number;
}

export interface DatabaseQueryConfig {
  source: DbSource;
  minElo: number;
  maxElo: number;
  sinceYear: number;
  untilYear: number;
  speeds: TimeSpeed[];
  maxMoves: number;
  minGamesThreshold: number;
  playerUsername: string;
  playerColor: 'white' | 'black';
  /** Optional 6-stat player filter mode combining local/history/online games regardless of color */
  playerFilterEnabled?: boolean;
  playerFilterName?: string;
  playerFilterIncludeHistory?: boolean;
  playerFilterIncludeLocal?: boolean;
  playerFilterIncludeOnline?: boolean;
}

export interface ExplorerMoveStat {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  total: number;
  averageRating?: number;
  playerStats6?: PlayerOutcomeStats6;
  matchedGameIds?: string[];
}

export interface ExplorerGameRef {
  id: string;
  sourceKind?: 'local' | 'history' | 'online';
  winner: 'white' | 'black' | null;
  white: { name: string; rating: number };
  black: { name: string; rating: number };
  year?: number;
  month?: string;
  speed?: string;
}

export interface ExplorerResponse {
  white: number;
  draws: number;
  black: number;
  totalGames: number;
  opening?: {
    eco: string;
    name: string;
  };
  playerStats6?: PlayerOutcomeStats6;
  matchedGameIds?: string[];
  moves: ExplorerMoveStat[];
  topGames: ExplorerGameRef[];
  recentGames: ExplorerGameRef[];
}

export interface ImportedPlayerGame {
  id: string;
  platform: 'lichess' | 'chesscom';
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  speed?: string;
  date?: string;
  opening?: string;
  pgn: string;
}

export interface SavedGameRecord {
  id: string;
  title: string;
  whiteName: string;
  blackName: string;
  whiteElo?: number;
  blackElo?: number;
  opening?: string;
  result: string;
  pgn: string;
  createdAt: number;
  targetDepth: number;
  evaluatedMoves: EvaluatedMove[];
  whiteProfile?: PlayerStyleProfile;
  blackProfile?: PlayerStyleProfile;
  sideBranches?: SavedSideBranch[];
}

export interface NativeEngineStatus {
  available: boolean;
  engineName: string | null;
  binaryPathConfigured: boolean;
  threads: number;
  maxThreads: number;
  hashMb: number;
  poolSize?: number;
  maxPoolSize?: number;
}

export type AnalysisMode = 'adaptive_single' | 'two_pass';

export interface AppSettings {
  uiTheme: UiTheme;
  boardTheme: BoardTheme;
  pieceStyle: PieceStyle;
  analysisMode: AnalysisMode;
  analysisDepth: number;
  quickScanDepth: number;
  quickScanOnly: boolean;
  multiPv: number;
  adaptiveMultiPv: boolean;
  adaptiveMultiPvThresholdCp: number;
  smartStageSkipping: boolean;
  openingReducedDepth: number;
  mopupReducedDepth: number;
  maxNodesPerMove: number;
  workerPoolSize?: number;
  soundEnabled: boolean;
  showBestMoveArrow: boolean;
  showThreatArrows: boolean;
  nativeThreads?: number;
  nativeHashMb?: number;
}

export type ActiveTab = 'analysis' | 'history' | 'profile' | 'bots' | 'database';

export interface QueueItemProgress {
  phase: 'pass1' | 'pass2' | 'done';
  completed: number;
  total: number;
  currentDepth: number;
}

export interface AnalysisQueueItem {
  id: string;
  title: string;
  whiteName: string;
  blackName: string;
  whiteElo?: number;
  blackElo?: number;
  opening?: string;
  result?: string;
  pgn: string;
  targetDepth: number;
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
  status: 'pending' | 'analyzing' | 'paused' | 'done' | 'error';
  progress?: QueueItemProgress;
  addToProfilePlayerName?: string;
  addToProfileColor?: 'w' | 'b';
  resultGameId?: string;
  errorText?: string;
  createdAt: number;
  completedAt?: number;
}

