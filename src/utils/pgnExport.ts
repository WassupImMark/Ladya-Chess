import { Chess } from 'chess.js';
import { EvaluatedMove, MoveClass } from '../types/chess';
import { MOVE_CLASS_META } from './classifications';

export interface PgnExportMeta {
  title: string;
  whiteName: string;
  blackName: string;
  whiteElo?: number;
  blackElo?: number;
  opening?: string;
  result: string;
}

export interface PgnExportMoveNode {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  from: string;
  to: string;
  uci: string;
}

function escapeHeaderValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function formatEvalCommentScore(cp: number, mate: number | null): string {
  if (mate !== null) {
    return `#${mate > 0 ? '+' : ''}${mate}`;
  }
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

function moveClassToNag(cls: MoveClass): string | null {
  switch (cls) {
    case 'true_brilliant':
    case 'brilliant':
    case 'etude_brilliant':
      return '$3';
    case 'great':
    case 'tactical_shot':
    case 'quiet_move':
      return '$1';
    case 'inaccuracy':
      return '$6';
    case 'mistake':
      return '$2';
    case 'blunder':
    case 'missed_win':
      return '$4';
    case 'missed_opportunity':
      return '$5';
    default:
      return null;
  }
}

function sanitizeCommentText(text: string): string {
  return text.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

export function buildExportPgn(options: {
  initialFen: string;
  moves: PgnExportMoveNode[];
  evaluatedMoves: EvaluatedMove[];
  gameMeta: PgnExportMeta;
  mode: 'clean' | 'annotated';
}): string {
  const { initialFen, moves, evaluatedMoves, gameMeta, mode } = options;

  const defaultStartFen = new Chess().fen();
  const isCustomStart =
    initialFen.split(' ').slice(0, 4).join(' ') !== defaultStartFen.split(' ').slice(0, 4).join(' ');

  const now = new Date();
  const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(
    now.getDate()
  ).padStart(2, '0')}`;

  const headerLines: string[] = [
    `[Event "${escapeHeaderValue(gameMeta.title || 'Анализ партии')}"]`,
    `[Site "Ладья Анализ"]`,
    `[Date "${dateStr}"]`,
    `[Round "-"]`,
    `[White "${escapeHeaderValue(gameMeta.whiteName || 'Белые')}"]`,
    `[Black "${escapeHeaderValue(gameMeta.blackName || 'Чёрные')}"]`,
    `[Result "${escapeHeaderValue(gameMeta.result || '*')}"]`,
  ];

  if (gameMeta.whiteElo) {
    headerLines.push(`[WhiteElo "${gameMeta.whiteElo}"]`);
  }
  if (gameMeta.blackElo) {
    headerLines.push(`[BlackElo "${gameMeta.blackElo}"]`);
  }
  if (gameMeta.opening) {
    const ecoMatch = gameMeta.opening.match(/^([A-E]\d{2})\s*·\s*(.+)$/);
    if (ecoMatch) {
      headerLines.push(`[ECO "${escapeHeaderValue(ecoMatch[1])}"]`);
      headerLines.push(`[Opening "${escapeHeaderValue(ecoMatch[2])}"]`);
    } else {
      headerLines.push(`[Opening "${escapeHeaderValue(gameMeta.opening)}"]`);
    }
  }
  if (isCustomStart) {
    headerLines.push(`[SetUp "1"]`);
    headerLines.push(`[FEN "${escapeHeaderValue(initialFen)}"]`);
  }
  if (mode === 'annotated') {
    headerLines.push(`[Annotator "Stockfish 19 · Ладья Анализ"]`);
  }

  const evalByPly = new Map<number, EvaluatedMove>();
  if (mode === 'annotated') {
    for (const em of evaluatedMoves) {
      evalByPly.set(em.ply, em);
    }
  }

  const tokens: string[] = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.color === 'w') {
      tokens.push(`${m.moveNumber}.`);
    } else if (i === 0) {
      tokens.push(`${m.moveNumber}...`);
    }

    tokens.push(m.san);

    if (mode === 'annotated') {
      const ev = evalByPly.get(m.ply);
      if (ev) {
        const nag = moveClassToNag(ev.classification);
        if (nag) tokens.push(nag);

        const meta = MOVE_CLASS_META[ev.classification];
        const scoreText = formatEvalCommentScore(ev.evalAfterCp, ev.mateAfter);
        const parts: string[] = [`[${scoreText} | ${meta.symbol} ${meta.label}]`];
        if (ev.reason) {
          parts.push(sanitizeCommentText(ev.reason));
        }
        if (
          ev.bestMoveSan &&
          ev.bestMoveSan !== ev.san &&
          (ev.classification === 'inaccuracy' ||
            ev.classification === 'mistake' ||
            ev.classification === 'blunder' ||
            ev.classification === 'missed_opportunity' ||
            ev.classification === 'missed_win')
        ) {
          parts.push(`Сильнее: ${ev.bestMoveSan}`);
        }
        tokens.push(`{${parts.join(' ')}}`);

        // After a white comment, standard PGN repeats moveNumber... before black's reply
        if (m.color === 'w' && i + 1 < moves.length && moves[i + 1].color === 'b') {
          tokens.push(`${m.moveNumber}...`);
        }
      }
    }
  }

  tokens.push(gameMeta.result || '*');

  // Wrap move text neatly around ~80 chars per line
  const lines: string[] = [];
  let currentLine = '';
  for (const tok of tokens) {
    if (!currentLine) {
      currentLine = tok;
    } else if (currentLine.length + 1 + tok.length <= 82) {
      currentLine += ` ${tok}`;
    } else {
      lines.push(currentLine);
      currentLine = tok;
    }
  }
  if (currentLine) lines.push(currentLine);

  return `${headerLines.join('\n')}\n\n${lines.join('\n')}\n`;
}

export function triggerPgnDownload(pgnText: string, filenameBase: string, mode: 'clean' | 'annotated'): void {
  const safeSlug = filenameBase
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const suffix = mode === 'annotated' ? '-annotated' : '';
  const fileName = `${safeSlug || 'chess-game'}${suffix}.pgn`;

  const blob = new Blob([pgnText], { type: 'application/x-chess-pgn;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
