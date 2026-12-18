import { Chess } from 'chess.js';
import {
  EvaluatedMove,
  MoveClass,
  PhaseAccuracies,
  PlayerStyleProfile,
  ProfileGameContribution,
  ProfileLegacyAggregate,
  TraitKey,
  TraitMetric,
} from '../types/chess';
import {
  baselineEloFromAccuracy,
  computeCalibratedAccuracies,
  detectGamePhaseBoundaries,
  estimateLiteralPerformanceElo,
  estimatePerformanceElo,
  expectedAccuracyForElo,
  moveAccuracyFromWinLoss,
  ORDERED_MOVE_CLASSES,
} from './classifications';

export interface TraitMetaDef {
  label: string;
  description: string;
  minSamples: number;
  botEffectHint: string;
  category: 'tactics' | 'positional' | 'psychology' | 'phases';
}

export const TRAIT_DEFINITIONS: Record<TraitKey, TraitMetaDef> = {
  // Tactics & Initiative
  nonObviousTactics: {
    label: 'Неочевидные тактики',
    description: 'Нахождение тихих промежуточных ходов, скрытых связок, отвлечений и бриллиантов.',
    minSamples: 3,
    botEffectHint: 'Склоняет бота к жертвам и неочевидным тактическим линиям из Multi-PV.',
    category: 'tactics',
  },
  tacticalDepth: {
    label: 'Глубина расчёта тактик',
    description: 'Точность реализации сложных многоходовых тактических ударов в напряжённых позициях.',
    minSamples: 3,
    botEffectHint: 'Увеличивает точность бота именно в острых тактических позициях.',
    category: 'tactics',
  },
  sacrificialBoldness: {
    label: 'Смелость и жертвы',
    description: 'Готовность жертвовать материал или игнорировать угрозу ради атаки и компенсации.',
    minSamples: 4,
    botEffectHint: 'Поощряет жертвенные продолжения при достаточной компенсации по движку.',
    category: 'tactics',
  },
  initiativeDrive: {
    label: 'Захват инициативы и темпа',
    description: 'Доля ходов с шахами, прямыми нападениями и навязыванием форсированной игры.',
    minSamples: 5,
    botEffectHint: 'Приоритет форсирующим шахам и ходам с прямой угрозой фигурам соперника.',
    category: 'tactics',
  },
  kingAggression: {
    label: 'Давление на короля',
    description: 'Активное нагнетание угроз, шахов и выдвижение фигур в зону вражеского короля.',
    minSamples: 5,
    botEffectHint: 'Предпочитает ходы в сторону короля соперника и пешечные штурмы.',
    category: 'tactics',
  },

  // Positional & Structure
  exchangeAppetite: {
    label: 'Тяга к разменам',
    description: 'Склонность упрощать позицию и разменивать фигуры при наличии выбора.',
    minSamples: 4,
    botEffectHint: 'Повышает приоритет разменных взятий при равенстве оценки.',
    category: 'positional',
  },
  pawnStructureCare: {
    label: 'Пешечные структуры',
    description: 'Бережное отношение к пешечному скелету: минимум сдвоенных и изолированных пешек.',
    minSamples: 5,
    botEffectHint: 'Избегает порчи структуры и ищет здоровые пешечные подрывы.',
    category: 'positional',
  },
  pieceActivity: {
    label: 'Активность и централизация',
    description: 'Вывод фигур к центральным полям и активным горизонталям вместо пассивной обороны.',
    minSamples: 6,
    botEffectHint: 'Тянет фигуры бота к центру d4/e4/d5/e5 и активным диагоналям.',
    category: 'positional',
  },

  // Psychology & Resilience
  complexityComposure: {
    label: 'Стойкость в сложных позициях',
    description: 'Сохранение высокой точности, когда на доске много вариантов и высокая напряжённость.',
    minSamples: 3,
    botEffectHint: 'Снижает вероятность ошибок бота в запутанных миттельшпилях.',
    category: 'psychology',
  },
  blunderComplexity: {
    label: 'Сложность позиций при зевках',
    description: 'В каких позициях происходят ошибки: высокий балл значит ошибки случаются лишь в хаосе.',
    minSamples: 2,
    botEffectHint: 'Бот допускает человеческие неточности только при превышении порога сложности.',
    category: 'psychology',
  },
  defensiveResilience: {
    label: 'Защитная упорность',
    description: 'Умение держать позицию и находить трудные защиты при оценке хуже (Win% < 42%).',
    minSamples: 3,
    botEffectHint: 'Усиливает точность бота в худших позициях ради максимального сопротивления.',
    category: 'psychology',
  },
  advantageConversion: {
    label: 'Реализация перевеса',
    description: 'Методичность в выигранных позициях (Win% ≥ 68%) без упущенных побед и зевков.',
    minSamples: 3,
    botEffectHint: 'Делает бота максимально надёжным при материальном или позиционном перевесе.',
    category: 'psychology',
  },
  calculationConsistency: {
    label: 'Стабильность расчёта',
    description: 'Ровность игры без резких провалов между идеальными ходами и грубыми ошибками.',
    minSamples: 6,
    botEffectHint: 'Уменьшает разброс качества ходов бота по ходу партии.',
    category: 'psychology',
  },

  // Game Phases
  openingDiscipline: {
    label: 'Дебютная дисциплина',
    description: 'Качество и темп первых 8–10 ходов: быстрая мобилизация без ранних неточностей.',
    minSamples: 4,
    botEffectHint: 'Улучшает точность и гармоничность развития в первые 10 ходов.',
    category: 'phases',
  },
  earlyCastling: {
    label: 'Ранняя рокировка',
    description: 'Насколько быстро игрок прячет короля в безопасность в дебюте.',
    minSamples: 1,
    botEffectHint: 'Форсирует рокировку на ранних ходах при первой возможности.',
    category: 'phases',
  },
  endgameTechnique: {
    label: 'Эндшпильная техника',
    description: 'Уровень реализации перевеса и защиты в окончаниях с малым числом фигур.',
    minSamples: 4,
    botEffectHint: 'Регулирует аккуратность игры бота после перехода в эндшпиль.',
    category: 'phases',
  },
};

export const ALL_TRAIT_KEYS = Object.keys(TRAIT_DEFINITIONS) as TraitKey[];

/**
 * Event-based traits (rare tactical/endgame/defensive/blunder situations) must not be wiped out
 * by a calm opening during live dynamic context blending.
 */
export const EVENT_BASED_TRAITS = new Set<TraitKey>([
  'nonObviousTactics',
  'sacrificialBoldness',
  'blunderComplexity',
  'defensiveResilience',
  'advantageConversion',
  'endgameTechnique',
  'earlyCastling',
]);

export const TRAIT_CATEGORY_LABELS: Record<TraitMetaDef['category'], string> = {
  tactics: 'Тактика, жертвы и инициатива',
  positional: 'Позиция, структура и размены',
  psychology: 'Устойчивость, защита и реализация',
  phases: 'Фазы партии (дебют и эндшпиль)',
};

function countStructuralDefects(fen: string, color: 'w' | 'b'): number {
  const chess = new Chess(fen);
  const board = chess.board();
  const filesCount = [0, 0, 0, 0, 0, 0, 0, 0];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell && cell.type === 'p' && cell.color === color) {
        filesCount[c]++;
      }
    }
  }

  let defects = 0;
  for (let c = 0; c < 8; c++) {
    if (filesCount[c] > 1) defects += filesCount[c] - 1;
    if (filesCount[c] > 0) {
      const left = c > 0 ? filesCount[c - 1] : 0;
      const right = c < 7 ? filesCount[c + 1] : 0;
      if (left === 0 && right === 0) defects += 0.7;
    }
  }
  return defects;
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

function squareToXY(sq: string): { file: number; rank: number } {
  return {
    file: sq.charCodeAt(0) - 97,
    rank: parseInt(sq[1], 10) - 1,
  };
}

function emptyMoveCounts(): Record<MoveClass, number> {
  const counts = {} as Record<MoveClass, number>;
  for (const c of ORDERED_MOVE_CLASSES) {
    counts[c] = 0;
  }
  return counts;
}

export function assignStyleTitle(
  traits: Record<TraitKey, TraitMetric>,
  calibratedAccuracy: number,
  estimatedElo: number
): { title: string; subtitle: string } {
  const val = (k: TraitKey, fallback = 50) => traits[k]?.value ?? fallback;

  const nonObvious = val('nonObviousTactics', 45);
  const tactical = val('tacticalDepth', 50);
  const sacrificial = val('sacrificialBoldness', 45);
  const initiative = val('initiativeDrive', 50);
  const aggression = val('kingAggression', 50);
  const exchanges = val('exchangeAppetite', 50);
  const pawnCare = val('pawnStructureCare', 50);
  const activity = val('pieceActivity', 50);
  const composure = val('complexityComposure', 50);
  const blunderComp = val('blunderComplexity', 50);
  const defense = traits.defensiveResilience?.value;
  const conversion = traits.advantageConversion?.value;
  const consistency = val('calculationConsistency', 55);
  const openingDisc = val('openingDiscipline', 55);
  const castling = val('earlyCastling', 55);
  const endgame = traits.endgameTechnique?.value;

  if (nonObvious >= 72 && sacrificial >= 64 && tactical >= 65) {
    return {
      title: 'Гений скрытых комбинаций',
      subtitle: 'Смело идёт на неочевидные жертвы с глубоким расчётом форсированных вариантов.',
    };
  }
  if (nonObvious >= 66 && tactical >= 62) {
    return {
      title: 'Охотник за скрытыми тактиками',
      subtitle: 'Находит промежуточные удары, связки и блестящие ресурсы там, где другие играют шаблонно.',
    };
  }
  if (sacrificial >= 68 && initiative >= 60) {
    return {
      title: 'Бескомпромиссный жертвователь',
      subtitle: 'Готов отдать материал за темп и перехватить инициативу любой ценой.',
    };
  }
  if (aggression >= 68 && composure >= 60) {
    return {
      title: 'Тактический хищник',
      subtitle: 'Стремится к острой атаке на короля и уверенно держит счёт в запутанной борьбе.',
    };
  }
  if (aggression >= 65 && activity >= 64) {
    return {
      title: 'Штурмовик королевского фланга',
      subtitle: 'Быстро концентрирует активные фигуры в зоне неприятельского короля.',
    };
  }
  if (endgame !== null && endgame >= 76 && exchanges >= 56) {
    return {
      title: 'Железный эндшпилист',
      subtitle: 'Охотно переводит партию в эндшпиль и методично дожимает малейший перевес.',
    };
  }
  if (defense !== null && defense >= 74 && composure >= 60) {
    return {
      title: 'Несгибаемый защитник',
      subtitle: 'Находит единственные ходы даже в тяжёлых позициях и не разваливается под давлением.',
    };
  }
  if (conversion !== null && conversion >= 82 && consistency >= 70) {
    return {
      title: 'Безжалостный реализатор',
      subtitle: 'Получив преимущество, не даёт сопернику ни единого шанса на контригру.',
    };
  }
  if (pawnCare >= 72 && activity >= 60) {
    return {
      title: 'Позиционный архитектор',
      subtitle: 'Строит прочную пешечную базу, контролирует центр и душит соперника структурой.',
    };
  }
  if (openingDisc >= 80 && castling >= 78) {
    return {
      title: 'Дебютный теоретик',
      subtitle: 'Безукоризненно разыгрывает первые ходы, быстро рокирует и гармонично выводит силы.',
    };
  }
  if (initiative >= 66 && activity >= 62) {
    return {
      title: 'Дирижёр темпа и инициативы',
      subtitle: 'Постоянно создаёт угрозы и заставляет оппонента реагировать на чужие планы.',
    };
  }
  if (exchanges >= 70) {
    return {
      title: 'Мастер упрощений',
      subtitle: 'Предпочитает гасить контригру соперника серией своевременных разменов.',
    };
  }
  if (aggression >= 66) {
    return {
      title: 'Азартный комбинатор',
      subtitle: 'Ставит на инициативу, давление на короля и создание максимальных проблем за доской.',
    };
  }
  if (initiative >= 58 && consistency < 58 && blunderComp < 45) {
    return {
      title: 'Импульсивный тактик',
      subtitle: 'Способен на сильные острые ходы, но склонен к резким промахам в переломные моменты.',
    };
  }
  if (calibratedAccuracy >= 83 && consistency >= 70 && estimatedElo >= 1650) {
    return {
      title: 'Хладнокровный техник',
      subtitle: 'Стабильно находит точные ходы без резких спадов и держит высокий класс игры.',
    };
  }
  return {
    title: 'Универсальный практик',
    subtitle: 'Сбалансированный стиль без резких перекосов: сочетает позиционную игру с тактическими шансами.',
  };
}

/**
 * Elo-relative reference norms (400..2850) so all 16 traits score `50` when matching typical play at that Elo.
 */
export function getEloExpectedNorms(elo: number): {
  accuracy: number;
  complexAcc: number;
  defenseAcc: number;
  conversionAcc: number;
  endgameAcc: number;
  openingAcc: number;
  consistency: number;
  blunderComplexity: number;
  nonObviousRate: number;
  exchangeRate: number;
  pawnCare: number;
  activity: number;
  initiativeRate: number;
  kingAggression: number;
  sacRate: number;
  castlingMove: number;
} {
  const t = Math.max(0, Math.min(1, (elo - 450) / 2050)); // 0 at 450 Elo -> 1 at 2500 Elo
  return {
    accuracy: expectedAccuracyForElo(elo),
    complexAcc: 42 + t * 48,         // 42% at 450 -> 90% at 2500
    defenseAcc: 40 + t * 44,         // 40% at 450 -> 84% at 2500
    conversionAcc: 50 + t * 44,      // 50% at 450 -> 94% at 2500
    endgameAcc: 48 + t * 44,         // 48% at 450 -> 92% at 2500
    openingAcc: 54 + t * 40,         // 54% at 450 -> 94% at 2500
    consistency: 34 + t * 52,        // 34 at 450 -> 86 at 2500
    blunderComplexity: 24 + t * 38,  // 24 at 450 -> 62 at 2500 (realistic error chaos)
    nonObviousRate: 0.14 + t * 0.52, // 14% at 450 -> 66% at 2500
    exchangeRate: 0.44 - t * 0.08,   // 44% captures at low Elo -> 36% at GM
    pawnCare: 50 + t * 32,           // 50 at 450 -> 82 at 2500
    activity: 42 + t * 16,           // 42 at 450 -> 58 at 2500 (piece/central baseline)
    initiativeRate: 0.34 + t * 0.14, // 0.34 -> 0.48
    kingAggression: 46 + t * 12,     // 46 -> 58
    sacRate: 46 + t * 6,             // 46 -> 52 (event-weighted baseline)
    castlingMove: 13 - t * 5.5,      // move 13 at 450 -> move 7.5 at 2500
  };
}

/**
 * Computes Humanity Score (0..100): high for fallible amateur chess (500–900 Elo), low for near-engine precision.
 */
export function computeHumanityScore(
  elo: number,
  consistency?: number | null,
  blunderComplexity?: number | null
): number {
  const t = Math.max(0, Math.min(1, (elo - 450) / 2150));
  let score = 86 - t * 76; // ~82 at 550 Elo, ~55 at 1300 Elo, ~24 at 2200 Elo, ~10 at 2600 Elo
  if (typeof consistency === 'number' && Number.isFinite(consistency)) {
    score += (50 - consistency) * 0.22;
  }
  if (typeof blunderComplexity === 'number' && Number.isFinite(blunderComplexity)) {
    score += (50 - blunderComplexity) * 0.14;
  }
  return Math.round(Math.max(4, Math.min(98, score)));
}

/**
 * Elo-scaled fallback trait vector when a profile lacks samples (e.g. 0/3) so bots never revert to GM defaults.
 */
export function getEloBaselineTraits(elo: number): Record<TraitKey, number> {
  const t = Math.max(0, Math.min(1, (elo - 450) / 2050));
  return {
    exchangeAppetite: Math.round(56 - t * 10),
    pawnStructureCare: Math.round(34 + t * 34),
    earlyCastling: Math.round(38 + t * 38),
    nonObviousTactics: Math.round(28 + t * 44),
    tacticalDepth: Math.round(30 + t * 44),
    kingAggression: Math.round(52 + t * 6),
    complexityComposure: Math.round(32 + t * 42),
    blunderComplexity: Math.round(28 + t * 46),
    endgameTechnique: Math.round(30 + t * 44),
    openingDiscipline: Math.round(34 + t * 42),
    pieceActivity: Math.round(40 + t * 28),
    sacrificialBoldness: Math.round(46 + t * 10),
    defensiveResilience: Math.round(32 + t * 40),
    advantageConversion: Math.round(34 + t * 44),
    initiativeDrive: Math.round(48 + t * 12),
    calculationConsistency: Math.round(30 + t * 48),
  };
}

function eloRelativeScore(observed: number, expectedAtElo: number, spread = 24): number {
  return Math.max(4, Math.min(98, 50 + ((observed - expectedAtElo) / Math.max(0.05, spread)) * 30));
}

export function computeStyleAccuracyOffset(traits: Record<TraitKey, TraitMetric>): number {
  let biasEnergy = 0;
  for (const key of ALL_TRAIT_KEYS) {
    const v = traits[key]?.value;
    if (v === null || v === undefined) continue;
    if (
      key === 'exchangeAppetite' ||
      key === 'kingAggression' ||
      key === 'nonObviousTactics' ||
      key === 'sacrificialBoldness'
    ) {
      biasEnergy += Math.abs(v - 50) * 0.065;
    } else if (key === 'earlyCastling' && v < 40) {
      biasEnergy += (40 - v) * 0.06;
    }
  }
  return Number(Math.min(8.5, Math.max(1.5, 1.8 + biasEnergy * 0.4)).toFixed(1));
}

export function computePhaseAccuracies(moves: EvaluatedMove[], color: 'w' | 'b'): PhaseAccuracies {
  const { openingEndPly, endgameStartPly } = detectGamePhaseBoundaries(moves);
  const playerMoves = moves.filter((m) => m.color === color);

  const avg = (subset: EvaluatedMove[]): number | null => {
    if (subset.length < 2) return null;
    const sum = subset.reduce((acc, m) => acc + moveAccuracyFromWinLoss(m.winProbLoss), 0);
    return Math.round(sum / subset.length);
  };

  const opMoves = playerMoves.filter((m) => m.ply <= openingEndPly);
  const midMoves = playerMoves.filter((m) => m.ply > openingEndPly && m.ply < endgameStartPly);
  const endMoves = playerMoves.filter((m) => m.ply >= endgameStartPly);

  return {
    opening: avg(opMoves),
    middlegame: avg(midMoves),
    endgame: avg(endMoves),
  };
}

export function buildPlayerStyleProfile(
  playerName: string,
  moves: EvaluatedMove[],
  color: 'w' | 'b',
  id?: string,
  pgnElo?: number,
  opponentPgnElo?: number
): PlayerStyleProfile {
  const playerMoves = moves.filter((m) => m.color === color);
  const { rawAccuracy, calibratedAccuracy, purePrecisionAccuracy, opponentAccuracyAvg } =
    computeCalibratedAccuracies(moves, color, opponentPgnElo);
  const phaseAccuracies = computePhaseAccuracies(moves, color);
  const estimatedElo = estimatePerformanceElo(moves, color, calibratedAccuracy, pgnElo);
  const literalElo = estimateLiteralPerformanceElo(moves, color, purePrecisionAccuracy);
  const referenceElo =
    pgnElo && Number.isFinite(pgnElo) && pgnElo >= 300
      ? Math.round((pgnElo * 0.65 + estimatedElo * 0.35) / 10) * 10
      : estimatedElo;
  const norms = getEloExpectedNorms(referenceElo);
  const { openingEndPly, endgameStartPly } = detectGamePhaseBoundaries(moves);

  const moveCounts = emptyMoveCounts();
  for (const m of playerMoves) {
    moveCounts[m.classification] = (moveCounts[m.classification] || 0) + 1;
  }

  let exchangeOpportunities = 0;
  let exchangesTaken = 0;

  let pawnMovesOrDefectsSamples = 0;
  let pawnScoreSum = 0;

  let castledAtMove: number | null = null;
  const reachedMiddlegame = playerMoves.length >= 8;

  let sharpTacticOpportunities = 0;
  let nonObviousHits = 0;

  let deepTacticSamples = 0;
  let deepTacticAccSum = 0;

  let aggressionSamples = 0;
  let aggressionScoreSum = 0;

  let complexSamples = 0;
  let complexAccSum = 0;

  let errorSamples = 0;
  let errorWeightSum = 0;
  let errorComplexityWeightedSum = 0;
  let seriousMistakesOrBlunders = 0;

  let endgameSamples = 0;
  let endgameAccSum = 0;

  let openingSamples = 0;
  let openingScoreSum = 0;

  let activitySamples = 0;
  let activityWeightSum = 0;
  let activityWeightedSum = 0;

  let sacSamples = 0;
  let sacWeightSum = 0;
  let sacWeightedSum = 0;

  let defenseSamples = 0;
  let defenseAccSum = 0;

  let conversionSamples = 0;
  let conversionScoreSum = 0;

  let initiativeSamples = 0;
  let initiativeHits = 0;

  const moveAccList: number[] = [];

  for (const m of playerMoves) {
    const chessBefore = new Chess(m.fenBefore);
    const legalVerbose = chessBefore.moves({ verbose: true });
    const capturesAvailable = legalVerbose.filter((lm) => Boolean(lm.captured));
    const playedMove = legalVerbose.find((lm) => lm.from === m.from && lm.to === m.to);
    const moveAcc = moveAccuracyFromWinLoss(m.winProbLoss);
    moveAccList.push(moveAcc);

    // 1. Exchange appetite
    if (capturesAvailable.length > 0 && m.ply >= 6) {
      exchangeOpportunities++;
      if (playedMove?.captured) {
        exchangesTaken++;
      }
    }

    // 2. Pawn structure care
    if (m.ply >= 6) {
      pawnMovesOrDefectsSamples++;
      const defBefore = countStructuralDefects(m.fenBefore, color);
      const defAfter = countStructuralDefects(m.fenAfter, color);
      const delta = defAfter - defBefore;
      if (delta <= 0) pawnScoreSum += 82;
      else if (delta < 1) pawnScoreSum += 52;
      else pawnScoreSum += 22;
    }

    // 3. Early castling
    if (playedMove && (playedMove.flags.includes('k') || playedMove.flags.includes('q'))) {
      if (castledAtMove === null) castledAtMove = m.moveNumber;
    }

    // 4 & 5. Non-obvious tactics & tactical depth
    const bestLine = m.linesBefore[0];
    const secondLine = m.linesBefore[1];
    const isSharp = m.complexity >= 44 || (bestLine && secondLine && m.complexity >= 35);
    if (m.classification === 'true_brilliant') {
      sharpTacticOpportunities++;
      nonObviousHits += 1.4;
    } else if (m.classification === 'brilliant') {
      sharpTacticOpportunities++;
      nonObviousHits += 1.15;
    } else if (m.classification === 'etude_brilliant') {
      sharpTacticOpportunities++;
      nonObviousHits += 1.1;
    } else if (m.classification === 'quiet_move') {
      sharpTacticOpportunities++;
      nonObviousHits += 1.05;
    } else if (m.classification === 'tactical_shot') {
      sharpTacticOpportunities++;
      nonObviousHits += 0.9;
    } else if (m.classification === 'great') {
      sharpTacticOpportunities++;
      nonObviousHits += 0.8;
    } else if (isSharp && m.winProbLoss > 6) {
      sharpTacticOpportunities++;
    } else if (m.classification === 'missed_opportunity') {
      sharpTacticOpportunities++;
    }

    if (m.complexity >= 45) {
      deepTacticSamples++;
      deepTacticAccSum += moveAcc;
      complexSamples++;
      complexAccSum += moveAcc;
    }

    // 6. King aggression
    const enemyKing = getEnemyKingSquare(m.fenBefore, color);
    if (enemyKing && m.ply >= 8) {
      aggressionSamples++;
      const beforeXY = squareToXY(m.from);
      const afterXY = squareToXY(m.to);
      const distBefore = Math.hypot(beforeXY.file - enemyKing.file, beforeXY.rank - enemyKing.rank);
      const distAfter = Math.hypot(afterXY.file - enemyKing.file, afterXY.rank - enemyKing.rank);
      let moveAggr = 40;
      if (distAfter < distBefore) moveAggr += 25;
      if (m.san.includes('+')) moveAggr += 28;
      if (playedMove?.captured) moveAggr += 12;
      aggressionScoreSum += Math.min(100, moveAggr);
    }

    // 7. Blunder complexity (severity-weighted so mild ?! in calm lines doesn't ruin a GM's score)
    if (
      m.classification === 'inaccuracy' ||
      m.classification === 'mistake' ||
      m.classification === 'blunder' ||
      m.classification === 'missed_win'
    ) {
      errorSamples++;
      const sevWeight =
        m.classification === 'blunder'
          ? 4.0
          : m.classification === 'missed_win'
            ? 3.5
            : m.classification === 'mistake'
              ? 2.0
              : 0.35;
      if (m.classification !== 'inaccuracy') {
        seriousMistakesOrBlunders++;
      }
      const adjustedComp =
        m.classification === 'inaccuracy' ? Math.min(100, m.complexity + 16) : m.complexity;
      errorWeightSum += sevWeight;
      errorComplexityWeightedSum += adjustedComp * sevWeight;
    }

    // 8. Endgame technique (downweight trivial -40/+40 mop-up moves unless a blunder/missed_win happened)
    if (m.ply >= endgameStartPly) {
      const trivialMopUp =
        (m.winProbBefore >= 94 || m.winProbBefore <= 6) &&
        m.classification !== 'blunder' &&
        m.classification !== 'missed_win';
      if (!trivialMopUp) {
        endgameSamples++;
        endgameAccSum += moveAcc;
      }
    }

    // 9. Opening discipline
    if (m.ply <= openingEndPly) {
      openingSamples++;
      let opMoveScore = moveAcc;
      if (playedMove?.piece === 'q' && m.moveNumber <= 6 && !playedMove.captured) {
        opMoveScore -= 14;
      }
      openingScoreSum += Math.max(0, Math.min(100, opMoveScore));
    }

    // 10. Piece activity & centralization (focus on minor/major pieces + central pawns, not king safety steps)
    const pieceType = playedMove?.piece;
    const isPieceMove =
      pieceType === 'n' || pieceType === 'b' || pieceType === 'r' || pieceType === 'q';
    const isCentralFile = playedMove ? ['c', 'd', 'e', 'f'].includes(m.to[0]) : false;
    if (m.ply >= 4 && (isPieceMove || (pieceType === 'p' && isCentralFile))) {
      const fromXY = squareToXY(m.from);
      const toXY = squareToXY(m.to);
      const centerDistAfter = Math.hypot(toXY.file - 3.5, toXY.rank - 3.5);
      const centerDistBefore = Math.hypot(fromXY.file - 3.5, fromXY.rank - 3.5);
      const forwardRank = color === 'w' ? toXY.rank : 7 - toXY.rank;
      const centralization = Math.max(0, 100 - centerDistAfter * 19);
      const forwardPush = Math.min(100, 38 + forwardRank * 9.5);
      const moveTowardsCenterBonus = centerDistAfter < centerDistBefore ? 8 : 0;
      const moveScore = Math.min(
        100,
        centralization * 0.62 + forwardPush * 0.38 + moveTowardsCenterBonus
      );
      const weight = isPieceMove ? 1.25 : 0.65;
      activitySamples++;
      activityWeightSum += weight;
      activityWeightedSum += moveScore * weight;
    }

    // 11. Sacrificial boldness (event-weighted so calm positional moves don't crush true sacrifice intent)
    const chessAfter = new Chess(m.fenAfter);
    const enemyColor = color === 'w' ? 'b' : 'w';
    const landsUnderAttack = chessAfter.isAttacked(
      m.to as Parameters<Chess['isAttacked']>[0],
      enemyColor
    );

    if (m.ply >= 6) {
      sacSamples++;
      let moveSacScore = 48;
      let sacWeight = 0.32;
      if (m.classification === 'true_brilliant') {
        moveSacScore = 100;
        sacWeight = 3.2;
      } else if (m.classification === 'brilliant') {
        moveSacScore = 96;
        sacWeight = 2.8;
      } else if (m.classification === 'etude_brilliant') {
        moveSacScore = 94;
        sacWeight = 2.6;
      } else if (landsUnderAttack && !playedMove?.captured && m.winProbLoss <= 5) {
        moveSacScore = 88;
        sacWeight = 2.1;
      } else if (m.complexity >= 52 && m.winProbLoss <= 4) {
        moveSacScore = 76;
        sacWeight = 1.4;
      } else if (m.san.includes('+') && m.winProbLoss <= 6) {
        moveSacScore = 70;
        sacWeight = 1.1;
      } else if (m.classification === 'blunder') {
        moveSacScore = 24;
        sacWeight = 1.5;
      }
      sacWeightSum += sacWeight;
      sacWeightedSum += moveSacScore * sacWeight;
    }

    // 12. Defensive resilience (when winProbBefore < 44%)
    if (m.winProbBefore < 44 && m.winProbBefore > 6) {
      defenseSamples++;
      defenseAccSum += moveAcc;
    }

    // 13. Advantage conversion (when winProbBefore >= 68%)
    if (m.winProbBefore >= 68) {
      conversionSamples++;
      let conv = moveAcc;
      if (m.classification === 'etude_brilliant') conv = Math.max(conv, 100);
      else if (m.classification === 'missed_win') conv = Math.min(conv, 14);
      else if (m.classification === 'blunder') conv = Math.min(conv, 10);
      else if (m.classification === 'mistake') conv = Math.min(conv, 35);
      conversionScoreSum += conv;
    }

    // 14. Initiative drive (include checks, captures, central/forward piece threats & thrusts)
    if (m.ply >= 6) {
      initiativeSamples++;
      const givesCheck = chessAfter.inCheck();
      const isCapture = Boolean(playedMove?.captured);
      const forwardRank = color === 'w' ? squareToXY(m.to).rank : 7 - squareToXY(m.to).rank;
      const forwardPieceOrCenterPush =
        (isPieceMove && forwardRank >= 4) || (pieceType === 'p' && forwardRank >= 4);
      if (givesCheck) initiativeHits += 1.25;
      else if (isCapture) initiativeHits += 0.85;
      else if (m.complexity >= 48 && m.winProbLoss <= 3.5) initiativeHits += 0.72;
      else if (forwardPieceOrCenterPush && m.winProbLoss <= 3.5) initiativeHits += 0.56;
      else initiativeHits += 0.25;
    }
  }

  // 15. Calculation consistency (low std deviation of move accuracy + low blunder spike rate)
  let rawConsistency: number | null = null;
  if (moveAccList.length >= 6) {
    const mean = moveAccList.reduce((a, b) => a + b, 0) / moveAccList.length;
    const variance =
      moveAccList.reduce((sum, x) => sum + (x - mean) * (x - mean), 0) / moveAccList.length;
    const stdDev = Math.sqrt(variance);
    const sharpDrops = playerMoves.filter((m) => m.winProbLoss >= 12).length;
    const dropPenalty = (sharpDrops / playerMoves.length) * 90;
    rawConsistency = Math.max(8, Math.min(100, 100 - stdDev * 1.65 - dropPenalty));
  }

  let earlyCastlingRelVal: number | null = null;
  const earlyCastlingSamples = reachedMiddlegame || castledAtMove !== null ? 1 : 0;
  if (earlyCastlingSamples > 0) {
    const effectiveMove = castledAtMove !== null ? castledAtMove : playerMoves.length >= 15 ? 20 : 15;
    earlyCastlingRelVal = eloRelativeScore(norms.castlingMove, effectiveMove, 5.5);
  }

  const makeMetric = (
    key: TraitKey,
    rawScore: number | null,
    samples: number
  ): TraitMetric => {
    const def = TRAIT_DEFINITIONS[key];
    const hasEnough = samples >= def.minSamples && rawScore !== null;
    return {
      key,
      label: def.label,
      description: def.description,
      value: hasEnough ? Math.round(Math.max(0, Math.min(100, rawScore))) : null,
      samples,
      minSamples: def.minSamples,
      botEffectHint: def.botEffectHint,
    };
  };

  // All 16 traits calibrated strictly relative to Elo (`referenceElo`): 50 = typical peer at that Elo
  const traits: Record<TraitKey, TraitMetric> = {
    nonObviousTactics: makeMetric(
      'nonObviousTactics',
      sharpTacticOpportunities > 0
        ? eloRelativeScore(nonObviousHits / sharpTacticOpportunities, norms.nonObviousRate, 0.34)
        : null,
      sharpTacticOpportunities
    ),
    tacticalDepth: makeMetric(
      'tacticalDepth',
      deepTacticSamples > 0
        ? eloRelativeScore(deepTacticAccSum / deepTacticSamples, norms.complexAcc, 22)
        : null,
      deepTacticSamples
    ),
    sacrificialBoldness: makeMetric(
      'sacrificialBoldness',
      sacWeightSum > 0
        ? eloRelativeScore(sacWeightedSum / sacWeightSum, norms.sacRate, 15)
        : null,
      sacSamples
    ),
    initiativeDrive: makeMetric(
      'initiativeDrive',
      initiativeSamples > 0
        ? eloRelativeScore(initiativeHits / initiativeSamples, norms.initiativeRate, 0.22)
        : null,
      initiativeSamples
    ),
    kingAggression: makeMetric(
      'kingAggression',
      aggressionSamples > 0
        ? eloRelativeScore(aggressionScoreSum / aggressionSamples, norms.kingAggression, 18)
        : null,
      aggressionSamples
    ),
    exchangeAppetite: makeMetric(
      'exchangeAppetite',
      exchangeOpportunities > 0
        ? eloRelativeScore(exchangesTaken / exchangeOpportunities, norms.exchangeRate, 0.26)
        : null,
      exchangeOpportunities
    ),
    pawnStructureCare: makeMetric(
      'pawnStructureCare',
      pawnMovesOrDefectsSamples > 0
        ? eloRelativeScore(pawnScoreSum / pawnMovesOrDefectsSamples, norms.pawnCare, 20)
        : null,
      pawnMovesOrDefectsSamples
    ),
    pieceActivity: makeMetric(
      'pieceActivity',
      activityWeightSum > 0
        ? eloRelativeScore(activityWeightedSum / activityWeightSum, norms.activity, 14)
        : null,
      activitySamples
    ),
    complexityComposure: makeMetric(
      'complexityComposure',
      complexSamples > 0
        ? eloRelativeScore(complexAccSum / complexSamples, norms.complexAcc, 22)
        : null,
      complexSamples
    ),
    blunderComplexity: makeMetric(
      'blunderComplexity',
      errorWeightSum > 0
        ? (() => {
            const rawComp = errorComplexityWeightedSum / errorWeightSum;
            const floored =
              seriousMistakesOrBlunders === 0
                ? Math.max(rawComp, norms.blunderComplexity + 6)
                : rawComp;
            return eloRelativeScore(floored, norms.blunderComplexity, 20);
          })()
        : null,
      errorSamples
    ),
    defensiveResilience: makeMetric(
      'defensiveResilience',
      defenseSamples > 0
        ? eloRelativeScore(defenseAccSum / defenseSamples, norms.defenseAcc, 24)
        : null,
      defenseSamples
    ),
    advantageConversion: makeMetric(
      'advantageConversion',
      conversionSamples > 0
        ? eloRelativeScore(conversionScoreSum / conversionSamples, norms.conversionAcc, 22)
        : null,
      conversionSamples
    ),
    calculationConsistency: makeMetric(
      'calculationConsistency',
      rawConsistency !== null
        ? eloRelativeScore(rawConsistency, norms.consistency, 24)
        : null,
      moveAccList.length
    ),
    openingDiscipline: makeMetric(
      'openingDiscipline',
      openingSamples > 0
        ? eloRelativeScore(openingScoreSum / openingSamples, norms.openingAcc, 20)
        : null,
      openingSamples
    ),
    earlyCastling: makeMetric('earlyCastling', earlyCastlingRelVal, earlyCastlingSamples),
    endgameTechnique: makeMetric(
      'endgameTechnique',
      endgameSamples > 0
        ? eloRelativeScore(endgameAccSum / endgameSamples, norms.endgameAcc, 22)
        : null,
      endgameSamples
    ),
  };

  const { title, subtitle } = assignStyleTitle(traits, calibratedAccuracy, estimatedElo);
  const styleAccuracyOffset = computeStyleAccuracyOffset(traits);
  const humanityScore = computeHumanityScore(
    referenceElo,
    traits.calculationConsistency?.value,
    traits.blunderComplexity?.value
  );

  return {
    id: id || `profile-${playerName.toLowerCase().replace(/\s+/g, '-')}`,
    playerName,
    gamesCount: 1,
    updatedAt: Date.now(),
    pgnElo: pgnElo && Number.isFinite(pgnElo) ? pgnElo : undefined,
    rawAccuracy,
    calibratedAccuracy,
    opponentAccuracyAvg,
    estimatedElo,
    literalElo,
    humanityScore,
    phaseAccuracies,
    styleAccuracyOffset,
    title,
    titleSubtitle: subtitle,
    traits,
    moveCounts,
  };
}

/**
 * Ensures older localStorage profiles with 9 traits upgrade seamlessly to all 16 traits + estimatedElo + humanityScore.
 */
export function normalizeStyleProfile(profile: PlayerStyleProfile): PlayerStyleProfile {
  const fixedTraits = {} as Record<TraitKey, TraitMetric>;
  for (const key of ALL_TRAIT_KEYS) {
    const def = TRAIT_DEFINITIONS[key];
    const existing = profile.traits?.[key];
    fixedTraits[key] = existing
      ? { ...def, ...existing }
      : {
          key,
          label: def.label,
          description: def.description,
          value: null,
          samples: 0,
          minSamples: def.minSamples,
          botEffectHint: def.botEffectHint,
        };
  }
  const estimatedElo =
    typeof profile.estimatedElo === 'number' && Number.isFinite(profile.estimatedElo)
      ? Math.max(400, Math.min(2850, profile.estimatedElo))
      : Math.round((800 + (profile.calibratedAccuracy - 60) * 32) / 10) * 10;

  const normalizedCounts = emptyMoveCounts();
  for (const cls of ORDERED_MOVE_CLASSES) {
    normalizedCounts[cls] = profile.moveCounts?.[cls] ?? 0;
  }

  const refElo = profile.pgnElo ?? estimatedElo;
  const fallbackLiteralElo =
    Math.round(
      Math.max(
        400,
        Math.min(
          2850,
          Math.max(
            estimatedElo,
            baselineEloFromAccuracy(profile.rawAccuracy || profile.calibratedAccuracy)
          )
        )
      ) / 10
    ) * 10;
  const literalElo =
    typeof profile.literalElo === 'number' && Number.isFinite(profile.literalElo)
      ? Math.max(400, Math.min(2850, profile.literalElo))
      : fallbackLiteralElo;

  const humanityScore =
    typeof profile.humanityScore === 'number' && Number.isFinite(profile.humanityScore)
      ? profile.humanityScore
      : computeHumanityScore(
          refElo,
          fixedTraits.calculationConsistency?.value,
          fixedTraits.blunderComplexity?.value
        );

  const existingContributions = Array.isArray(profile.gameContributions)
    ? profile.gameContributions.map((c) => ({
        ...c,
        moveCounts: { ...emptyMoveCounts(), ...(c.moveCounts || {}) },
        phaseAccuracies: c.phaseAccuracies || { opening: null, middlegame: null, endgame: null },
      }))
    : undefined;

  const autoWrapLegacySingle =
    !existingContributions &&
    !profile.legacyAggregate &&
    profile.id.startsWith('saved-') &&
    profile.gamesCount === 1
      ? [
          {
            contributionId: `legacy-${profile.id}`,
            gameTitle: 'Сохранённая партия',
            color: 'w' as const,
            addedAt: profile.updatedAt || Date.now(),
            pgnElo: profile.pgnElo,
            rawAccuracy: profile.rawAccuracy,
            calibratedAccuracy: profile.calibratedAccuracy,
            opponentAccuracyAvg: profile.opponentAccuracyAvg,
            estimatedElo: Math.max(400, Math.min(2850, estimatedElo)),
            literalElo,
            phaseAccuracies: profile.phaseAccuracies || {
              opening: null,
              middlegame: null,
              endgame: null,
            },
            traits: fixedTraits,
            moveCounts: normalizedCounts,
          },
        ]
      : existingContributions;

  return {
    ...profile,
    estimatedElo: Math.max(400, Math.min(2850, estimatedElo)),
    literalElo,
    humanityScore,
    phaseAccuracies: profile.phaseAccuracies || { opening: null, middlegame: null, endgame: null },
    traits: fixedTraits,
    moveCounts: normalizedCounts,
    gameContributions: autoWrapLegacySingle,
  };
}

export interface ProfileContributionMeta {
  sourceGameId?: string;
  gameTitle: string;
  opponentName?: string;
  color: 'w' | 'b';
}

export function buildContributionFromProfile(
  profileRaw: PlayerStyleProfile,
  meta?: ProfileContributionMeta
): ProfileGameContribution {
  const profile = normalizeStyleProfile(profileRaw);
  return {
    contributionId: `contrib-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sourceGameId: meta?.sourceGameId,
    gameTitle: meta?.gameTitle?.trim() || `${profile.playerName} (партия)`,
    opponentName: meta?.opponentName,
    color: meta?.color ?? 'w',
    addedAt: Date.now(),
    pgnElo: profile.pgnElo,
    rawAccuracy: profile.rawAccuracy,
    calibratedAccuracy: profile.calibratedAccuracy,
    opponentAccuracyAvg: profile.opponentAccuracyAvg,
    estimatedElo: profile.estimatedElo,
    literalElo: profile.literalElo ?? profile.estimatedElo,
    phaseAccuracies: profile.phaseAccuracies,
    traits: profile.traits,
    moveCounts: profile.moveCounts,
  };
}

export function rebuildProfileFromContributions(
  base: { id: string; playerName: string; pgnElo?: number },
  contributions: ProfileGameContribution[],
  legacyAggregate?: ProfileLegacyAggregate
): PlayerStyleProfile {
  type AggregateBucket = {
    weight: number;
    pgnElo?: number;
    rawAccuracy: number;
    calibratedAccuracy: number;
    opponentAccuracyAvg: number;
    estimatedElo: number;
    literalElo: number;
    phaseAccuracies: PhaseAccuracies;
    traits: Record<TraitKey, TraitMetric>;
    moveCounts: Record<MoveClass, number>;
  };

  const buckets: AggregateBucket[] = [];
  if (legacyAggregate && legacyAggregate.gamesCount > 0) {
    buckets.push({
      weight: legacyAggregate.gamesCount,
      pgnElo: legacyAggregate.pgnElo,
      rawAccuracy: legacyAggregate.rawAccuracy,
      calibratedAccuracy: legacyAggregate.calibratedAccuracy,
      opponentAccuracyAvg: legacyAggregate.opponentAccuracyAvg,
      estimatedElo: legacyAggregate.estimatedElo,
      literalElo: legacyAggregate.literalElo ?? legacyAggregate.estimatedElo,
      phaseAccuracies: legacyAggregate.phaseAccuracies,
      traits: legacyAggregate.traits,
      moveCounts: legacyAggregate.moveCounts,
    });
  }
  for (const c of contributions) {
    buckets.push({
      weight: 1,
      pgnElo: c.pgnElo,
      rawAccuracy: c.rawAccuracy,
      calibratedAccuracy: c.calibratedAccuracy,
      opponentAccuracyAvg: c.opponentAccuracyAvg,
      estimatedElo: c.estimatedElo,
      literalElo: c.literalElo ?? c.estimatedElo,
      phaseAccuracies: c.phaseAccuracies,
      traits: c.traits,
      moveCounts: c.moveCounts,
    });
  }

  const totalGames = Math.max(
    1,
    buckets.reduce((sum, b) => sum + b.weight, 0)
  );

  const mergedTraits = {} as Record<TraitKey, TraitMetric>;
  for (const key of ALL_TRAIT_KEYS) {
    const def = TRAIT_DEFINITIONS[key];
    let totalSamples = 0;
    let validSamples = 0;
    let weightedValueSum = 0;

    for (const b of buckets) {
      const t = b.traits?.[key];
      if (!t) continue;
      totalSamples += t.samples;
      if (t.value !== null) {
        weightedValueSum += t.value * t.samples;
        validSamples += t.samples;
      }
    }

    let mergedVal: number | null = null;
    if (totalSamples >= def.minSamples) {
      if (validSamples > 0) {
        mergedVal = Math.round(weightedValueSum / validSamples);
      } else {
        mergedVal = 50;
      }
    }

    mergedTraits[key] = {
      key,
      label: def.label,
      description: def.description,
      value: mergedVal !== null ? Math.max(0, Math.min(100, mergedVal)) : null,
      samples: totalSamples,
      minSamples: def.minSamples,
      botEffectHint: def.botEffectHint,
    };
  }

  const mergedCounts = emptyMoveCounts();
  for (const cls of ORDERED_MOVE_CLASSES) {
    let totalCls = 0;
    for (const b of buckets) {
      totalCls += b.moveCounts?.[cls] || 0;
    }
    mergedCounts[cls] = totalCls;
  }

  const weightedAvg = (getter: (b: AggregateBucket) => number) =>
    buckets.reduce((sum, b) => sum + getter(b) * b.weight, 0) / totalGames;

  const rawAccuracy = Number(weightedAvg((b) => b.rawAccuracy).toFixed(1));
  const calibratedAccuracy = Number(weightedAvg((b) => b.calibratedAccuracy).toFixed(1));
  const opponentAccuracyAvg = Number(weightedAvg((b) => b.opponentAccuracyAvg).toFixed(1));
  const estimatedElo = Math.round(weightedAvg((b) => b.estimatedElo) / 10) * 10;
  const literalElo = Math.round(weightedAvg((b) => b.literalElo) / 10) * 10;

  const mergePhaseKey = (phase: keyof PhaseAccuracies): number | null => {
    let sum = 0;
    let wSum = 0;
    for (const b of buckets) {
      const v = b.phaseAccuracies?.[phase];
      if (v !== null && v !== undefined) {
        sum += v * b.weight;
        wSum += b.weight;
      }
    }
    return wSum > 0 ? Math.round(sum / wSum) : null;
  };

  const phaseAccuracies: PhaseAccuracies = {
    opening: mergePhaseKey('opening'),
    middlegame: mergePhaseKey('middlegame'),
    endgame: mergePhaseKey('endgame'),
  };

  let latestPgnElo = base.pgnElo;
  for (let i = buckets.length - 1; i >= 0; i--) {
    if (buckets[i].pgnElo && Number.isFinite(buckets[i].pgnElo)) {
      latestPgnElo = buckets[i].pgnElo;
      break;
    }
  }

  const { title, subtitle } = assignStyleTitle(mergedTraits, calibratedAccuracy, estimatedElo);
  const styleAccuracyOffset = computeStyleAccuracyOffset(mergedTraits);
  const humanityScore = computeHumanityScore(
    latestPgnElo ?? estimatedElo,
    mergedTraits.calculationConsistency?.value,
    mergedTraits.blunderComplexity?.value
  );

  return {
    id: base.id,
    playerName: base.playerName,
    gamesCount: totalGames,
    updatedAt: Date.now(),
    pgnElo: latestPgnElo,
    rawAccuracy,
    calibratedAccuracy,
    opponentAccuracyAvg,
    estimatedElo,
    literalElo,
    humanityScore,
    phaseAccuracies,
    styleAccuracyOffset,
    title,
    titleSubtitle: subtitle,
    traits: mergedTraits,
    moveCounts: mergedCounts,
    gameContributions: contributions,
    legacyAggregate: legacyAggregate && legacyAggregate.gamesCount > 0 ? legacyAggregate : undefined,
  };
}

/**
 * Adds or updates a single game's contribution inside a cumulative profile.
 */
export function addContributionToProfile(
  existingRaw: PlayerStyleProfile | null,
  incomingRaw: PlayerStyleProfile,
  meta: ProfileContributionMeta,
  newId?: string
): PlayerStyleProfile {
  const incoming = normalizeStyleProfile(incomingRaw);
  const newContrib = buildContributionFromProfile(incoming, meta);

  if (!existingRaw) {
    return rebuildProfileFromContributions(
      {
        id: newId || `saved-${Date.now()}`,
        playerName: incoming.playerName,
        pgnElo: incoming.pgnElo,
      },
      [newContrib]
    );
  }

  const existing = normalizeStyleProfile(existingRaw);
  let contributions = existing.gameContributions ? [...existing.gameContributions] : [];
  let legacyAggregate = existing.legacyAggregate;

  if (!existing.gameContributions && !legacyAggregate && existing.gamesCount > 0) {
    if (existing.gamesCount === 1) {
      contributions = [buildContributionFromProfile(existing, {
        gameTitle: 'Ранее добавленная партия',
        color: 'w',
      })];
    } else {
      legacyAggregate = {
        gamesCount: existing.gamesCount,
        pgnElo: existing.pgnElo,
        rawAccuracy: existing.rawAccuracy,
        calibratedAccuracy: existing.calibratedAccuracy,
        opponentAccuracyAvg: existing.opponentAccuracyAvg,
        estimatedElo: existing.estimatedElo,
        literalElo: existing.literalElo ?? existing.estimatedElo,
        phaseAccuracies: existing.phaseAccuracies,
        traits: existing.traits,
        moveCounts: existing.moveCounts,
      };
    }
  }

  // If the exact same saved game & side is re-added after re-analysis, update in place instead of duplicating
  if (meta.sourceGameId) {
    const dupIdx = contributions.findIndex(
      (c) => c.sourceGameId === meta.sourceGameId && c.color === meta.color
    );
    if (dupIdx >= 0) {
      contributions[dupIdx] = {
        ...newContrib,
        contributionId: contributions[dupIdx].contributionId,
      };
      return rebuildProfileFromContributions(
        { id: existing.id, playerName: existing.playerName, pgnElo: incoming.pgnElo ?? existing.pgnElo },
        contributions,
        legacyAggregate
      );
    }
  }

  contributions.push(newContrib);
  return rebuildProfileFromContributions(
    { id: existing.id, playerName: existing.playerName, pgnElo: incoming.pgnElo ?? existing.pgnElo },
    contributions,
    legacyAggregate
  );
}

/**
 * Removes a single contributed game from a cumulative profile and recalculates all stats.
 * Returns null when zero games remain in the profile.
 */
export function removeContributionFromProfile(
  profileRaw: PlayerStyleProfile,
  contributionId: string
): PlayerStyleProfile | null {
  const profile = normalizeStyleProfile(profileRaw);
  const remaining = (profile.gameContributions || []).filter(
    (c) => c.contributionId !== contributionId
  );

  if (remaining.length === 0 && (!profile.legacyAggregate || profile.legacyAggregate.gamesCount === 0)) {
    return null;
  }

  return rebuildProfileFromContributions(
    { id: profile.id, playerName: profile.playerName, pgnElo: profile.legacyAggregate?.pgnElo },
    remaining,
    profile.legacyAggregate
  );
}

/**
 * Cumulative weighted profile merge across multiple analyzed games of the same player.
 */
export function mergeStyleProfiles(
  existingRaw: PlayerStyleProfile,
  incomingRaw: PlayerStyleProfile,
  meta?: ProfileContributionMeta
): PlayerStyleProfile {
  return addContributionToProfile(
    existingRaw,
    incomingRaw,
    meta ?? {
      gameTitle: `${incomingRaw.playerName} (партия)`,
      color: 'w',
    }
  );
}
