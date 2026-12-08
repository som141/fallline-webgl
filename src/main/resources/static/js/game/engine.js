import { BOARD_COLS, BOARD_ROWS, LINE_SCORES, dropIntervalMs } from './constants.js';
import { createSpawnPiece, worldCells } from './pieces.js';
import { createPieceSource } from './random.js';

const emptyRow = () => Array(BOARD_COLS).fill(null);

export function createBoard() {
  return Array.from({ length: BOARD_ROWS }, emptyRow);
}

export function canPlace(board, piece) {
  return worldCells(piece).every(([x, y]) =>
    x >= 0 && x < BOARD_COLS && y >= 0 && y < BOARD_ROWS && board[y][x] === null,
  );
}

export function createGame({ board = createBoard(), linesCleared = 0, score = 0,
  source = createPieceSource() } = {}) {
  const activePiece = createSpawnPiece(source());
  const canSpawn = canPlace(board, activePiece);
  return {
    board, linesCleared, score, source,
    level: Math.floor(linesCleared / 10) + 1,
    activePiece: canSpawn ? activePiece : null,
    nextPiece: source(),
    dropAccumulator: 0,
    status: canSpawn ? 'PLAYING' : 'GAME_OVER',
  };
}

function tryPiece(game, candidate) {
  if (!canPlace(game.board, candidate)) return false;
  game.activePiece = candidate;
  return true;
}

export function move(game, dx) {
  if (game.status !== 'PLAYING') return false;
  return tryPiece(game, { ...game.activePiece, x: game.activePiece.x + dx });
}

export function rotateCW(game) {
  if (game.status !== 'PLAYING') return false;
  return tryPiece(game, { ...game.activePiece, rotation: (game.activePiece.rotation + 1) % 4 });
}

export function landingPiece(game) {
  if (!game.activePiece) return null;
  const piece = { ...game.activePiece };
  while (canPlace(game.board, { ...piece, y: piece.y + 1 })) piece.y++;
  return piece;
}

function lockAndAdvance(game) {
  for (const [x, y, type] of worldCells(game.activePiece)) game.board[y][x] = type;
  const remaining = game.board.filter(row => row.includes(null));
  const cleared = BOARD_ROWS - remaining.length;
  if (cleared > 0) {
    game.board = [...Array.from({ length: cleared }, emptyRow), ...remaining];
    game.score += LINE_SCORES[cleared] * game.level;
    game.linesCleared += cleared;
    game.level = Math.floor(game.linesCleared / 10) + 1;
  }
  const next = createSpawnPiece(game.nextPiece);
  game.nextPiece = game.source();
  game.dropAccumulator = 0;
  if (!tryPiece(game, next)) {
    game.activePiece = null;
    game.status = 'GAME_OVER';
  }
}

function stepDown(game) {
  if (!tryPiece(game, { ...game.activePiece, y: game.activePiece.y + 1 })) lockAndAdvance(game);
}

export function softDrop(game) {
  if (game.status !== 'PLAYING') return false;
  game.dropAccumulator = 0;
  stepDown(game);
  return true;
}

export function hardDrop(game) {
  if (game.status !== 'PLAYING') return false;
  game.activePiece = landingPiece(game);
  lockAndAdvance(game);
  return true;
}

export function tick(game, elapsedMs) {
  if (game.status !== 'PLAYING') return false;
  game.dropAccumulator += Math.min(Math.max(elapsedMs, 0), 100);
  let changed = false;
  while (game.status === 'PLAYING' && game.dropAccumulator >= dropIntervalMs(game.level)) {
    game.dropAccumulator -= dropIntervalMs(game.level);
    stepDown(game);
    changed = true;
  }
  return changed;
}

export function togglePause(game) {
  if (game.status === 'PLAYING') game.status = 'PAUSED';
  else if (game.status === 'PAUSED') game.status = 'PLAYING';
}
