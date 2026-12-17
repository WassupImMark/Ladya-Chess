import { Chess } from 'chess.js';
import {
  BotConfig,
  DatabaseQueryConfig,
  EngineLine,
  PlayerStyleProfile,
  TraitKey,
} from '../types/chess';
import {
  computePositionComplexity,
  getMoverWinProb,
} from '../utils/classifications';
import { queryOpeningExplorer } from './databaseApi';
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

function scoreCandidateStyleAlignment(
  fenBefore: string,
  line: EngineLine,
  color: 'w' | 'b',
  traits: Record<TraitKey, number>,
  context: {
    approxPieces: number;
    bestWin: number;
    bestHasForcedMate: boolean;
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

  // Priority 1: Forced mate conversion — always take the shortest mate without pointless style detours
  if (context.bestHasForcedMate) {
    if (moverMate !== null && moverMate > 0) {
      bonus += 14 - Math.min(11, moverMate * 0.75);
      tags.push(`мат в ${moverMate}`);
    } else {
      bonus -= 12;
    }
    return { bonus, tags, fenAfter };
  }

  // Priority 2: Winning endgame discipline — avoid empty spite checks, advance pawns, bring King, restrict enemy King
  if (isEndgame && isWinning) {
    const givesCheck = chess.inCheck();
    if (givesCheck && !moved.captured) {
      // Discourage aimless checking in won endgames when quiet squeezing/mate prep exists
      bonus -= 1.8;
    }
    if (moved.promotion) {
      bonus += 5.0;
      tags.push('превращение');
    } else if (moved.piece === 'p') {
      const targetRank = parseInt(to[1], 10);
      const advancement = color === 'w' ? targetRank : 9 - targetRank;
      if (advancement >= 6) {
        bonus += 3.0;
        tags.push('проходная');
      } else {
        bonus += 1.5;
      }
    }

    const enemyKing = getEnemyKingSquare(fenBefore, color);
    if (moved.piece === 'k' && enemyKing) {
      const beforeKing = getFriendlyKingSquare(fenBefore, color);
      if (beforeKing) {
        const tx = to.charCodeAt(0) - 97;
        const ty = parseInt(to[1], 10) - 1;
        const dBefore = Math.hypot(beforeKing.file - enemyKing.file, beforeKing.rank - enemyKing.rank);
        const dAfter = Math.hypot(tx - enemyKing.file, ty - enemyKing.rank);
        if (dAfter < dBefore) {
          bonus += 2.2;
          tags.push('сближение короля');
        }
      }
    }

    if ((moved.piece === 'q' || moved.piece === 'r') && !givesCheck) {
      const enemyReplies = chess.moves().length;
      if (enemyReplies <= 4) {
        bonus += 2.6;
        tags.push('ограничение короля');
      } else if (enemyReplies <= 7) {
        bonus += 1.2;
      }
    }
  }

  const checkAggressionScale = isEndgame && isWinning ? 0 : context.bestWin >= 74 ? 0.25 : 1;

  // 1. Exchange appetite
  const exch = traits.exchangeAppetite ?? 50;
  if (moved.captured) {
    const bias = (exch - 50) / 50; // -1..+1
    bonus += bias * 2.6;
    if (isWinning && moved.piece !== 'p') {
      bonus += 0.9; // Simplifying when ahead is solid chess
    }
    if (bias > 0.2) tags.push('размен');
  } else if (exch > 65 && !isWinning) {
    bonus -= 0.4;
  }

  // 2. Early castling
  const cast = traits.earlyCastling ?? 50;
  if (moved.flags.includes('k') || moved.flags.includes('q')) {
    const bias = (cast - 30) / 70;
    bonus += Math.max(0.5, bias * 4.2);
    tags.push('рокировка');
  }

  // 3. Pawn structure care
  const pawnCare = traits.pawnStructureCare ?? 50;
  const defDelta = countPawnDefects(fenAfter, color) - countPawnDefects(fenBefore, color);
  if (defDelta > 0) {
    bonus -= ((pawnCare - 40) / 60) * 2.4;
  } else if (moved.piece === 'p' && defDelta <= 0 && pawnCare > 60) {
    bonus += 1.1;
    tags.push('пешечная структура');
  }

  // 4. King aggression
  const aggr = traits.kingAggression ?? 50;
  const enemyKing = getEnemyKingSquare(fenBefore, color);
  if (enemyKing) {
    const fx = from.charCodeAt(0) - 97;
    const fy = parseInt(from[1], 10) - 1;
    const tx = to.charCodeAt(0) - 97;
    const ty = parseInt(to[1], 10) - 1;
    const dBefore = Math.hypot(fx - enemyKing.file, fy - enemyKing.rank);
    const dAfter = Math.hypot(tx - enemyKing.file, ty - enemyKing.rank);
    const aggrBias = (aggr - 50) / 50;
    if (dAfter < dBefore && !(isEndgame && isWinning)) {
      bonus += aggrBias * 2.2 * checkAggressionScale;
      if (aggrBias > 0.25 && checkAggressionScale > 0.5) tags.push('давление на короля');
    }
    if (chess.inCheck() && checkAggressionScale > 0) {
      bonus += aggrBias * 2.0 * checkAggressionScale;
      if (aggrBias > 0.2) tags.push('шах');
    }
  }

  // 5. Non-obvious tactics (quiet sharp move or non-trivial multi-move PV)
  const nonObv = traits.nonObviousTactics ?? 50;
  if (!moved.captured && !chess.inCheck() && line.pvUci.length >= 4 && nonObv > 58) {
    bonus += ((nonObv - 50) / 50) * 1.8;
    if (line.multipv >= 2) tags.push('неочевидный ресурс');
  }

  // 6. Piece activity & centralization
  const activity = traits.pieceActivity ?? 50;
  const tx = to.charCodeAt(0) - 97;
  const ty = parseInt(to[1], 10) - 1;
  const centerDist = Math.hypot(tx - 3.5, ty - 3.5);
  if (centerDist <= 2.2 && activity > 58) {
    bonus += ((activity - 50) / 50) * 1.3;
    if (centerDist <= 1.5) tags.push('центр');
  }

  // 7. Initiative drive & sacrificial boldness
  const init = traits.initiativeDrive ?? 50;
  if ((moved.captured || (chess.inCheck() && checkAggressionScale > 0)) && init > 60) {
    bonus += ((init - 50) / 50) * 1.5 * (moved.captured ? 1 : checkAggressionScale);
    if (!tags.includes('инициатива') && (moved.captured || checkAggressionScale > 0.5)) {
      tags.push('инициатива');
    }
  }

  const sac = traits.sacrificialBoldness ?? 50;
  if (!isWinning && sac > 62 && line.multipv >= 2 && chess.isAttacked(to as Parameters<Chess['isAttacked']>[0], color === 'w' ? 'b' : 'w')) {
    bonus += ((sac - 50) / 50) * 1.4;
    tags.push('смелый риск');
  }

  return { bonus, tags, fenAfter };
}

export function resolveBotTraits(
  botConfig: BotConfig,
  side: 'w' | 'b',
  profiles: PlayerStyleProfile[]
): {
  traits: Record<TraitKey, number>;
  baseAccuracy: number;
  styleOffset: number;
  label: string;
} {
  const profileId = side === 'w' ? botConfig.whiteProfileId : botConfig.blackProfileId;
  const manualTraits = side === 'w' ? botConfig.customWhiteTraits : botConfig.customBlackTraits;
  const targetAcc = side === 'w' ? botConfig.whiteTargetAccuracy : botConfig.blackTargetAccuracy;

  if (profileId !== 'custom') {
    const found = profiles.find((p) => p.id === profileId);
    if (found) {
      const resolved = { ...manualTraits } as Record<TraitKey, number>;
      for (const k of Object.keys(found.traits) as TraitKey[]) {
        resolved[k] = found.traits[k]?.value ?? manualTraits[k] ?? 50;
      }
      return {
        traits: resolved,
        baseAccuracy: targetAcc || found.calibratedAccuracy,
        styleOffset: found.styleAccuracyOffset,
        label: found.playerName,
      };
    }
  }

  let energy = 0;
  for (const k of Object.keys(manualTraits) as TraitKey[]) {
    energy += Math.abs((manualTraits[k] ?? 50) - 50) * 0.035;
  }
  return {
    traits: manualTraits,
    baseAccuracy: targetAcc,
    styleOffset: Number(Math.min(8, 2 + energy).toFixed(1)),
    label: 'Пользовательский профиль',
  };
}

export async function chooseAdaptiveBotMove(params: {
  fen: string;
  side: 'w' | 'b';
  botConfig: BotConfig;
  dbConfig: DatabaseQueryConfig;
  profiles: PlayerStyleProfile[];
  plyNumber: number;
  recentFens?: string[];
}): Promise<BotMoveDecision> {
  const { fen, side, botConfig, dbConfig, profiles, plyNumber, recentFens = [] } = params;
  const { traits, baseAccuracy, styleOffset, label } = resolveBotTraits(botConfig, side, profiles);

  const visitedFenCounts = new Map<string, number>();
  for (const f of recentFens) {
    const key = fenPositionKey(f);
    visitedFenCounts.set(key, (visitedFenCounts.get(key) ?? 0) + 1);
  }
  const currentKey = fenPositionKey(fen);
  if (!visitedFenCounts.has(currentKey)) {
    visitedFenCounts.set(currentKey, 1);
  }

  const effectiveTargetAccuracy = botConfig.compensateStylePenalty
    ? Math.min(99, Number((baseAccuracy + styleOffset).toFixed(1)))
    : baseAccuracy;

  // Step 1: Check Opening Book from selected Elo database if enabled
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
  const multiPvCount = approxPieces <= 14 ? 8 : 6;

  // Step 2: Stockfish Multi-PV adaptive style evaluation
  const engineLines = await stockfishService.evaluatePosition(fen, 11, multiPvCount);
  if (engineLines.length === 0) {
    const chess = new Chess(fen);
    const fallback = chess.moves({ verbose: true })[0];
    return {
      uci: `${fallback.from}${fallback.to}${fallback.promotion ?? ''}`,
      san: fallback.san,
      source: 'engine',
      bookExhausted,
      effectiveTargetAccuracy,
      explanation: 'Резервный легальный ход.',
    };
  }

  const complexity = computePositionComplexity(fen, engineLines, side);
  const bestWin = getMoverWinProb(engineLines[0].cp, engineLines[0].mate, side);
  const bestHasForcedMate =
    engineLines[0].mate !== null && (side === 'w' ? engineLines[0].mate > 0 : engineLines[0].mate < 0);

  const baseTolerance = Math.max(0.4, (100 - effectiveTargetAccuracy) * 0.42);
  const composure = traits.complexityComposure ?? 50;
  const blunderComplexity = traits.blunderComplexity ?? 55;
  const consistency = traits.calculationConsistency ?? 60;

  let allowedLoss = baseTolerance;
  if (plyNumber <= 16) {
    const opDisc = traits.openingDiscipline ?? 55;
    allowedLoss *= 1.18 - (opDisc / 100) * 0.52;
  }

  if (complexity < 40 && blunderComplexity >= 60) {
    allowedLoss *= 0.45;
  } else if (complexity >= 58) {
    const composureFactor = 1.35 - (composure / 100) * 0.75;
    allowedLoss *= composureFactor;
  }

  // Defensive resilience vs Advantage conversion modulation
  if (bestWin < 42) {
    const def = traits.defensiveResilience ?? 55;
    allowedLoss *= 1.3 - (def / 100) * 0.65;
  } else if (bestWin >= 68) {
    const conv = traits.advantageConversion ?? 60;
    allowedLoss *= 1.25 - (conv / 100) * 0.65;
  }

  // Endgame precision factor
  if (approxPieces <= 12) {
    const endgameSkill = traits.endgameTechnique ?? 55;
    allowedLoss *= 1.25 - (endgameSkill / 100) * 0.65;
  }

  // Consistency narrows random swings
  allowedLoss *= 1.15 - (consistency / 100) * 0.3;

  // In clearly winning endgames or forced mates, never drift far from winning lines
  if (bestHasForcedMate) {
    allowedLoss = Math.min(allowedLoss, 0.8);
  } else if (bestWin >= 80 && approxPieces <= 12 && effectiveTargetAccuracy >= 60) {
    allowedLoss = Math.min(allowedLoss, 2.5);
  }

  const scoredCandidates = engineLines.map((line) => {
    const win = getMoverWinProb(line.cp, line.mate, side);
    const loss = Math.max(0, bestWin - win);
    const { bonus, tags, fenAfter } = scoreCandidateStyleAlignment(fen, line, side, traits, {
      approxPieces,
      bestWin,
      bestHasForcedMate,
    });

    const nextKey = fenPositionKey(fenAfter);
    const repeatCount = visitedFenCounts.get(nextKey) ?? 0;
    let repetitionPenalty = 0;

    if (repeatCount >= 2) {
      // Would trigger immediate 3-fold repetition draw!
      if (bestWin >= 46) {
        repetitionPenalty = 1000;
      } else if (bestWin < 34) {
        repetitionPenalty = -14; // Saving a lost game via perpetual/draw is smart
      }
    } else if (repeatCount === 1) {
      // Returning to an already visited position — avoid aimless shuttling when better or equal
      if (bestWin >= 56) {
        repetitionPenalty = 65;
      } else if (bestWin >= 46) {
        repetitionPenalty = 24;
      } else if (bestWin < 34) {
        repetitionPenalty = -6;
      }
    }

    // Penalize moves exceeding allowed Win% loss budget heavily
    const overBudgetPenalty = loss > allowedLoss ? (loss - allowedLoss) * 3.8 : loss * 0.55;
    const totalScore = bonus - overBudgetPenalty - repetitionPenalty;

    return {
      line,
      loss,
      bonus,
      tags,
      repeatCount,
      totalScore,
    };
  });

  scoredCandidates.sort((a, b) => b.totalScore - a.totalScore);
  let topChoice = scoredCandidates[0];

  // Safety net: if even all Multi-PV candidates happen to repeat and we are winning, search remaining legal moves
  if (topChoice.repeatCount >= 1 && bestWin >= 60) {
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    for (const lm of legal) {
      const probe = new Chess(fen);
      probe.move(lm);
      const rk = fenPositionKey(probe.fen());
      if ((visitedFenCounts.get(rk) ?? 0) === 0) {
        // Check if this legal move is already in engineLines
        const matched = scoredCandidates.find(
          (c) => c.line.pvUci[0] === `${lm.from}${lm.to}${lm.promotion ?? ''}`
        );
        if (matched && matched.loss <= 15) {
          topChoice = matched;
          break;
        }
      }
    }
  }

  const chosenUci = topChoice.line.pvUci[0];
  const chosenSan = topChoice.line.pvSan[0] || chosenUci;

  const styleDesc =
    topChoice.tags.length > 0 ? `черты: ${topChoice.tags.join(', ')}` : 'оптимальный баланс точности и стиля';
  const compText = botConfig.compensateStylePenalty
    ? `компенсированная точность ${effectiveTargetAccuracy}% (+${styleOffset}%)`
    : `целевая точность ${effectiveTargetAccuracy}%`;

  return {
    uci: chosenUci,
    san: chosenSan,
    source: 'engine',
    bookExhausted,
    effectiveTargetAccuracy,
    explanation: `Бот (${label}, ${compText}): ${styleDesc}; потеря оценки ${topChoice.loss.toFixed(1)}% Win.`,
  };
}
