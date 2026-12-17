import { Chess } from 'chess.js';
import {
  EvaluatedMove,
  MoveClass,
  PhaseAccuracies,
  PlayerStyleProfile,
  TraitKey,
  TraitMetric,
} from '../types/chess';
import {
  computeCalibratedAccuracies,
  detectGamePhaseBoundaries,
  estimatePerformanceElo,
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
  id?: string
): PlayerStyleProfile {
  const playerMoves = moves.filter((m) => m.color === color);
  const { rawAccuracy, calibratedAccuracy, opponentAccuracyAvg } = computeCalibratedAccuracies(moves, color);
  const phaseAccuracies = computePhaseAccuracies(moves, color);
  const estimatedElo = estimatePerformanceElo(moves, color, calibratedAccuracy);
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
  let errorComplexitySum = 0;

  let endgameSamples = 0;
  let endgameAccSum = 0;

  let openingSamples = 0;
  let openingScoreSum = 0;

  let activitySamples = 0;
  let activitySum = 0;

  let sacSamples = 0;
  let sacScoreSum = 0;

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

    // 7. Blunder complexity
    if (
      m.classification === 'inaccuracy' ||
      m.classification === 'mistake' ||
      m.classification === 'blunder' ||
      m.classification === 'missed_win'
    ) {
      errorSamples++;
      errorComplexitySum += m.complexity;
    }

    // 8. Endgame technique
    if (m.ply >= endgameStartPly) {
      endgameSamples++;
      endgameAccSum += moveAcc;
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

    // 10. Piece activity & centralization
    if (m.ply >= 6) {
      activitySamples++;
      const toXY = squareToXY(m.to);
      const centerDist = Math.hypot(toXY.file - 3.5, toXY.rank - 3.5);
      const forwardRank = color === 'w' ? toXY.rank : 7 - toXY.rank;
      const centralization = Math.max(0, 100 - centerDist * 22);
      const forwardPush = Math.min(100, 35 + forwardRank * 10);
      activitySum += centralization * 0.6 + forwardPush * 0.4;
    }

    // 11. Sacrificial boldness
    if (m.ply >= 6) {
      sacSamples++;
      if (m.classification === 'true_brilliant') sacScoreSum += 100;
      else if (m.classification === 'brilliant') sacScoreSum += 95;
      else if (m.complexity >= 55 && m.winProbLoss <= 4) sacScoreSum += 68;
      else if (m.san.includes('+')) sacScoreSum += 62;
      else sacScoreSum += 38;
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
      if (m.classification === 'missed_win') conv = Math.min(conv, 22);
      else if (m.classification === 'blunder') conv = Math.min(conv, 15);
      conversionScoreSum += conv;
    }

    // 14. Initiative drive
    if (m.ply >= 6) {
      initiativeSamples++;
      const chessAfter = new Chess(m.fenAfter);
      const givesCheck = chessAfter.inCheck();
      const isAdvanceCapture = Boolean(playedMove?.captured);
      if (givesCheck) initiativeHits += 1.25;
      else if (isAdvanceCapture) initiativeHits += 0.85;
      else if (m.complexity >= 50 && m.winProbLoss <= 3) initiativeHits += 0.7;
      else initiativeHits += 0.3;
    }
  }

  // 15. Calculation consistency (low std deviation of move accuracy + low blunder spike rate)
  let consistencyVal: number | null = null;
  if (moveAccList.length >= 6) {
    const mean = moveAccList.reduce((a, b) => a + b, 0) / moveAccList.length;
    const variance =
      moveAccList.reduce((sum, x) => sum + (x - mean) * (x - mean), 0) / moveAccList.length;
    const stdDev = Math.sqrt(variance);
    const sharpDrops = playerMoves.filter((m) => m.winProbLoss >= 12).length;
    const dropPenalty = (sharpDrops / playerMoves.length) * 85;
    consistencyVal = Math.max(10, Math.min(100, 100 - stdDev * 1.65 - dropPenalty));
  }

  let earlyCastlingVal: number | null = null;
  const earlyCastlingSamples = reachedMiddlegame || castledAtMove !== null ? 1 : 0;
  if (earlyCastlingSamples > 0) {
    if (castledAtMove !== null) {
      if (castledAtMove <= 7) earlyCastlingVal = 95;
      else if (castledAtMove <= 10) earlyCastlingVal = 84;
      else if (castledAtMove <= 14) earlyCastlingVal = 66;
      else earlyCastlingVal = 42;
    } else {
      earlyCastlingVal = playerMoves.length >= 15 ? 18 : 35;
    }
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

  const traits: Record<TraitKey, TraitMetric> = {
    nonObviousTactics: makeMetric(
      'nonObviousTactics',
      sharpTacticOpportunities > 0
        ? Math.min(100, 28 + (nonObviousHits / sharpTacticOpportunities) * 72)
        : null,
      sharpTacticOpportunities
    ),
    tacticalDepth: makeMetric(
      'tacticalDepth',
      deepTacticSamples > 0 ? deepTacticAccSum / deepTacticSamples : null,
      deepTacticSamples
    ),
    sacrificialBoldness: makeMetric(
      'sacrificialBoldness',
      sacSamples > 0 ? Math.min(100, (sacScoreSum / sacSamples) * 1.15) : null,
      sacSamples
    ),
    initiativeDrive: makeMetric(
      'initiativeDrive',
      initiativeSamples > 0 ? Math.min(100, (initiativeHits / initiativeSamples) * 115) : null,
      initiativeSamples
    ),
    kingAggression: makeMetric(
      'kingAggression',
      aggressionSamples > 0 ? aggressionScoreSum / aggressionSamples : null,
      aggressionSamples
    ),
    exchangeAppetite: makeMetric(
      'exchangeAppetite',
      exchangeOpportunities > 0 ? Math.min(100, (exchangesTaken / exchangeOpportunities) * 145) : null,
      exchangeOpportunities
    ),
    pawnStructureCare: makeMetric(
      'pawnStructureCare',
      pawnMovesOrDefectsSamples > 0 ? pawnScoreSum / pawnMovesOrDefectsSamples : null,
      pawnMovesOrDefectsSamples
    ),
    pieceActivity: makeMetric(
      'pieceActivity',
      activitySamples > 0 ? activitySum / activitySamples : null,
      activitySamples
    ),
    complexityComposure: makeMetric(
      'complexityComposure',
      complexSamples > 0 ? complexAccSum / complexSamples : null,
      complexSamples
    ),
    blunderComplexity: makeMetric(
      'blunderComplexity',
      errorSamples > 0 ? errorComplexitySum / errorSamples : null,
      errorSamples
    ),
    defensiveResilience: makeMetric(
      'defensiveResilience',
      defenseSamples > 0 ? defenseAccSum / defenseSamples : null,
      defenseSamples
    ),
    advantageConversion: makeMetric(
      'advantageConversion',
      conversionSamples > 0 ? conversionScoreSum / conversionSamples : null,
      conversionSamples
    ),
    calculationConsistency: makeMetric(
      'calculationConsistency',
      consistencyVal,
      moveAccList.length
    ),
    openingDiscipline: makeMetric(
      'openingDiscipline',
      openingSamples > 0 ? openingScoreSum / openingSamples : null,
      openingSamples
    ),
    earlyCastling: makeMetric('earlyCastling', earlyCastlingVal, earlyCastlingSamples),
    endgameTechnique: makeMetric(
      'endgameTechnique',
      endgameSamples > 0 ? endgameAccSum / endgameSamples : null,
      endgameSamples
    ),
  };

  const { title, subtitle } = assignStyleTitle(traits, calibratedAccuracy, estimatedElo);
  const styleAccuracyOffset = computeStyleAccuracyOffset(traits);

  return {
    id: id || `profile-${playerName.toLowerCase().replace(/\s+/g, '-')}`,
    playerName,
    gamesCount: 1,
    updatedAt: Date.now(),
    rawAccuracy,
    calibratedAccuracy,
    opponentAccuracyAvg,
    estimatedElo,
    phaseAccuracies,
    styleAccuracyOffset,
    title,
    titleSubtitle: subtitle,
    traits,
    moveCounts,
  };
}

/**
 * Ensures older localStorage profiles with 9 traits upgrade seamlessly to all 16 traits + estimatedElo.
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
      ? profile.estimatedElo
      : Math.round((800 + (profile.calibratedAccuracy - 60) * 32) / 10) * 10;

  const normalizedCounts = emptyMoveCounts();
  for (const cls of ORDERED_MOVE_CLASSES) {
    normalizedCounts[cls] = profile.moveCounts?.[cls] ?? 0;
  }

  return {
    ...profile,
    estimatedElo: Math.max(400, Math.min(2850, estimatedElo)),
    phaseAccuracies: profile.phaseAccuracies || { opening: null, middlegame: null, endgame: null },
    traits: fixedTraits,
    moveCounts: normalizedCounts,
  };
}

/**
 * Cumulative weighted profile merge across multiple analyzed games of the same player.
 */
export function mergeStyleProfiles(
  existingRaw: PlayerStyleProfile,
  incomingRaw: PlayerStyleProfile
): PlayerStyleProfile {
  const existing = normalizeStyleProfile(existingRaw);
  const incoming = normalizeStyleProfile(incomingRaw);
  const totalGames = existing.gamesCount + incoming.gamesCount;
  const w1 = existing.gamesCount;
  const w2 = incoming.gamesCount;

  const mergedTraits = {} as Record<TraitKey, TraitMetric>;
  for (const key of ALL_TRAIT_KEYS) {
    const t1 = existing.traits[key];
    const t2 = incoming.traits[key];
    const totalSamples = t1.samples + t2.samples;

    let mergedVal: number | null = null;
    if (t1.value !== null && t2.value !== null) {
      mergedVal = Math.round((t1.value * t1.samples + t2.value * t2.samples) / Math.max(1, totalSamples));
    } else if (t1.value !== null) {
      mergedVal = t1.value;
    } else if (t2.value !== null) {
      mergedVal = t2.value;
    } else if (totalSamples >= t1.minSamples) {
      mergedVal = 50;
    }

    mergedTraits[key] = {
      ...t1,
      value: totalSamples >= t1.minSamples ? mergedVal : null,
      samples: totalSamples,
    };
  }

  const mergedCounts = emptyMoveCounts();
  for (const cls of ORDERED_MOVE_CLASSES) {
    mergedCounts[cls] = (existing.moveCounts[cls] || 0) + (incoming.moveCounts[cls] || 0);
  }

  const rawAccuracy = Number(
    ((existing.rawAccuracy * w1 + incoming.rawAccuracy * w2) / totalGames).toFixed(1)
  );
  const calibratedAccuracy = Number(
    ((existing.calibratedAccuracy * w1 + incoming.calibratedAccuracy * w2) / totalGames).toFixed(1)
  );
  const opponentAccuracyAvg = Number(
    ((existing.opponentAccuracyAvg * w1 + incoming.opponentAccuracyAvg * w2) / totalGames).toFixed(1)
  );
  const estimatedElo =
    Math.round(((existing.estimatedElo * w1 + incoming.estimatedElo * w2) / totalGames) / 10) * 10;

  const mergePhase = (a: number | null, b: number | null): number | null => {
    if (a !== null && b !== null) return Math.round((a * w1 + b * w2) / totalGames);
    return a ?? b ?? null;
  };
  const phaseAccuracies: PhaseAccuracies = {
    opening: mergePhase(existing.phaseAccuracies.opening, incoming.phaseAccuracies.opening),
    middlegame: mergePhase(existing.phaseAccuracies.middlegame, incoming.phaseAccuracies.middlegame),
    endgame: mergePhase(existing.phaseAccuracies.endgame, incoming.phaseAccuracies.endgame),
  };

  const { title, subtitle } = assignStyleTitle(mergedTraits, calibratedAccuracy, estimatedElo);
  const styleAccuracyOffset = computeStyleAccuracyOffset(mergedTraits);

  return {
    id: existing.id,
    playerName: existing.playerName,
    gamesCount: totalGames,
    updatedAt: Date.now(),
    rawAccuracy,
    calibratedAccuracy,
    opponentAccuracyAvg,
    estimatedElo,
    phaseAccuracies,
    styleAccuracyOffset,
    title,
    titleSubtitle: subtitle,
    traits: mergedTraits,
    moveCounts: mergedCounts,
  };
}
