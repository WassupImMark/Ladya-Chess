import { Chess } from 'chess.js';
import {
  BotConfig,
  DatabaseQueryConfig,
  EngineLine,
  EvaluatedMove,
  PlayerStyleProfile,
  ProfileGameContribution,
  ProfilePlayMode,
  TraitKey,
} from '../types/chess';
import {
  baselineEloFromAccuracy,
  computePositionComplexity,
  expectedAccuracyForElo,
  getMoverWinProb,
} from '../utils/classifications';
import {
  buildPlayerStyleProfile,
  computeHumanityScore,
  EVENT_BASED_TRAITS,
  getEloBaselineTraits,
  resolveProfilePlaySelection,
} from '../utils/styleEngine';
import { queryOpeningExplorer, queryPlayerOpeningMemory } from './databaseApi';
import { stockfishService } from './stockfishService';

export interface BotMoveDecision {
  uci: string;
  san: string;
  source: 'database' | 'engine';
  bookExhausted?: boolean;
  bookGamesCount?: number;
  openingName?: string;
  explanation: string;
  effectiveTargetAccuracy: number;
  effectiveElo: number;
  humanityScore: number;
}

export interface ResolvedBotContext {
  traits: Record<TraitKey, number>;
  baseAccuracy: number;
  effectiveTargetAccuracy: number;
  styleOffset: number;
  effectiveElo: number;
  literalElo: number;
  humanityScore: number;
  currContextWeight: number;
  pgnEloUsed?: number;
  label: string;
  mode: ProfilePlayMode;
  variantLabel?: string;
  variantContributions: ProfileGameContribution[];
  resolvedProfile?: PlayerStyleProfile;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getEnemyKingSquare(fen: string, moverColor: 'w' | 'b'): { file: number; rank: number } | null {
  const chess = new Chess(fen);
  const board = chess.board();
  const enemy = moverColor === 'w' ? 'b' : 'w';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell && cell.type === 'k' && cell.color === enemy) {
        return { file: c, rank: 7 - r };
      }
    }
  }
  return null;
}

function getFriendlyKingSquare(fen: string, color: 'w' | 'b'): { file: number; rank: number } | null {
  const chess = new Chess(fen);
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell && cell.type === 'k' && cell.color === color) {
        return { file: c, rank: 7 - r };
      }
    }
  }
  return null;
}

function countPawnDefects(fen: string, color: 'w' | 'b'): number {
  const chess = new Chess(fen);
  const board = chess.board();
  const files = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell && cell.type === 'p' && cell.color === color) files[c]++;
    }
  }
  let defects = 0;
  for (let c = 0; c < 8; c++) {
    if (files[c] > 1) defects += files[c] - 1;
    if (files[c] > 0) {
      const l = c > 0 ? files[c - 1] : 0;
      const r = c < 7 ? files[c + 1] : 0;
      if (l === 0 && r === 0) defects += 0.7;
    }
  }
  return defects;
}

function fenPositionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

function sqCoords(sq: string): { file: number; rank: number } {
  return {
    file: sq.charCodeAt(0) - 97,
    rank: parseInt(sq[1], 10) - 1,
  };
}

function maxSpotMateDepthForElo(elo: number): number {
  if (elo < 700) return 2;
  if (elo < 1050) return 3;
  if (elo < 1450) return 4;
  if (elo < 1900) return 6;
  return 99;
}

export function resolveBotTraits(
  botConfig: BotConfig,
  side: 'w' | 'b',
  profiles: PlayerStyleProfile[],
  options?: {
    pgnElo?: number;
    opponentPgnElo?: number;
    evaluatedMovesBeforeTakeover?: EvaluatedMove[];
  }
): ResolvedBotContext {
  const profileId = side === 'w' ? botConfig.whiteProfileId : botConfig.blackProfileId;
  const profileMode: ProfilePlayMode =
    (side === 'w' ? botConfig.whiteProfileMode : botConfig.blackProfileMode) ?? 'base';
  const variantId = side === 'w' ? botConfig.whiteVariantId : botConfig.blackVariantId;
  const customContributionIds =
    side === 'w' ? botConfig.whiteCustomContributionIds : botConfig.blackCustomContributionIds;

  const manualTraits = side === 'w' ? botConfig.customWhiteTraits : botConfig.customBlackTraits;
  const targetAcc = side === 'w' ? botConfig.whiteTargetAccuracy : botConfig.blackTargetAccuracy;

  const rawFound = profileId !== 'custom' ? profiles.find((p) => p.id === profileId) : undefined;
  const selection = rawFound
    ? resolveProfilePlaySelection(rawFound, profileMode, variantId, customContributionIds)
    : null;
  const found = selection ? selection.resolvedProfile : undefined;
  const pgnElo = botConfig.usePgnEloCap ? (options?.pgnElo ?? found?.pgnElo) : undefined;

  // Dynamic current game context up to 45% + saved profile (protecting rare event-based traits)
  const priorMoves = options?.evaluatedMovesBeforeTakeover ?? [];
  const playerPriorMoves = priorMoves.filter((m) => m.color === side);
  const useBlend = Boolean(botConfig.useDynamicContextBlend) && playerPriorMoves.length >= 3;
  const currContextWeight = useBlend ? clamp(0.45 * (playerPriorMoves.length / 10), 0, 0.45) : 0;
  const savedWeight = 1 - currContextWeight;

  const liveSubProfile = useBlend
    ? buildPlayerStyleProfile(
        found?.playerName || (side === 'w' ? 'Белые в партии' : 'Чёрные в партии'),
        priorMoves,
        side
      )
    : null;

  // Performance-driven Elo anchor (no PGN distortion unless legacy toggle explicitly enabled)
  const manualElo = baselineEloFromAccuracy(targetAcc);
  const savedPerfElo = found ? found.estimatedElo : manualElo;
  const savedLiteralElo = found ? (found.literalElo ?? found.estimatedElo) : manualElo;
  const blendedPerfElo = liveSubProfile
    ? liveSubProfile.estimatedElo * currContextWeight + savedPerfElo * savedWeight
    : savedPerfElo;

  let effectiveElo = blendedPerfElo;
  if (botConfig.usePgnEloCap && pgnElo && Number.isFinite(pgnElo) && pgnElo >= 300) {
    const anchored = pgnElo * 0.8 + blendedPerfElo * 0.2;
    effectiveElo = clamp(anchored, pgnElo - 150, pgnElo + 170);
  } else if (profileId === 'custom' && !useBlend) {
    effectiveElo = manualElo;
  }
  effectiveElo = Math.round(clamp(effectiveElo, 400, 2850) / 10) * 10;

  const literalElo = Math.round(
    clamp(
      liveSubProfile
        ? (liveSubProfile.literalElo ?? liveSubProfile.estimatedElo) * currContextWeight +
            savedLiteralElo * savedWeight
        : savedLiteralElo,
      effectiveElo,
      2850
    ) / 10
  ) * 10;

  // Missing traits (0/3 samples) inherit Elo-calibrated baseline rather than flat 50 / GM defaults
  const eloBaseline = getEloBaselineTraits(effectiveElo);
  const resolvedTraits = { ...eloBaseline } as Record<TraitKey, number>;

  for (const k of Object.keys(eloBaseline) as TraitKey[]) {
    const baseTraitVal = found
      ? found.traits[k]?.value ?? eloBaseline[k]
      : manualTraits[k] ?? eloBaseline[k];
    const liveMetric = liveSubProfile?.traits[k];
    const liveTraitVal = liveMetric?.value ?? null;

    if (liveTraitVal !== null && currContextWeight > 0) {
      if (EVENT_BASED_TRAITS.has(k)) {
        const hasRealSamples =
          liveMetric && liveMetric.samples >= Math.max(2, liveMetric.minSamples);
        const evWeight = hasRealSamples ? Math.min(0.25, currContextWeight) : 0;
        resolvedTraits[k] = Math.round(
          liveTraitVal * evWeight + baseTraitVal * (1 - evWeight)
        );
      } else {
        resolvedTraits[k] = Math.round(liveTraitVal * currContextWeight + baseTraitVal * savedWeight);
      }
    } else {
      resolvedTraits[k] = baseTraitVal;
    }
  }

  // Closest-to-original accuracy: drive directly from resolved profile's calibratedAccuracy
  let baseAccuracy = found ? found.calibratedAccuracy : targetAcc;
  if (liveSubProfile && currContextWeight > 0) {
    baseAccuracy = Number(
      (liveSubProfile.calibratedAccuracy * currContextWeight + baseAccuracy * savedWeight).toFixed(1)
    );
  }
  if (botConfig.usePgnEloCap) {
    const eloCapAcc = expectedAccuracyForElo(effectiveElo);
    baseAccuracy = Number(Math.min(baseAccuracy, eloCapAcc + 3.5).toFixed(1));
  }

  let styleOffset = found ? found.styleAccuracyOffset : 2.5;
  if (!found) {
    let energy = 0;
    for (const k of Object.keys(resolvedTraits) as TraitKey[]) {
      energy += Math.abs(resolvedTraits[k] - 50) * 0.035;
    }
    styleOffset = Number(Math.min(8, 2 + energy).toFixed(1));
  }

  const compensationFactor = clamp((effectiveElo - 1350) / 650, 0, 1);
  const appliedOffset = botConfig.compensateStylePenalty
    ? Number((styleOffset * compensationFactor).toFixed(1))
    : 0;
  const effectiveTargetAccuracy = Math.min(99, Number((baseAccuracy + appliedOffset).toFixed(1)));

  const humanityScore = computeHumanityScore(
    effectiveElo,
    resolvedTraits.calculationConsistency,
    resolvedTraits.blunderComplexity
  );

  const modeTag =
    profileMode === 'prime'
      ? selection?.activeVariant?.id && selection.activeVariant.id !== 'unified'
        ? `Прайм · ${selection.activeVariant.profile.title}`
        : 'Прайм'
      : profileMode === 'tilt'
        ? selection?.activeVariant?.id && selection.activeVariant.id !== 'unified'
          ? `Тильт · ${selection.activeVariant.profile.title}`
          : 'Тильт'
        : profileMode === 'custom'
          ? `Свой выбор (${selection?.contributions.length ?? 0})`
          : undefined;

  return {
    traits: resolvedTraits,
    baseAccuracy,
    effectiveTargetAccuracy,
    styleOffset: appliedOffset,
    effectiveElo,
    literalElo,
    humanityScore,
    currContextWeight,
    pgnEloUsed: pgnElo,
    label: rawFound
      ? modeTag
        ? `${rawFound.playerName} (${modeTag})`
        : rawFound.playerName
      : 'Пользовательский профиль',
    mode: profileMode,
    variantLabel: modeTag,
    variantContributions: selection?.contributions ?? [],
    resolvedProfile: found,
  };
}

function scoreCandidateStyleAlignment(
  fenBefore: string,
  line: EngineLine,
  color: 'w' | 'b',
  traits: Record<TraitKey, number>,
  context: {
    approxPieces: number;
    bestWin: number;
    bestHasForcedMate: boolean;
    maxSpotMateDepth: number;
    effectiveElo: number;
    humanityScore: number;
    enableTunnelVision: boolean;
    lastMove?: { from: string; to: string } | null;
  }
): { bonus: number; tags: string[]; fenAfter: string } {
  const uci = line.pvUci[0];
  if (!uci || uci.length < 4) return { bonus: 0, tags: [], fenAfter: fenBefore };

  const chess = new Chess(fenBefore);
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci[4] : undefined;
  const moved = chess.move({ from, to, promotion });
  if (!moved) return { bonus: 0, tags: [], fenAfter: fenBefore };

  const fenAfter = chess.fen();
  const tags: string[] = [];
  let bonus = 0;

  const isEndgame = context.approxPieces <= 12;
  const isWinning = context.bestWin >= 74;
  const moverMate = line.mate !== null ? (color === 'w' ? line.mate : -line.mate) : null;
  const givesCheck = chess.inCheck();

  // Priority 1: Elo-gated forced mate recognition (spot #1-#2 reliably, ignore deep #8-#15 nets at 600 Elo)
  if (context.bestHasForcedMate) {
    if (moverMate !== null && moverMate > 0 && moverMate <= context.maxSpotMateDepth) {
      bonus += 13 - Math.min(10, moverMate * 1.1);
      tags.push(`мат в ${moverMate}`);
      return { bonus, tags, fenAfter };
    } else if (moverMate !== null && moverMate > 0 && context.effectiveElo >= 1350) {
      // Mid-high players still lean toward mate lines gently
      bonus += 3.0;
    } else if ((moverMate === null || moverMate <= 0) && context.maxSpotMateDepth >= 10) {
      bonus -= 9;
    }
  }

  // Priority 2: Winning endgame discipline (only tight at >= 1500 Elo; still discourage empty spite checks)
  const endgameDisciplineScale = clamp((context.effectiveElo - 550) / 1450, 0.25, 1);
  if (isEndgame && isWinning) {
    if (givesCheck && !moved.captured) {
      bonus -= 1.6;
    }
    if (moved.promotion) {
      bonus += 4.5 * endgameDisciplineScale;
      tags.push('превращение');
    } else if (moved.piece === 'p') {
      const targetRank = parseInt(to[1], 10);
      const advancement = color === 'w' ? targetRank : 9 - targetRank;
      bonus += (advancement >= 6 ? 2.4 : 1.1) * endgameDisciplineScale;
      if (advancement >= 6) tags.push('проходная');
    }

    const enemyKing = getEnemyKingSquare(fenBefore, color);
    if (moved.piece === 'k' && enemyKing && context.effectiveElo >= 1050) {
      const beforeKing = getFriendlyKingSquare(fenBefore, color);
      if (beforeKing) {
        const tx = to.charCodeAt(0) - 97;
        const ty = parseInt(to[1], 10) - 1;
        const dBefore = Math.hypot(beforeKing.file - enemyKing.file, beforeKing.rank - enemyKing.rank);
        const dAfter = Math.hypot(tx - enemyKing.file, ty - enemyKing.rank);
        if (dAfter < dBefore) {
          bonus += 1.8 * endgameDisciplineScale;
          tags.push('сближение короля');
        }
      }
    }

    if ((moved.piece === 'q' || moved.piece === 'r') && !givesCheck && context.effectiveElo >= 1300) {
      const enemyReplies = chess.moves().length;
      if (enemyReplies <= 4) {
        bonus += 2.2 * endgameDisciplineScale;
        tags.push('ограничение короля');
      }
    }
  }

  // Tunnel Vision factor: penalize quiet opposite-wing prophylactic moves (e.g. h6/b6) at low/mid Elo
  const enemyKing = getEnemyKingSquare(fenBefore, color);
  if (context.enableTunnelVision && context.effectiveElo < 1750) {
    const humanScale = clamp(context.humanityScore / 100, 0, 1);
    const toXY = sqCoords(to);
    const fromXY = sqCoords(from);
    const isQuiet =
      !moved.captured &&
      !givesCheck &&
      !moved.promotion &&
      !moved.flags.includes('k') &&
      !moved.flags.includes('q');

    let minDistToHotspot = 99;
    if (context.lastMove?.to) {
      const lmXY = sqCoords(context.lastMove.to);
      minDistToHotspot = Math.min(
        minDistToHotspot,
        Math.hypot(toXY.file - lmXY.file, toXY.rank - lmXY.rank),
        Math.hypot(fromXY.file - lmXY.file, fromXY.rank - lmXY.rank)
      );
    }
    if (enemyKing) {
      minDistToHotspot = Math.min(
        minDistToHotspot,
        Math.hypot(toXY.file - enemyKing.file, toXY.rank - enemyKing.rank)
      );
    }

    if (isQuiet) {
      const isEdgePawnPush = moved.piece === 'p' && (to[0] === 'a' || to[0] === 'h' || to[0] === 'b' || to[0] === 'g');
      if (minDistToHotspot >= 3.8 && (isEdgePawnPush || minDistToHotspot >= 4.4)) {
        bonus -= humanScale * (isEdgePawnPush ? 5.2 : 3.4);
      }
    } else if (moved.captured || givesCheck || minDistToHotspot <= 2.2) {
      // Intuitive local battle focus
      bonus += humanScale * 1.9;
      if (minDistToHotspot <= 2.2 && !tags.includes('локальный фокус')) {
        tags.push('локальный фокус');
      }
    }
  }

  const checkAggressionScale = isEndgame && isWinning ? 0 : context.bestWin >= 74 ? 0.35 : 1;

  // 1. Exchange appetite
  const exch = traits.exchangeAppetite ?? 50;
  if (moved.captured) {
    const bias = (exch - 50) / 50;
    bonus += bias * 2.4;
    if (isWinning && moved.piece !== 'p') {
      bonus += 0.7;
    }
    if (bias > 0.2) tags.push('размен');
  }

  // 2. Early castling
  const cast = traits.earlyCastling ?? 50;
  if (moved.flags.includes('k') || moved.flags.includes('q')) {
    const bias = (cast - 30) / 70;
    bonus += Math.max(0.4, bias * 3.8);
    tags.push('рокировка');
  }

  // 3. Pawn structure care
  const pawnCare = traits.pawnStructureCare ?? 50;
  const defDelta = countPawnDefects(fenAfter, color) - countPawnDefects(fenBefore, color);
  if (defDelta > 0) {
    bonus -= ((pawnCare - 40) / 60) * 2.2;
  } else if (moved.piece === 'p' && defDelta <= 0 && pawnCare > 60) {
    bonus += 0.9;
    tags.push('пешечная структура');
  }

  // 4. King aggression
  const aggr = traits.kingAggression ?? 50;
  if (enemyKing) {
    const fx = from.charCodeAt(0) - 97;
    const fy = parseInt(from[1], 10) - 1;
    const tx = to.charCodeAt(0) - 97;
    const ty = parseInt(to[1], 10) - 1;
    const dBefore = Math.hypot(fx - enemyKing.file, fy - enemyKing.rank);
    const dAfter = Math.hypot(tx - enemyKing.file, ty - enemyKing.rank);
    const aggrBias = (aggr - 50) / 50;
    if (dAfter < dBefore && !(isEndgame && isWinning)) {
      bonus += aggrBias * 2.0 * checkAggressionScale;
      if (aggrBias > 0.25 && checkAggressionScale > 0.5) tags.push('давление на короля');
    }
    if (givesCheck && checkAggressionScale > 0) {
      bonus += aggrBias * 1.8 * checkAggressionScale;
      if (aggrBias > 0.2) tags.push('шах');
    }
  }

  // 5. Non-obvious tactics (suppressed naturally when Elo < 1200 unless trait is super high)
  const nonObv = traits.nonObviousTactics ?? 50;
  const nonObvScale = clamp((context.effectiveElo - 700) / 1100, 0.2, 1);
  if (!moved.captured && !givesCheck && line.pvUci.length >= 4 && nonObv > 56) {
    bonus += ((nonObv - 50) / 50) * 1.8 * nonObvScale;
    if (line.multipv >= 2) tags.push('неочевидный ресурс');
  }

  // 6. Piece activity & centralization
  const activity = traits.pieceActivity ?? 50;
  const tx = to.charCodeAt(0) - 97;
  const ty = parseInt(to[1], 10) - 1;
  const centerDist = Math.hypot(tx - 3.5, ty - 3.5);
  if (centerDist <= 2.2 && activity > 56) {
    bonus += ((activity - 50) / 50) * 1.2;
    if (centerDist <= 1.5) tags.push('центр');
  }

  // 7. Initiative drive & sacrificial boldness
  const init = traits.initiativeDrive ?? 50;
  if ((moved.captured || (givesCheck && checkAggressionScale > 0)) && init > 56) {
    bonus += ((init - 50) / 50) * 1.4 * (moved.captured ? 1 : checkAggressionScale);
    if (!tags.includes('инициатива') && (moved.captured || checkAggressionScale > 0.5)) {
      tags.push('инициатива');
    }
  }

  const sac = traits.sacrificialBoldness ?? 50;
  if (!isWinning && sac > 58 && line.multipv >= 2 && chess.isAttacked(to as Parameters<Chess['isAttacked']>[0], color === 'w' ? 'b' : 'w')) {
    bonus += ((sac - 50) / 50) * 1.3;
    tags.push('смелый риск');
  }

  return { bonus, tags, fenAfter };
}

export async function chooseAdaptiveBotMove(params: {
  fen: string;
  side: 'w' | 'b';
  botConfig: BotConfig;
  dbConfig: DatabaseQueryConfig;
  profiles: PlayerStyleProfile[];
  plyNumber: number;
  recentFens?: string[];
  pgnElo?: number;
  opponentPgnElo?: number;
  evaluatedMovesBeforeTakeover?: EvaluatedMove[];
  lastMove?: { from: string; to: string } | null;
}): Promise<BotMoveDecision> {
  const {
    fen,
    side,
    botConfig,
    dbConfig,
    profiles,
    plyNumber,
    recentFens = [],
    pgnElo,
    opponentPgnElo,
    evaluatedMovesBeforeTakeover,
    lastMove,
  } = params;

  const ctx = resolveBotTraits(botConfig, side, profiles, {
    pgnElo,
    opponentPgnElo,
    evaluatedMovesBeforeTakeover,
  });

  const {
    traits,
    effectiveTargetAccuracy,
    styleOffset,
    effectiveElo,
    humanityScore,
    currContextWeight,
    label,
  } = ctx;

  const visitedFenCounts = new Map<string, number>();
  for (const f of recentFens) {
    const key = fenPositionKey(f);
    visitedFenCounts.set(key, (visitedFenCounts.get(key) ?? 0) + 1);
  }
  const currentKey = fenPositionKey(fen);
  if (!visitedFenCounts.has(currentKey)) {
    visitedFenCounts.set(currentKey, 1);
  }

  // Step 1A: Player Opening Memory with sharpened frequency distribution p^k
  if (botConfig.usePlayerOpeningMemory !== false && plyNumber <= 24) {
    const profileId = side === 'w' ? botConfig.whiteProfileId : botConfig.blackProfileId;
    const foundProfile = profileId !== 'custom' ? profiles.find((p) => p.id === profileId) : undefined;
    const memoryPlayerName =
      foundProfile?.playerName?.replace(/\s*\((Белые|Чёрные) из партии\)$/, '').trim() || '';

    if (memoryPlayerName) {
      try {
        const sharpeningK = botConfig.openingSharpeningPower ?? 2.2;
        const memory = await queryPlayerOpeningMemory(
          fen,
          memoryPlayerName,
          side,
          sharpeningK
        );
        if (memory && memory.candidates.length > 0 && memory.totalPositions >= 1) {
          const viableCandidates =
            effectiveElo >= 2000
              ? memory.candidates.filter((c) => c.rawCount >= 2 || c.sharpenedProb >= 0.45)
              : memory.candidates;

          if (viableCandidates.length > 0) {
            const sumP = viableCandidates.reduce((s, c) => s + c.sharpenedProb, 0);
            let roll = Math.random() * sumP;
            let chosen = viableCandidates[0];
            for (const c of viableCandidates) {
              roll -= c.sharpenedProb;
              if (roll <= 0) {
                chosen = c;
                break;
              }
            }
            return {
              uci: chosen.uci,
              san: chosen.san,
              source: 'database',
              bookGamesCount: chosen.rawCount,
              openingName: `Репертуар ${memory.playerName}`,
              effectiveTargetAccuracy,
              effectiveElo,
              humanityScore,
              explanation: `Любимый дебют ${memory.playerName} (${memory.source === 'online' ? 'Lichess' : memory.source === 'hybrid' ? 'Lichess + база' : 'база'}): ${chosen.san} — ${(chosen.sharpenedProb * 100).toFixed(1)}% (сырая ${chosen.rawPct.toFixed(0)}%, k=${sharpeningK.toFixed(1)}).`,
            };
          }
        }
      } catch {
        // continue to general book / engine
      }
    }
  }

  // Step 1B: Check Opening Book from selected Elo database if enabled
  let bookExhausted = false;
  if (botConfig.useOpeningBookFromDb && plyNumber <= 36) {
    try {
      const explorer = await queryOpeningExplorer(fen, dbConfig);
      if (explorer.moves.length > 0 && explorer.totalGames > 0) {
        let chosen = explorer.moves[0];
        if (botConfig.bookMoveMode === 'weighted_top3' && explorer.moves.length > 1) {
          const pool = explorer.moves.slice(0, 3);
          const totalPool = pool.reduce((s, m) => s + m.total, 0);
          let roll = Math.random() * totalPool;
          for (const candidate of pool) {
            roll -= candidate.total;
            if (roll <= 0) {
              chosen = candidate;
              break;
            }
          }
        }
        return {
          uci: chosen.uci,
          san: chosen.san,
          source: 'database',
          bookGamesCount: chosen.total,
          openingName: explorer.opening?.name,
          effectiveTargetAccuracy,
          effectiveElo,
          humanityScore,
          explanation: `Книжный ход базы (${dbConfig.minElo}–${dbConfig.maxElo} Elo): встретился в ${chosen.total.toLocaleString('ru-RU')} партиях.`,
        };
      }
      bookExhausted = true;
    } catch {
      bookExhausted = true;
    }
  }

  const boardClean = fen.split(' ')[0];
  const approxPieces = boardClean.replace(/[^pnbrqkPNBRQK]/g, '').length;
  const multiPvCount =
    effectiveElo < 1200 ? 10 : effectiveElo < 1800 ? 8 : effectiveElo < 2300 ? 6 : 4;
  const searchDepth =
    effectiveElo < 900
      ? 9
      : effectiveElo < 1500
        ? 10
        : effectiveElo < 1900
          ? 11
          : effectiveElo < 2200
            ? 12
            : effectiveElo < 2450
              ? 13
              : effectiveElo < 2650
                ? 14
                : 15;

  // Step 2: Stockfish Multi-PV evaluation
  const engineLines = await stockfishService.evaluatePosition(fen, searchDepth, multiPvCount);
  if (engineLines.length === 0) {
    const chess = new Chess(fen);
    const fallback = chess.moves({ verbose: true })[0];
    return {
      uci: `${fallback.from}${fallback.to}${fallback.promotion ?? ''}`,
      san: fallback.san,
      source: 'engine',
      bookExhausted,
      effectiveTargetAccuracy,
      effectiveElo,
      humanityScore,
      explanation: 'Резервный легальный ход.',
    };
  }

  const complexity = computePositionComplexity(fen, engineLines, side);
  const bestWin = getMoverWinProb(engineLines[0].cp, engineLines[0].mate, side);
  const bestHasForcedMate =
    engineLines[0].mate !== null && (side === 'w' ? engineLines[0].mate > 0 : engineLines[0].mate < 0);
  const bestMateMoves = bestHasForcedMate && engineLines[0].mate !== null ? Math.abs(engineLines[0].mate) : null;
  const maxSpotMateDepth = maxSpotMateDepthForElo(effectiveElo);

  // Closest-to-original accuracy error budget blending performance Elo + calibrated accuracy
  const highEloFactor = clamp((effectiveElo - 2100) / 550, 0, 1);
  const eloRatio = clamp((2450 - effectiveElo) / 2000, 0, 1);
  const eloTolerance =
    highEloFactor > 0
      ? 0.35 + (1 - highEloFactor) * 0.65
      : 0.85 + Math.pow(eloRatio, 1.25) * 16.5;
  const accTolerance = Math.max(0.28, (100 - effectiveTargetAccuracy) * (0.44 - highEloFactor * 0.16));
  let allowedLoss = botConfig.usePgnEloCap
    ? eloTolerance * 0.7 + accTolerance * 0.3
    : eloTolerance * 0.32 + accTolerance * 0.68;

  const composure = traits.complexityComposure ?? 50;
  const blunderComplexity = traits.blunderComplexity ?? 55;
  const consistency = traits.calculationConsistency ?? 50;

  // Explicit Elo-based opening discipline (higher Elo -> far fewer opening inaccuracies even before traits)
  if (plyNumber <= 16) {
    const opEloTightness = clamp(1.22 - ((effectiveElo - 600) / 1900) * 0.88, 0.30, 1.22);
    const opDisc = traits.openingDiscipline ?? 50;
    allowedLoss *= opEloTightness * (1.08 - (opDisc / 100) * 0.32);
  }

  if (complexity < 38 && blunderComplexity >= 62 && effectiveElo >= 1200) {
    allowedLoss *= 0.55;
  } else if (complexity >= 55) {
    allowedLoss *= 1.32 - (composure / 100) * 0.65;
  }

  if (effectiveElo >= 2300) {
    allowedLoss = Math.min(allowedLoss, 1.35 - highEloFactor * 0.65);
  }

  if (bestWin < 42) {
    const def = traits.defensiveResilience ?? 50;
    allowedLoss *= 1.28 - (def / 100) * 0.55;
  } else if (bestWin >= 68) {
    const conv = traits.advantageConversion ?? 50;
    allowedLoss *= 1.22 - (conv / 100) * 0.55;
  }

  if (approxPieces <= 12) {
    const endgameSkill = traits.endgameTechnique ?? 50;
    allowedLoss *= 1.22 - (endgameSkill / 100) * 0.55;
  }

  allowedLoss *= 1.18 - (consistency / 100) * 0.32;

  // Overconfidence / Relaxation factor when clearly ahead (Win% >= 78%) on amateur Elo
  let overconfidentActive = false;
  const lowEloFactor = clamp((1750 - effectiveElo) / 1300, 0, 1);
  if (botConfig.enableOverconfidence && bestWin >= 78 && lowEloFactor > 0.08) {
    const convWeakness = 1 - clamp((traits.advantageConversion - 15) / 85, 0, 1);
    const relaxMult = 1 + lowEloFactor * (0.45 + convWeakness * 0.55);
    allowedLoss *= relaxMult;
    overconfidentActive = true;
  }

  // Soft Elo-scaled forced mate & winning-endgame limits (NEVER clamp #-11 at 550 Elo!)
  if (bestHasForcedMate && bestMateMoves !== null) {
    if (bestMateMoves <= maxSpotMateDepth) {
      const mateBudget = bestMateMoves === 1 ? 0.5 : 1.4 + lowEloFactor * 2.5;
      allowedLoss = Math.min(allowedLoss, mateBudget);
    }
    // Deep mates beyond Elo horizon remain open to natural Win% tolerance!
  } else if (bestWin >= 80 && approxPieces <= 12 && effectiveElo >= 1650) {
    allowedLoss = Math.min(allowedLoss, 2.5 + clamp((2100 - effectiveElo) / 450, 0, 1) * 2.5);
  }

  const overBudgetSlope =
    effectiveElo >= 2200 ? 5.2 : effectiveElo >= 1650 ? 3.5 : effectiveElo >= 1100 ? 2.2 : 1.35;

  const scoredCandidates = engineLines.map((line, idx) => {
    const win = getMoverWinProb(line.cp, line.mate, side);
    const loss = Math.max(0, bestWin - win);
    const { bonus, tags, fenAfter } = scoreCandidateStyleAlignment(fen, line, side, traits, {
      approxPieces,
      bestWin,
      bestHasForcedMate,
      maxSpotMateDepth,
      effectiveElo,
      humanityScore,
      enableTunnelVision: botConfig.enableTunnelVision,
      lastMove,
    });

    const nextKey = fenPositionKey(fenAfter);
    const repeatCount = visitedFenCounts.get(nextKey) ?? 0;
    let repetitionPenalty = 0;

    if (repeatCount >= 2) {
      if (bestWin >= 46) {
        repetitionPenalty = 1000;
      } else if (bestWin < 34) {
        repetitionPenalty = -14;
      }
    } else if (repeatCount === 1) {
      if (bestWin >= 56) {
        repetitionPenalty = 65;
      } else if (bestWin >= 46) {
        repetitionPenalty = 24;
      } else if (bestWin < 34) {
        repetitionPenalty = -6;
      }
    }

    const overBudgetPenalty =
      loss > allowedLoss
        ? (loss - allowedLoss) * overBudgetSlope + allowedLoss * 0.4
        : loss * 0.4;
    const totalScore = bonus - overBudgetPenalty - repetitionPenalty;

    return {
      line,
      pvIndex: idx + 1,
      loss,
      bonus,
      tags,
      repeatCount,
      totalScore,
    };
  });

  scoredCandidates.sort((a, b) => b.totalScore - a.totalScore);

  // Probabilistic Boltzmann / Softmax selection across Multi-PV lines scaled by Elo temperature
  let temperature =
    highEloFactor > 0
      ? 0.08 + (1 - highEloFactor) * 0.27
      : 0.35 + Math.pow(eloRatio, 1.35) * 6.2;
  temperature *= 1.18 - (consistency / 100) * 0.34;
  if (overconfidentActive) {
    temperature *= 1.32;
  }

  // Filter out 3-fold repetition traps or extreme unforced collapses when safe alternatives exist
  const viablePool = scoredCandidates.filter((c) => c.repeatCount < 2 || bestWin < 46);
  const pool = viablePool.length > 0 ? viablePool : scoredCandidates;

  const maxScore = pool[0].totalScore;
  const weights = pool.map((c) => Math.exp(clamp((c.totalScore - maxScore) / Math.max(0.25, temperature), -20, 0)));
  const weightSum = weights.reduce((s, w) => s + w, 0);

  let topChoice = pool[0];
  if (weightSum > 0 && pool.length > 1) {
    let roll = Math.random() * weightSum;
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll <= 0) {
        topChoice = pool[i];
        break;
      }
    }
  }

  // Safety net: if even sampled candidate triggers repetition while winning, pick non-repeating legal move
  if (topChoice.repeatCount >= 1 && bestWin >= 60) {
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    for (const lm of legal) {
      const probe = new Chess(fen);
      probe.move(lm);
      const rk = fenPositionKey(probe.fen());
      if ((visitedFenCounts.get(rk) ?? 0) === 0) {
        const matched = scoredCandidates.find(
          (c) => c.line.pvUci[0] === `${lm.from}${lm.to}${lm.promotion ?? ''}`
        );
        if (matched && matched.loss <= Math.max(16, allowedLoss * 1.4)) {
          topChoice = matched;
          break;
        }
      }
    }
  }

  const chosenUci = topChoice.line.pvUci[0];
  const chosenSan = topChoice.line.pvSan[0] || chosenUci;

  const reasons: string[] = [];
  if (topChoice.pvIndex > 1) {
    reasons.push(`${topChoice.pvIndex}-я линия по температуре ~${effectiveElo} Elo`);
  }
  if (overconfidentActive) {
    reasons.push('расслабление при перевесе');
  }
  if (topChoice.tags.length > 0) {
    reasons.push(topChoice.tags.join(', '));
  }
  if (currContextWeight > 0) {
    const pctCurr = Math.round(currContextWeight * 100);
    reasons.push(`контекст ${pctCurr}/${100 - pctCurr}`);
  }
  const styleDesc = reasons.length > 0 ? reasons.join(' · ') : 'баланс рейтинга и стиля';
  const compNote = styleOffset > 0 ? `, компенсация +${styleOffset}%` : '';

  return {
    uci: chosenUci,
    san: chosenSan,
    source: 'engine',
    bookExhausted,
    effectiveTargetAccuracy,
    effectiveElo,
    humanityScore,
    explanation: `Бот (${label}, ~${effectiveElo} Elo, чел. ${humanityScore}%${compNote}): ${styleDesc}; потеря ${topChoice.loss.toFixed(1)}% Win.`,
  };
}
